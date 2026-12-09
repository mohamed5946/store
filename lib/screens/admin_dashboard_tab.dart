part of 'admin_shell.dart';

// ---------------- Dashboard / analytics ----------------

/// Date-range filter for the stats tab (v1.1.7). The chips filter
/// the KPI cards client-side; the chart shows the last 7 days for
/// اليوم / 7 أيام and the last 30 for 30 يوم / الكل.
enum _StatsRange { today, week, month, all }

extension _StatsRangeInfo on _StatsRange {
  String get label => switch (this) {
        _StatsRange.today => 'اليوم',
        _StatsRange.week => '7 أيام',
        _StatsRange.month => '30 يوم',
        _StatsRange.all => 'الكل',
      };

  DateTime? since(DateTime now) {
    final startOfToday = DateTime(now.year, now.month, now.day);
    return switch (this) {
      _StatsRange.today => startOfToday,
      _StatsRange.week => startOfToday.subtract(const Duration(days: 6)),
      _StatsRange.month => startOfToday.subtract(const Duration(days: 29)),
      _StatsRange.all => null,
    };
  }

  int get chartDays => switch (this) {
        _StatsRange.today => 7,
        _StatsRange.week => 7,
        _StatsRange.month => 30,
        _StatsRange.all => 30,
      };
}

class _DashboardTab extends StatefulWidget {
  const _DashboardTab();

  @override
  State<_DashboardTab> createState() => _DashboardTabState();
}

class _DashboardTabState extends State<_DashboardTab> {
  _StatsRange _range = _StatsRange.week;

  @override
  Widget build(BuildContext context) {
    return StaggeredScope(
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, StoreTokens.navPillClearance),
        children: [
          StaggeredItem(index: 0, child: _RangeChips(
            range: _range,
            onChanged: (r) => setState(() => _range = r),
          )),
          const SizedBox(height: 12),
          StaggeredItem(index: 1, child: _DashboardKpis(range: _range)),
          const SizedBox(height: 16),
          const StaggeredItem(
            index: 2,
            child: FlowSectionHeader(title: 'منتجات قربت تخلص'),
          ),
          const StaggeredItem(index: 3, child: _LowStockSection()),
          const SizedBox(height: 16),
          const StaggeredItem(
            index: 4,
            child: FlowSectionHeader(title: 'وصل كل زائر لحد فين'),
          ),
          const StaggeredItem(index: 5, child: _FunnelSection()),
          const SizedBox(height: 16),
          const StaggeredItem(
            index: 6,
            child: FlowSectionHeader(title: 'طلبات ناقصة وزيارات'),
          ),
          const StaggeredItem(index: 7, child: _DraftsFunnelCard()),
          const SizedBox(height: 16),
          const StaggeredItem(
            index: 8,
            child: FlowSectionHeader(title: 'الطلبات الأخيرة'),
          ),
          const StaggeredItem(index: 9, child: _RecentOrders()),
          const SizedBox(height: 16),
          const StaggeredItem(
            index: 10,
            child: Text(
              'اللي بدأ طلب ومكملوش (ومعانا بياناته من خطوة مكتملة)',
              style: TextStyle(fontWeight: FontWeight.bold),
            ),
          ),
          const SizedBox(height: 8),
          const StaggeredItem(index: 11, child: _AbandonedList()),
        ],
      ),
    );
  }
}

/// Date-range chips: اليوم / 7 أيام / 30 يوم / الكل. Selected chip
/// gets the gold gradient; the rest stay translucent glass.
class _RangeChips extends StatelessWidget {
  const _RangeChips({required this.range, required this.onChanged});
  final _StatsRange range;
  final ValueChanged<_StatsRange> onChanged;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        for (final r in _StatsRange.values)
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 3),
              child: _FilterChip(
                label: r.label,
                selected: r == range,
                onTap: () => onChanged(r),
              ),
            ),
          ),
      ],
    );
  }
}

/// KPI grid + status breakdown + sales chart + top products,
/// computed from EXISTING Firestore data only (sessions, orders,
/// products, categories, attempts) via the pure
/// [computeDashboardStats] helper. Each stream owns its loading
/// state; the grid appears once its inputs arrive.
class _DashboardKpis extends StatelessWidget {
  const _DashboardKpis({required this.range});
  final _StatsRange range;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: Backend.instance.sessionsStream(),
      builder: (context, sessionsSnap) {
        if (sessionsSnap.connectionState == ConnectionState.waiting) {
          return _loading();
        }
        if (sessionsSnap.hasError) return _streamError(sessionsSnap.error!);
        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: Backend.instance.ordersStream(),
          builder: (context, ordersSnap) {
            if (ordersSnap.connectionState == ConnectionState.waiting) {
              return _loading();
            }
            if (ordersSnap.hasError) return _streamError(ordersSnap.error!);
            return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: Backend.instance.productsStream(),
              builder: (context, productsSnap) {
                if (productsSnap.connectionState == ConnectionState.waiting) {
                  return _loading();
                }
                return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                  stream: Backend.instance.categoriesStream(),
                  builder: (context, categoriesSnap) {
                    if (categoriesSnap.connectionState ==
                        ConnectionState.waiting) {
                      return _loading();
                    }
                    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                      stream: Backend.instance.attemptsStream(),
                      builder: (context, attemptsSnap) {
                        if (attemptsSnap.connectionState ==
                            ConnectionState.waiting) {
                          return _loading();
                        }
                        final now = DateTime.now();
                        final sessions =
                            (sessionsSnap.data?.docs ?? []).map((d) {
                          final data = d.data();
                          final startedAt = data['startedAt'];
                          return <String, dynamic>{
                            'durationMs': data['durationMs'] ?? 0,
                            'startedAt': startedAt is Timestamp
                                ? startedAt.toDate()
                                : null,
                            'steps': data['steps'] ?? [],
                          };
                        }).toList();
                        final orders = (ordersSnap.data?.docs ?? [])
                            .map((d) {
                          final data = d.data();
                          final createdAt = data['createdAt'];
                          return <String, dynamic>{
                            ...data,
                            'createdAt': createdAt is Timestamp
                                ? createdAt.toDate()
                                : null,
                          };
                        }).toList();
                        final stats = computeDashboardStats(
                          sessions: sessions,
                          orders: orders,
                          productsCount: productsSnap.data?.docs.length ?? 0,
                          categoriesCount:
                              categoriesSnap.data?.docs.length ?? 0,
                          attempts: (attemptsSnap.data?.docs ?? [])
                              .map((d) => d.data())
                              .toList(),
                          now: now,
                          since: range.since(now),
                        );
                        final chartDays = stats.dailyRevenue.length >
                                range.chartDays
                            ? stats.dailyRevenue.sublist(
                                stats.dailyRevenue.length - range.chartDays)
                            : stats.dailyRevenue;
                        return Column(
                          children: [
                            Row(
                              children: [
                                Expanded(
                                    child: _StatCard('الإيرادات',
                                        stats.revenue,
                                        suffix: ' ج.م')),
                                const SizedBox(width: 12),
                                Expanded(
                                    child: _StatCard('الطلبات',
                                        stats.ordersCount)),
                              ],
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                    child: _StatCard(
                                        'متوسط قيمة الطلب',
                                        stats.averageOrderValue,
                                        suffix: ' ج.م')),
                                const SizedBox(width: 12),
                                Expanded(
                                    child: _StatCard(
                                        'نسبة التحويل',
                                        stats.conversionRate * 100,
                                        suffix: '٪')),
                              ],
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                    child: _StatCard('الزيارات',
                                        stats.visitsTotal)),
                                const SizedBox(width: 12),
                                Expanded(
                                    child: _StatCard(
                                        'زيارات اليوم', stats.visitsToday)),
                              ],
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                    child: _StatCard('متوسط الوقت',
                                        stats.avgVisitSeconds,
                                        suffix: ' ث')),
                                const SizedBox(width: 12),
                                Expanded(
                                    child: _StatCard('طلبات متروكة',
                                        stats.abandonedCount)),
                              ],
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                    child: _StatCard('المنتجات',
                                        stats.productsCount)),
                                const SizedBox(width: 12),
                                Expanded(
                                    child: _StatCard('الأقسام',
                                        stats.categoriesCount)),
                              ],
                            ),
                            // Profit shows only when cost coverage
                            // verifies (≥ 50% of orders cost-covered)
                            // — a wrong profit is worse than none.
                            if (stats.profit != null) ...[
                              const SizedBox(height: 12),
                              Row(
                                children: [
                                  Expanded(
                                      child: _StatCard('الربح',
                                          stats.profit!,
                                          suffix: ' ج.م')),
                                ],
                              ),
                            ],
                            const SizedBox(height: 16),
                            FlowSectionHeader(
                                title:
                                    'مبيعات آخر ${range.chartDays} يوم'),
                            const SizedBox(height: 8),
                            FlowCard(
                              child: SalesBarChart(days: chartDays),
                            ),
                            const SizedBox(height: 16),
                            const FlowSectionHeader(
                                title: 'أكتر المنتجات مبيعًا'),
                            const SizedBox(height: 8),
                            if (stats.topProducts.isEmpty)
                              const Text('مفيش مبيعات في الفترة دي')
                            else
                              for (final p in stats.topProducts)
                                Padding(
                                  padding:
                                      const EdgeInsets.only(bottom: 8),
                                  child: _FlowRow(
                                    title: Text(p.name),
                                    subtitle:
                                        Text('الكمية: ${p.quantity}'),
                                    trailing: Text(
                                        '${p.revenue.toStringAsFixed(0)} ج.م'),
                                  ),
                                ),
                            const SizedBox(height: 16),
                            const FlowSectionHeader(
                                title: 'حالات الطلبات'),
                            const SizedBox(height: 8),
                            for (final entry
                                in Backend.orderStatusLabels.entries)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 8),
                                child: _FlowRow(
                                  title: Text(entry.value),
                                  trailing: Text(
                                      '${stats.statusCounts[entry.key] ?? 0}'),
                                ),
                              ),
                          ],
                        );
                      },
                    );
                  },
                );
              },
            );
          },
        );
      },
    );
  }
}


/// Low-stock flags (contract §8/§9): products where
/// stock - reserved <= minStock (minStock default 5). Inventory is a
/// one-shot read; products stay a live stream.
class _LowStockSection extends StatelessWidget {
  const _LowStockSection();

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Map<String, Map<String, dynamic>>>(
      future: Backend.instance.inventoryMap(),
      builder: (context, invSnap) {
        if (invSnap.connectionState == ConnectionState.waiting) {
          return _loading();
        }
        if (invSnap.hasError) return _streamError(invSnap.error!);
        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: Backend.instance.productsStream(),
          builder: (context, snap) {
            if (snap.connectionState == ConnectionState.waiting) {
              return _loading();
            }
            if (snap.hasError) return _streamError(snap.error!);
            final products = (snap.data?.docs ?? [])
                .map((d) => {'id': d.id, ...d.data()})
                .toList();
            final low = lowStockProducts(
              products: products,
              inventory: invSnap.data ?? {},
            );
            if (low.isEmpty) return const Text('مفيش منتجات قربت تخلص');
            return Column(
              children: [
                for (final p in low)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: _FlowRow(
                      title: Text((p['name'] ?? '') as String),
                      subtitle: Text(
                          'المتاح: ${p['available']} — الحد الأدنى: ${p['minStock']}'),
                    ),
                  ),
              ],
            );
          },
        );
      },
    );
  }
}

class _FunnelSection extends StatelessWidget {
  const _FunnelSection();

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: Backend.instance.sessionsStream(),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) return _loading();
        if (snap.hasError) return _streamError(snap.error!);
        final docs = snap.data?.docs ?? [];
        final funnelCounts = <FunnelStep, int>{for (final s in funnelOrder) s: 0};
        for (final d in docs) {
          final data = d.data();
          final steps = (data['steps'] as List<dynamic>? ?? []).map((e) => e.toString());
          funnelCounts[furthestStep(steps)] = (funnelCounts[furthestStep(steps)] ?? 0) + 1;
        }
        final maxCount =
            funnelCounts.values.fold<int>(1, (m, c) => c > m ? c : m);
        return Column(
          children: [
            for (final step in funnelOrder)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: FlowCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(child: Text(_funnelLabel(step))),
                          Text('${funnelCounts[step]}'),
                        ],
                      ),
                      const SizedBox(height: 8),
                      GrowBar(fraction: funnelCounts[step]! / maxCount),
                    ],
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

/// Incomplete drafts + visits funnel card (2026-11-27). Drafts with
/// a phone today and today's orders come from Firestore; visits come
/// from GA4 ONLY — there is no invented Firestore visit count, and
/// the card links out to the GA4 dashboard (selectable text — this
/// app has no url_launcher dependency). It states plainly that
/// visits are not recorded until Mohamed creates the GA4 property
/// and pastes its measurement ID into the storefront config.
class _DraftsFunnelCard extends StatelessWidget {
  const _DraftsFunnelCard();

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<int>(
      future: Backend.instance.draftsWithPhoneTodayCount(),
      builder: (context, draftsSnap) {
        return FutureBuilder<int>(
          future: Backend.instance.ordersTodayCount(),
          builder: (context, ordersSnap) {
            final drafts = draftsSnap.data;
            final orders = ordersSnap.data;
            return FlowCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Expanded(
                          child: Text('مسودات فيها رقم موبايل (اليوم)')),
                      Text(drafts == null ? '…' : '$drafts'),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      const Expanded(
                          child: Text('طلبات اليوم (غير الملغاة)')),
                      Text(orders == null ? '…' : '$orders'),
                    ],
                  ),
                  const Divider(height: 24),
                  const Text('الزيارات اليومية من Google Analytics (GA4) — '
                      'الأرقام الكاملة في لوحة GA4:'),
                  const SizedBox(height: 4),
                  const SelectableText('https://analytics.google.com'),
                  const SizedBox(height: 4),
                  Text(
                    'لو لسه مفيش معرّف GA4 في إعدادات المتجر، الزيارات مش بتتسجل — لازم يتنشئ خاصية GA4 ويتلصق الـ ID في إعدادات واجهة المتجر.',
                    style: TextStyle(
                        color: StoreGlass.of(context).textSecondary),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }
}

class _RecentOrders extends StatelessWidget {
  const _RecentOrders();

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: Backend.instance.ordersStream(),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) return _loading();
        if (snap.hasError) return _streamError(snap.error!);
        final docs = snap.data?.docs ?? [];
        if (docs.isEmpty) return const Text('مفيش طلبات لسه');
        final recent = docs.take(5).toList();
        return Column(
          children: [
            for (var i = 0; i < recent.length; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: _RecentOrderRow(doc: recent[i]),
              ),
          ],
        );
      },
    );
  }
}

class _RecentOrderRow extends StatelessWidget {
  const _RecentOrderRow({required this.doc});
  final QueryDocumentSnapshot<Map<String, dynamic>> doc;

  @override
  Widget build(BuildContext context) {
    final data = doc.data();
    final status = (data['status'] ?? 'new') as String;
    return _FlowRow(
      title: Text((data['customerName'] ?? '') as String),
      subtitle: Text(
          '${data['customerPhone'] ?? ''} — ${Backend.orderStatusLabels[status] ?? status}'),
      trailing: Text('${((data['total'] ?? 0) as num).toStringAsFixed(0)} ج.م'),
      onTap: () => _showOrderDetail(context, doc),
    );
  }
}

String _funnelLabel(FunnelStep step) {
  switch (step) {
    case FunnelStep.home:
      return 'الرئيسية بس';
    case FunnelStep.category:
      return 'قسم';
    case FunnelStep.product:
      return 'منتج';
    case FunnelStep.cart:
      return 'السلة';
    case FunnelStep.checkout:
      return 'صفحة الطلب';
    case FunnelStep.order:
      return 'طلب مكتمل';
  }
}

class _StatCard extends StatelessWidget {
  const _StatCard(this.label, this.value, {this.suffix = ''});
  final String label;
  final num value;
  final String suffix;

  @override
  Widget build(BuildContext context) {
    final tokens = StoreGlass.of(context);
    return FlowCard(
      child: Column(
        children: [
          CountUpText(
            target: value.toDouble(),
            format: (v) => '${v.toStringAsFixed(0)}$suffix',
            style: const TextStyle(fontSize: 26, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 4),
          Text(label, style: TextStyle(color: tokens.textSecondary)),
        ],
      ),
    );
  }
}

class _AbandonedList extends StatelessWidget {
  const _AbandonedList();

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: Backend.instance.attemptsStream(),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) return _loading();
        if (snap.hasError) return _streamError(snap.error!);
        final abandoned = (snap.data?.docs ?? []).where((d) {
          final data = d.data();
          return data['ordered'] != true && ((data['contactName'] ?? '') as String).isNotEmpty;
        }).toList();
        if (abandoned.isEmpty) return const Text('مفيش حالات متابعة دلوقتي');
        return Column(
          children: abandoned.map((d) {
            final data = d.data();
            return Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _FlowRow(
                title: Text((data['contactName'] ?? '') as String),
                subtitle: Text('${data['contactPhone'] ?? ''}'),
              ),
            );
          }).toList(),
        );
      },
    );
  }
}

