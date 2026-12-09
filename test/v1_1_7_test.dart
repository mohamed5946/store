// v1.1.7 redesign tests: stats extensions (AOV, conversion, top
// products, daily buckets, cost-gated profit, range filter),
// notifications feed builder + prefs, and the sales bar chart.
// All pure logic except the chart widget (pumped, no Firebase).
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:storeadmin/core/dashboard_stats.dart';
import 'package:storeadmin/core/notifications_feed.dart';
import 'package:storeadmin/widgets/sales_bar_chart.dart';

final _now = DateTime(2026, 12, 9, 12);

Map<String, dynamic> _order({
  String status = 'new',
  num total = 100,
  DateTime? at,
  List<Map<String, dynamic>> items = const [],
}) =>
    {
      'status': status,
      'total': total,
      if (at != null) 'createdAt': at,
      'items': items,
    };

Map<String, dynamic> _item(String name, num qty, num price,
        {num? cost}) =>
    {
      'name': name,
      'qty': qty,
      'price': price,
      if (cost != null) 'costPrice': cost,
    };

Map<String, dynamic> _session({DateTime? at, int ms = 10000}) => {
      'startedAt': at ?? _now,
      'durationMs': ms,
      'steps': ['view'],
    };

DashboardStats _stats({
  List<Map<String, dynamic>> orders = const [],
  List<Map<String, dynamic>> sessions = const [],
  DateTime? since,
}) =>
    computeDashboardStats(
      sessions: sessions,
      orders: orders,
      productsCount: 3,
      categoriesCount: 2,
      attempts: const [],
      now: _now,
      since: since,
    );

void main() {
  group('computeDashboardStats extensions (v1.1.7)', () {
    test('AOV divides revenue by billable orders, cancelled excluded',
        () {
      final s = _stats(orders: [
        _order(total: 100, at: _now),
        _order(total: 200, at: _now),
        _order(status: 'cancelled', total: 999, at: _now),
      ]);
      expect(s.revenue, 300);
      expect(s.ordersCount, 3);
      expect(s.averageOrderValue, 150);
    });

    test('AOV is 0 with no billable orders', () {
      final s = _stats(orders: [_order(status: 'cancelled', total: 50)]);
      expect(s.averageOrderValue, 0);
      expect(s.revenue, 0);
    });

    test('conversion is billable orders over sessions', () {
      final s = _stats(
        orders: [_order(at: _now), _order(at: _now)],
        sessions: List.generate(4, (_) => _session()),
      );
      expect(s.conversionRate, 0.5);
    });

    test('conversion is 0 with no sessions', () {
      final s = _stats(orders: [_order(at: _now)]);
      expect(s.conversionRate, 0);
    });

    test('top products aggregate by revenue, top 5, revenue order', () {
      final s = _stats(orders: [
        _order(at: _now, items: [
          _item('A', 2, 50),
          _item('B', 1, 300),
        ]),
        _order(at: _now, items: [
          _item('A', 1, 50),
          _item('C', 5, 10),
        ]),
      ]);
      expect(s.topProducts.map((t) => t.name).toList(), ['B', 'A', 'C']);
      expect(s.topProducts[1].quantity, 3);
      expect(s.topProducts[1].revenue, 150);
    });

    test('daily revenue has 30 zero-filled buckets, dated totals land',
        () {
      final s = _stats(orders: [
        _order(total: 120, at: DateTime(2026, 12, 9, 10)),
        _order(total: 80, at: DateTime(2026, 12, 7, 10)),
        _order(total: 50), // undated: no bucket
      ]);
      expect(s.dailyRevenue.length, 30);
      final today =
          s.dailyRevenue.firstWhere((d) => d.day.day == 9);
      expect(today.revenue, 120);
      expect(today.orders, 1);
      final twoDaysAgo =
          s.dailyRevenue.firstWhere((d) => d.day.day == 7);
      expect(twoDaysAgo.revenue, 80);
      final empty =
          s.dailyRevenue.firstWhere((d) => d.day.day == 8);
      expect(empty.revenue, 0);
      expect(empty.orders, 0);
    });

    test('profit shows only when cost coverage is at least half', () {
      // 2 billable, 1 covered (cost on every item) -> 0.5 -> shown.
      final shown = _stats(orders: [
        _order(at: _now, items: [_item('A', 2, 50, cost: 30)]),
        _order(at: _now, items: [_item('B', 1, 40)]), // no cost
      ]);
      expect(shown.profitCoverage, 0.5);
      expect(shown.profit, 40); // (50-30) * 2

      // 3 billable, 1 covered -> 1/3 -> hidden.
      final hidden = _stats(orders: [
        _order(at: _now, items: [_item('A', 2, 50, cost: 30)]),
        _order(at: _now, items: [_item('B', 1, 40)]),
        _order(at: _now, items: [_item('C', 1, 40)]),
      ]);
      expect(hidden.profit, isNull);
    });

    test('profit needs every item covered in an order', () {
      final s = _stats(orders: [
        _order(at: _now, items: [
          _item('A', 1, 50, cost: 30),
          _item('B', 1, 40, cost: 0), // 0 means "unknown", not free
        ]),
      ]);
      expect(s.profit, isNull);
    });

    test('range filter keeps only dated rows in range', () {
      final since = DateTime(2026, 12, 8);
      final s = _stats(
        orders: [
          _order(total: 100, at: DateTime(2026, 12, 9)),
          _order(total: 200, at: DateTime(2026, 12, 1)),
          _order(total: 300), // undated: excluded by a range
        ],
        sessions: [
          _session(at: DateTime(2026, 12, 9)),
          _session(at: DateTime(2026, 12, 1)),
        ],
        since: since,
      );
      expect(s.revenue, 100);
      expect(s.visitsTotal, 1);
    });

    test('no range counts undated rows too', () {
      final s = _stats(orders: [_order(total: 300)]);
      expect(s.revenue, 300);
    });
  });

  group('buildNotifications (v1.1.7)', () {
    test('orders, complaints and drafts become events, newest first',
        () {
      final events = buildNotifications(
        orders: [
          _order(at: DateTime(2026, 12, 9, 9))
            ..['customerName'] = 'أحمد'
            ..['id'] = 'o1',
          _order(at: DateTime(2026, 12, 9, 11))
            ..['customerName'] = 'سارة'
            ..['id'] = 'o2',
        ],
        complaints: [
          {
            'name': 'ليلى',
            'message': 'الطلب اتأخر',
            'createdAt': DateTime(2026, 12, 9, 10),
          },
        ],
        drafts: [
          {
            'contactName': 'عمر',
            'contactPhone': '01000000000',
            'createdAt': DateTime(2026, 12, 9, 8),
          },
        ],
        lowStock: const [],
        now: _now,
      );
      expect(events.length, 4);
      // Newest first across kinds.
      expect(events.first.kind, NotificationKind.order);
      expect(events.first.orderId, 'o2');
      expect(events.map((e) => e.kind).toList(), [
        NotificationKind.order,
        NotificationKind.complaint,
        NotificationKind.order,
        NotificationKind.draft,
      ]);
    });

    test('undated rows are skipped', () {
      final events = buildNotifications(
        orders: [_order()],
        complaints: const [],
        drafts: const [],
        lowStock: const [],
        now: _now,
      );
      expect(events, isEmpty);
    });

    test('low stock collapses to one summary that never counts unread',
        () {
      final events = buildNotifications(
        orders: const [],
        complaints: const [],
        drafts: const [],
        lowStock: [
          {'name': 'منتج أ'},
          {'name': 'منتج ب'},
        ],
        now: _now,
      );
      expect(events.length, 1);
      expect(events.first.kind, NotificationKind.lowStock);
      expect(events.first.countsAsUnread, isFalse);
      expect(events.first.subtitle, contains('منتج أ'));
    });

    test('maxPerKind caps each kind', () {
      final events = buildNotifications(
        orders: List.generate(
            3,
            (i) => _order(at: DateTime(2026, 12, 9, 8 + i))
              ..['id'] = 'o$i'),
        complaints: const [],
        drafts: const [],
        lowStock: const [],
        now: _now,
        maxPerKind: 2,
      );
      expect(events.length, 2);
    });
  });

  group('NotificationPrefs (v1.1.7)', () {
    setUp(() async {
      SharedPreferences.setMockInitialValues({});
    });

    test('all kinds shown by default', () async {
      final prefs = await NotificationPrefs.load();
      for (final kind in NotificationKind.values) {
        expect(prefs.isShown(kind), isTrue);
      }
    });

    test('setShown persists and hides the kind', () async {
      final prefs = await NotificationPrefs.load();
      await prefs.setShown(NotificationKind.draft, false);
      final reloaded = await NotificationPrefs.load();
      expect(reloaded.isShown(NotificationKind.draft), isFalse);
      expect(reloaded.isShown(NotificationKind.order), isTrue);
    });

    test('unreadCount ignores seen events and low-stock state', () async {
      final prefs = await NotificationPrefs.load();
      final events = buildNotifications(
        orders: [
          // Dated in the past so markAllRead (real clock) covers it.
          _order(at: DateTime(2026, 12, 8, 11))..['id'] = 'o1',
        ],
        complaints: const [],
        drafts: const [],
        lowStock: [
          {'name': 'منتج أ'},
        ],
        now: _now,
      );
      expect(prefs.unreadCount(events), 1);
      await prefs.markAllRead();
      expect(prefs.unreadCount(events), 0);
    });
  });

  group('SalesBarChart (v1.1.7)', () {
    testWidgets('renders one bar per day with Western-digit labels',
        (tester) async {
      final days = List.generate(
        7,
        (i) => DailyRevenue(
          day: DateTime(2026, 12, 3 + i),
          revenue: (i + 1) * 100,
          orders: i + 1,
        ),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: SalesBarChart(days: days)),
        ),
      );
      await tester.pumpAndSettle();
      // Day labels are d/M with Western digits.
      expect(find.text('3/12'), findsOneWidget);
      expect(find.text('9/12'), findsOneWidget);
      // One value label per bar (top of each bar).
      expect(find.text('100'), findsOneWidget);
      expect(find.text('700'), findsOneWidget);
    });
  });
}
