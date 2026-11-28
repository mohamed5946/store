// 1.1.6 Task 7b/8b — tabs read the unified feed from the cache only.
// The dashboard/orders/products tabs (and the other productsStream /
// inventoryMap consumers) read these getters, never a live listener.
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/core/sync_cache.dart';
import 'package:storeadmin/services/backend.dart';

void _seed({
  List<Map<String, dynamic>> orders = const [],
  List<Map<String, dynamic>> products = const [],
  List<Map<String, dynamic>> inventory = const [],
}) {
  Backend.instance.syncSnapshot.value = emptyCacheSnapshot().copyWith(
    collections: {
      'orders': orders,
      'products': products,
      'inventory': inventory,
      'productCosts': [],
      'admins': [],
      'settings': [],
    },
  );
}

void main() {
  group('docEpochMillis', () {
    test('parses String, Timestamp, DateTime and millis', () {
      expect(docEpochMillis('2026-11-28T10:00:00'), isPositive);
      expect(
        docEpochMillis(Timestamp.fromDate(DateTime.utc(2026, 11, 28, 10))),
        DateTime.utc(2026, 11, 28, 10).millisecondsSinceEpoch,
      );
      expect(
        docEpochMillis(DateTime.utc(2026, 11, 28, 10)),
        DateTime.utc(2026, 11, 28, 10).millisecondsSinceEpoch,
      );
      expect(docEpochMillis(1700000000000), 1700000000000);
      expect(docEpochMillis(null), 0);
      expect(docEpochMillis('not-a-date'), 0);
    });
  });

  group('cached orders (no live listener)', () {
    test('newest first across String and Timestamp dates; undated last', () {
      _seed(orders: [
        {'id': 'old', 'status': 'new', 'createdAt': '2026-11-26T10:00:00'},
        {
          'id': 'new',
          'status': 'new',
          'createdAt': Timestamp.fromDate(DateTime.utc(2026, 11, 28, 10)),
        },
        {'id': 'nodate', 'status': 'new'},
        {'id': 'mid', 'status': 'new', 'createdAt': '2026-11-27T10:00:00'},
      ]);
      final ids = Backend.instance.cachedOrdersNewestFirst
          .map((o) => o['id'])
          .toList();
      expect(ids, ['new', 'mid', 'old', 'nodate']);
    });

    test('cachedOrderById finds by id and returns null when missing', () {
      _seed(orders: [
        {'id': 'o1', 'status': 'new'},
      ]);
      expect(Backend.instance.cachedOrderById('o1')?['status'], 'new');
      expect(Backend.instance.cachedOrderById('nope'), isNull);
    });

    test('today count counts non-cancelled orders from today only', () {
      final now = DateTime(2026, 11, 28, 15);
      _seed(orders: [
        {'id': 't1', 'status': 'new', 'createdAt': '2026-11-28T10:00:00'},
        {'id': 't2', 'status': 'delivered', 'createdAt': '2026-11-28T11:00:00'},
        {'id': 'cx', 'status': 'cancelled', 'createdAt': '2026-11-28T12:00:00'},
        {'id': 'y', 'status': 'new', 'createdAt': '2026-11-27T10:00:00'},
      ]);
      expect(Backend.instance.cachedOrdersTodayCount(now: now), 2);
    });
  });

  group('cached products + inventory (no live listener)', () {
    test('cachedProducts returns the cached product docs', () {
      _seed(products: [
        {'id': 'p1', 'name': 'لمبة', 'price': 475},
        {'id': 'p2', 'name': 'فيشة', 'price': 50},
      ]);
      final names = Backend.instance.cachedProducts
          .map((p) => p['name'])
          .toList();
      expect(names, ['لمبة', 'فيشة']);
    });

    test('cachedInventoryMap derives available/inStock/minStock', () {
      _seed(inventory: [
        {'id': 'p1', 'stock': 10, 'reserved': 8, 'minStock': 3},
        {'id': 'p2', 'stock': 2, 'reserved': 0},
      ]);
      final inv = Backend.instance.cachedInventoryMap;
      expect(inv['p1']!['available'], 2);
      expect(inv['p1']!['inStock'], isTrue);
      expect(inv['p1']!['minStock'], 3);
      expect(inv['p2']!['available'], 2);
      expect(inv['p2']!['minStock'], 5); // default when unset
      expect(inv['p2']!['inStock'], isTrue);
    });

    test('empty cache serves empty lists, never a crash', () {
      _seed();
      expect(Backend.instance.cachedOrdersNewestFirst, isEmpty);
      expect(Backend.instance.cachedProducts, isEmpty);
      expect(Backend.instance.cachedInventoryMap, isEmpty);
      expect(Backend.instance.cachedOrdersTodayCount(), 0);
    });
  });
}
