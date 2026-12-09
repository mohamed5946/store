// Rich home-dashboard computation — pure, no Firebase, so it is
// unit-testable without Firestore. Callers convert Firestore
// Timestamps to DateTime before passing sessions in; orders carry
// their raw 'total' + 'status' fields, plus 'createdAt' (DateTime)
// and 'items' when available. Revenue counts every order EXCEPT
// cancelled ones (a cancelled order is not money earned).
//
// v1.1.7: average order value, conversion rate, top products, daily
// revenue buckets and profit (cost-gated) — all from the same
// streams, no new data. Date-range filtering is client-side via
// [since]: orders/sessions without a date are counted only when
// [since] is null (the "الكل" range), never guessed into a range.

import 'analytics_steps.dart';

/// One top-selling product, aggregated from order items.
class TopProduct {
  const TopProduct({
    required this.name,
    required this.quantity,
    required this.revenue,
  });
  final String name;
  final int quantity;
  final double revenue;
}

/// Revenue + order count for one calendar day (local time).
class DailyRevenue {
  const DailyRevenue({
    required this.day,
    required this.revenue,
    required this.orders,
  });
  final DateTime day;
  final double revenue;
  final int orders;
}

class DashboardStats {
  const DashboardStats({
    required this.visitsTotal,
    required this.visitsToday,
    required this.avgVisitSeconds,
    required this.funnelCounts,
    required this.ordersCount,
    required this.revenue,
    required this.statusCounts,
    required this.productsCount,
    required this.categoriesCount,
    required this.abandonedCount,
    this.averageOrderValue = 0,
    this.conversionRate = 0,
    this.topProducts = const [],
    this.dailyRevenue = const [],
    this.profit,
    this.profitCoverage = 0,
  });

  final int visitsTotal;
  final int visitsToday;
  final int avgVisitSeconds;
  final Map<FunnelStep, int> funnelCounts;
  final int ordersCount;
  final double revenue;
  final Map<String, int> statusCounts;
  final int productsCount;
  final int categoriesCount;
  final int abandonedCount;

  /// Revenue ÷ non-cancelled orders (0 when there are none).
  final double averageOrderValue;

  /// Non-cancelled orders ÷ sessions in range (0..1, 0 when there
  /// are no sessions). Sessions are storefront visits; orders are
  /// placed orders.
  final double conversionRate;

  /// Best sellers by revenue (top 5) from order items.
  final List<TopProduct> topProducts;

  /// One bucket per day over the last 30 days (zero-filled so the
  /// chart is stable even on quiet days). Buckets come from ALL
  /// orders, not the range filter — the UI shows the last 7 or 30
  /// of them depending on the selected range chip.
  final List<DailyRevenue> dailyRevenue;

  /// Profit over cost-covered orders only (price − costPrice) × qty.
  /// Null when coverage is too thin to show an honest number — the
  /// UI then shows revenue + AOV instead. A line is covered only
  /// when its snapshotted costPrice is a real cost (> 0); the
  /// backend writes 0 when no cost is recorded, and 0 is "unknown",
  /// never a free product.
  final double? profit;

  /// Fraction (0..1) of non-cancelled orders whose every line is
  /// cost-covered. The UI shows the profit card only when this is
  /// at least 0.5 and at least one order is covered.
  final double profitCoverage;

  static bool _isSameDay(DateTime a, DateTime b) =>
      a.year == b.year && a.month == b.month && a.day == b.day;
}

/// Low-stock flags (contract §8/§9): products where
/// stock - reserved <= minStock (minStock default 5, the per-product
/// inventory field). Each returned map is the product map plus
/// 'available' and 'minStock'. Products with no inventory doc are
/// skipped (unknown, not low).
List<Map<String, dynamic>> lowStockProducts({
  required List<Map<String, dynamic>> products,
  required Map<String, Map<String, dynamic>> inventory,
}) {
  final low = <Map<String, dynamic>>[];
  for (final p in products) {
    final id = (p['id'] ?? '') as String;
    final inv = inventory[id];
    if (inv == null) continue;
    final stock = ((inv['stock'] ?? 0) as num).toInt();
    final reserved = ((inv['reserved'] ?? 0) as num).toInt();
    final minStock = ((inv['minStock'] ?? 5) as num).toInt();
    final available = stock - reserved;
    if (available <= minStock) {
      low.add({...p, 'available': available, 'minStock': minStock});
    }
  }
  return low;
}

DateTime? _orderDate(Map<String, dynamic> o) {
  final raw = o['createdAt'];
  if (raw is DateTime) return raw;
  return null;
}

DashboardStats computeDashboardStats({
  required List<Map<String, dynamic>> sessions,
  required List<Map<String, dynamic>> orders,
  required int productsCount,
  required int categoriesCount,
  required List<Map<String, dynamic>> attempts,
  required DateTime now,
  DateTime? since,
}) {
  // Range filter: sessions need a startedAt in range; orders need a
  // createdAt in range. Undated rows count only for the unfiltered
  // ("الكل") view — never guessed into a range.
  final inRangeSessions = sessions.where((s) {
    if (since == null) return true;
    final startedAt = s['startedAt'] as DateTime?;
    return startedAt != null && !startedAt.isBefore(since);
  }).toList();
  final inRangeOrders = orders.where((o) {
    if (since == null) return true;
    final createdAt = _orderDate(o);
    return createdAt != null && !createdAt.isBefore(since);
  }).toList();

  var totalMs = 0;
  var today = 0;
  final funnelCounts = <FunnelStep, int>{for (final s in funnelOrder) s: 0};
  for (final s in inRangeSessions) {
    totalMs += ((s['durationMs'] ?? 0) as num).toInt();
    final startedAt = s['startedAt'] as DateTime?;
    if (startedAt != null && DashboardStats._isSameDay(startedAt, now)) {
      today++;
    }
    final steps = (s['steps'] as List<dynamic>? ?? []).map((e) => e.toString());
    final furthest = furthestStep(steps);
    funnelCounts[furthest] = (funnelCounts[furthest] ?? 0) + 1;
  }
  final avgSeconds =
      inRangeSessions.isEmpty ? 0 : totalMs ~/ 1000 ~/ inRangeSessions.length;

  var revenue = 0.0;
  var billable = 0;
  final statusCounts = <String, int>{};
  final topQty = <String, int>{};
  final topRevenue = <String, double>{};
  var coveredOrders = 0;
  var profit = 0.0;
  for (final o in inRangeOrders) {
    final status = (o['status'] ?? 'new') as String;
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;
    if (status == 'cancelled') continue;
    billable++;
    revenue += ((o['total'] ?? 0) as num).toDouble();
    final items = (o['items'] as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .toList();
    var orderCovered = items.isNotEmpty;
    var orderProfit = 0.0;
    for (final item in items) {
      final name = ((item['name'] ?? '') as String).trim();
      final qty = ((item['qty'] as num?) ?? 0).toInt();
      final price = ((item['price'] as num?) ?? 0).toDouble();
      if (name.isNotEmpty && qty > 0) {
        topQty[name] = (topQty[name] ?? 0) + qty;
        topRevenue[name] = (topRevenue[name] ?? 0) + price * qty;
      }
      final cost = (item['costPrice'] as num?)?.toDouble();
      if (cost == null || cost <= 0) {
        orderCovered = false;
      } else {
        orderProfit += (price - cost) * qty;
      }
    }
    if (orderCovered) {
      coveredOrders++;
      profit += orderProfit;
    }
  }

  // Daily buckets from ALL orders (not the range filter), so the
  // chart keeps its 7/30-day window whatever the KPI range is.
  final byDay = <DateTime, (double, int)>{};
  for (final o in orders) {
    if ((o['status'] ?? 'new') == 'cancelled') continue;
    final day = _orderDate(o);
    if (day == null) continue;
    final key = DateTime(day.year, day.month, day.day);
    final prev = byDay[key] ?? (0.0, 0);
    byDay[key] = (
      prev.$1 + ((o['total'] ?? 0) as num).toDouble(),
      prev.$2 + 1,
    );
  }

  final abandoned = attempts.where((a) {
    final data = a;
    return data['ordered'] != true &&
        ((data['contactName'] ?? '') as String).isNotEmpty;
  }).length;

  // Chart window: always the last 30 days, zero-filled. The UI
  // shows the last 7 or all 30 depending on the range chip.
  final windowStart = now.subtract(const Duration(days: 29));
  final firstDay =
      DateTime(windowStart.year, windowStart.month, windowStart.day);
  final lastDay = DateTime(now.year, now.month, now.day);
  final daily = <DailyRevenue>[];
  var cursor = firstDay;
  while (!cursor.isAfter(lastDay)) {
    final bucket = byDay[cursor] ?? (0.0, 0);
    daily.add(DailyRevenue(day: cursor, revenue: bucket.$1, orders: bucket.$2));
    cursor = cursor.add(const Duration(days: 1));
  }

  final topProducts = topRevenue.entries
      .map((e) => TopProduct(
            name: e.key,
            quantity: topQty[e.key] ?? 0,
            revenue: e.value,
          ))
      .toList()
    ..sort((a, b) => b.revenue.compareTo(a.revenue));
  final top5 = topProducts.take(5).toList();

  final coverage = billable == 0 ? 0.0 : coveredOrders / billable;
  final showProfit = coverage >= 0.5 && coveredOrders > 0;

  return DashboardStats(
    visitsTotal: inRangeSessions.length,
    visitsToday: today,
    avgVisitSeconds: avgSeconds,
    funnelCounts: funnelCounts,
    ordersCount: inRangeOrders.length,
    revenue: revenue,
    statusCounts: statusCounts,
    productsCount: productsCount,
    categoriesCount: categoriesCount,
    abandonedCount: abandoned,
    averageOrderValue: billable == 0 ? 0 : revenue / billable,
    conversionRate: inRangeSessions.isEmpty
        ? 0
        : billable / inRangeSessions.length,
    topProducts: top5,
    dailyRevenue: daily,
    profit: showProfit ? profit : null,
    profitCoverage: coverage,
  );
}
