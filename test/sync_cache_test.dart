// 1.1.6 Task 7 — cache + manual sync + outbox + quota tests
// (TDD red first). Budgets: 90-day window, page 500, per-sync cap
// 5,000 reads, guardrail 40,000 reads/day, stale after 24h.
import 'dart:convert';
import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:storeadmin/core/sync_cache.dart';

class FakeRemote implements SyncRemote {
  FakeRemote({Map<String, List<Map<String, dynamic>>>? seed})
      : _docs = seed ?? {};
  final Map<String, List<Map<String, dynamic>>> _docs;
  int pushFailuresLeft = 0;
  int pullFailuresLeft = 0;
  int readsServed = 0;
  final List<OutboxEntry> pushed = [];

  @override
  Future<void> pushOutboxEntry(OutboxEntry entry) async {
    if (pushFailuresLeft > 0) {
      pushFailuresLeft--;
      throw SyncException('push failed: network');
    }
    pushed.add(entry);
  }

  @override
  Future<SyncPage> pullCollection(
    String name, {
    DateTime? updatedAfter,
    int pageSize = 500,
    Object? cursor,
  }) async {
    if (pullFailuresLeft > 0) {
      pullFailuresLeft--;
      throw SyncException('pull failed: network');
    }
    final all = _docs[name] ?? [];
    final start = cursor == null ? 0 : (cursor as int);
    final page = all.skip(start).take(pageSize).toList();
    readsServed += page.length;
    final next = start + page.length;
    return SyncPage(
      docs: page,
      nextCursor: next < all.length ? next : null,
      readsUsed: page.length,
    );
  }
}

Map<String, dynamic> orderDoc(String id, {String updatedAt = '2026-11-28T10:00:00'}) =>
    {'clientOrderId': id, 'status': 'new', 'updatedAt': updatedAt};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('order-status outbox entry (7b/8b)', () {
    test('a status change builds an order_status entry with from + reason', () {
      final entry = buildOrderStatusOutboxEntry(
        orderId: 'ord-1',
        from: 'new',
        status: 'accepted',
        reason: 'confirmed by phone',
      );
      expect(entry.kind, 'order_status');
      expect(entry.collection, 'orders');
      expect(entry.docId, 'ord-1');
      expect(entry.fields['status'], 'accepted');
      expect(entry.fields['from'], 'new');
      expect(entry.fields['reason'], 'confirmed by phone');
      expect(entry.state, OutboxState.pending);
      expect(entry.id, startsWith('status-ord-1-'));
    });

    test('reason is omitted when null', () {
      final entry = buildOrderStatusOutboxEntry(
        orderId: 'ord-1',
        from: 'accepted',
        status: 'preparing',
      );
      expect(entry.fields.containsKey('reason'), isFalse);
    });

    test('status entry round-trips through JSON', () {
      final entry = buildOrderStatusOutboxEntry(
        orderId: 'ord-1',
        from: 'new',
        status: 'cancelled',
        reason: 'customer asked',
      );
      final back = OutboxEntry.fromJson(entry.toJson());
      expect(back.kind, 'order_status');
      expect(back.docId, 'ord-1');
      expect(back.fields['status'], 'cancelled');
      expect(back.fields['from'], 'new');
      expect(back.fields['reason'], 'customer asked');
    });
  });

  group('outbox lifecycle', () {
    test('failed push retries 3 times, then stays failed with reason', () {
      var entry = OutboxEntry(
        id: 'o1',
        kind: 'order_status',
        collection: 'orders',
        docId: 'ord-1',
        fields: {'status': 'accepted'},
        createdAt: DateTime.utc(2026, 11, 28),
      );
      entry = outboxAfterAttempt(entry, success: false, reason: 'network');
      expect(entry.state, OutboxState.retrying);
      expect(entry.attempts, 1);
      entry = outboxAfterAttempt(entry, success: false, reason: 'network');
      expect(entry.state, OutboxState.retrying);
      entry = outboxAfterAttempt(entry, success: false, reason: 'network');
      expect(entry.state, OutboxState.failed);
      expect(entry.attempts, 3);
      expect(entry.reason, 'network');
    });

    test('outbox entry round-trips through JSON', () {
      final entry = OutboxEntry(
        id: 'o1',
        kind: 'role_edit',
        collection: 'admins',
        docId: 'uid-1',
        fields: {'role': 'sales-manager'},
        state: OutboxState.retrying,
        attempts: 2,
        reason: 'network',
        createdAt: DateTime.utc(2026, 11, 28, 10),
      );
      final back = OutboxEntry.fromJson(entry.toJson());
      expect(back.id, 'o1');
      expect(back.state, OutboxState.retrying);
      expect(back.attempts, 2);
      expect(back.fields['role'], 'sales-manager');
    });
  });

  group('stale badge', () {
    test('lastSyncAt older than 24h is stale', () {
      final now = DateTime.utc(2026, 11, 28, 12);
      expect(isSyncStale(DateTime.utc(2026, 11, 27, 11), now: now), isTrue);
      expect(isSyncStale(DateTime.utc(2026, 11, 28, 11), now: now), isFalse);
    });

    test('a failed sync is stale even when recent', () {
      final now = DateTime.utc(2026, 11, 28, 12);
      expect(
        isSyncStale(DateTime.utc(2026, 11, 28, 11),
            now: now, lastSyncFailed: true),
        isTrue,
      );
    });

    test('empty cache on first launch is stale, not a crash', () {
      expect(isSyncStale(null, now: DateTime.utc(2026, 11, 28)), isTrue);
      final snap = emptyCacheSnapshot();
      expect(snap.schemaVersion, storeCacheSchemaVersion);
      expect(snap.lastSyncAt, isNull);
      expect(snap.collections['orders'], isEmpty);
    });
  });

  group('budgets', () {
    test('per-sync 5,000-read cap stops the pull', () {
      expect(syncWouldExceedBudget(4900, 500), isTrue);
      expect(syncWouldExceedBudget(4000, 500), isFalse);
      expect(syncWouldExceedBudget(5000, 1), isTrue);
    });

    test('90-day window evicts older docs', () {
      final now = DateTime.utc(2026, 11, 28);
      final docs = [
        {'id': 'new', 'createdAt': '2026-11-01T00:00:00'},
        {'id': 'old', 'createdAt': '2026-08-01T00:00:00'},
      ];
      final kept = evictOldDocs(docs, now: now);
      expect(kept.map((d) => d['id']), ['new']);
    });

    test('schema mismatch invalidates the cache', () {
      expect(isCacheSchemaValid({'schemaVersion': 1}), isTrue);
      expect(isCacheSchemaValid({'schemaVersion': 99}), isFalse);
      expect(isCacheSchemaValid({}), isFalse);
      expect(isCacheSchemaValid(null), isFalse);
    });
  });

  group('quota counters', () {
    test('reads/writes count per local day and reset on a new day', () async {
      SharedPreferences.setMockInitialValues({});
      final quota = QuotaStore();
      await quota.recordReads(120);
      await quota.recordWrites(3);
      final today = await quota.today();
      expect(today.reads, 120);
      expect(today.writes, 3);
      expect(today.dateKey, QuotaStore.dayKeyFor(DateTime.now()));
      expect(quota.guardrailHit(39999), isFalse);
      expect(quota.guardrailHit(40001), isTrue);
    });

    test('analytics listeners are priced (M4): 200 reads per dashboard open', () {
      // Sessions (limit 100) + attempts (limit 100), each shared as
      // one broadcast subscription — the ceiling proof multiplies
      // this by dashboard opens per day, so a change here must
      // update the proof too.
      expect(storeAnalyticsReadsPerDashboardOpen, 200);
      expect(storeAnalyticsReadsPerDashboardOpen,
          lessThan(storeDailyReadGuardrail));
    });
  });

  group('StoreSyncService', () {
    test('round-trip: push outbox, pull pages, rebuild, lastSyncAt updates', () async {
      SharedPreferences.setMockInitialValues({});
      final remote = FakeRemote(seed: {
        'orders': [orderDoc('ord-1'), orderDoc('ord-2')],
        'products': [],
        'inventory': [],
        'productCosts': [],
        'admins': [],
        'settings': [],
      });
      final service = StoreSyncService(remote: remote, quota: QuotaStore());
      final before = emptyCacheSnapshot().copyWith(outbox: [
        OutboxEntry(
          id: 'o1',
          kind: 'order_status',
          collection: 'orders',
          docId: 'ord-1',
          fields: {'status': 'accepted'},
          createdAt: DateTime.utc(2026, 11, 28),
        ),
      ]);
      final result = await service.sync(before);
      expect(result.success, isTrue);
      expect(result.partial, isFalse);
      expect(result.snapshot.lastSyncAt, isNotNull);
      expect(result.snapshot.outbox, isEmpty);
      expect(remote.pushed.length, 1);
      expect(result.snapshot.collections['orders']!.length, 2);
      expect(result.readsUsed, 2);
    });

    test('pull failure leaves lastSyncAt untouched and marks stale', () async {
      SharedPreferences.setMockInitialValues({});
      final remote = FakeRemote(seed: {'orders': [orderDoc('ord-1')]});
      remote.pullFailuresLeft = 1;
      final service = StoreSyncService(remote: remote, quota: QuotaStore());
      final before = emptyCacheSnapshot().copyWith(
        lastSyncAt: DateTime.utc(2026, 11, 27, 10),
      );
      final result = await service.sync(before);
      expect(result.success, isFalse);
      expect(result.snapshot.lastSyncAt, DateTime.utc(2026, 11, 27, 10));
      expect(result.lastSyncFailed, isTrue);
      expect(result.error, contains('pull failed'));
    });

    test('push failure keeps the entry queued; 3 attempts then failed', () async {
      SharedPreferences.setMockInitialValues({});
      final remote = FakeRemote(seed: {'orders': <Map<String, dynamic>>[]});
      remote.pushFailuresLeft = 10;
      final service = StoreSyncService(remote: remote, quota: QuotaStore());
      final entry = OutboxEntry(
        id: 'o1',
        kind: 'order_status',
        collection: 'orders',
        docId: 'ord-1',
        fields: {'status': 'accepted'},
        createdAt: DateTime.utc(2026, 11, 28),
      );
      var snap = emptyCacheSnapshot().copyWith(outbox: [entry]);
      // One sync press = one push attempt: retrying after the 1st.
      var result = await service.sync(snap);
      expect(result.snapshot.outbox.length, 1);
      expect(result.snapshot.outbox.first.state, OutboxState.retrying);
      expect(result.snapshot.outbox.first.attempts, 1);
      expect(result.backlogCount, 1);
      // The pull still ran, so lastSyncAt advanced even with a failed push.
      expect(result.snapshot.lastSyncAt, isNotNull);
      // 2nd and 3rd attempts: failed after the 3rd, kept with reason.
      snap = result.snapshot;
      result = await service.sync(snap);
      expect(result.snapshot.outbox.first.state, OutboxState.retrying);
      result = await service.sync(result.snapshot);
      expect(result.snapshot.outbox.first.state, OutboxState.failed);
      expect(result.snapshot.outbox.first.attempts, 3);
      expect(result.snapshot.outbox.first.reason, isNotNull);
      expect(result.backlogCount, 1);
    });

    test('per-sync cap degrades to cache with partial state', () async {
      SharedPreferences.setMockInitialValues({});
      final many = List.generate(
        5100,
        (i) => orderDoc('ord-$i'),
      );
      final remote = FakeRemote(seed: {'orders': many});
      final service = StoreSyncService(remote: remote, quota: QuotaStore());
      final result = await service.sync(emptyCacheSnapshot());
      expect(result.partial, isTrue);
      expect(result.success, isFalse);
      expect(result.snapshot.lastSyncAt, isNull);
      expect(result.readsUsed, lessThanOrEqualTo(storePerSyncReadBudget));
    });
  });

  group('Timestamp-safe cache serialization (7c)', () {
    Future<Directory> _tempDir() =>
        Directory.systemTemp.createTemp('store_cache_7c_');

    StoreCacheSnapshot _snapshotWithRealDocs() {
      final Map<String, dynamic> order = {
        'id': 'ord-1',
        'clientOrderId': 'ord-1',
        'status': 'new',
        'createdAt': Timestamp(1793112000, 123456789),
        'updatedAt': Timestamp(1793112000, 0),
        'amountDue': 250,
        'items': [
          {'productId': 'p1', 'qty': 2, 'price': 100},
        ],
        'customer': {'name': 'Test', 'phone': '01000000000'},
        'notes': null,
        'paid': true,
      };
      return StoreCacheSnapshot(
        lastSyncAt: DateTime.utc(2026, 11, 28, 12),
        collections: {
          'orders': [order],
          'products': [
            {
              'id': 'p1',
              'name': 'Prod',
              'discountSetAt': Timestamp(1793000000, 500000000),
            },
          ],
          'inventory': [],
          'productCosts': [],
          'admins': [],
          'settings': [],
        },
      );
    }

    test('a snapshot with real Firestore docs round-trips save -> load identically',
        () async {
      final dir = await _tempDir();
      try {
        final snap = _snapshotWithRealDocs();
        await StoreCacheFile.writeTo(dir, snap);
        final loaded = await StoreCacheFile.readFrom(dir);
        expect(loaded.lastSyncAt, DateTime.utc(2026, 11, 28, 12));
        final order = loaded.collections['orders']!.first;
        expect(order['createdAt'], isA<Timestamp>());
        expect((order['createdAt'] as Timestamp).seconds, 1793112000);
        expect((order['createdAt'] as Timestamp).nanoseconds, 123456789);
        expect(order['updatedAt'], isA<Timestamp>());
        expect(order['amountDue'], 250);
        expect(order['paid'], isTrue);
        expect(order['notes'], isNull);
        expect(order['items'], [
          {'productId': 'p1', 'qty': 2, 'price': 100},
        ]);
        expect(order['customer'], {'name': 'Test', 'phone': '01000000000'});
        final product = loaded.collections['products']!.first;
        expect(product['discountSetAt'], isA<Timestamp>());
        expect((product['discountSetAt'] as Timestamp).seconds, 1793000000);
        expect(
            (product['discountSetAt'] as Timestamp).nanoseconds, 500000000);
      } finally {
        await dir.delete(recursive: true);
      }
    });

    test('toJson of a Timestamp-bearing snapshot is JSON-safe', () {
      final snap = _snapshotWithRealDocs();
      expect(() => jsonEncode(snap.toJson()), returnsNormally);
      expect(() => estimateSnapshotBytes(snap.toJson()), returnsNormally);
      expect(estimateSnapshotBytes(snap.toJson()), isPositive);
    });

    test('a server-timestamp sentinel in a doc does not break the save',
        () async {
      final dir = await _tempDir();
      try {
        final snap = StoreCacheSnapshot(collections: {
          'orders': [
            {
              'id': 'ord-9',
              'status': 'new',
              'updatedAt': FieldValue.serverTimestamp(),
            },
          ],
          'products': [],
          'inventory': [],
          'productCosts': [],
          'admins': [],
          'settings': [],
        });
        await StoreCacheFile.writeTo(dir, snap);
        final loaded = await StoreCacheFile.readFrom(dir);
        expect(loaded.collections['orders']!.first['id'], 'ord-9');
        // An unresolved sentinel has no local value — it decodes to
        // null instead of failing the whole snapshot.
        expect(loaded.collections['orders']!.first['updatedAt'], isNull);
      } finally {
        await dir.delete(recursive: true);
      }
    });

    test('a corrupt cache file loads as an empty snapshot, never a crash',
        () async {
      final dir = await _tempDir();
      try {
        final file = File('${dir.path}/$storeCacheFileName');
        await file.writeAsString('this is not json {{{');
        final loaded = await StoreCacheFile.readFrom(dir);
        expect(loaded.collections['orders'], isEmpty);
        expect(loaded.lastSyncAt, isNull);
      } finally {
        await dir.delete(recursive: true);
      }
    });

    test('an old-schema snapshot is discarded, not loaded', () async {
      final dir = await _tempDir();
      try {
        final file = File('${dir.path}/$storeCacheFileName');
        await file.writeAsString(jsonEncode({
          'schemaVersion': 99,
          'lastSyncAt': '2026-11-28T12:00:00',
          'collections': {
            'orders': [
              {'id': 'ord-1', 'status': 'new'},
            ],
          },
          'outbox': [],
          'collectionSyncTimes': {},
          'lastSyncFailed': false,
        }));
        final loaded = await StoreCacheFile.readFrom(dir);
        expect(loaded.collections['orders'], isEmpty);
        expect(loaded.lastSyncAt, isNull);
      } finally {
        await dir.delete(recursive: true);
      }
    });

    test('90-day eviction judges Timestamp createdAt, not only ISO strings',
        () {
      final now = DateTime.utc(2026, 11, 28);
      final docs = [
        {
          'id': 'new',
          'createdAt': Timestamp.fromDate(DateTime.utc(2026, 11, 1)),
        },
        {
          'id': 'old',
          'createdAt': Timestamp.fromDate(DateTime.utc(2026, 8, 1)),
        },
      ];
      expect(
        evictOldDocs(docs, now: now).map((d) => d['id']),
        ['new'],
      );
    });
  });
}
