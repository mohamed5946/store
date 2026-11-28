// 1.1.6 — team member form logic (pure, no Firestore). The Team
// tab dialog and Backend both build from these helpers, so the
// written admins/{uid} document can never drift from the tested
// shape.
//
// B1 (author decision): Android keeps its in-app member creation
// (createMemberAccount, disposable secondary app). The form MUST
// write the CHOSEN role — never role 'admin' unconditionally — and
// no password is ever written to any document.
import 'permissions.dart';

/// Roles the team form may assign. Owner is never offered: the
/// owner account is seeded manually (D5).
const List<String> assignableRoles = ['admin', 'sales-manager', 'customer-replies'];

/// Arabic label per assignable role.
const Map<String, String> roleLabels = {
  'admin': 'أدمن',
  'sales-manager': 'مدير مبيعات',
  'customer-replies': 'الرد على العملاء',
};

/// Arabic label per Android page (the 9 tabs), for the form's page
/// checkboxes.
const Map<String, String> androidPageLabels = {
  'dashboard': 'الرئيسية',
  'inventory': 'المنتجات',
  'website-categories': 'الأقسام',
  'orders': 'الطلبات',
  'templates': 'القوالب',
  'feedback': 'الشكاوى',
  'team': 'الفريق',
  'incomplete': 'طلبات ناقصة',
  'settings': 'الإعدادات',
};

/// Arabic label per action, for the form's action checkboxes.
const Map<String, String> actionLabels = {
  'orders.view': 'عرض الطلبات',
  'orders.changeStatus': 'تغيير حالة الطلب',
  'orders.addNote': 'إضافة ملاحظة على الطلب',
  'orders_create_manual': 'إنشاء طلب يدوي',
  'products.view': 'عرض المنتجات',
  'products.edit': 'تعديل المنتجات',
  'inventory.editPrice': 'تعديل الأسعار',
  'cost.view': 'عرض التكلفة',
  'cost.edit': 'تعديل التكلفة',
};

/// The admins/{uid} document for a member. There is deliberately
/// NO password parameter: a password is never written to any
/// document (Auth holds it, and only Auth).
Map<String, dynamic> buildAdminProfile({
  String? name,
  required String email,
  required String phone,
  required String role,
  Map<String, bool>? pages,
  Map<String, bool>? actions,
}) {
  return {
    if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
    'email': email.trim(),
    'phone': phone.trim(),
    'role': normalizeRole(role),
    'permissions': {
      'pages': pages ?? {},
      'actions': actions ?? {},
    },
  };
}

/// Validates the add-member form. Returns an Arabic error naming
/// the problem, or null when the form is valid.
String? validateMemberForm({
  required String name,
  required String email,
  required String phone,
  required String password,
  String role = 'sales-manager',
}) {
  if (name.trim().isEmpty) return 'اكتب اسم العضو';
  final emailTrimmed = email.trim();
  if (!emailTrimmed.contains('@') || !emailTrimmed.contains('.')) {
    return 'اكتب إيميل صحيح';
  }
  if (phone.trim().isEmpty) return 'اكتب رقم الموبايل';
  if (password.length < 6) return 'كلمة السر لازم تكون 6 حروف على الأقل';
  if (normalizeRole(role) == 'owner') {
    return 'دور المالك مش بيتضاف من هنا — المالك بيتسجل يدويًا';
  }
  return null;
}

/// Picks (page + action checkboxes) pre-checked to a role's
/// defaults. The dialog starts here; the owner edits from there.
({Map<String, bool> pages, Map<String, bool> actions}) defaultPicksForRole(
  String role,
) {
  final r = normalizeRole(role);
  return (
    pages: {for (final p in roleDefaultPages(r)) p: true},
    actions: {for (final a in roleDefaultActions(r)) a: true},
  );
}

/// One permission-change log record (actor, target, field,
/// before -> after, timestamp) — written to the diagnostics log
/// with category 'permission' on every role/picks change.
Map<String, dynamic> permissionChangeLogEntry({
  required String actor,
  required String targetUid,
  required String targetEmail,
  required String field,
  required Object? before,
  required Object? after,
}) {
  return {
    'actor': actor,
    'targetUid': targetUid,
    'targetEmail': targetEmail,
    'field': field,
    'before': before,
    'after': after,
    'timestamp': DateTime.now().toIso8601String(),
  };
}
