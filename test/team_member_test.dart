// 1.1.6 Task 8 — team member form logic tests (TDD red first).
// B1: the Android team form submits through createMemberAccount and
// then writes the CHOSEN role — never role 'admin' unconditionally.
// No password is ever written to any document.
import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/core/permissions.dart';
import 'package:storeadmin/core/team_member.dart';

void main() {
  group('buildAdminProfile (B1 pin)', () {
    test('writes the chosen role, never unconditional admin', () {
      for (final role in ['admin', 'sales-manager', 'customer-replies']) {
        final doc = buildAdminProfile(
          email: 'm@example.com',
          phone: '01557887719',
          role: role,
        );
        expect(doc['role'], role);
      }
      final doc = buildAdminProfile(
        email: 'm@example.com',
        phone: '01557887719',
        role: 'sales-manager',
      );
      expect(doc['role'], isNot('admin'));
    });

    test('no password is ever written to the document', () {
      // buildAdminProfile takes no password at all: a password
      // cannot leak into the document through this path.
      final doc = buildAdminProfile(
        email: 'm@example.com',
        phone: '01557887719',
        role: 'sales-manager',
      );
      expect(doc.keys, isNot(contains('password')));
    });

    test('carries name and permissions picks', () {
      final doc = buildAdminProfile(
        name: 'أحمد',
        email: 'm@example.com',
        phone: '01557887719',
        role: 'customer-replies',
        pages: {'orders': true, 'team': false},
        actions: {'orders.addNote': true},
      );
      expect(doc['name'], 'أحمد');
      final permissions = doc['permissions'] as Map;
      expect((permissions['pages'] as Map)['orders'], isTrue);
      expect((permissions['pages'] as Map)['team'], isFalse);
      expect((permissions['actions'] as Map)['orders.addNote'], isTrue);
    });

    test('legacy manager role is stored as sales-manager', () {
      final doc = buildAdminProfile(
        email: 'm@example.com',
        phone: '01557887719',
        role: 'manager',
      );
      expect(doc['role'], 'sales-manager');
    });
  });

  group('validateMemberForm', () {
    test('empty name, bad email, short password each name the problem', () {
      expect(
        validateMemberForm(name: '', email: 'a@b.com', phone: '0155', password: '123456'),
        'اكتب اسم العضو',
      );
      expect(
        validateMemberForm(name: 'أحمد', email: 'not-an-email', phone: '0155', password: '123456'),
        'اكتب إيميل صحيح',
      );
      expect(
        validateMemberForm(name: 'أحمد', email: 'a@b.com', phone: '0155', password: '123'),
        'كلمة السر لازم تكون 6 حروف على الأقل',
      );
      expect(
        validateMemberForm(name: 'أحمد', email: 'a@b.com', phone: '', password: '123456'),
        'اكتب رقم الموبايل',
      );
    });

    test('owner role is never offered from the form', () {
      expect(
        validateMemberForm(name: 'أحمد', email: 'a@b.com', phone: '0155', password: '123456', role: 'owner'),
        'دور المالك مش بيتضاف من هنا — المالك بيتسجل يدويًا',
      );
      expect(
        validateMemberForm(name: 'أحمد', email: 'a@b.com', phone: '0155', password: '123456', role: 'sales-manager'),
        isNull,
      );
    });
  });

  group('defaultPicksForRole', () {
    test('dialog pre-checks the role defaults', () {
      final picks = defaultPicksForRole('sales-manager');
      expect(picks.pages['orders'], isTrue);
      // Unchecked pages are absent from the picks map, not false.
      expect(picks.pages.containsKey('team'), isFalse);
      expect(picks.actions['orders.changeStatus'], isTrue);
      expect(picks.actions['cost.view'], isTrue);
      final replies = defaultPicksForRole('customer-replies');
      expect(replies.pages['orders'], isTrue);
      expect(replies.pages.containsKey('inventory'), isFalse);
      expect(replies.actions.containsKey('cost.view'), isFalse);
    });

    test('admin pre-checks everything', () {
      final picks = defaultPicksForRole('admin');
      expect(picks.pages.length, canonicalPageIds.length);
      expect(picks.actions.length, canonicalActionIds.length);
    });
  });

  group('permissionChangeLogEntry', () {
    test('carries actor, target, field, before and after', () {
      final entry = permissionChangeLogEntry(
        actor: 'owner-uid',
        targetUid: 'uid-1',
        targetEmail: 'm@example.com',
        field: 'pages.team',
        before: false,
        after: true,
      );
      expect(entry['actor'], 'owner-uid');
      expect(entry['targetUid'], 'uid-1');
      expect(entry['field'], 'pages.team');
      expect(entry['before'], isFalse);
      expect(entry['after'], isTrue);
      expect(entry['timestamp'], isNotNull);
    });
  });
}
