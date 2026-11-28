// 1.1.6 Task 8 — team + permissions tests (TDD red first).
// Role names are fixed: owner, admin, sales-manager, customer-replies.
// Legacy 'manager' maps to 'sales-manager'. Picks override role
// defaults; no picks -> FULL ACCESS for the two named existing
// accounts (owner + mhamed, D8); every other account is default-deny.
// Role defaults are the Team form's pre-checked starting values only,
// not a runtime fallback.
import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/core/permissions.dart';

Map<String, dynamic> profile({
  String role = 'sales-manager',
  String email = 'member@example.com',
  Map<String, bool>? pages,
  Map<String, bool>? actions,
}) {
  return {
    'role': role,
    'email': email,
    if (pages != null) 'permissions': {'pages': pages, 'actions': actions ?? {}},
  };
}

void main() {
  group('normalizeRole', () {
    test('legacy manager becomes sales-manager', () {
      expect(normalizeRole('manager'), 'sales-manager');
    });
    test('known roles pass through', () {
      expect(normalizeRole('owner'), 'owner');
      expect(normalizeRole('admin'), 'admin');
      expect(normalizeRole('sales-manager'), 'sales-manager');
      expect(normalizeRole('customer-replies'), 'customer-replies');
    });
    test('unknown role falls back to least privilege', () {
      expect(normalizeRole('superuser'), 'customer-replies');
      expect(normalizeRole(null), 'customer-replies');
    });
  });

  group('role defaults', () {
    test('owner and admin see every page and action', () {
      for (final role in ['owner', 'admin']) {
        expect(roleDefaultPages(role).length, canonicalPageIds.length);
        expect(canViewPage(profile(role: role), 'team'), isTrue);
        expect(canDoAction(profile(role: role), 'cost.edit'), isTrue);
      }
    });

    test('sales-manager default pages exclude team, settings, activity log', () {
      final pages = roleDefaultPages('sales-manager');
      expect(pages, containsAll(['dashboard', 'orders', 'inventory', 'sales', 'customers']));
      expect(pages, isNot(contains('team')));
      expect(pages, isNot(contains('settings')));
      expect(pages, isNot(contains('activitylog')));
    });

    test('sales-manager can change order status and edit products, sees cost', () {
      // Named account (mhamed) gets FULL access until picks are set
      // (D8); a non-named account with no picks is default-deny.
      final p = profile(role: 'sales-manager', email: 'ma46701564@gmail.com');
      expect(canDoAction(p, 'orders.changeStatus'), isTrue);
      expect(canDoAction(p, 'products.edit'), isTrue);
      expect(canViewCost(p), isTrue);
      expect(canDoAction(profile(role: 'sales-manager'), 'orders.changeStatus'), isFalse);
    });

    test('customer-replies sees orders/customers/incomplete/feedback only, no cost', () {
      // Picks written by the team form (pre-checked to the role
      // default) carry the role default for a new member.
      final p = profile(
        role: 'customer-replies',
        pages: {for (final pg in roleDefaultPages('customer-replies')) pg: true},
        actions: {for (final a in roleDefaultActions('customer-replies')) a: true},
      );
      final pages = resolvePages(p);
      expect(pages, containsAll(['orders', 'customers', 'incomplete', 'feedback']));
      expect(pages, isNot(contains('inventory')));
      expect(pages, isNot(contains('team')));
      expect(canViewCost(p), isFalse);
      expect(canDoAction(p, 'orders.changeStatus'), isFalse);
      expect(canDoAction(p, 'orders.addNote'), isTrue);
    });

    test('owner-only quota view', () {
      expect(canViewQuota(profile(role: 'owner')), isTrue);
      expect(canViewQuota(profile(role: 'admin')), isFalse);
      expect(canViewQuota(profile(role: 'sales-manager')), isFalse);
    });
  });

  group('picks override role defaults', () {
    test('an explicit pick beats the default', () {
      final p = profile(
        role: 'sales-manager',
        pages: {'team': true, 'orders': false},
        actions: {'orders.changeStatus': false},
      );
      expect(canViewPage(p, 'team'), isTrue);
      expect(canViewPage(p, 'orders'), isFalse);
      expect(canDoAction(p, 'orders.changeStatus'), isFalse);
    });

    test('no picks + named existing account -> full access (D8)', () {
      final owner = profile(role: 'owner', email: 'ma4670156@gmail.com');
      expect(resolvePages(owner).length, canonicalPageIds.length);
      expect(canViewPage(owner, 'team'), isTrue);
      final mhamed = profile(role: 'sales-manager', email: 'ma46701564@gmail.com');
      expect(resolvePages(mhamed).length, canonicalPageIds.length);
      expect(resolveActions(mhamed).length, canonicalActionIds.length);
      expect(canViewPage(mhamed, 'team'), isTrue);
      expect(canViewPage(mhamed, 'settings'), isTrue);
      expect(canViewPage(mhamed, 'activitylog'), isTrue);
      expect(canDoAction(mhamed, 'cost.edit'), isTrue);
    });

    test('no picks + any other account -> default-deny', () {
      final p = profile(role: 'sales-manager', email: 'new@example.com');
      expect(canViewPage(p, 'orders'), isFalse);
      expect(canViewPage(p, 'dashboard'), isFalse);
      expect(canDoAction(p, 'orders.view'), isFalse);
    });
  });

  group('D8 named no-picks -> full access', () {
    test('mhamed (sales-manager, no picks) keeps full access', () {
      final mhamed = profile(role: 'sales-manager', email: 'ma46701564@gmail.com');
      expect(resolvePages(mhamed).length, canonicalPageIds.length);
      expect(resolveActions(mhamed).length, canonicalActionIds.length);
      expect(canViewPage(mhamed, 'team'), isTrue);
      expect(canViewPage(mhamed, 'settings'), isTrue);
      expect(canViewPage(mhamed, 'activitylog'), isTrue);
      expect(canDoAction(mhamed, 'cost.edit'), isTrue);
      expect(visibleAndroidTabs(mhamed).length, 9);
    });

    test('owner (no picks) keeps full access', () {
      final owner = profile(role: 'owner', email: 'ma4670156@gmail.com');
      expect(resolvePages(owner).length, canonicalPageIds.length);
      expect(resolveActions(owner).length, canonicalActionIds.length);
    });

    test('owner email identifies the owner account regardless of stored role', () {
      // Named accounts are identified by email (same as mhamed);
      // the owner email never resolves to a role default.
      final p = profile(role: 'sales-manager', email: 'ma4670156@gmail.com');
      expect(resolvePages(p).length, canonicalPageIds.length);
      expect(canViewPage(p, 'team'), isTrue);
    });

    test('non-named sales-manager with no picks -> deny (unchanged)', () {
      final p = profile(role: 'sales-manager', email: 'new@example.com');
      expect(resolvePages(p), isEmpty);
      expect(resolveActions(p), isEmpty);
      expect(canViewPage(p, 'orders'), isFalse);
      expect(canDoAction(p, 'orders.view'), isFalse);
    });

    test('picks set on a named account -> picks win (unchanged)', () {
      final mhamed = profile(
        role: 'sales-manager',
        email: 'ma46701564@gmail.com',
        pages: {'orders': true, 'team': false},
        actions: {'orders.view': true, 'cost.edit': false},
      );
      expect(resolvePages(mhamed), {'orders'});
      expect(canViewPage(mhamed, 'team'), isFalse);
      expect(canDoAction(mhamed, 'cost.edit'), isFalse);
    });
  });

  group('Android tab mapping', () {
    test('canonical mapping covers all 9 tabs', () {
      expect(androidTabForPage('dashboard'), 0);
      expect(androidTabForPage('inventory'), 1);
      expect(androidTabForPage('website-categories'), 2);
      expect(androidTabForPage('orders'), 3);
      expect(androidTabForPage('templates'), 4);
      expect(androidTabForPage('feedback'), 5);
      expect(androidTabForPage('team'), 6);
      expect(androidTabForPage('incomplete'), 7);
      expect(androidTabForPage('settings'), 8);
      expect(androidTabForPage('sales'), isNull);
      expect(androidTabForPage('activitylog'), isNull);
    });

    test('visible tabs follow page visibility', () {
      final p = profile(role: 'customer-replies', email: 'new@example.com');
      // customer-replies default (named-account full access is
      // email-based, so use a non-named email for the default-deny
      // case; use picks to pin the role default here).
      final withPicks = profile(
        role: 'customer-replies',
        pages: {for (final pg in roleDefaultPages('customer-replies')) pg: true},
      );
      final visible = visibleAndroidTabs(withPicks);
      expect(visible, [3, 5, 7]); // orders, feedback, incomplete (tab order)
      expect(visibleAndroidTabs(p), isEmpty); // default-deny, no picks
    });

    test('first permitted tab is the revocation landing page', () {
      final withPicks = profile(
        role: 'customer-replies',
        pages: {for (final pg in roleDefaultPages('customer-replies')) pg: true},
      );
      expect(firstPermittedAndroidTab(withPicks), 3);
      expect(firstPermittedAndroidTab(profile(role: 'owner')), 0);
    });
  });

  group('forbidden action', () {
    test('message is the exact Arabic string', () {
      expect(forbiddenMessage, 'دي مش من صلاحياتك');
    });
  });

  group('team write gates (7b/8b finding a: admins writes are owner-only)', () {
    test('only the owner may edit team members or remove them', () {
      expect(canEditTeamMembers(profile(role: 'owner')), isTrue);
      expect(canEditTeamMembers(profile(role: 'admin')), isFalse);
      expect(canEditTeamMembers(profile(role: 'sales-manager')), isFalse);
      expect(canEditTeamMembers(profile(role: 'customer-replies')), isFalse);
      expect(canEditTeamMembers(null), isFalse);
    });
  });

  group('revocation landing (7b/8b shell wiring)', () {
    test('a member with only orders sees no denied tab', () {
      final p = profile(role: 'customer-replies', pages: {'orders': true});
      expect(visibleAndroidTabs(p), [3]);
      expect(firstPermittedAndroidTab(p), 3);
    });

    test('a member with nothing permitted lands on the dashboard fallback', () {
      final p = profile(role: 'customer-replies', pages: {});
      expect(visibleAndroidTabs(p), isEmpty);
      expect(firstPermittedAndroidTab(p), 0);
    });
  });
}
