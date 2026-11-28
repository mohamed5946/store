// 1.1.6 — unified-store projection (Android parity with PC
// js/projection.js). The unified view is a projection, not a copy:
// a website order is converted into the sale shape the existing
// screens consume. Nothing is written to any local sales file.
//
// Status mapping (canonical, same table as PC):
//   booked   = new, accepted, preparing, ready, in_transit, delivered
//              (counted on amountDue)
//   realised = delivered with paymentStatus cod_paid (on amountDue)
//   excluded = cancelled, expired (from both measures)
//   cod_pending = booked, not realised; cod_refused / cod_failed =
//   not realised, enters the COD debt lifecycle.
// Revenue is amountDue (products + delivery fee).

/// Order statuses that count as booked.
const Set<String> bookedStatuses = {
  'new',
  'accepted',
  'preparing',
  'ready',
  'in_transit',
  'delivered',
};

/// Statuses excluded from both booked and realised.
const Set<String> excludedStatuses = {'cancelled', 'expired'};

/// Every order status the projection knows. Anything else is a
/// quarantine failure, never silently dropped.
const Set<String> knownOrderStatuses = {
  ...bookedStatuses,
  ...excludedStatuses,
};

/// Payment statuses that mean the COD cash was not collected.
const Set<String> codUnpaidStatuses = {
  'cod_pending',
  'cod_refused',
  'cod_failed',
};

/// Phone normalisation, shared with PC (`storeCustKey` in
/// index.html): digits-only phone wins (`ph:<digits>`); otherwise
/// the lowercased name (`nm:<name>`); empty when neither exists.
String storeCustKey({String? phone, String? name}) {
  final digits = (phone ?? '').replaceAll(RegExp(r'\D'), '');
  if (digits.isNotEmpty) return 'ph:$digits';
  final nm = (name ?? '').trim().toLowerCase();
  return nm.isNotEmpty ? 'nm:$nm' : '';
}

bool isBookedStatus(String status) => bookedStatuses.contains(status);

bool isRealisedSale(String status, String paymentStatus) =>
    status == 'delivered' && paymentStatus == 'cod_paid';

/// One projection attempt. [sale] is null when the order was
/// quarantined or was a duplicate re-projection (both logged, never
/// silent).
class ProjectionOutcome {
  const ProjectionOutcome({this.sale, this.quarantine, this.duplicate = false, this.logLine});
  final Map<String, dynamic>? sale;
  final Map<String, dynamic>? quarantine;
  final bool duplicate;
  final String? logLine;
}

Map<String, dynamic> _quarantineRow({
  required String orderId,
  required String reasonCode,
  required String offendingField,
  required Map<String, dynamic> raw,
}) {
  return {
    'orderId': orderId,
    'reasonCode': reasonCode,
    'offendingField': offendingField,
    'timestamp': DateTime.now().toIso8601String(),
    'rawValues': Map<String, dynamic>.from(raw),
  };
}

/// Converts one Firestore order document into the sale shape.
/// [seenClientOrderIds] is the idempotency set: re-projecting the
/// same clientOrderId is a no-op and returns [duplicate] with a log
/// line. The caller owns the set (one per projection run).
ProjectionOutcome storeOrderToSale(
  Map<String, dynamic> order, {
  Set<String>? seenClientOrderIds,
  String? projectionRunId,
}) {
  final rawId = (order['clientOrderId'] ?? order['id'] ?? '') as String;
  if (rawId.isEmpty) {
    return ProjectionOutcome(
      quarantine: _quarantineRow(
        orderId: '',
        reasonCode: 'missing_client_order_id',
        offendingField: 'clientOrderId',
        raw: order,
      ),
    );
  }
  if (seenClientOrderIds != null) {
    if (seenClientOrderIds.contains(rawId)) {
      return ProjectionOutcome(
        duplicate: true,
        logLine: 'duplicate projection skipped: $rawId',
      );
    }
    seenClientOrderIds.add(rawId);
  }
  final amountDue = (order['amountDue'] as num?)?.toDouble();
  if (amountDue == null) {
    return ProjectionOutcome(
      quarantine: _quarantineRow(
        orderId: rawId,
        reasonCode: 'missing_amount_due',
        offendingField: 'amountDue',
        raw: order,
      ),
    );
  }
  final status = (order['status'] ?? 'new') as String;
  if (!knownOrderStatuses.contains(status)) {
    return ProjectionOutcome(
      quarantine: _quarantineRow(
        orderId: rawId,
        reasonCode: 'unknown_status',
        offendingField: 'status',
        raw: order,
      ),
    );
  }
  final paymentStatus = (order['paymentStatus'] ?? 'cod_pending') as String;
  final items = (order['items'] as List?) ?? [];
  if (items.isEmpty) {
    return ProjectionOutcome(
      quarantine: _quarantineRow(
        orderId: rawId,
        reasonCode: 'empty_items',
        offendingField: 'items',
        raw: order,
      ),
    );
  }
  // Missing-cost count (7b/8b finding b): the storefront stamps an
  // order-level `missingCostCount` and writes `unitCost: 0` on the
  // lines whose cost was missing. A `unitCost: 0` line is approximate
  // ONLY when that count is > 0 — a genuinely zero-cost product
  // (unitCost 0, count 0) is exact. Pre-stamp orders carry no count,
  // so their missing lines are the ones with no `unitCost` at all.
  final stampedMissing = (order['missingCostCount'] as num?)?.toInt() ?? 0;
  var nullCostLines = 0;
  final lines = <Map<String, dynamic>>[];
  var productsTotal = 0.0;
  for (final rawLine in items) {
    final line = rawLine is Map
        ? Map<String, dynamic>.from(rawLine)
        : <String, dynamic>{};
    final price = ((line['price'] ?? 0) as num).toDouble();
    final qty = ((line['qty'] ?? 0) as num).toInt();
    final unitCost = (line['unitCost'] as num?)?.toDouble();
    if (unitCost == null) nullCostLines++;
    productsTotal += price * qty;
    lines.add({
      'productId': line['productId'] ?? '',
      'name': line['name'] ?? '',
      'qty': qty,
      'price': price,
      'unitCost': unitCost ?? 0,
    });
  }
  final missingCostCount =
      stampedMissing > 0 ? stampedMissing : nullCostLines;
  final deliveryFee = ((order['deliveryFee'] ?? 0) as num).toDouble();
  final booked = isBookedStatus(status);
  final realised = isRealisedSale(status, paymentStatus);
  final nested = order['customer'] as Map?;
  final phone = (order['customerPhone'] ?? nested?['phone'] ?? '') as String;
  final name = (order['customerName'] ?? nested?['name'] ?? '') as String;
  return ProjectionOutcome(
    sale: {
      'orderId': rawId,
      'sourceOrderId': rawId,
      'projectionRunId': projectionRunId,
      'date': order['createdAt'],
      'phone': phone,
      'name': name,
      'lines': lines,
      'productsTotal': productsTotal,
      'deliveryFee': deliveryFee,
      'amountDue': amountDue,
      'status': status,
      'paymentStatus': paymentStatus,
      'isBooked': booked,
      'isRealised': realised,
      'excludedReason': booked || realised
          ? null
          : (excludedStatuses.contains(status) ? status : null),
      'isApproximate': missingCostCount > 0,
      'missingCostCount': missingCostCount,
      'source': 'store',
    },
  );
}

/// Builds the unified feed: local manual sales + projected website
/// orders in one list, source marked per row, with booked/realised
/// totals, per-KPI source splits (drill-down to source ids), the
/// quarantine ledger, and the reconciliation view (every live order
/// exactly once: projected / excluded with reason / failed).
Map<String, dynamic> buildUnifiedFeed({
  required List<Map<String, dynamic>> manualSales,
  required List<Map<String, dynamic>> orders,
  String? projectionRunId,
}) {
  final sales = <Map<String, dynamic>>[];
  final quarantine = <Map<String, dynamic>>[];
  final reconciliation = <Map<String, dynamic>>[];
  final seen = <String>{};
  final localIds = <String>[];
  final projectedIds = <String>[];

  for (final manual in manualSales) {
    final amountDue =
        ((manual['amountDue'] ?? manual['total'] ?? 0) as num).toDouble();
    final status = (manual['status'] ?? 'delivered') as String;
    final paymentStatus =
        (manual['paymentStatus'] ?? 'cod_paid') as String;
    sales.add({
      ...manual,
      'source': 'manual',
      'orderId': manual['id'] ?? manual['orderId'] ?? '',
      'amountDue': amountDue,
      'isBooked': isBookedStatus(status),
      'isRealised': isRealisedSale(status, paymentStatus),
      'isApproximate': false,
      'missingCostCount': 0,
    });
    localIds.add('${manual['id'] ?? manual['orderId'] ?? ''}');
  }

  for (final order in orders) {
    final outcome = storeOrderToSale(
      order,
      seenClientOrderIds: seen,
      projectionRunId: projectionRunId,
    );
    final rawId = (order['clientOrderId'] ?? order['id'] ?? '') as String;
    if (outcome.duplicate) continue;
    if (outcome.sale != null) {
      final sale = outcome.sale!;
      sales.add(sale);
      projectedIds.add(rawId);
      reconciliation.add({
        'orderId': rawId,
        'state': (sale['isBooked'] as bool) || (sale['isRealised'] as bool)
            ? 'projected'
            : 'excluded',
        'reason': sale['excludedReason'],
      });
    } else if (outcome.quarantine != null) {
      quarantine.add(outcome.quarantine!);
      reconciliation.add({
        'orderId': rawId,
        'state': 'failed',
        'reason': outcome.quarantine!['reasonCode'],
      });
    }
  }

  num bookedAmount = 0;
  var bookedCount = 0;
  num realisedAmount = 0;
  var realisedCount = 0;
  for (final sale in sales) {
    if (sale['isBooked'] == true) {
      bookedCount++;
      bookedAmount += (sale['amountDue'] as num);
    }
    if (sale['isRealised'] == true) {
      realisedCount++;
      realisedAmount += (sale['amountDue'] as num);
    }
  }
  num localAmount = 0;
  num projectedAmount = 0;
  for (final sale in sales) {
    if (sale['source'] == 'manual') {
      localAmount += (sale['amountDue'] as num);
    } else {
      projectedAmount += (sale['amountDue'] as num);
    }
  }
  return {
    'sales': sales,
    'bookedCount': bookedCount,
    'bookedAmount': bookedAmount,
    'realisedCount': realisedCount,
    'realisedAmount': realisedAmount,
    'quarantine': quarantine,
    'reconciliation': reconciliation,
    'sourceSplits': {
      'local': {'count': localIds.length, 'amount': localAmount, 'ids': localIds},
      'projected': {
        'count': projectedIds.length,
        'amount': projectedAmount,
        'ids': projectedIds,
      },
      'merged': {
        'count': sales.length,
        'amount': localAmount + projectedAmount,
      },
    },
  };
}

/// COD debt row for a delivered-but-unpaid order, or null when no
/// debt exists (not delivered, or already paid).
Map<String, dynamic>? codDebtFor(Map<String, dynamic> order) {
  final status = (order['status'] ?? '') as String;
  final paymentStatus = (order['paymentStatus'] ?? '') as String;
  if (status != 'delivered') return null;
  if (!codUnpaidStatuses.contains(paymentStatus)) return null;
  final amountDue = ((order['amountDue'] ?? 0) as num).toDouble();
  return {
    'orderId': order['clientOrderId'] ?? order['id'] ?? '',
    'amountDue': amountDue,
    'paidSoFar': 0,
    'state': 'created',
    'paymentStatus': paymentStatus,
  };
}

/// Applies a COD payment to a debt row. Full collection -> paid,
/// partial -> partially-paid. Pure: returns a new row.
Map<String, dynamic> applyCodPayment(
  Map<String, dynamic> debt,
  num paidAmount,
) {
  final amountDue = (debt['amountDue'] as num).toDouble();
  final paidSoFar = (debt['paidSoFar'] as num).toDouble() + paidAmount.toDouble();
  final next = Map<String, dynamic>.from(debt)..['paidSoFar'] = paidSoFar;
  next['state'] = paidSoFar >= amountDue ? 'paid' : 'partially-paid';
  return next;
}
