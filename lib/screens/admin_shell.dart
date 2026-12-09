// Admin shell: dashboard (analytics), products, categories, orders,
// team, settings + diagnostics. Apple-level feel: weighted motion is kept
// simple and calm — animated switching, no popping, loading states first.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../core/analytics_steps.dart';
import '../core/dashboard_stats.dart';
import '../core/diagnostics.dart';
import '../core/homepage.dart';
import '../core/identifier.dart';
import '../core/notifications_feed.dart';
import '../core/sample_data.dart';
import '../core/store_update.dart';
import '../core/store_update_flow.dart';
import '../services/backend.dart';
import '../services/cloudinary.dart';
import '../services/templates_service.dart';
import '../screens/manual_order_screen.dart';
import '../screens/storefront_preview.dart';
import '../screens/updates_screen.dart';
import '../theme/flow_theme.dart';
import '../theme/store_design.dart';
import '../widgets/sales_bar_chart.dart';

part 'admin_shell_widgets.dart';
part 'admin_dashboard_tab.dart';
part 'admin_products_tab.dart';
part 'admin_categories_tab.dart';
part 'admin_orders_tab.dart';
part 'admin_notifications_tab.dart';
part 'incomplete_orders_screen.dart';
part 'admin_team_tab.dart';
part 'admin_settings_tab.dart';
part 'feedback_screen.dart';
part 'templates_screen.dart';

class AdminShell extends StatefulWidget {
  const AdminShell({super.key, required this.onSignedOut, this.themeController});
  final VoidCallback onSignedOut;
  final FlowThemeController? themeController;

  @override
  State<AdminShell> createState() => _AdminShellState();
}

class _AdminShellState extends State<AdminShell> {
  int _tab = 0;

  // Incomplete orders (2026-11-27): count of new drafts for the
  // Orders pill badge. One-shot count query on mount + whenever a
  // tab is tapped — not a live listener.
  int? _newDraftsCount;

  // Notifications badge (v1.1.7): unread in-app events, counted
  // one-shot from existing data — same refresh rhythm as drafts.
  int? _unreadNotifCount;

  Future<void> _refreshNewDraftsCount() async {
    try {
      final count = await Backend.instance.newDraftsCount();
      if (mounted) setState(() => _newDraftsCount = count);
    } catch (_) {
      // Count failure never blocks the shell — the badge just
      // stays hidden.
    }
  }

  Future<void> _refreshNotifCount() async {
    try {
      final prefs = await NotificationPrefs.load();
      final count = await fetchUnreadNotificationCount(prefs);
      if (mounted) setState(() => _unreadNotifCount = count);
    } catch (_) {
      // Count failure never blocks the shell — the badge just
      // stays hidden.
    }
  }

  // v1.1.2: the once-per-session launch update check lives in the
  // tab shell, under the MaterialApp Navigator so it can push the
  // Software Update screen. It renders nothing and runs once per
  // shell mount (see StoreUpdateLaunchCheck).
  late final StoreUpdateFlow _updateFlow =
      StoreUpdateFlow(service: StoreUpdateService());

  // Lazy sweep (contract §5): on app boot (this shell mounts after
  // sign-in) and every 30 minutes while the app is open. The third
  // trigger lives in the orders list load. Best-effort, logged.
  Timer? _sweepTimer;

  @override
  void initState() {
    super.initState();
    unawaited(Backend.instance.runLazySweep());
    _sweepTimer = Timer.periodic(
      const Duration(minutes: 30),
      (_) => unawaited(Backend.instance.runLazySweep()),
    );
    unawaited(_refreshNewDraftsCount());
    unawaited(_refreshNotifCount());
  }

  /// Opens an order's detail dialog from a notification.
  Future<void> _openOrderDetail(String orderId) async {
    try {
      final doc = await Backend.instance.fetchOrder(orderId);
      if (!mounted || !doc.exists) return;
      if (mounted) await _showOrderDetail(context, doc);
    } catch (e) {
      if (mounted) _snack(context, e.toString(), error: true);
    }
  }

  @override
  void dispose() {
    _sweepTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // v1.1.7: exactly 5 destinations (EasyOrders structure), one
    // responsibility each. The retired destinations live on as
    // pushed pages: categories under Products, complaints under
    // Orders, drafts under Orders, team + templates under Settings.
    final pages = <Widget>[
      const _DashboardTab(),
      _OrdersTab(
          onOpenIncompleteOrders: () => _pushTabPage(
              context, 'طلبات ناقصة', const _IncompleteOrdersTab())),
      const _ProductsTab(),
      _NotificationsTab(
        onOpenOrder: _openOrderDetail,
        onOpenComplaints: () =>
            _pushTabPage(context, 'الشكاوى', const _FeedbackTab()),
        onOpenDrafts: () => _pushTabPage(
            context, 'طلبات ناقصة', const _IncompleteOrdersTab()),
        onOpenProducts: () => setState(() => _tab = 2),
        onMarkedRead: () => unawaited(_refreshNotifCount()),
      ),
      _SettingsTab(
        onSignedOut: widget.onSignedOut,
        themeController: widget.themeController,
      ),
    ];
    final variant = FlowThemeControllerScope.maybeOf(context)?.variant ??
        FlowThemeVariant.liquidGloss;
    return FlowScaffold(
      variant: variant,
      appBar: AppBar(title: const Text('إدارة المتجر')),
      body: Stack(
        children: [
          AnimatedSwitcher(
            duration: const Duration(milliseconds: 250),
            child: KeyedSubtree(key: ValueKey<int>(_tab), child: pages[_tab]),
          ),
          StoreUpdateLaunchCheck(flow: _updateFlow),
        ],
      ),
      bottomNavigationBar: FlowNavPill(
        selectedIndex: _tab,
        onDestinationSelected: (i) {
          setState(() => _tab = i);
          unawaited(_refreshNewDraftsCount());
          unawaited(_refreshNotifCount());
        },
        icons: const [
          Icons.analytics_outlined,
          Icons.receipt_long_outlined,
          Icons.inventory_2_outlined,
          Icons.notifications_outlined,
          Icons.settings_outlined,
        ],
        labels: const [
          'الإحصائيات',
          'الطلبات',
          'المنتجات',
          'الإشعارات',
          'الإعدادات',
        ],
        badges: [
          0,
          _newDraftsCount ?? 0,
          0,
          _unreadNotifCount ?? 0,
          0,
        ],
      ),
    );
  }
}

/// Pushes a former nav destination as a page (v1.1.7): the tab
/// content gets a Scaffold + AppBar with a back button, so every old
/// destination stays reachable within 2 taps from the new 5 tabs.
Future<void> _pushTabPage(BuildContext context, String title, Widget page) {
  return Navigator.of(context).push<void>(
    MaterialPageRoute(
      builder: (_) => Scaffold(
        appBar: AppBar(title: Text(title)),
        body: page,
      ),
    ),
  );
}

