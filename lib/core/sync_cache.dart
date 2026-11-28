// 1.1.6 — local persistent cache + manual sync + outbox + owner
// quota counters (Android parity with PC js/sync.js). Pure logic
// except [QuotaStore] (SharedPreferences) and [StoreCacheFile]
// (local file); the Firestore side is injected as [SyncRemote] so
// the sync flow is unit-testable without Firebase.
//
// Flow (in order): (1) push outbox -> (2) paged pull -> (3) rebuild
// projection (caller: buildUnifiedFeed on the snapshot) -> (4)
// update lastSyncAt. lastSyncAt advances ONLY when the pull
// completes; a failed pull leaves it untouched and the stale badge
// shows. Per-sync budget 5,000 reads: the pull stops and degrades
// to cache above it. Guardrail: counted reads past 40,000/day ->
// serve cache with a stale badge until midnight Africa/Cairo.
import 'dart:convert';
import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Cache schema version. A snapshot with another version is
/// discarded, never migrated silently.
const int storeCacheSchemaVersion = 1;

/// History window held in the cache.
const int storeHistoryDays = 90;

/// Page size for the paged pull (startAfter cursors, never offset).
const int storeSyncPageSize = 500;

/// Per-sync read budget: stop and degrade to cache above it.
const int storePerSyncReadBudget = 5000;

/// Daily guardrail: past this many counted reads, serve cache.
const int storeDailyReadGuardrail = 40000;

/// Analytics listeners price (M4, 1.1.6 fix round): the dashboard's
/// `sessions` + `attempts` listeners STAY live by design (their data
/// is not in the cache schema) — but they are now priced. Each is
/// capped at 100 docs and shared as one broadcast subscription
/// (Backend memoizes the stream), so the worst case per dashboard
/// open is 100 + 100 = 200 reads, not 400 (the KPI grid and the
/// funnel/abandoned sections used to subscribe separately). Counted
/// in the ceiling proof (briefs/review/1.1.6/ceiling_proof_1.1.6.md).
const int storeAnalyticsReadsPerDashboardOpen = 200;

/// Spark daily limits (shown in the owner quota view).
const int storeDailyReadLimit = 50000;
const int storeDailyWriteLimit = 20000;

/// Storage limit for the quota view (1 GiB).
const int storeStorageLimitBytes = 1024 * 1024 * 1024;

/// Cache size cap (oldest evicted first).
const int storeCacheMaxBytes = 10 * 1024 * 1024;

/// Stale badge threshold.
const Duration storeStaleAfter = Duration(hours: 24);

/// Collections held in the snapshot, in pull order.
const List<String> storeCacheCollections = [
  'orders',
  'products',
  'inventory',
  'productCosts',
  'admins',
  'settings',
];

/// Local snapshot file name (app documents directory).
const String storeCacheFileName = 'store_cache_v1.json';

/// Outbox entry kinds. Per the measurement gate (D2), manual sales
/// stay local-only in 1.1.6; the outbox carries order-status changes
/// and role edits only.
enum OutboxState { pending, retrying, failed }

OutboxState _outboxStateFrom(String raw) {
  switch (raw) {
    case 'retrying':
      return OutboxState.retrying;
    case 'failed':
      return OutboxState.failed;
    case 'pending':
    default:
      return OutboxState.pending;
  }
}

class OutboxEntry {
  OutboxEntry({
    required this.id,
    required this.kind,
    required this.collection,
    required this.docId,
    required this.fields,
    this.state = OutboxState.pending,
    this.attempts = 0,
    this.reason,
    required this.createdAt,
  });

  final String id;
  final String kind;
  final String collection;
  final String docId;
  final Map<String, dynamic> fields;
  final OutboxState state;
  final int attempts;
  final String? reason;
  final DateTime createdAt;

  Map<String, dynamic> toJson() => {
        'id': id,
        'kind': kind,
        'collection': collection,
        'docId': docId,
        'fields': encodeCacheValue(fields),
        'state': state.name,
        'attempts': attempts,
        'reason': reason,
        'createdAt': createdAt.toIso8601String(),
      };

  factory OutboxEntry.fromJson(Map<String, dynamic> json) {
    return OutboxEntry(
      id: (json['id'] ?? '') as String,
      kind: (json['kind'] ?? '') as String,
      collection: (json['collection'] ?? '') as String,
      docId: (json['docId'] ?? '') as String,
      fields: (decodeCacheValue(
                Map<String, dynamic>.from((json['fields'] as Map?) ?? {}),
              ) as Map<String, dynamic>?) ??
          {},
      state: _outboxStateFrom((json['state'] ?? 'pending') as String),
      attempts: (json['attempts'] as num?)?.toInt() ?? 0,
      reason: json['reason'] as String?,
      createdAt: DateTime.tryParse((json['createdAt'] ?? '') as String) ??
          DateTime.now(),
    );
  }

  OutboxEntry copyWith({
    OutboxState? state,
    int? attempts,
    String? reason,
  }) {
    return OutboxEntry(
      id: id,
      kind: kind,
      collection: collection,
      docId: docId,
      fields: fields,
      state: state ?? this.state,
      attempts: attempts ?? this.attempts,
      reason: reason ?? this.reason,
      createdAt: createdAt,
    );
  }
}

/// Builds the outbox entry for one order-status change (7b/8b:
/// status changes go through the outbox and push on sync, never as
/// a direct write). [from] is the status at queue time — the push
/// side re-validates it against the live order, so a status that
/// moved meanwhile fails the entry instead of overwriting silently.
/// Only plain JSON goes in [fields]: lifecycle stamps
/// (acceptedAt / deliveredAt / cancelledAt) are added at push time.
OutboxEntry buildOrderStatusOutboxEntry({
  required String orderId,
  required String from,
  required String status,
  String? reason,
}) {
  return OutboxEntry(
    id: 'status-$orderId-${DateTime.now().millisecondsSinceEpoch}',
    kind: 'order_status',
    collection: 'orders',
    docId: orderId,
    fields: {
      'status': status,
      'from': from,
      if (reason != null && reason.isNotEmpty) 'reason': reason,
    },
    createdAt: DateTime.now(),
  );
}

/// Pure outbox transition after one push attempt. Success means the
/// entry is done (caller removes it). Failure counts the attempt:
/// retrying until the 3rd failure, then failed — kept in the queue
/// with its reason, never silently dropped.
OutboxEntry outboxAfterAttempt(
  OutboxEntry entry, {
  required bool success,
  String? reason,
}) {
  if (success) return entry;
  final attempts = entry.attempts + 1;
  return entry.copyWith(
    attempts: attempts,
    state: attempts >= 3 ? OutboxState.failed : OutboxState.retrying,
    reason: reason,
  );
}

/// Stale badge: lastSyncAt older than 24h, a failed sync, or no
/// sync ever (empty cache on first launch serves an empty state,
/// never a crash).
bool isSyncStale(
  DateTime? lastSyncAt, {
  DateTime? now,
  bool lastSyncFailed = false,
}) {
  if (lastSyncFailed) return true;
  if (lastSyncAt == null) return true;
  return (now ?? DateTime.now()).difference(lastSyncAt) > storeStaleAfter;
}

/// True when the next page would push the sync past its read budget.
bool syncWouldExceedBudget(int readsSoFar, int nextPageSize) =>
    readsSoFar + nextPageSize > storePerSyncReadBudget;

/// JSON-safe encoding for values Firestore returns that `jsonEncode`
/// cannot write (7c). A Firestore [Timestamp] has no `toJson`, so a
/// snapshot holding real docs could never persist: the save threw,
/// the failure was only logged, and the cache died on restart.
///
/// A Timestamp is stored as a tagged map and revived to a Timestamp
/// on load, so a save -> load round-trip is identical (same type,
/// same seconds/nanoseconds). The tag is recognised only on a map
/// with EXACTLY the marker keys, so a real doc field can never be
/// mistaken for one. Plain ISO strings stay strings: the codebase
/// already uses them for DateTimes (lastSyncAt, discountSetAt), and
/// the existing consumers read both forms. A [FieldValue]
/// server-timestamp sentinel is never stored in a snapshot (pulls
/// resolve it, the outbox is plain JSON) — if one ever slips in, it
/// encodes to a marker and decodes to null instead of failing the
/// whole save.
const String _cacheValueTypeKey = '__type';

/// Encodes one cached value to a JSON-safe form, recursing into
/// maps and lists. JSON-native values pass through untouched.
/// Encoding an already-encoded value is a no-op (the tagged maps
/// contain only strings and ints).
Object? encodeCacheValue(Object? value) {
  if (value is Timestamp) {
    return <String, dynamic>{
      _cacheValueTypeKey: 'Timestamp',
      'seconds': value.seconds,
      'nanoseconds': value.nanoseconds,
    };
  }
  if (value is DateTime) {
    return <String, dynamic>{
      _cacheValueTypeKey: 'DateTime',
      'iso': value.toIso8601String(),
    };
  }
  if (value is FieldValue) {
    // A server-timestamp sentinel: no local value to keep.
    return <String, dynamic>{_cacheValueTypeKey: 'ServerTimestamp'};
  }
  if (value is Map) {
    final out = <String, dynamic>{};
    for (final e in value.entries) {
      out[e.key.toString()] = encodeCacheValue(e.value);
    }
    return out;
  }
  if (value is List) {
    return value.map(encodeCacheValue).toList();
  }
  return value;
}

/// Decodes one value produced by [encodeCacheValue], reviving
/// tagged maps to their Firestore/Dart values. Unknown maps and
/// JSON-native values pass through untouched.
Object? decodeCacheValue(Object? value) {
  if (value is Map) {
    final type = value[_cacheValueTypeKey];
    if (type == 'Timestamp' &&
        value.length == 3 &&
        value['seconds'] is int &&
        value['nanoseconds'] is int) {
      return Timestamp(
        value['seconds'] as int,
        value['nanoseconds'] as int,
      );
    }
    if (type == 'DateTime' &&
        value.length == 2 &&
        value['iso'] is String) {
      return DateTime.tryParse(value['iso'] as String);
    }
    if (type == 'ServerTimestamp' && value.length == 1) {
      return null;
    }
    final out = <String, dynamic>{};
    for (final e in value.entries) {
      out[e.key.toString()] = decodeCacheValue(e.value);
    }
    return out;
  }
  if (value is List) {
    return value.map(decodeCacheValue).toList();
  }
  return value;
}

/// Epoch millis of a cached date value: Timestamp (revived on load),
/// DateTime, raw millis, or an ISO string. Null when the value is
/// missing or unparseable — undated docs sort last and never count
/// as today.
int? _cacheDocEpochMillis(Object? raw) {
  if (raw is Timestamp) return raw.millisecondsSinceEpoch;
  if (raw is DateTime) return raw.millisecondsSinceEpoch;
  if (raw is num) return raw.toInt();
  if (raw is String) return DateTime.tryParse(raw)?.millisecondsSinceEpoch;
  return null;
}

/// Drops docs older than the history window (by createdAt). Docs
/// without a parseable date are kept — age cannot be judged.
List<Map<String, dynamic>> evictOldDocs(
  List<Map<String, dynamic>> docs, {
  DateTime? now,
  int days = storeHistoryDays,
}) {
  final cutoff = (now ?? DateTime.now()).subtract(Duration(days: days));
  return docs.where((d) {
    final at = _cacheDocEpochMillis(d['createdAt']);
    if (at == null) return true;
    return !DateTime.fromMillisecondsSinceEpoch(at).isBefore(cutoff);
  }).toList();
}

/// A stored snapshot is usable only when its schema version matches.
bool isCacheSchemaValid(Map<String, dynamic>? snapshot) =>
    snapshot != null && snapshot['schemaVersion'] == storeCacheSchemaVersion;

/// JSON byte size of a snapshot — the storage estimate for the
/// owner quota view (labelled an estimate, not a Console total).
/// Encodes through [encodeCacheValue] first, so a snapshot holding
/// live Firestore values is measurable without throwing.
int estimateSnapshotBytes(Map<String, dynamic> snapshot) =>
    utf8.encode(jsonEncode(encodeCacheValue(snapshot))).length;

/// One cached snapshot (schema v1).
class StoreCacheSnapshot {
  StoreCacheSnapshot({
    this.schemaVersion = storeCacheSchemaVersion,
    this.lastSyncAt,
    Map<String, List<Map<String, dynamic>>>? collections,
    List<OutboxEntry>? outbox,
    Map<String, DateTime?>? collectionSyncTimes,
    this.lastSyncFailed = false,
  })  : collections = collections ??
            {for (final c in storeCacheCollections) c: <Map<String, dynamic>>[]},
        outbox = outbox ?? [],
        collectionSyncTimes = collectionSyncTimes ?? {};

  final int schemaVersion;
  final DateTime? lastSyncAt;
  final Map<String, List<Map<String, dynamic>>> collections;
  final List<OutboxEntry> outbox;
  final Map<String, DateTime?> collectionSyncTimes;
  final bool lastSyncFailed;

  StoreCacheSnapshot copyWith({
    DateTime? lastSyncAt,
    Map<String, List<Map<String, dynamic>>>? collections,
    List<OutboxEntry>? outbox,
    Map<String, DateTime?>? collectionSyncTimes,
    bool? lastSyncFailed,
  }) {
    return StoreCacheSnapshot(
      schemaVersion: schemaVersion,
      lastSyncAt: lastSyncAt ?? this.lastSyncAt,
      collections: collections ?? this.collections,
      outbox: outbox ?? this.outbox,
      collectionSyncTimes:
          collectionSyncTimes ?? this.collectionSyncTimes,
      lastSyncFailed: lastSyncFailed ?? this.lastSyncFailed,
    );
  }

  Map<String, dynamic> toJson() => {
        'schemaVersion': schemaVersion,
        'lastSyncAt': lastSyncAt?.toIso8601String(),
        'collections': {
          for (final e in collections.entries)
            e.key: e.value
                .map((d) => encodeCacheValue(d) as Map<String, dynamic>)
                .toList(),
        },
        'outbox': outbox.map((e) => e.toJson()).toList(),
        'collectionSyncTimes': {
          for (final e in collectionSyncTimes.entries)
            e.key: e.value?.toIso8601String(),
        },
        'lastSyncFailed': lastSyncFailed,
      };

  factory StoreCacheSnapshot.fromJson(Map<String, dynamic> json) {
    if (!isCacheSchemaValid(json)) return emptyCacheSnapshot();
    final rawCollections = (json['collections'] as Map?) ?? {};
    final collections = <String, List<Map<String, dynamic>>>{};
    for (final name in storeCacheCollections) {
      final raw = rawCollections[name] as List?;
      collections[name] = (raw ?? [])
          .whereType<Map>()
          .map((m) => decodeCacheValue(Map<String, dynamic>.from(m))
              as Map<String, dynamic>)
          .toList();
    }
    final rawOutbox = (json['outbox'] as List?) ?? [];
    final rawTimes = (json['collectionSyncTimes'] as Map?) ?? {};
    return StoreCacheSnapshot(
      schemaVersion: storeCacheSchemaVersion,
      lastSyncAt:
          DateTime.tryParse((json['lastSyncAt'] ?? '') as String),
      collections: collections,
      outbox: rawOutbox
          .whereType<Map>()
          .map((m) => OutboxEntry.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      collectionSyncTimes: {
        for (final e in rawTimes.entries)
          e.key.toString(): DateTime.tryParse((e.value ?? '') as String),
      },
      lastSyncFailed: json['lastSyncFailed'] == true,
    );
  }
}

StoreCacheSnapshot emptyCacheSnapshot() => StoreCacheSnapshot();

/// Local snapshot file (app documents directory). Read failures and
/// schema mismatches return an empty snapshot — an empty cache on
/// first launch serves an empty state, never a crash.
class StoreCacheFile {
  static Future<StoreCacheSnapshot> readFrom(Directory dir) async {
    try {
      final file = File('${dir.path}/$storeCacheFileName');
      if (!file.existsSync()) return emptyCacheSnapshot();
      final decoded = jsonDecode(await file.readAsString());
      if (decoded is! Map<String, dynamic>) return emptyCacheSnapshot();
      return StoreCacheSnapshot.fromJson(decoded);
    } catch (_) {
      return emptyCacheSnapshot();
    }
  }

  static Future<void> writeTo(
    Directory dir,
    StoreCacheSnapshot snapshot,
  ) async {
    final file = File('${dir.path}/$storeCacheFileName');
    await file.writeAsString(jsonEncode(snapshot.toJson()), flush: true);
  }
}

/// Per-day counted reads/writes (this device only, labelled as
/// such in the UI). Keys carry the local date; a new day starts
/// from zero. Africa/Cairo is the device's local timezone on the
/// owner's phone, so the local date is the Cairo date.
class QuotaStore {
  QuotaStore();

  static String dayKeyFor(DateTime now) {
    final d = now.toLocal();
    final m = d.month.toString().padLeft(2, '0');
    final day = d.day.toString().padLeft(2, '0');
    return '${d.year}-$m-$day';
  }

  static String _readsKey(String day) => 'quota_reads_$day';
  static String _writesKey(String day) => 'quota_writes_$day';

  Future<({int reads, int writes, String dateKey})> today() async {
    final prefs = await SharedPreferences.getInstance();
    final day = dayKeyFor(DateTime.now());
    return (
      reads: prefs.getInt(_readsKey(day)) ?? 0,
      writes: prefs.getInt(_writesKey(day)) ?? 0,
      dateKey: day,
    );
  }

  Future<void> recordReads(int n) async {
    if (n <= 0) return;
    final prefs = await SharedPreferences.getInstance();
    final day = dayKeyFor(DateTime.now());
    await prefs.setInt(_readsKey(day), (prefs.getInt(_readsKey(day)) ?? 0) + n);
  }

  Future<void> recordWrites(int n) async {
    if (n <= 0) return;
    final prefs = await SharedPreferences.getInstance();
    final day = dayKeyFor(DateTime.now());
    await prefs.setInt(
        _writesKey(day), (prefs.getInt(_writesKey(day)) ?? 0) + n);
  }

  /// Guardrail: counted reads past 40,000/day -> serve cache.
  bool guardrailHit(int readsToday) => readsToday > storeDailyReadGuardrail;
}

class SyncException implements Exception {
  SyncException(this.reason);
  final String reason;
  @override
  String toString() => 'SyncException: $reason';
}

/// One pulled page.
class SyncPage {
  const SyncPage({required this.docs, this.nextCursor, this.readsUsed = 0});
  final List<Map<String, dynamic>> docs;
  final Object? nextCursor;
  final int readsUsed;
}

/// The Firestore side of a sync. The service counts every pulled
/// document as one read (client-observed counts; rules get() calls
/// are billed but invisible to the client).
abstract class SyncRemote {
  Future<void> pushOutboxEntry(OutboxEntry entry);
  Future<SyncPage> pullCollection(
    String name, {
    DateTime? updatedAfter,
    int pageSize = storeSyncPageSize,
    Object? cursor,
  });
}

class SyncResult {
  const SyncResult({
    required this.success,
    required this.partial,
    required this.snapshot,
    required this.readsUsed,
    this.guardrailHit = false,
    this.lastSyncFailed = false,
    this.error,
    this.pushedCount = 0,
  });

  /// True when the pull completed (lastSyncAt advanced).
  final bool success;

  /// True when the sync degraded: push failures and/or the read
  /// cap stopped the pull.
  final bool partial;
  final StoreCacheSnapshot snapshot;
  final int readsUsed;
  final bool guardrailHit;
  final bool lastSyncFailed;
  final String? error;
  final int pushedCount;

  int get backlogCount => snapshot.outbox.length;
}

/// Manual sync: push outbox, paged pull, update lastSyncAt.
/// Pure orchestration over [SyncRemote]; no Firebase calls here.
class StoreSyncService {
  StoreSyncService({
    required this.remote,
    required this.quota,
    this.now,
  });

  final SyncRemote remote;
  final QuotaStore quota;
  final DateTime Function()? now;

  DateTime get _now => now?.call() ?? DateTime.now();

  Future<SyncResult> sync(StoreCacheSnapshot snapshot) async {
    final today = await quota.today();
    if (quota.guardrailHit(today.reads)) {
      return SyncResult(
        success: false,
        partial: true,
        snapshot: snapshot.copyWith(lastSyncFailed: true),
        readsUsed: 0,
        guardrailHit: true,
        lastSyncFailed: true,
        error: 'قراءات اليوم تجاوزت $storeDailyReadGuardrail — نعرض النسخة المحفوظة',
      );
    }

    // (1) Push the outbox first. A failed entry stays queued with
    // its reason and retry count; the pull still runs.
    var outbox = List<OutboxEntry>.from(snapshot.outbox);
    var pushFailures = 0;
    var pushedCount = 0;
    final remaining = <OutboxEntry>[];
    for (final entry in outbox) {
      try {
        await remote.pushOutboxEntry(entry);
        pushedCount++;
        await quota.recordWrites(1);
      } catch (e) {
        pushFailures++;
        remaining.add(outboxAfterAttempt(entry, success: false, reason: '$e'));
      }
    }
    outbox = remaining;

    // (2) Paged pull, watermark = lastSyncAt (delta); a missing
    // watermark pulls the full 90-day window.
    final merged = {
      for (final e in snapshot.collections.entries)
        e.key: List<Map<String, dynamic>>.from(e.value),
    };
    var readsUsed = 0;
    var pullCompleted = true;
    String? error;
    final syncTimes = Map<String, DateTime?>.from(
      snapshot.collectionSyncTimes,
    );
    try {
      for (final name in storeCacheCollections) {
        Object? cursor;
        var collectionDone = false;
        while (!collectionDone) {
          if (syncWouldExceedBudget(readsUsed, storeSyncPageSize)) {
            pullCompleted = false;
            error = 'توقف السحب عند حد القراءة ($storePerSyncReadBudget) — نعرض النسخة المحفوظة';
            break;
          }
          final page = await remote.pullCollection(
            name,
            updatedAfter: snapshot.lastSyncAt,
            pageSize: storeSyncPageSize,
            cursor: cursor,
          );
          readsUsed += page.readsUsed;
          await quota.recordReads(page.readsUsed);
          _mergeDocs(merged[name]!, page.docs);
          if (page.nextCursor == null) {
            collectionDone = true;
          } else {
            cursor = page.nextCursor;
          }
          if (readsUsed >= storePerSyncReadBudget && page.nextCursor != null) {
            pullCompleted = false;
            error = 'توقف السحب عند حد القراءة ($storePerSyncReadBudget) — نعرض النسخة المحفوظة';
            break;
          }
        }
        if (!pullCompleted) break;
        syncTimes[name] = _now;
      }
    } catch (e) {
      pullCompleted = false;
      error = '$e';
    }

    // Evict anything older than the window from orders.
    merged['orders'] = evictOldDocs(merged['orders']!, now: _now);

    // (4) lastSyncAt advances ONLY when the pull completed.
    final next = snapshot.copyWith(
      collections: merged,
      outbox: outbox,
      collectionSyncTimes: syncTimes,
      lastSyncAt: pullCompleted ? _now : snapshot.lastSyncAt,
      lastSyncFailed: !pullCompleted,
    );
    return SyncResult(
      success: pullCompleted,
      partial: !pullCompleted || pushFailures > 0,
      snapshot: next,
      readsUsed: readsUsed,
      lastSyncFailed: !pullCompleted,
      error: error,
      pushedCount: pushedCount,
    );
  }

  void _mergeDocs(
    List<Map<String, dynamic>> into,
    List<Map<String, dynamic>> docs,
  ) {
    final index = <String, int>{};
    for (var i = 0; i < into.length; i++) {
      final key = _docKey(into[i]);
      if (key != null) index[key] = i;
    }
    for (final doc in docs) {
      final key = _docKey(doc);
      if (key != null && index.containsKey(key)) {
        into[index[key]!] = doc;
      } else {
        into.add(doc);
      }
    }
  }

  String? _docKey(Map<String, dynamic> doc) {
    for (final field in ['clientOrderId', 'id']) {
      final v = doc[field];
      if (v is String && v.isNotEmpty) return v;
    }
    return null;
  }
}
