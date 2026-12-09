part of 'admin_shell.dart';

// ---------------- Notifications (v1.1.7) ----------------
//
// In-app only (no FCM, no Cloud Functions on Spark): the list is
// derived from existing Firestore data via buildNotifications — new
// orders, new complaints, new incomplete drafts with a phone, and a
// low-stock summary. Opening the tab marks everything read (the
// shell refreshes the pill badge through [onMarkedRead]). Per-type
// visibility lives in Settings as checkboxes, never toggles.

class _NotificationsTab extends StatefulWidget {
  const _NotificationsTab({
    this.onOpenOrder,
    this.onOpenComplaints,
    this.onOpenDrafts,
    this.onOpenProducts,
    this.onMarkedRead,
  });

  final ValueChanged<String>? onOpenOrder;
  final VoidCallback? onOpenComplaints;
  final VoidCallback? onOpenDrafts;
  final VoidCallback? onOpenProducts;

  /// The tab marked everything read — the shell refreshes its badge.
  final VoidCallback? onMarkedRead;

  @override
  State<_NotificationsTab> createState() => _NotificationsTabState();
}

class _NotificationsTabState extends State<_NotificationsTab> {
  late Future<NotificationPrefs> _prefsFuture;
  late Future<List<Map<String, dynamic>>> _draftsFuture;
  late Future<Map<String, Map<String, dynamic>>> _inventoryFuture;
  bool _markScheduled = false;

  @override
  void initState() {
    super.initState();
    _prefsFuture = NotificationPrefs.load();
    _draftsFuture = Backend.instance.fetchRecentDrafts();
    _inventoryFuture = Backend.instance.inventoryMap();
  }

  void _refresh() {
    setState(() {
      _draftsFuture = Backend.instance.fetchRecentDrafts();
      _inventoryFuture = Backend.instance.inventoryMap();
    });
  }

  void _markReadSoon(NotificationPrefs prefs, int unread) {
    if (unread <= 0 || _markScheduled) return;
    _markScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      _markScheduled = false;
      await prefs.markAllRead();
      widget.onMarkedRead?.call();
      if (mounted) setState(() {});
    });
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<NotificationPrefs>(
      future: _prefsFuture,
      builder: (context, prefsSnap) {
        if (prefsSnap.connectionState == ConnectionState.waiting) {
          return _loading();
        }
        if (prefsSnap.hasError || !prefsSnap.hasData) {
          return _streamError(prefsSnap.error ?? 'تعذر تحميل الإعدادات');
        }
        final prefs = prefsSnap.data!;
        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: Backend.instance.ordersStream(),
          builder: (context, ordersSnap) {
            if (ordersSnap.connectionState == ConnectionState.waiting) {
              return _loading();
            }
            if (ordersSnap.hasError) {
              return _streamError(ordersSnap.error!);
            }
            return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: Backend.instance.feedbackStream(),
              builder: (context, feedbackSnap) {
                if (feedbackSnap.connectionState ==
                    ConnectionState.waiting) {
                  return _loading();
                }
                if (feedbackSnap.hasError) {
                  return _streamError(feedbackSnap.error!);
                }
                return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                  stream: Backend.instance.productsStream(),
                  builder: (context, productsSnap) {
                    if (productsSnap.connectionState ==
                        ConnectionState.waiting) {
                      return _loading();
                    }
                    if (productsSnap.hasError) {
                      return _streamError(productsSnap.error!);
                    }
                    return FutureBuilder<List<Map<String, dynamic>>>(
                      future: _draftsFuture,
                      builder: (context, draftsSnap) {
                        if (draftsSnap.connectionState ==
                            ConnectionState.waiting) {
                          return _loading();
                        }
                        return FutureBuilder<
                            Map<String, Map<String, dynamic>>>(
                          future: _inventoryFuture,
                          builder: (context, invSnap) {
                            if (invSnap.connectionState ==
                                ConnectionState.waiting) {
                              return _loading();
                            }
                            final products = (productsSnap.data?.docs ?? [])
                                .map((d) => {'id': d.id, ...d.data()})
                                .toList();
                            final low = lowStockProducts(
                              products: products,
                              inventory: invSnap.data ?? {},
                            );
                            final events = buildNotifications(
                              orders: (ordersSnap.data?.docs ?? [])
                                  .map((d) => <String, dynamic>{
                                        'id': d.id,
                                        ...d.data(),
                                        'createdAt':
                                            (d.data()['createdAt'] as Timestamp?)
                                                ?.toDate(),
                                      })
                                  .toList(),
                              complaints: (feedbackSnap.data?.docs ?? [])
                                  .map((d) => <String, dynamic>{
                                        'id': d.id,
                                        ...d.data(),
                                        'createdAt':
                                            (d.data()['createdAt'] as Timestamp?)
                                                ?.toDate(),
                                      })
                                  .toList(),
                              drafts: draftsSnap.data ?? [],
                              lowStock: low,
                              now: DateTime.now(),
                            ).where((e) => prefs.isShown(e.kind)).toList();
                            final unread = prefs.unreadCount(events);
                            _markReadSoon(prefs, unread);
                            if (events.isEmpty) {
                              return RefreshIndicator(
                                onRefresh: () async => _refresh(),
                                child: ListView(
                                  padding: const EdgeInsets.fromLTRB(16, 16, 16,
                                      StoreTokens.navPillClearance),
                                  children: [
                                    const SizedBox(height: 48),
                                    Icon(
                                      Icons.notifications_none_outlined,
                                      size: 56,
                                      color:
                                          StoreGlass.of(context).textMuted,
                                    ),
                                    const SizedBox(height: 16),
                                    const Text(
                                      'لا توجد إشعارات حتى الآن',
                                      textAlign: TextAlign.center,
                                      style: TextStyle(
                                        fontSize: 18,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    const SizedBox(height: 8),
                                    Text(
                                      'أي طلب أو شكوى أو مسودة جديدة هتظهر هنا',
                                      textAlign: TextAlign.center,
                                      style: TextStyle(
                                          color: StoreGlass.of(context)
                                              .textSecondary),
                                    ),
                                  ],
                                ),
                              );
                            }
                            return RefreshIndicator(
                              onRefresh: () async => _refresh(),
                              child: StaggeredScope(
                                child: ListView.builder(
                                  padding: const EdgeInsets.fromLTRB(16, 16, 16,
                                      StoreTokens.navPillClearance),
                                  itemCount: events.length,
                                  itemBuilder: (context, i) {
                                    final e = events[i];
                                    final isNew = prefs.seenAt == null ||
                                        e.countsAsUnread &&
                                            e.at.isAfter(prefs.seenAt!);
                                    return StaggeredItem(
                                      index: i,
                                      child: Padding(
                                        padding:
                                            const EdgeInsets.only(bottom: 8),
                                        child: _NotificationRow(
                                          event: e,
                                          isNew: isNew,
                                          onTap: () =>
                                              _openEvent(context, e),
                                        ),
                                      ),
                                    );
                                  },
                                ),
                              ),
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
      },
    );
  }

  Future<void> _openEvent(BuildContext context, AppNotification e) async {
    switch (e.target) {
      case NotificationTarget.orderDetail:
        final id = e.orderId;
        if (id == null || id.isEmpty) return;
        try {
          final doc = await Backend.instance.fetchOrder(id);
          if (!mounted || !doc.exists) return;
          if (context.mounted) await _showOrderDetail(context, doc);
        } catch (err) {
          if (context.mounted) _snack(context, err.toString(), error: true);
        }
      case NotificationTarget.complaints:
        widget.onOpenComplaints?.call();
      case NotificationTarget.drafts:
        widget.onOpenDrafts?.call();
      case NotificationTarget.products:
        widget.onOpenProducts?.call();
    }
  }
}

class _NotificationRow extends StatelessWidget {
  const _NotificationRow({
    required this.event,
    required this.isNew,
    required this.onTap,
  });

  final AppNotification event;
  final bool isNew;
  final VoidCallback onTap;

  IconData get _icon => switch (event.kind) {
        NotificationKind.order => Icons.receipt_long_outlined,
        NotificationKind.complaint => Icons.feedback_outlined,
        NotificationKind.draft => Icons.phone_in_talk_outlined,
        NotificationKind.lowStock => Icons.warning_amber_outlined,
      };

  String get _timeAgo {
    final diff = DateTime.now().difference(event.at);
    if (diff.inMinutes < 1) return 'الآن';
    if (diff.inMinutes < 60) return 'منذ ${diff.inMinutes} دقيقة';
    if (diff.inHours < 24) return 'منذ ${diff.inHours} ساعة';
    if (diff.inDays < 30) return 'منذ ${diff.inDays} يوم';
    return '${event.at.day}/${event.at.month}/${event.at.year}';
  }

  @override
  Widget build(BuildContext context) {
    final tokens = StoreGlass.of(context);
    return _FlowRow(
      leading: Stack(
        clipBehavior: Clip.none,
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: tokens.accent.withValues(alpha: 0.14),
            ),
            child: Icon(_icon, size: 22, color: tokens.accent),
          ),
          if (isNew)
            Positioned(
              top: 0,
              right: 0,
              child: Container(
                width: 10,
                height: 10,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: tokens.danger,
                  border: Border.all(color: tokens.cardTop, width: 1.5),
                ),
              ),
            ),
        ],
      ),
      title: Text(
        event.title,
        style: TextStyle(
            fontWeight: isNew ? FontWeight.w800 : FontWeight.w600),
      ),
      subtitle: Text(
        '${event.subtitle}\n$_timeAgo',
        maxLines: 3,
        overflow: TextOverflow.ellipsis,
      ),
      onTap: onTap,
    );
  }
}
