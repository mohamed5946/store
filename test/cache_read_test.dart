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

  group('one-shot order reads come from the cache, never Firestore (7c)', () {
    setUp(() {
      // No Firebase app exists in tests: any Firestore call throws,
      // so a passing test proves the method reads the cache only.
      Backend.instance.initialized = true;
    });

    test('customersList derives customers from cached orders', () async {
      _seed(orders: [
        {
          'id': 'o1',
          'status': 'delivered',
          'customerPhone': '01000000001',
          'customerName': 'A',
          'amountDue': 100,
          'createdAt': '2026-11-28T10:00:00',
        },
        {
          'id': 'o2',
          'status': 'new',
          'customerPhone': '01000000001',
          'customerName': 'A',
          'amountDue': 50,
          'createdAt': '2026-11-28T11:00:00',
        },
        {
          'id': 'o3',
          'status': 'delivered',
          'customerPhone': '01000000002',
          'customerName': 'B',
          'amountDue': 200,
          'createdAt': '2026-11-28T09:00:00',
        },
      ]);
      final customers = await Backend.instance.customersList();
      expect(customers.length, 2);
      final a = customers.firstWhere((c) => c['phone'] == '01000000001');
      expect(a['ordersCount'], 2);
      expect(a['totalSpent'], 150.0);
      final b = customers.firstWhere((c) => c['phone'] == '01000000002');
      expect(b['ordersCount'], 1);
      expect(b['totalSpent'], 200.0);
    });

    test('fetchOrdersByPhones returns the newest cached order per phone',
        () async {
      _seed(orders: [
        {
          'id': 'o1',
          'customerPhone': '01000000001',
          'createdAt': Timestamp.fromDate(DateTime.utc(2026, 11, 27, 10)),
        },
        {
          'id': 'o2',
          'customerPhone': '01000000001',
          'createdAt': Timestamp.fromDate(DateTime.utc(2026, 11, 28, 10)),
        },
        {
          'id': 'o3',
          'customerPhone': '01000000002',
          'createdAt': Timestamp.fromDate(DateTime.utc(2026, 11, 28, 9)),
        },
      ]);
      final byPhone = await Backend.instance.fetchOrdersByPhones(
          ['01000000001', '01000000002', '01000000009']);
      expect(byPhone.keys.toSet(), {'01000000001', '01000000002'});
      expect(byPhone['01000000001']!['id'], 'o2');
      expect(byPhone['01000000002']!['id'], 'o3');
      // The moot-badge cast (createdAt as Timestamp?) still works
      // on the cached maps.
      expect(byPhone['01000000001']!['createdAt'], isA<Timestamp>());
    });

    test('isPhoneOrdered answers from cached orders', () async {
      _seed(orders: [
        {
          'id': 'o1',
          'customerPhone': '01000000001',
          'createdAt': Timestamp.fromDate(DateTime.utc(2026, 11, 28, 10)),
        },
      ]);
      expect(
          await Backend.instance
              .isPhoneOrdered('01000000001', DateTime.utc(2026, 11, 28, 9)),
          isTrue);
      expect(
          await Backend.instance
              .isPhoneOrdered('01000000001', DateTime.utc(2026, 11, 28, 11)),
          isFalse);
      expect(
          await Backend.instance
              .isPhoneOrdered('01000000002', DateTime.utc(2026, 11, 28, 9)),
          isFalse);
      expect(await Backend.instance.isPhoneOrdered('01000000001', null),
          isFalse);
    });

    test('fetchOrder returns the cached order map, null when missing',
        () async {
      _seed(orders: [
        {'id': 'o1', 'clientOrderId': 'ord-1', 'status': 'new'},
      ]);
      final byId = await Backend.instance.fetchOrder('o1');
      expect(byId?['status'], 'new');
      final byClient = await Backend.instance.fetchOrder('ord-1');
      expect(byClient?['id'], 'o1');
      expect(await Backend.instance.fetchOrder('nope'), isNull);
    });
  });
}
