// 1.1.6 Task 7 — projection tests (TDD red first).
// Canonical fixtures: every order status + cod_paid, mirroring the
// PC projection test set. Revenue is amountDue (products + fee).
import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/core/projection.dart';

Map<String, dynamic> orderFixture({
  String clientOrderId = 'ord-1',
  String status = 'new',
  String paymentStatus = 'cod_pending',
  double amountDue = 1000,
  double deliveryFee = 50,
  List<Map<String, dynamic>>? items,
  String phone = '01557887719',
  String name = 'محمد',
  int? missingCostCount,
}) {
  return {
    'clientOrderId': clientOrderId,
    'id': clientOrderId,
    'customerName': name,
    'customerPhone': phone,
    'customerAddress': 'القاهرة',
    'items': items ??
        [
          {'productId': 'p1', 'name': 'لمبة', 'price': 475, 'qty': 2, 'unitCost': 300},
        ],
    'subtotal': 950,
    'total': 950,
    'deliveryFee': deliveryFee,
    'amountDue': amountDue,
    'status': status,
    'paymentStatus': paymentStatus,
    'createdAt': '2026-11-28T10:00:00',
    'updatedAt': '2026-11-28T10:00:00',
    if (missingCostCount != null) 'missingCostCount': missingCostCount,
  };
}

void main() {
  group('storeCustKey (same normalisation as PC)', () {
    test('digits-only phone wins', () {
      expect(storeCustKey(phone: '0155 788 7719'), 'ph:01557887719');
      expect(storeCustKey(phone: '+20 155 788 7719'), 'ph:201557887719');
    });
    test('falls back to lowercased name when no phone', () {
      expect(storeCustKey(phone: '', name: 'Mohamed'), 'nm:mohamed');
    });
    test('empty when neither phone nor name', () {
      expect(storeCustKey(), '');
    });
  });

  group('storeOrderToSale status mapping', () {
    for (final status in [
      'new',
      'accepted',
      'preparing',
      'ready',
      'in_transit',
      'delivered',
    ]) {
      test('$status is booked on amountDue, not realised', () {
        final outcome = storeOrderToSale(orderFixture(status: status));
        expect(outcome.sale, isNotNull);
        expect(outcome.sale!['isBooked'], isTrue);
        expect(outcome.sale!['isRealised'], isFalse);
        expect(outcome.sale!['amountDue'], 1000);
      });
    }

    test('delivered + cod_paid is realised', () {
      final outcome = storeOrderToSale(
        orderFixture(status: 'delivered', paymentStatus: 'cod_paid'),
      );
      expect(outcome.sale!['isBooked'], isTrue);
      expect(outcome.sale!['isRealised'], isTrue);
    });

    test('delivered + cod_pending is booked, not realised', () {
      final outcome = storeOrderToSale(
        orderFixture(status: 'delivered', paymentStatus: 'cod_pending'),
      );
      expect(outcome.sale!['isBooked'], isTrue);
      expect(outcome.sale!['isRealised'], isFalse);
    });

    for (final status in ['cancelled', 'expired']) {
      test('$status is excluded from both measures', () {
        final outcome = storeOrderToSale(orderFixture(status: status));
        expect(outcome.sale, isNotNull);
        expect(outcome.sale!['isBooked'], isFalse);
        expect(outcome.sale!['isRealised'], isFalse);
        expect(outcome.sale!['excludedReason'], status);
      });
    }

    test('cod_refused delivered is not realised', () {
      final outcome = storeOrderToSale(
        orderFixture(status: 'delivered', paymentStatus: 'cod_refused'),
      );
      expect(outcome.sale!['isRealised'], isFalse);
      expect(outcome.sale!['isBooked'], isTrue);
    });
  });

  group('storeOrderToSale shape', () {
    test('sale shape carries orderId, lines, totals, source ids', () {
      final outcome = storeOrderToSale(
        orderFixture(),
        projectionRunId: 'run-1',
      );
      final sale = outcome.sale!;
      expect(sale['orderId'], 'ord-1');
      expect(sale['sourceOrderId'], 'ord-1');
      expect(sale['projectionRunId'], 'run-1');
      expect(sale['phone'], '01557887719');
      expect(sale['name'], 'محمد');
      expect(sale['deliveryFee'], 50);
      expect(sale['amountDue'], 1000);
      expect(sale['productsTotal'], 950);
      expect(sale['productsTotal'] + sale['deliveryFee'], sale['amountDue']);
      final lines = sale['lines'] as List;
      expect(lines.length, 1);
      expect(lines.first['unitCost'], 300);
      expect(lines.first['qty'], 2);
      expect(sale['isApproximate'], isFalse);
      expect(sale['missingCostCount'], 0);
    });

    test('line without unitCost is flagged approximate', () {
      final outcome = storeOrderToSale(orderFixture(items: [
        {'productId': 'p1', 'name': 'لمبة', 'price': 950, 'qty': 1},
      ]));
      final sale = outcome.sale!;
      expect(sale['isApproximate'], isTrue);
      expect(sale['missingCostCount'], 1);
      expect((sale['lines'] as List).first['unitCost'], 0);
    });

    test('stamped missing line (unitCost 0 + missingCostCount 1) is approximate', () {
      final outcome = storeOrderToSale(
        orderFixture(
          missingCostCount: 1,
          items: [
            {'productId': 'p1', 'name': 'لمبة', 'price': 950, 'qty': 1, 'unitCost': 0},
          ],
        ),
      );
      final sale = outcome.sale!;
      expect(sale['isApproximate'], isTrue);
      expect(sale['missingCostCount'], 1);
    });

    test('genuine zero-cost line (unitCost 0, missingCostCount 0) is exact', () {
      final outcome = storeOrderToSale(
        orderFixture(
          missingCostCount: 0,
          items: [
            {'productId': 'p1', 'name': 'هدية', 'price': 0, 'qty': 1, 'unitCost': 0},
          ],
        ),
      );
      final sale = outcome.sale!;
      expect(sale['isApproximate'], isFalse);
      expect(sale['missingCostCount'], 0);
    });

    test('unitCost 0 with no missingCostCount key is exact, not approximate', () {
      final outcome = storeOrderToSale(orderFixture(items: [
        {'productId': 'p1', 'name': 'هدية', 'price': 0, 'qty': 1, 'unitCost': 0},
      ]));
      final sale = outcome.sale!;
      expect(sale['isApproximate'], isFalse);
      expect(sale['missingCostCount'], 0);
    });

    test('re-projection of the same clientOrderId is a no-op and logged', () {
      final seen = <String>{};
      final first = storeOrderToSale(orderFixture(), seenClientOrderIds: seen);
      expect(first.sale, isNotNull);
      expect(first.duplicate, isFalse);
      final second = storeOrderToSale(orderFixture(), seenClientOrderIds: seen);
      expect(second.sale, isNull);
      expect(second.duplicate, isTrue);
      expect(second.logLine, contains('ord-1'));
    });

    test('missing clientOrderId goes to quarantine, never a sale', () {
      final bad = orderFixture()..remove('clientOrderId')..remove('id');
      final outcome = storeOrderToSale(bad);
      expect(outcome.sale, isNull);
      expect(outcome.quarantine, isNotNull);
      expect(outcome.quarantine!['reasonCode'], 'missing_client_order_id');
      expect(outcome.quarantine!['offendingField'], 'clientOrderId');
    });

    test('missing amountDue goes to quarantine', () {
      final bad = orderFixture()..remove('amountDue');
      final outcome = storeOrderToSale(bad);
      expect(outcome.sale, isNull);
      expect(outcome.quarantine!['reasonCode'], 'missing_amount_due');
    });

    test('unknown status goes to quarantine', () {
      final outcome = storeOrderToSale(orderFixture(status: 'shipped'));
      expect(outcome.sale, isNull);
      expect(outcome.quarantine!['reasonCode'], 'unknown_status');
    });
  });

  group('buildUnifiedFeed', () {
    test('manual + projected sales in one list, source marked per row', () {
      final feed = buildUnifiedFeed(
        manualSales: [
          {'id': 'INV-0001', 'amountDue': 200, 'status': 'delivered', 'paymentStatus': 'cod_paid'},
        ],
        orders: [
          orderFixture(clientOrderId: 'ord-1'),
          orderFixture(clientOrderId: 'ord-2', status: 'cancelled'),
        ],
      );
      final sales = feed['sales'] as List;
      expect(sales.length, 3);
      expect(sales.map((s) => s['source']).toSet(), {'manual', 'store'});
      // Booked: manual 200 + ord-1 1000; cancelled ord-2 excluded.
      expect(feed['bookedCount'], 2);
      expect(feed['bookedAmount'], 1200);
      // Realised: only the manual delivered+cod_paid sale.
      expect(feed['realisedCount'], 1);
      expect(feed['realisedAmount'], 200);
      // Reconciliation: every live order exactly once.
      final reconciled = feed['reconciliation'] as List;
      expect(reconciled.length, 2);
      expect(
        reconciled.where((r) => r['state'] == 'projected').length,
        1,
      );
      expect(
        reconciled.where((r) => r['state'] == 'excluded').length,
        1,
      );
    });

    test('source splits drill down to source ids', () {
      final feed = buildUnifiedFeed(
        manualSales: [
          {'id': 'INV-0001', 'amountDue': 200, 'status': 'delivered', 'paymentStatus': 'cod_paid'},
        ],
        orders: [orderFixture(clientOrderId: 'ord-9', status: 'delivered', paymentStatus: 'cod_paid')],
      );
      final splits = feed['sourceSplits'] as Map;
      expect((splits['local'] as Map)['count'], 1);
      expect((splits['projected'] as Map)['count'], 1);
      expect((splits['merged'] as Map)['count'], 2);
      expect((splits['projected'] as Map)['ids'], ['ord-9']);
    });
  });

  group('COD debt lifecycle', () {
    test('delivered unpaid creates a debt row', () {
      final debt = codDebtFor(orderFixture(
        status: 'delivered',
        paymentStatus: 'cod_refused',
      ));
      expect(debt, isNotNull);
      expect(debt!['state'], 'created');
      expect(debt['amountDue'], 1000);
    });

    test('delivered + cod_paid creates no debt', () {
      expect(
        codDebtFor(orderFixture(status: 'delivered', paymentStatus: 'cod_paid')),
        isNull,
      );
    });

    test('non-delivered orders create no debt', () {
      expect(codDebtFor(orderFixture(status: 'in_transit')), isNull);
    });

    test('full payment moves debt to paid, partial to partially-paid', () {
      final debt = codDebtFor(orderFixture(
        status: 'delivered',
        paymentStatus: 'cod_pending',
      ))!;
      expect(applyCodPayment(debt, 1000)['state'], 'paid');
      expect(applyCodPayment(debt, 400)['state'], 'partially-paid');
    });
  });
}
