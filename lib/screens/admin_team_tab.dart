part of 'admin_shell.dart';

// ---------------- Team ----------------
//
// 1.1.6: the Team tab adds members through the Android in-app flow
// (createMemberAccount, disposable secondary app — B1) and writes
// the CHOSEN role, never 'admin' unconditionally. Page visibility
// comes from permissions.pages; action gating from
// permissions.actions ("دي مش من صلاحياتك").
//
// Nav-level hiding of denied tabs lives in the shell (another
// worker owns admin_shell.dart): this tab enforces the same rule
// at content level — a member without the team page sees only the
// forbidden notice, never the member list.

/// N1 (1.1.6): the Team page states in plain language that page
/// permissions hide pages inside the app; they do not block data
/// access for old app versions — update the app to enforce them.
const Widget _teamLimitationNotice = Padding(
  padding: EdgeInsets.only(top: 8, bottom: 8),
  child: Text(
    'صلاحيات الصفحات بتخفي الصفحات جوه البرنامج بس؛ مش بتمنع الوصول للبيانات من نسخ قديمة من البرنامج — حدّث البرنامج عشان تتطبق.',
    style: TextStyle(fontSize: 12),
  ),
);

class _TeamTab extends StatefulWidget {
  const _TeamTab();

  @override
  State<_TeamTab> createState() => _TeamTabState();
}

class _TeamTabState extends State<_TeamTab> {
  /// v1.1.2: id playing the bin-eats-label animation (set AFTER the
  /// confirmation dialog, cleared when the removal completes).
  String? _deletingId;
  bool _profileLoaded = false;

  @override
  void initState() {
    super.initState();
    // Re-read the admins doc when the tab opens: a revocation
    // takes effect here at the latest (and on every sync press).
    Backend.instance.refreshAdminProfile().then((_) {
      if (mounted) setState(() => _profileLoaded = true);
    }).catchError((_) {
      if (mounted) setState(() => _profileLoaded = true);
    });
  }

  @override
  Widget build(BuildContext context) {
    if (!_profileLoaded &&
        Backend.instance.cachedAdminProfile.value == null) {
      return _loading();
    }
    return ValueListenableBuilder<Map<String, dynamic>?>(
      valueListenable: Backend.instance.cachedAdminProfile,
      builder: (context, profile, _) {
        if (profile != null && !canViewPage(profile, 'team')) {
          return const Center(
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Text(
                forbiddenMessage,
                textAlign: TextAlign.center,
              ),
            ),
          );
        }
        final myRole = normalizeRole(profile?['role'] as String?);
        final canManage = myRole == 'owner' || myRole == 'admin';
        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: Backend.instance.teamStream(),
          builder: (context, snap) {
            if (snap.connectionState == ConnectionState.waiting) {
              return _loading();
            }
            if (snap.hasError) return _streamError(snap.error!);
            final docs = snap.data?.docs ?? [];
            final selfUid = Backend.instance.auth.currentUser?.uid;
            return Scaffold(
              floatingActionButton: canManage
                  ? FloatingActionButton(
                      onPressed: () => _addMember(context),
                      child: const Icon(Icons.person_add_outlined),
                    )
                  : null,
              body: docs.isEmpty
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Text('مفيش أعضاء فريق لسه'),
                          // N1: the limitation notice shows even with
                          // an empty team — otherwise the page states
                          // nothing about what permissions do.
                          if (canManage) _teamLimitationNotice,
                        ],
                      ),
                    )
                  : StaggeredScope(
                      child: ListView.builder(
                        padding: const EdgeInsets.fromLTRB(
                            16, 16, 16, StoreTokens.navPillClearance),
                        itemCount: docs.length + (canManage ? 1 : 0),
                        itemBuilder: (context, i) {
                          if (i == docs.length) {
                            // N1 (1.1.6): the Team page states in plain
                            // language that page permissions hide pages
                            // inside the app; they do not block data
                            // access for old app versions.
                            return _teamLimitationNotice;
                          }
                          final doc = docs[i];
                          final data = doc.data();
                          final email = (data['email'] ?? '') as String;
                          final name = (data['name'] ?? '') as String;
                          final roleLabel = roleLabels[
                                  normalizeRole(data['role'] as String?)] ??
                              ((data['role'] ?? '') as String);
                          if (_deletingId == doc.id) {
                            return Padding(
                              padding: const EdgeInsets.only(bottom: 8),
                              child: Center(
                                child: BinEatingDeleteButton(
                                  label: email,
                                  autoplay: true,
                                  onConfirmed: () async {
                                    try {
                                      await Backend.instance
                                          .removeTeamMember(doc.id);
                                      if (context.mounted) {
                                        _snack(context,
                                            'تم إزالة العضو من الفريق');
                                      }
                                    } catch (e) {
                                      if (context.mounted) {
                                        _snack(context, e.toString(),
                                            error: true);
                                      }
                                    } finally {
                                      if (mounted) {
                                        setState(() => _deletingId = null);
                                      }
                                    }
                                  },
                                ),
                              ),
                            );
                          }
                          return StaggeredItem(
                            index: i,
                            child: Padding(
                              padding: const EdgeInsets.only(bottom: 8),
                              child: _FlowRow(
                                leading: const Icon(Icons.person_outlined),
                                title: Text(
                                    name.isNotEmpty ? name : email),
                                subtitle: Text(
                                    '$email${((data['phone'] ?? '') as String).isNotEmpty ? ' • ${data['phone']}' : ''}\n$roleLabel'),
                                trailing: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    if (canManage)
                                      Pressable(
                                        onTap: () =>
                                            _editMember(context, doc),
                                        child: Icon(Icons.edit_outlined,
                                            color: StoreGlass.of(context)
                                                .textMuted),
                                      ),
                                    if (canManage && doc.id != selfUid)
                                      Pressable(
                                        onTap: () async {
                                          if (await _confirm(context,
                                              'تشيل "$email" من الفريق؟')) {
                                            if (mounted) {
                                              setState(() =>
                                                  _deletingId = doc.id);
                                            }
                                          }
                                        },
                                        child: Icon(Icons.delete_outline,
                                            color: StoreGlass.of(context)
                                                .danger),
                                      ),
                                  ],
                                ),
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
  }

  Future<void> _addMember(BuildContext context) async {
    await showDialog<void>(
      context: context,
      builder: (c) => AddMemberDialog(
        onSubmit: (dialogContext, form) async {
          try {
            await Backend.instance.createMemberAccount(
              name: form.name,
              email: form.email,
              phone: form.phone,
              password: form.password,
              role: form.role,
              pages: form.pages,
              actions: form.actions,
            );
          } on BackendException catch (e) {
            // Failure mode: the email already has an Auth account.
            // Show the existing account and offer to attach the role.
            if (e.message == 'الإيميل ده مستخدم قبل كده') {
              final existing =
                  await Backend.instance.findAdminByEmail(form.email);
              if (existing != null && dialogContext.mounted) {
                final attach = await _confirm(
                  dialogContext,
                  'الإيميل ده عنده حساب فريق بالفعل بدور "${roleLabels[normalizeRole(existing.data['role'] as String?)] ?? existing.data['role']}" — أضيف له الدور "${roleLabels[form.role]}" والصلاحيات المختارة؟',
                );
                if (attach) {
                  await Backend.instance.updateMemberPermissions(
                    uid: existing.uid,
                    role: form.role,
                    pages: form.pages,
                    actions: form.actions,
                  );
                  return;
                }
                throw BackendException('الإيميل ده مستخدم قبل كده');
              }
              throw BackendException(
                  'الإيميل ده مسجل كحساب دخول بالفعل بس من غير بيانات فريق — خليه يسجل دخول مرة من موبايله وبعدها جرّب تاني');
            }
            rethrow;
          }
        },
        onDone: () {
          if (c.mounted) {
            Navigator.pop(c);
            _snack(c, 'تم إضافة العضو');
          }
        },
      ),
    );
  }

  Future<void> _editMember(
    BuildContext context,
    QueryDocumentSnapshot<Map<String, dynamic>> doc,
  ) async {
    final data = doc.data();
    final permissions = (data['permissions'] as Map?) ?? {};
    final pages = Map<String, bool>.from(
        (permissions['pages'] as Map?)?.map((k, v) => MapEntry('$k', v == true)) ??
            {});
    final actions = Map<String, bool>.from(
        (permissions['actions'] as Map?)?.map((k, v) => MapEntry('$k', v == true)) ??
            {});
    await showDialog<void>(
      context: context,
      builder: (c) => EditMemberDialog(
        name: (data['name'] ?? '') as String,
        email: (data['email'] ?? '') as String,
        currentRole: normalizeRole(data['role'] as String?),
        pages: pages,
        actions: actions,
        onSave: (role, newPages, newActions) async {
          try {
            await Backend.instance.updateMemberPermissions(
              uid: doc.id,
              role: role,
              pages: newPages,
              actions: newActions,
            );
            if (c.mounted) {
              Navigator.pop(c);
              _snack(c, 'تم حفظ صلاحيات العضو');
            }
          } catch (e) {
            if (c.mounted) _snack(c, e.toString(), error: true);
          }
        },
      ),
    );
  }
}

/// Add-member form values, passed to [AddMemberDialog.onSubmit].
class AddMemberForm {
  AddMemberForm({
    required this.name,
    required this.email,
    required this.phone,
    required this.password,
    required this.role,
    required this.pages,
    required this.actions,
  });
  final String name;
  final String email;
  final String phone;
  final String password;
  final String role;
  final Map<String, bool> pages;
  final Map<String, bool> actions;
}

/// Add-member dialog (name, email, phone, password, role select,
/// page checkboxes, action checkboxes). No password is ever written
/// to any document. Role defaults pre-check the boxes; the owner
/// edits from there. Errors stay in the dialog; success pops it.
class AddMemberDialog extends StatefulWidget {
  const AddMemberDialog({
    super.key,
    required this.onSubmit,
    required this.onDone,
  });

  /// Called with the dialog's own context (so the attach flow can
  /// ask its confirm question on top of this dialog).
  final Future<void> Function(BuildContext dialogContext, AddMemberForm form)
      onSubmit;
  final VoidCallback onDone;

  @override
  State<AddMemberDialog> createState() => _AddMemberDialogState();
}

class _AddMemberDialogState extends State<AddMemberDialog> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _password = TextEditingController();
  String _role = 'sales-manager';
  late Map<String, bool> _pages;
  late Map<String, bool> _actions;
  String? _error;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final picks = defaultPicksForRole(_role);
    _pages = picks.pages;
    _actions = picks.actions;
  }

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _phone.dispose();
    _password.dispose();
    super.dispose();
  }

  void _changeRole(String role) {
    final picks = defaultPicksForRole(role);
    setState(() {
      _role = role;
      _pages = picks.pages;
      _actions = picks.actions;
    });
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('إضافة عضو فريق'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
                controller: _name,
                decoration: const InputDecoration(labelText: 'الاسم')),
            TextField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(labelText: 'الإيميل')),
            TextField(
                controller: _phone,
                keyboardType: TextInputType.phone,
                decoration:
                    const InputDecoration(labelText: 'رقم الموبايل')),
            TextField(
              controller: _password,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'كلمة السر'),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _role,
              decoration: const InputDecoration(labelText: 'الدور'),
              items: [
                for (final r in assignableRoles)
                  DropdownMenuItem(value: r, child: Text(roleLabels[r]!)),
              ],
              onChanged: (v) {
                if (v != null) _changeRole(v);
              },
            ),
            const SizedBox(height: 12),
            const Text('الصفحات المسموحة',
                style: TextStyle(fontWeight: FontWeight.bold)),
            for (final entry in androidPageLabels.entries)
              CheckboxListTile(
                dense: true,
                title: Text(entry.value),
                value: _pages[entry.key] ?? false,
                onChanged: (v) => setState(
                    () => _pages[entry.key] = v ?? false),
              ),
            const SizedBox(height: 8),
            const Text('الصلاحيات جوه الصفحات',
                style: TextStyle(fontWeight: FontWeight.bold)),
            for (final entry in actionLabels.entries)
              CheckboxListTile(
                dense: true,
                title: Text(entry.value),
                value: _actions[entry.key] ?? false,
                onChanged: (v) => setState(
                    () => _actions[entry.key] = v ?? false),
              ),
            if (_error != null) ...[
              const SizedBox(height: 8),
              Text(_error!, style: TextStyle(color: StoreGlass.of(context).danger)),
            ],
            const SizedBox(height: 8),
            Text(
              'العضو هيدخل من موبايله باختيار "لدي حساب بالفعل" بالإيميل أو الرقم وكلمة السر دي.',
              style: TextStyle(color: StoreGlass.of(context).textMuted, fontSize: 13),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('إلغاء')),
        FilledButton(
          onPressed: _saving
              ? null
              : () async {
                  final problem = validateMemberForm(
                    name: _name.text,
                    email: _email.text,
                    phone: _phone.text,
                    password: _password.text,
                    role: _role,
                  );
                  if (problem != null) {
                    setState(() => _error = problem);
                    return;
                  }
                  setState(() {
                    _saving = true;
                    _error = null;
                  });
                  try {
                    await widget.onSubmit(
                      context,
                      AddMemberForm(
                        name: _name.text.trim(),
                        email: _email.text.trim(),
                        phone: _phone.text.trim(),
                        password: _password.text,
                        role: _role,
                        pages: _pages,
                        actions: _actions,
                      ),
                    );
                    widget.onDone();
                  } catch (e) {
                    if (mounted) {
                      setState(() {
                        _saving = false;
                        _error = e.toString();
                      });
                    }
                  }
                },
          child: const Text('إضافة'),
        ),
      ],
    );
  }
}

/// Edit-member dialog: role select + page/action checkboxes,
/// pre-checked from the member's stored picks (or the role default
/// when the member has no picks yet).
class EditMemberDialog extends StatefulWidget {
  const EditMemberDialog({
    super.key,
    required this.name,
    required this.email,
    required this.currentRole,
    required this.pages,
    required this.actions,
    required this.onSave,
  });

  final String name;
  final String email;
  final String currentRole;
  final Map<String, bool> pages;
  final Map<String, bool> actions;
  final Future<void> Function(
    String role,
    Map<String, bool> pages,
    Map<String, bool> actions,
  ) onSave;

  @override
  State<EditMemberDialog> createState() => _EditMemberDialogState();
}

class _EditMemberDialogState extends State<EditMemberDialog> {
  late String _role;
  late Map<String, bool> _pages;
  late Map<String, bool> _actions;

  @override
  void initState() {
    super.initState();
    _role = widget.currentRole;
    if (widget.pages.isEmpty && widget.actions.isEmpty) {
      final picks = defaultPicksForRole(_role);
      _pages = picks.pages;
      _actions = picks.actions;
    } else {
      _pages = Map.of(widget.pages);
      _actions = Map.of(widget.actions);
    }
  }

  void _changeRole(String role) {
    final picks = defaultPicksForRole(role);
    setState(() {
      _role = role;
      _pages = picks.pages;
      _actions = picks.actions;
    });
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text('صلاحيات ${widget.name.isNotEmpty ? widget.name : widget.email}'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            DropdownButtonFormField<String>(
              initialValue: _role,
              decoration: const InputDecoration(labelText: 'الدور'),
              items: [
                for (final r in assignableRoles)
                  DropdownMenuItem(value: r, child: Text(roleLabels[r]!)),
              ],
              onChanged: (v) {
                if (v != null) _changeRole(v);
              },
            ),
            const SizedBox(height: 12),
            const Text('الصفحات المسموحة',
                style: TextStyle(fontWeight: FontWeight.bold)),
            for (final entry in androidPageLabels.entries)
              CheckboxListTile(
                dense: true,
                title: Text(entry.value),
                value: _pages[entry.key] ?? false,
                onChanged: (v) =>
                    setState(() => _pages[entry.key] = v ?? false),
              ),
            const SizedBox(height: 8),
            const Text('الصلاحيات جوه الصفحات',
                style: TextStyle(fontWeight: FontWeight.bold)),
            for (final entry in actionLabels.entries)
              CheckboxListTile(
                dense: true,
                title: Text(entry.value),
                value: _actions[entry.key] ?? false,
                onChanged: (v) =>
                    setState(() => _actions[entry.key] = v ?? false),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('إلغاء')),
        FilledButton(
          onPressed: () => widget.onSave(_role, _pages, _actions),
          child: const Text('حفظ'),
        ),
      ],
    );
  }
}
