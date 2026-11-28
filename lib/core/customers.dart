// Customer derivation for the JSON export — pure logic, no Firestore.
// Customers are not a separate collection in v1: a customer is someone
// who placed an order, grouped by phone number.
//
// 1.1.6: grouping uses the shared storeCustKey normalisation (same as
// PC); totals use amountDue (products + delivery fee) when present;
// the latest NON-cancelled order wins for name, governorate and
// address; cancelled/expired orders do not count toward ordersCount
// or totalSpent.
import 'projection.dart';

String _orderDate(Map<String, dynamic> order) {
  final createdAt = order['createdAt'];
  if (createdAt is String) return createdAt;
  if (createdAt is DateTime) return createdAt.toIso8601String();
  // Firestore Timestamp (or anything with toDate()).
  try {
    final asDate = (createdAt as dynamic)?.toDate() as DateTime?;
    if (asDate != null) return asDate.toIso8601String();
  } catch (_) {}
  return '';
}

bool _isCancelled(Map<String, dynamic> order) {
  final status = (order['status'] ?? 'new') as String;
  return status == 'cancelled' || status == 'expired';
}

List<Map<String, dynamic>> deriveCustomers(List<Map<String, dynamic>> orders) {
  final byKey = <String, Map<String, dynamic>>{};
  for (final order in orders) {
    // Old orders carry a nested `customer` block; new orders carry
    // flat customerName/Phone/Address fields. The nested block is
    // the fallback so old (incl. cancelled) orders still show
    // their customer info.
    final nested = order['customer'] as Map?;
    final phone = (order['customerPhone'] ?? nested?['phone'] ?? '') as String;
    final name = (order['customerName'] ?? nested?['name'] ?? '') as String;
    // Order-derived customers are keyed by phone: an order with no
    // phone derives no customer (the name fallback in storeCustKey
    // exists for local customers, not for orders).
    if (phone.isEmpty) continue;
    final key = storeCustKey(phone: phone, name: name);
    if (key.isEmpty) continue;
    final cancelled = _isCancelled(order);
    // Revenue is amountDue when present, else the legacy total.
    final amount = ((order['amountDue'] ?? order['total'] ?? 0) as num).toDouble();
    final createdAt = _orderDate(order);
    final address =
        (order['customerAddress'] ?? nested?['address'] ?? '') as String;
    final existing = byKey[key];
    if (existing == null) {
      byKey[key] = {
        'name': name,
        'phone': phone,
        'address': address,
        'ordersCount': cancelled ? 0 : 1,
        'totalSpent': cancelled ? 0.0 : amount,
        'lastOrderAt': createdAt,
      };
    } else {
      if (!cancelled) {
        existing['ordersCount'] = (existing['ordersCount'] as int) + 1;
        existing['totalSpent'] = (existing['totalSpent'] as double) + amount;
      }
      if (!cancelled && createdAt.compareTo(existing['lastOrderAt'] as String) > 0) {
        existing['lastOrderAt'] = createdAt;
        if (name.isNotEmpty) existing['name'] = name;
        existing['address'] = address.isNotEmpty ? address : existing['address'];
      }
    }
  }
  return byKey.values.toList();
}
