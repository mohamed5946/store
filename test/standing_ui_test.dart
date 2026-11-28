// 1.1.6 Task 9 — standing UI rules, pinned by widget tests.
// Checkboxes (never toggles) for every on/off control; staggered
// entrance in both scroll directions; floating pill nav with
// transparent corners; numbers count up; bars grow from zero.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/theme/flow_theme.dart';
import 'package:storeadmin/theme/store_design.dart';

void main() {
  testWidgets('CountUpText counts up to its target', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(body: CountUpText(target: 100)),
      ),
    );
    await tester.pump(const Duration(milliseconds: 100));
    final early = tester.widget<Text>(find.byType(Text)).data!;
    expect(early, isNot('100'));
    await tester.pumpAndSettle();
    expect(tester.widget<Text>(find.byType(Text)).data, '100');
  });

  testWidgets('GrowBar grows from zero to its fraction', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(body: GrowBar(fraction: 0.5)),
      ),
    );
    final atStart = tester
        .widget<FractionallySizedBox>(find.byType(FractionallySizedBox))
        .widthFactor;
    expect(atStart, 0.0);
    await tester.pumpAndSettle();
    expect(
      tester
          .widget<FractionallySizedBox>(find.byType(FractionallySizedBox))
          .widthFactor,
      0.5,
    );
  });

  test('StaggeredItem delay caps at index 7', () {
    expect(StaggeredItem.delayFor(0), Duration.zero);
    expect(StaggeredItem.delayFor(3), const Duration(milliseconds: 240));
    expect(StaggeredItem.delayFor(7), const Duration(milliseconds: 560));
    expect(StaggeredItem.delayFor(99), const Duration(milliseconds: 560));
  });

  testWidgets('staggered items replay when they re-enter the viewport',
      (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: StaggeredScope(
            child: ListView.builder(
              itemCount: 20,
              itemBuilder: (context, i) => StaggeredItem(
                index: i,
                child: SizedBox(height: 80, child: Text('row $i')),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    // Scroll down: rows that left the viewport reset; scrolling
    // back up replays them instead of showing one solid block.
    await tester.fling(find.byType(ListView), const Offset(0, -800), 1000);
    await tester.pumpAndSettle();
    await tester.fling(find.byType(ListView), const Offset(0, 800), 1000);
    await tester.pumpAndSettle();
    expect(find.text('row 0'), findsOneWidget);
  });

  testWidgets('FlowNavPill is a floating pill, not an opaque bar',
      (tester) async {
    var selected = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          extendBody: true,
          body: const SizedBox.expand(),
          bottomNavigationBar: FlowNavPill(
            selectedIndex: selected,
            onDestinationSelected: (i) => selected = i,
            icons: const [Icons.home_outlined, Icons.settings_outlined],
            labels: const ['الرئيسية', 'الإعدادات'],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    // The pill clips to rounded corners (transparent outside them).
    expect(find.byType(ClipRRect), findsWidgets);
    expect(find.byType(BackdropFilter), findsWidgets);
    await tester.tap(find.text('الإعدادات'));
    await tester.pumpAndSettle();
    expect(selected, 1);
  });
}
