import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/core/customers.dart';

void main() {
  test('customers derived from orders, grouped by phone', () {
    final customers = deriveCustomers([
      {'customerName': 'محمد', 'customerPhone': '0151', 'customerAddress': 'القاهرة', 'total': 100, 'createdAt': '2026-10-01'},
      {'customerName': 'محمد', 'customerPhone': '0151', 'customerAddress': 'الجيزة', 'total': 50, 'createdAt': '2026-10-02'},
      {'customerName': 'أحمد', 'customerPhone': '0152', 'customerAddress': 'أكتوبر', 'total': 200, 'createdAt': '2026-10-01'},
    ]);
    expect(customers.length, 2);
    final first = customers.firstWhere((c) => c['phone'] == '0151');
    expect(first['ordersCount'], 2);
    expect(first['totalSpent'], 150);
    expect(first['address'], 'الجيزة'); // latest address wins
    expect(first['lastOrderAt'], '2026-10-02');
  });

  test('orders without a phone are skipped', () {
    expect(deriveCustomers([{'customerName': 'x', 'total': 10}]), isEmpty);
  });

  test('old orders with a nested customer block still derive', () {
    final customers = deriveCustomers([
      {
        'customer': {
          'name': 'محمد',
          'phone': '0151',
          'address': 'القاهرة',
        },
        'total': 100,
        'createdAt': '2026-10-01',
      },
    ]);
    expect(customers.length, 1);
    expect(customers.first['phone'], '0151');
    expect(customers.first['name'], 'محمد');
    expect(customers.first['address'], 'القاهرة');
    expect(customers.first['ordersCount'], 1);
  });

  // 1.1.6: same storeCustKey normalisation as PC (digits-only phone).
  test('phone spellings with spaces group under one customer', () {
    final customers = deriveCustomers([
      {'customerName': 'محمد', 'customerPhone': '0155 788 7719', 'total': 100, 'createdAt': '2026-10-01'},
      {'customerName': 'محمد', 'customerPhone': '01557887719', 'total': 50, 'createdAt': '2026-10-02'},
    ]);
    expect(customers.length, 1);
    expect(customers.first['ordersCount'], 2);
    expect(customers.first['totalSpent'], 150);
  });

  test('totalSpent prefers amountDue (products + fee) over total', () {
    final customers = deriveCustomers([
      {'customerName': 'محمد', 'customerPhone': '0151', 'total': 950, 'amountDue': 1000, 'createdAt': '2026-10-01'},
    ]);
    expect(customers.first['totalSpent'], 1000);
  });

  test('cancelled orders do not count and do not win name/address', () {
    final customers = deriveCustomers([
      {'customerName': 'محمد', 'customerPhone': '0151', 'customerAddress': 'القاهرة', 'total': 100, 'amountDue': 100, 'status': 'delivered', 'createdAt': '2026-10-01'},
      {'customerName': 'غيره', 'customerPhone': '0151', 'customerAddress': 'الجيزة', 'total': 500, 'amountDue': 500, 'status': 'cancelled', 'createdAt': '2026-10-02'},
    ]);
    expect(customers.length, 1);
    expect(customers.first['ordersCount'], 1);
    expect(customers.first['totalSpent'], 100);
    expect(customers.first['name'], 'محمد');
    expect(customers.first['address'], 'القاهرة');
  });
}
