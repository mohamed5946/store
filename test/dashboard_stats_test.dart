// 1.1.6 fix round (B3) — the dashboard KPIs must equal the unified
// feed's numbers, not a parallel raw-`total` sum. Revenue is
// `amountDue` (products + delivery fee), booked excludes `cancelled`
// AND `expired`, realised is delivered + `cod_paid`.
import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/core/dashboard_stats.dart';
import 'package:storeadmin/core/projection.dart';

Map<String, dynamic> _order({
  required String id,
  required String status,
  String paymentStatus = 'cod_pending',
  required num total,
  required num amountDue,
}) {
  return {
    'clientOrderId': id,
    'id': id,
    'customerName': 'محمد',
    'customerPhone': '01557887719',
    'customerAddress': 'القاهرة',
    'items': [
      {'productId': 'p1', 'name': 'لمبة', 'price': total, 'qty': 1, 'unitCost': 300},
    ],
    'subtotal': total,
    'total': total,
    'deliveryFee': (amountDue - total).toDouble(),
    'amountDue': amountDue,
    'status': status,
    'paymentStatus': paymentStatus,
    'createdAt': '2026-11-28T10:00:00',
    'updatedAt': '2026-11-28T10:00:00',
  };
}

/// Canonical B3 fixture: a booked order with a delivery fee, a
/// realised (delivered + paid) order with a fee, an expired order, a
/// cancelled order, and a delivered-but-unpaid order.
List<Map<String, dynamic>> b3FixtureOrders() => [
      _order(id: 'o1', status: 'new', total: 950, amountDue: 1000),
      _order(
          id: 'o2',
          status: 'delivered',
          paymentStatus: 'cod_paid',
          total: 480,
          amountDue: 500),
      _order(id: 'o3', status: 'expired', total: 700, amountDue: 700),
      _order(id: 'o4', status: 'cancelled', total: 300, amountDue: 300),
      _order(id: 'o5', status: 'delivered', total: 200, amountDue: 200),
    ];

void main() {
  group('dashboard stats read the unified feed (B3)', () {
    test('revenue is booked amountDue, not raw total; expired excluded', () {
      final feed = buildUnifiedFeed(
        manualSales: const [],
        orders: b3FixtureOrders(),
      );
      // The projection itself: booked o1 + o2 + o5 = 1700, realised o2 = 500.
      expect(feed['bookedCount'], 3);
      expect(feed['bookedAmount'], 1700);
      expect(feed['realisedCount'], 1);
      expect(feed['realisedAmount'], 500);

      final stats = computeDashboardStats(
        sessions: const [],
        feed: feed,
        productsCount: 6,
        categoriesCount: 3,
        attempts: const [],
        now: DateTime(2026, 11, 28, 12, 0),
      );
      // Dashboard numbers equal the projection's numbers exactly.
      expect(stats.ordersCount, feed['bookedCount']);
      expect(stats.revenue, (feed['bookedAmount'] as num).toDouble());
      expect(stats.realisedCount, feed['realisedCount']);
      expect(stats.realisedRevenue,
          (feed['realisedAmount'] as num).toDouble());
      // The old raw-total path would have said 2330 over 5 orders
      // (950 + 480 + 700 + 200, expired included, fees missing).
      expect(stats.ordersCount, 3);
      expect(stats.revenue, 1700);
      expect(stats.realisedCount, 1);
      expect(stats.realisedRevenue, 500);
      // Status breakdown still counts every live order by status.
      expect(stats.statusCounts['new'], 1);
      expect(stats.statusCounts['delivered'], 2);
      expect(stats.statusCounts['expired'], 1);
      expect(stats.statusCounts['cancelled'], 1);
    });

    test('delivery fee alone: revenue counts the fee, total does not', () {
      final feed = buildUnifiedFeed(
        manualSales: const [],
        orders: [
          _order(id: 'f1', status: 'new', total: 100, amountDue: 150),
        ],
      );
      final stats = computeDashboardStats(
        sessions: const [],
        feed: feed,
        productsCount: 1,
        categoriesCount: 1,
        attempts: const [],
        now: DateTime(2026, 11, 28, 12, 0),
      );
      expect(stats.revenue, 150);
      expect(stats.ordersCount, 1);
    });

    test('empty feed: zero orders, zero revenue, zero realised', () {
      final feed = buildUnifiedFeed(manualSales: const [], orders: const []);
      final stats = computeDashboardStats(
        sessions: const [],
        feed: feed,
        productsCount: 0,
        categoriesCount: 0,
        attempts: const [],
        now: DateTime(2026, 11, 28, 12, 0),
      );
      expect(stats.ordersCount, 0);
      expect(stats.revenue, 0);
      expect(stats.realisedCount, 0);
      expect(stats.realisedRevenue, 0);
      expect(stats.statusCounts, isEmpty);
    });
  });
}
