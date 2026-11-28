// 1.1.6 — team roles and two-level permissions (Android parity
// with PC js/team.js). Pure logic, no Firestore: the caller loads
// the admins/{uid} document and passes it in.
//
// Roles (fixed names): owner, admin, sales-manager, customer-replies.
// Legacy 'manager' maps to 'sales-manager'; backup manager account
// 'mhamed' gets 'sales-manager'.
//
// Two levels: (1) page visibility — permissions.pages.<pageId>;
// (2) action permissions inside a page — permissions.actions.
// A forbidden action shows "دي مش من صلاحياتك" and changes nothing.
//
// Precedence: a member's picks override role defaults; no picks ->
// the two named existing accounts (owner + mhamed) get FULL access
// until the owner sets their picks (D8); every other account with
// no picks is default-deny. Role defaults are the Team form's
// pre-checked starting values only, not a runtime fallback.

/// Exact message for a forbidden action.
const String forbiddenMessage = 'دي مش من صلاحياتك';

/// Canonical page ids (PC sidebar data-p values). PC-only pages have
/// no Android tab; see [androidTabForPage].
const List<String> canonicalPageIds = [
  'dashboard',
  'inventory',
  'sales',
  'purchases',
  'customers',
  'suppliers',
  'returns',
  'profits',
  'expenses',
  'settings',
  'orders',
  'activitylog',
  'team',
  'templates',
  'feedback',
  'incomplete',
  'website-products',
  'website-categories',
  'website-homepage',
  'website-preview',
];

/// Canonical page id -> Android tab index (admin_shell.dart tab
/// order). PC-only pages map to null (no Android tab).
const Map<String, int> _androidTabIndex = {
  'dashboard': 0,
  'inventory': 1,
  'website-categories': 2,
  'orders': 3,
  'templates': 4,
  'feedback': 5,
  'team': 6,
  'incomplete': 7,
  'settings': 8,
};

int? androidTabForPage(String pageId) => _androidTabIndex[pageId];

/// All action ids the permission system knows.
const List<String> canonicalActionIds = [
  'orders.view',
  'orders.changeStatus',
  'orders.addNote',
  'orders_create_manual',
  'products.view',
  'products.edit',
  'inventory.editPrice',
  'cost.view',
  'cost.edit',
];

/// The two named existing accounts that keep full access until the
/// owner sets their picks (D8, Alternative K). Identified by email:
/// the owner account, or the backup manager username/email.
const String ownerEmail = 'ma4670156@gmail.com';
const String backupManagerUsername = 'mhamed';
const String backupManagerEmail = 'ma46701564@gmail.com';

/// Maps a stored role to a current role name. Unknown roles fall
/// back to the least-privilege role, never to admin.
String normalizeRole(String? role) {
  switch (role) {
    case 'owner':
    case 'admin':
    case 'sales-manager':
    case 'customer-replies':
      return role!;
    case 'manager':
      return 'sales-manager';
    default:
      return 'customer-replies';
  }
}

const Map<String, Set<String>> _roleDefaultPages = {
  'sales-manager': {
    'dashboard',
    'orders',
    'inventory',
    'sales',
    'customers',
    'suppliers',
    'returns',
    'expenses',
    'incomplete',
    'feedback',
  },
  'customer-replies': {'orders', 'customers', 'incomplete', 'feedback'},
};

const Map<String, Set<String>> _roleDefaultActions = {
  'sales-manager': {
    'orders.view',
    'orders.changeStatus',
    'orders.addNote',
    'orders_create_manual',
    'products.view',
    'products.edit',
    'inventory.editPrice',
    'cost.view',
  },
  'customer-replies': {'orders.view', 'orders.addNote'},
};

/// Role-default pages. owner/admin see every page.
Set<String> roleDefaultPages(String role) {
  final r = normalizeRole(role);
  if (r == 'owner' || r == 'admin') return canonicalPageIds.toSet();
  return Set<String>.from(_roleDefaultPages[r] ?? const <String>{});
}

/// Role-default actions. owner/admin have every action.
Set<String> roleDefaultActions(String role) {
  final r = normalizeRole(role);
  if (r == 'owner' || r == 'admin') return canonicalActionIds.toSet();
  return Set<String>.from(_roleDefaultActions[r] ?? const <String>{});
}

/// True when this profile is one of the two named existing accounts
/// (owner, or the backup manager 'mhamed'). Named accounts are
/// identified by email, regardless of the stored role.
bool isDefaultAllowAccount(Map<String, dynamic>? profile) {
  if (profile == null) return false;
  if (normalizeRole(profile['role'] as String?) == 'owner') return true;
  final email = ((profile['email'] ?? '') as String).toLowerCase().trim();
  final name = ((profile['name'] ?? '') as String).toLowerCase().trim();
  final username = ((profile['username'] ?? '') as String).toLowerCase().trim();
  return email == ownerEmail ||
      email == backupManagerEmail ||
      email.split('@').first == backupManagerUsername ||
      name == backupManagerUsername ||
      username == backupManagerUsername;
}

Map<String, bool>? _picksMap(
  Map<String, dynamic>? profile,
  String key,
) {
  final permissions = profile?['permissions'];
  if (permissions is! Map) return null;
  final raw = permissions[key];
  if (raw is! Map) return null;
  return {
    for (final e in raw.entries) e.key.toString(): e.value == true,
  };
}

/// Resolves the effective page set: picks override role defaults;
/// with no picks, the two named existing accounts get FULL access
/// (D8) — every other account is default-deny.
Set<String> resolvePages(Map<String, dynamic>? profile) {
  if (profile == null) return {};
  final role = normalizeRole(profile['role'] as String?);
  if (role == 'owner' || role == 'admin') return canonicalPageIds.toSet();
  final picks = _picksMap(profile, 'pages');
  if (picks != null) {
    return picks.entries.where((e) => e.value).map((e) => e.key).toSet();
  }
  if (isDefaultAllowAccount(profile)) return canonicalPageIds.toSet();
  return {};
}

/// Resolves the effective action set, same precedence as pages.
Set<String> resolveActions(Map<String, dynamic>? profile) {
  if (profile == null) return {};
  final role = normalizeRole(profile['role'] as String?);
  if (role == 'owner' || role == 'admin') return canonicalActionIds.toSet();
  final picks = _picksMap(profile, 'actions');
  if (picks != null) {
    return picks.entries.where((e) => e.value).map((e) => e.key).toSet();
  }
  if (isDefaultAllowAccount(profile)) return canonicalActionIds.toSet();
  return {};
}

bool canViewPage(Map<String, dynamic>? profile, String pageId) =>
    resolvePages(profile).contains(pageId);

bool canDoAction(Map<String, dynamic>? profile, String actionId) =>
    resolveActions(profile).contains(actionId);

/// Team writes (`admins` docs) are owner-only (7b/8b finding a):
/// the rules deny admin writes to `admins` docs, so the client gate
/// matches — an admin's role edit would otherwise hit a rules denial
/// and queue to an outbox that can never succeed.
bool canEditTeamMembers(Map<String, dynamic>? profile) =>
    normalizeRole(profile?['role'] as String?) == 'owner';

/// Cost column: owner, admin, sales-manager; hidden for
/// customer-replies.
bool canViewCost(Map<String, dynamic>? profile) =>
    canDoAction(profile, 'cost.view');

/// Cost editing (M9, 1.1.6): `productCosts` writes are owner/admin
/// ONLY in the rules, so only owner/admin may set a cost. A
/// sales-manager with a `cost.edit` pick still cannot write
/// `productCosts` (the rules deny the whole batch), so the cost
/// field is hidden for them instead of failing the save. If the
/// rules ever widen to `cost.edit`, this gate widens with them.
bool canEditCost(Map<String, dynamic>? profile) {
  final role = normalizeRole(profile?['role'] as String?);
  return role == 'owner' || role == 'admin';
}

/// Owner quota view (Settings -> My Account): owner only.
bool canViewQuota(Map<String, dynamic>? profile) =>
    normalizeRole(profile?['role'] as String?) == 'owner';

/// Android tab indices the member may see, in tab order.
List<int> visibleAndroidTabs(Map<String, dynamic>? profile) {
  final pages = resolvePages(profile);
  final tabs = <int>[];
  for (final entry in _androidTabIndex.entries) {
    if (pages.contains(entry.key)) tabs.add(entry.value);
  }
  tabs.sort();
  return tabs;
}

/// First permitted Android tab (revocation landing page). Falls
/// back to the dashboard tab when nothing is permitted, so the
/// caller always has a tab to land on (its content is denied).
int firstPermittedAndroidTab(Map<String, dynamic>? profile) {
  final visible = visibleAndroidTabs(profile);
  return visible.isEmpty ? 0 : visible.first;
}
