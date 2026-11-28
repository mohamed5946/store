// 1.1.6 fix round (M9) — the product create/edit flow must stamp
// the cost to `productCosts` in the same batched write that updates
// `inventory.costPrice`. A cost edit that only touches inventory
// leaves the cost column (which reads productCosts) stale and logs
// a cost-mismatch on every sync.
import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/core/permissions.dart';
import 'package:storeadmin/services/backend.dart';

void main() {
  group('productCostStampWrites (M9)', () {
    test('cost edit on an existing product stamps both docs identically', () {
      final writes = Backend.productCostStampWrites(
        productId: 'p1',
        costPrice: 310,
        inventoryExists: true,
      );
      expect(writes['productCosts/p1'], {'costPrice': 310});
      expect(writes['inventory/p1'], {'costPrice': 310});
      // Identical value on both docs: no mismatch to log on sync.
      expect(
        writes['productCosts/p1']!['costPrice'],
        writes['inventory/p1']!['costPrice'],
      );
    });

    test('new product without an inventory doc gets the create shape', () {
      final writes = Backend.productCostStampWrites(
        productId: 'p-new',
        costPrice: 120,
        inventoryExists: false,
      );
      expect(writes['productCosts/p-new'], {'costPrice': 120});
      expect(writes['inventory/p-new'], {
        'stock': 0,
        'reserved': 0,
        'costPrice': 120,
        'productId': 'p-new',
        'minStock': 5,
      });
    });

    test('a genuine zero cost is stamped as 0, never skipped', () {
      final writes = Backend.productCostStampWrites(
        productId: 'p1',
        costPrice: 0,
        inventoryExists: true,
      );
      expect(writes['productCosts/p1'], {'costPrice': 0});
      expect(writes['inventory/p1'], {'costPrice': 0});
    });
  });

  group('canEditCost (M9 gate)', () {
    test('owner and admin may set a cost', () {
      expect(canEditCost({'role': 'owner'}), isTrue);
      expect(canEditCost({'role': 'admin'}), isTrue);
    });

    test('sales-manager may not — productCosts writes are owner/admin-only in the rules', () {
      expect(canEditCost({'role': 'sales-manager'}), isFalse);
      // Even with an explicit cost.edit pick: the rules would deny
      // the whole batch, so the field stays hidden instead.
      expect(
        canEditCost({
          'role': 'sales-manager',
          'permissions': {
            'actions': {'cost.edit': true},
          },
        }),
        isFalse,
      );
    });

    test('customer-replies and unknown profiles may not', () {
      expect(canEditCost({'role': 'customer-replies'}), isFalse);
      expect(canEditCost(null), isFalse);
    });
  });
}
