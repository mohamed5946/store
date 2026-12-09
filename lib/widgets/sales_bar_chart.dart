// Sales bar chart (v1.1.7) — custom Flutter bars from the existing
// orders stream, no new dependency. Bars grow bottom-to-top on first
// entry (one TweenAnimationBuilder for the whole chart); values use
// Western digits, never Eastern Arabic numerals.
import 'package:flutter/material.dart';

import '../core/dashboard_stats.dart';
import '../theme/store_design.dart';

class SalesBarChart extends StatelessWidget {
  const SalesBarChart({super.key, required this.days, this.height = 150});

  final List<DailyRevenue> days;
  final double height;

  @override
  Widget build(BuildContext context) {
    final tokens = StoreGlass.of(context);
    if (days.isEmpty) return const SizedBox.shrink();
    final maxRevenue =
        days.map((d) => d.revenue).fold<double>(1, (m, v) => v > m ? v : m);
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0, end: 1),
      duration: const Duration(milliseconds: 500),
      curve: Curves.easeOut,
      builder: (context, progress, _) {
        return SizedBox(
          height: height,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (final d in days)
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 2),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        // Value label: every bar when the chart is
                        // short, only the peak when it is long.
                        SizedBox(
                          height: 14,
                          child: (d.revenue > 0 &&
                                  (days.length <= 7 ||
                                      d.revenue == maxRevenue))
                              ? Text(
                                  d.revenue.toStringAsFixed(0),
                                  style: TextStyle(
                                    fontSize: 9,
                                    fontWeight: FontWeight.w700,
                                    color: tokens.textSecondary,
                                  ),
                                )
                              : null,
                        ),
                        const SizedBox(height: 2),
                        Container(
                          height: (height - 34) *
                              (d.revenue / maxRevenue) *
                              progress,
                          constraints: const BoxConstraints(minHeight: 3),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(4),
                            gradient: LinearGradient(
                              begin: Alignment.bottomCenter,
                              end: Alignment.topCenter,
                              colors: [
                                tokens.accent,
                                StorePalette.orange,
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${d.day.day}/${d.day.month}',
                          style: TextStyle(
                            fontSize: 9,
                            color: tokens.textMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}
