// In-app notifications (v1.1.7) — derived ONLY from existing
// Firestore data: new orders, new complaints, new incomplete drafts
// with a phone, and low-stock state. No FCM, no Cloud Functions
// (Spark has none). Pure + testable: [buildNotifications] turns raw
// rows into events; [NotificationPrefs] (SharedPreferences) stores
// the last-seen watermark and per-type visibility (checkboxes in
// Settings, never toggles).
//
// "New" is always relative to the stored watermark: an event is
// unread when its time is after [NotificationPrefs.seenAt]. The
// low-stock summary is state, not an event — it never counts as
// unread, it just shows while stock is low.

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../services/backend.dart';
import 'dashboard_stats.dart';

enum NotificationKind { order, complaint, draft, lowStock }

extension NotificationKindLabel on NotificationKind {
  String get label => switch (this) {
        NotificationKind.order => 'طلب جديد',
        NotificationKind.complaint => 'شكوى جديدة',
        NotificationKind.draft => 'طلب ناقص جديد',
        NotificationKind.lowStock => 'مخزون قليل',
      };

  String get prefsKey => switch (this) {
        NotificationKind.order => 'notif_show_order',
        NotificationKind.complaint => 'notif_show_complaint',
        NotificationKind.draft => 'notif_show_draft',
        NotificationKind.lowStock => 'notif_show_low_stock',
      };
}

enum NotificationTarget { orderDetail, complaints, drafts, products }

class AppNotification {
  const AppNotification({
    required this.kind,
    required this.title,
    required this.subtitle,
    required this.at,
    required this.target,
    this.orderId,
    this.countsAsUnread = true,
  });

  final NotificationKind kind;
  final String title;
  final String subtitle;
  final DateTime at;
  final NotificationTarget target;

  /// Order id for [NotificationTarget.orderDetail].
  final String? orderId;

  /// The low-stock summary is state, not a new event — it never
  /// counts toward the unread badge.
  final bool countsAsUnread;
}

/// Builds the event list from raw Firestore rows. Each row map
/// carries its own id + a DateTime 'createdAt' (rows without a date
/// are skipped — an undated row can never be "new"). Low stock
/// collapses to one summary event. Sorted newest-first.
List<AppNotification> buildNotifications({
  required List<Map<String, dynamic>> orders,
  required List<Map<String, dynamic>> complaints,
  required List<Map<String, dynamic>> drafts,
  required List<Map<String, dynamic>> lowStock,
  required DateTime now,
  int maxPerKind = 20,
}) {
  final events = <AppNotification>[];

  DateTime? dateOf(Map<String, dynamic> row) {
    final raw = row['createdAt'];
    return raw is DateTime ? raw : null;
  }

  final sortedOrders = orders
      .where((o) => dateOf(o) != null)
      .toList()
    ..sort((a, b) => dateOf(b)!.compareTo(dateOf(a)!));
  for (final o in sortedOrders.take(maxPerKind)) {
    final name = ((o['customerName'] ?? '') as String).trim();
    final total = ((o['total'] ?? 0) as num).toDouble();
    events.add(AppNotification(
      kind: NotificationKind.order,
      title: 'طلب جديد من ${name.isEmpty ? 'عميل' : name}',
      subtitle: '${total.toStringAsFixed(0)} ج.م',
      at: dateOf(o)!,
      target: NotificationTarget.orderDetail,
      orderId: (o['id'] ?? '') as String,
    ));
  }

  final sortedComplaints = complaints
      .where((c) => dateOf(c) != null)
      .toList()
    ..sort((a, b) => dateOf(b)!.compareTo(dateOf(a)!));
  for (final c in sortedComplaints.take(maxPerKind)) {
    final name = ((c['name'] ?? '') as String).trim();
    final message = ((c['message'] ?? '') as String).trim();
    events.add(AppNotification(
      kind: NotificationKind.complaint,
      title: 'شكوى جديدة من ${name.isEmpty ? 'عميل' : name}',
      subtitle: message,
      at: dateOf(c)!,
      target: NotificationTarget.complaints,
    ));
  }

  final sortedDrafts = drafts
      .where((d) => dateOf(d) != null)
      .toList()
    ..sort((a, b) => dateOf(b)!.compareTo(dateOf(a)!));
  for (final d in sortedDrafts.take(maxPerKind)) {
    final name = ((d['contactName'] ?? d['name'] ?? '') as String).trim();
    final phone = ((d['contactPhone'] ?? d['phone'] ?? '') as String).trim();
    events.add(AppNotification(
      kind: NotificationKind.draft,
      title: 'عميل بدأ طلب ومكملوش',
      subtitle: '${name.isEmpty ? 'بدون اسم' : name} — $phone',
      at: dateOf(d)!,
      target: NotificationTarget.drafts,
    ));
  }

  if (lowStock.isNotEmpty) {
    final names = lowStock
        .map((p) => ((p['name'] ?? '') as String).trim())
        .where((n) => n.isNotEmpty)
        .take(3)
        .toList();
    events.add(AppNotification(
      kind: NotificationKind.lowStock,
      title: '${lowStock.length} منتجات قربت تخلص',
      subtitle: names.isEmpty ? 'راجع المخزون' : names.join('، '),
      at: now,
      target: NotificationTarget.products,
      countsAsUnread: false,
    ));
  }

  events.sort((a, b) => b.at.compareTo(a.at));
  return events;
}

class NotificationPrefs {
  static const _seenKey = 'notif_seen_at';

  NotificationPrefs._(this._prefs);
  final SharedPreferences _prefs;

  static Future<NotificationPrefs> load() async =>
      NotificationPrefs._(await SharedPreferences.getInstance());

  /// Test seam: wraps already-obtained prefs (tests set mock
  /// initial values first).
  static NotificationPrefs fromPrefs(SharedPreferences prefs) =>
      NotificationPrefs._(prefs);

  DateTime? get seenAt {
    final ms = _prefs.getInt(_seenKey);
    return ms == null ? null : DateTime.fromMillisecondsSinceEpoch(ms);
  }

  Future<void> markAllRead() =>
      _prefs.setInt(_seenKey, DateTime.now().millisecondsSinceEpoch);

  bool isShown(NotificationKind kind) =>
      _prefs.getBool(kind.prefsKey) ?? true;

  Future<void> setShown(NotificationKind kind, bool value) =>
      _prefs.setBool(kind.prefsKey, value);

  int unreadCount(List<AppNotification> events) {
    final seen = seenAt;
    return events
        .where((e) =>
            e.countsAsUnread && (seen == null || e.at.isAfter(seen)))
        .length;
  }
}

/// One-shot unread count for the pill badge: builds the event list
/// from one-shot reads (first snapshots of the live streams +
/// recent drafts + inventory) and counts the unread visible ones.
/// Used by the shell; the tab itself uses the live streams for the
/// list. Never throws to the shell — a count failure just hides
/// the badge.
Future<int> fetchUnreadNotificationCount(NotificationPrefs prefs) async {
  final ordersSnap = await Backend.instance.ordersStream().first;
  final feedbackSnap = await Backend.instance.feedbackStream().first;
  final productsSnap = await Backend.instance.productsStream().first;
  final drafts = await Backend.instance.fetchRecentDrafts();
  final inventory = await Backend.instance.inventoryMap();
  final products = productsSnap.docs
      .map((d) => {'id': d.id, ...d.data()})
      .toList();
  final low = lowStockProducts(products: products, inventory: inventory);
  final events = buildNotifications(
    orders: ordersSnap.docs
        .map((d) => <String, dynamic>{
              'id': d.id,
              ...d.data(),
              'createdAt': (d.data()['createdAt'] as Timestamp?)?.toDate(),
            })
        .toList(),
    complaints: feedbackSnap.docs
        .map((d) => <String, dynamic>{
              'id': d.id,
              ...d.data(),
              'createdAt': (d.data()['createdAt'] as Timestamp?)?.toDate(),
            })
        .toList(),
    drafts: drafts,
    lowStock: low,
    now: DateTime.now(),
  );
  final visible = events.where((e) => prefs.isShown(e.kind)).toList();
  return prefs.unreadCount(visible);
}
