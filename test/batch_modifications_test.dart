// Modifications batch (2026-11-26) tests:
// - A1 (v1.1.7): the bottom nav pill holds exactly the 5 v1.1.7 tabs
//   (الإحصائيات، الطلبات، المنتجات، الإشعارات، الإعدادات) — all five
//   fit on a 360px phone with no scrolling, spread across the full
//   width when they fit, draggable with a spring settle, and badges
//   render on top of the tab icon (99+ cap).
// - A2: the template grid edit validation (pure logic).
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/services/templates_service.dart';
import 'package:storeadmin/theme/flow_theme.dart';

const _icons = [
  Icons.analytics_outlined,
  Icons.receipt_long_outlined,
  Icons.inventory_2_outlined,
  Icons.notifications_outlined,
  Icons.settings_outlined,
];

const _labels = [
  'الإحصائيات',
  'الطلبات',
  'المنتجات',
  'الإشعارات',
  'الإعدادات',
];

Widget _pill(int selected, ValueChanged<int> onTap,
    {List<int>? badges}) {
  return MaterialApp(
    home: Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        body: const SizedBox.shrink(),
        bottomNavigationBar: FlowNavPill(
          selectedIndex: selected,
          onDestinationSelected: onTap,
          icons: _icons,
          labels: _labels,
          badges: badges,
        ),
      ),
    ),
  );
}

void main() {
  group('FlowNavPill five tabs (A1)', () {
    testWidgets('all 5 tabs fit and are tappable on a 360px phone screen',
        (tester) async {
      tester.view.physicalSize = const Size(360, 640);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      var selected = 0;
      await tester.pumpWidget(_pill(selected, (i) => selected = i));
      await tester.pumpAndSettle();

      // No scrolling in the v1.1.7 pill: every tab is hit-testable
      // where it stands on a narrow phone.
      for (final label in _labels) {
        expect(find.text(label).hitTestable(), findsOneWidget);
      }
      expect(find.byType(Scrollable), findsNothing);

      await tester.tap(find.text('الإعدادات'));
      await tester.pumpAndSettle();
      expect(selected, 4);

      await tester.tap(find.text('الإحصائيات'));
      await tester.pumpAndSettle();
      expect(selected, 0);
    });

    testWidgets('tabs spread across the full width when they fit',
        (tester) async {
      tester.view.physicalSize = const Size(1200, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(_pill(0, _noop));
      await tester.pumpAndSettle();

      expect(find.text('الإعدادات').hitTestable(), findsOneWidget);
      expect(find.text('الإحصائيات').hitTestable(), findsOneWidget);
      final lastCenter = tester.getCenter(find.text('الإعدادات'));
      final firstCenter = tester.getCenter(find.text('الإحصائيات'));
      expect((lastCenter.dx - firstCenter.dx).abs(), greaterThan(600));
    });

    testWidgets('drag follows the finger and springs back to center',
        (tester) async {
      tester.view.physicalSize = const Size(360, 640);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(_pill(0, _noop));
      await tester.pumpAndSettle();

      final start = tester.getCenter(find.text('الإحصائيات'));
      // 60px drag: the gesture recognizer eats ~20px of slop before
      // tracking starts, so the pill should end up near its 36px clamp.
      await tester.drag(find.byType(FlowNavPill), const Offset(60, 0));
      await tester.pump();
      final dragged = tester.getCenter(find.text('الإحصائيات'));
      // Follows the finger (clamped at 36px) …
      expect(dragged.dx - start.dx, greaterThan(15));
      expect(dragged.dx - start.dx, lessThanOrEqualTo(36.5));
      // … then settles gracefully back to center.
      await tester.pumpAndSettle();
      final settled = tester.getCenter(find.text('الإحصائيات'));
      expect((settled.dx - start.dx).abs(), lessThan(1));
    });

    testWidgets('badges render counts and cap at 99+', (tester) async {
      await tester.pumpWidget(
          _pill(0, _noop, badges: const [0, 3, 0, 12, 0]));
      await tester.pumpAndSettle();
      expect(find.text('3'), findsOneWidget);
      expect(find.text('12'), findsOneWidget);
      expect(find.text('0'), findsNothing);

      await tester.pumpWidget(
          _pill(0, _noop, badges: const [0, 0, 0, 150, 0]));
      await tester.pumpAndSettle();
      expect(find.text('99+'), findsOneWidget);
    });
  });

  group('validateTemplateGrid (A2)', () {
    test('nulls (auto-fill / show all) are valid', () {
      expect(validateTemplateGrid(), isNull);
      expect(validateTemplateGrid(columns: null, rows: null), isNull);
    });

    test('in-range values are valid', () {
      expect(validateTemplateGrid(columns: 1, rows: 1), isNull);
      expect(validateTemplateGrid(columns: 3, rows: 2), isNull);
      expect(validateTemplateGrid(columns: 12, rows: 20), isNull);
    });

    test('out-of-range values are rejected', () {
      expect(validateTemplateGrid(columns: 0), isNotNull);
      expect(validateTemplateGrid(columns: 13), isNotNull);
      expect(validateTemplateGrid(rows: 0), isNotNull);
      expect(validateTemplateGrid(rows: 21), isNotNull);
    });
  });
}

void _noop(int _) {}

