// 1.1.6 Task 8 — add-member dialog widget tests (TDD red first).
// The dialog is pumped on its own: submit goes through the
// injected onSubmit, so no Firebase is touched.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/screens/admin_shell.dart';

Future<void> pumpDialog(
  WidgetTester tester, {
  required Future<void> Function(BuildContext, AddMemberForm) onSubmit,
  required VoidCallback onDone,
}) async {
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: AddMemberDialog(onSubmit: onSubmit, onDone: onDone),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> fillValidForm(WidgetTester tester) async {
  await tester.enterText(find.byType(TextField).at(0), 'أحمد');
  await tester.enterText(find.byType(TextField).at(1), 'ahmed@example.com');
  await tester.enterText(find.byType(TextField).at(2), '01557887719');
  await tester.enterText(find.byType(TextField).at(3), 'secret123');
}

void main() {
  testWidgets('dialog has role select, page/action checkboxes, no switches',
      (tester) async {
    await pumpDialog(tester, onSubmit: (_, __) async {}, onDone: () {});
    expect(find.byType(DropdownButtonFormField<String>), findsOneWidget);
    expect(find.text('الصفحات المسموحة'), findsOneWidget);
    expect(find.text('الصلاحيات جوه الصفحات'), findsOneWidget);
    expect(find.byType(CheckboxListTile), findsWidgets);
    expect(find.byType(Switch), findsNothing);
    expect(find.byType(SwitchListTile), findsNothing);
  });

  testWidgets('empty form shows the first problem and never submits',
      (tester) async {
    var submitted = false;
    await pumpDialog(
      tester,
      onSubmit: (_, __) async => submitted = true,
      onDone: () {},
    );
    await tester.tap(find.text('إضافة'));
    await tester.pumpAndSettle();
    expect(find.text('اكتب اسم العضو'), findsOneWidget);
    expect(submitted, isFalse);
  });

  testWidgets('submit carries the chosen role and picks', (tester) async {
    AddMemberForm? received;
    await pumpDialog(
      tester,
      onSubmit: (_, form) async => received = form,
      onDone: () {},
    );
    await fillValidForm(tester);
    await tester.tap(find.text('إضافة'));
    await tester.pumpAndSettle();
    expect(received, isNotNull);
    expect(received!.role, 'sales-manager');
    expect(received!.email, 'ahmed@example.com');
    expect(received!.pages['orders'], isTrue);
    // Unchecked picks are absent from the map, not false.
    expect(received!.pages['team'] ?? false, isFalse);
    expect(received!.actions['orders.changeStatus'], isTrue);
  });

  testWidgets('changing the role re-checks that role defaults',
      (tester) async {
    AddMemberForm? received;
    await pumpDialog(
      tester,
      onSubmit: (_, form) async => received = form,
      onDone: () {},
    );
    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('الرد على العملاء').last);
    await tester.pumpAndSettle();
    await fillValidForm(tester);
    await tester.tap(find.text('إضافة'));
    await tester.pumpAndSettle();
    expect(received, isNotNull);
    expect(received!.role, 'customer-replies');
    expect(received!.pages['orders'], isTrue);
    expect(received!.pages['team'] ?? false, isFalse);
    expect(received!.actions['orders.changeStatus'] ?? false, isFalse);
    expect(received!.actions['orders.addNote'], isTrue);
  });

  testWidgets('a submit failure stays in the dialog as an error',
      (tester) async {
    await pumpDialog(
      tester,
      onSubmit: (_, __) async => throw Exception('تعذر حفظ الدور'),
      onDone: () {},
    );
    await fillValidForm(tester);
    await tester.tap(find.text('إضافة'));
    await tester.pumpAndSettle();
    expect(find.textContaining('تعذر حفظ الدور'), findsOneWidget);
    expect(find.text('إضافة عضو فريق'), findsOneWidget);
  });
}
