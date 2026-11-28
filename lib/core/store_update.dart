// Store Admin v1.1.2: in-app self-update for this sideloaded app
// (no Google Play). Ported from DeliveryFlow's proven updater
// (v27.37/v27.38) and restyled for the Store project — same safety
// rules, stated here on purpose so no later edit can quietly
// promise more:
//
// - The app fetches a version manifest from Firebase Hosting
//   ([defaultManifestUrl]). The manifest is one file for BOTH apps:
//   the top-level fields + the `apk` entry describe this Android
//   app, the `exe` entry describes the Windows Store Manager —
//   so one manifest drives both updaters. It is updated with each
//   release (after the APK + the installer are built, with their
//   real SHA-256 + size). CI still generates the GitHub "latest"
//   version.json asset as a legacy fallback; the app no longer
//   reads it — the private repo made the updater fail silently
//   on the GitHub URL (anonymous requests 404).
// - If the manifest's versionCode is HIGHER than the installed build
//   number, the iOS-style Software Update screen is shown. The
//   update is NEVER forced: closing the screen (back arrow) dismisses
//   it for the session, and "Remind Me Tonight" only re-shows it at
//   the next evening launch — it is NOT a silent overnight install.
// - On "Update Now" the APK downloads over HTTPS in the FOREGROUND
//   (no background work while the app is closed), the SHA-256 (and
//   size) are verified BEFORE anything installs, and only then is
//   the Android system install prompt opened via FileProvider.
// - Android REQUIRES a one-tap install confirmation for sideloaded
//   apps. There is no fully silent update and this feature never
//   claims otherwise, in UI copy or in logs.
// - Update-over-install works because every release build is signed
//   with the same stable release key (guarded in CI as 9C:D0).

import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

import 'diagnostics.dart';

/// Stable manifest URL: the `version.json` file on Firebase Hosting.
/// Hosting is public, so the updater works without GitHub auth — the
/// private repo made the old GitHub-release URL fail silently.
const String defaultManifestUrl =
    'https://store-3384c.web.app/updates/version.json';

/// Stable APK URL: the `app-release.apk` file on Firebase Hosting.
/// NEVER an expiring fast link — the updater must keep working
/// months after a release, not 48 hours. (The old GitHub "latest"
/// URL is gone: the repo is private, so anonymous requests 404.)
const String defaultApkUrl =
    'https://store-3384c.web.app/updates/app-release.apk';

/// The Windows Store Manager entry of the shared manifest.
/// All fields are optional at the manifest level — an older manifest
/// without `exe` parses fine (exe == null) and the Android app
/// simply ignores it. The Electron updater reads the same entry.
class StoreUpdateExeEntry {
  final String version;
  final String url;
  final String sha256;
  final int sizeBytes;

  const StoreUpdateExeEntry({
    required this.version,
    required this.url,
    required this.sha256,
    required this.sizeBytes,
  });

  static StoreUpdateExeEntry? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final m = Map<String, dynamic>.from(raw);
    final version = m['version'] as String?;
    final url = m['url'] as String?;
    final sha256 = m['sha256'] as String?;
    if (version == null ||
        version.isEmpty ||
        url == null ||
        url.isEmpty ||
        sha256 == null ||
        sha256.isEmpty) {
      return null;
    }
    return StoreUpdateExeEntry(
      version: version,
      url: url,
      sha256: sha256,
      sizeBytes: (m['size'] as num?)?.toInt() ?? 0,
    );
  }
}

/// One version manifest, as published by CI. Parsing is tolerant: a
/// manifest missing a required field, or with a non-numeric
/// versionCode, is rejected (null) rather than half-trusted — a
/// half-parsed manifest must never trigger a download.
class StoreUpdateManifest {
  final int versionCode;
  final String versionName;
  final String changelog;
  final String apkUrl;
  final String apkSha256;
  final int apkSizeBytes;

  /// The Windows installer entry, when the manifest carries one.
  /// Null for manifests written before the exe entry existed.
  final StoreUpdateExeEntry? exe;

  const StoreUpdateManifest({
    required this.versionCode,
    required this.versionName,
    required this.changelog,
    required this.apkUrl,
    required this.apkSha256,
    required this.apkSizeBytes,
    this.exe,
  });

  static StoreUpdateManifest? tryParse(String raw) {
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! Map) return null;
      final m = Map<String, dynamic>.from(decoded);
      final versionCode = (m['versionCode'] as num?)?.toInt();
      final versionName = m['versionName'] as String?;
      // The per-platform `apk` entry, when present, is the source of
      // truth for the Android download; the top-level fields stay
      // required so a manifest written by CI (top-level only) still
      // parses.
      var apkUrl = m['apkUrl'] as String?;
      var apkSha256 = m['apkSha256'] as String?;
      var apkSizeBytes = (m['apkSizeBytes'] as num?)?.toInt() ?? 0;
      final apkEntry = m['apk'];
      if (apkEntry is Map) {
        final entry = Map<String, dynamic>.from(apkEntry);
        final entryUrl = entry['url'] as String?;
        final entrySha = entry['sha256'] as String?;
        final entrySize = (entry['size'] as num?)?.toInt();
        if (entryUrl != null && entryUrl.isNotEmpty) apkUrl = entryUrl;
        if (entrySha != null && entrySha.isNotEmpty) apkSha256 = entrySha;
        if (entrySize != null && entrySize > 0) apkSizeBytes = entrySize;
      }
      if (versionCode == null ||
          versionName == null ||
          versionName.isEmpty ||
          apkUrl == null ||
          apkUrl.isEmpty ||
          apkSha256 == null ||
          apkSha256.isEmpty) {
        return null;
      }
      return StoreUpdateManifest(
        versionCode: versionCode,
        versionName: versionName,
        changelog: (m['changelog'] as String?) ?? '',
        apkUrl: apkUrl,
        apkSha256: apkSha256,
        apkSizeBytes: apkSizeBytes,
        exe: StoreUpdateExeEntry.tryParse(m['exe']),
      );
    } catch (_) {
      return null;
    }
  }

  /// An update exists only when the manifest is STRICTLY newer.
  /// Equal or older versionCodes never prompt — so v1.1.2 launching
  /// against its own manifest (1.1.2+4) stays silent.
  bool isNewerThan(int currentVersionCode) =>
      versionCode > currentVersionCode;
}

/// SHA-256 of [bytes] as a lowercase hex string.
String sha256Hex(List<int> bytes) => sha256.convert(bytes).toString();

/// Verifies a downloaded APK against the manifest. Returns null when
/// the bytes are good, otherwise a human-readable reason (shown loudly
/// in the UI and in the diagnostics log). A mismatch must NEVER
/// install: the caller deletes the file on any non-null result.
String? verifyDownloadedApk(List<int> bytes, StoreUpdateManifest manifest) {
  if (manifest.apkSizeBytes > 0 && bytes.length != manifest.apkSizeBytes) {
    return 'Download size mismatch: got ${bytes.length} bytes, '
        'expected ${manifest.apkSizeBytes} bytes.';
  }
  final actual = sha256Hex(bytes);
  if (actual.toLowerCase() != manifest.apkSha256.toLowerCase()) {
    return 'SHA-256 mismatch: the downloaded file does not match the '
        'published release. The file was deleted and nothing was installed.';
  }
  return null;
}

/// Human APK size, iOS-style: "56 MB", "6.25 GB". Real sizes only —
/// callers pass the manifest's byte count, never a guess.
String formatApkSize(int bytes) {
  if (bytes <= 0) return '';
  const gb = 1024 * 1024 * 1024;
  const mb = 1024 * 1024;
  if (bytes >= gb) {
    return '${_trim2(bytes / gb)} GB';
  }
  if (bytes >= mb) {
    final v = bytes / mb;
    return v >= 10 ? '${v.round()} MB' : '${_trim2(v)} MB';
  }
  return '${(bytes / 1024).round()} KB';
}

String _trim2(double v) {
  final s = v.toStringAsFixed(2);
  return s.endsWith('.00') ? s.substring(0, s.length - 3) : s;
}

/// Failure of any update step, carrying the REAL reason (never a
/// swallowed generic error — the standing diagnostics rule).
class StoreUpdateException implements Exception {
  final String reason;
  const StoreUpdateException(this.reason);
  @override
  String toString() => 'StoreUpdateException: $reason';
}

/// Session dismissal policy (in-memory only — a fresh launch checks
/// again, which is the correct behaviour for a new session).
///
/// - [dismissedVersionCode]: the versionCode the user closed (back
///   arrow / Later) this session. The launch check skips exactly that
///   code; a manual check always shows it again.
/// - "Remind Me Tonight" is NOT a silent install: it stores the code +
///   time, and [isRemindSuppressed] only suppresses the prompt until
///   the evening of the same day. At the next evening launch (or any
///   later day) the prompt returns.
class StoreUpdateSession {
  int? dismissedVersionCode;

  void dismiss(int versionCode) => dismissedVersionCode = versionCode;

  bool isDismissed(int versionCode) =>
      dismissedVersionCode == versionCode;

  /// Pure reminder-suppression rule (kept static so tests can pin it
  /// without SharedPreferences): suppress only while the reminder was
  /// set earlier TODAY and it is still before 18:00. Evening (or a
  /// later day) means "tonight" has arrived — show the prompt.
  static bool isRemindSuppressed({
    required int? remindCode,
    required DateTime? remindSetAt,
    required int manifestCode,
    required DateTime now,
  }) {
    if (remindCode == null || remindSetAt == null) return false;
    if (remindCode != manifestCode) return false;
    final sameDay = remindSetAt.year == now.year &&
        remindSetAt.month == now.month &&
        remindSetAt.day == now.day;
    if (!sameDay) return false;
    return now.hour < 18;
  }
}

/// Native side of the install step (MainActivity MethodChannel
/// `com.valor.storeadmin/app_update`). Kept behind an interface so
/// tests and the UI never touch a MethodChannel directly.
abstract class StoreUpdateInstaller {
  Future<bool> canInstallUnknownApps();
  Future<void> openUnknownAppsSettings();
  Future<void> installApk(File apkFile);
}

class MethodChannelStoreUpdateInstaller implements StoreUpdateInstaller {
  static const _channel =
      MethodChannel('com.valor.storeadmin/app_update');

  @override
  Future<bool> canInstallUnknownApps() async {
    try {
      return await _channel.invokeMethod<bool>('canInstallUnknownApps') ??
          false;
    } catch (_) {
      return false;
    }
  }

  @override
  Future<void> openUnknownAppsSettings() async {
    await _channel.invokeMethod<void>('openUnknownAppsSettings');
  }

  @override
  Future<void> installApk(File apkFile) async {
    await _channel.invokeMethod<void>('installApk', {
      'path': apkFile.path,
    });
  }
}

/// The update service: manifest fetch, APK download + verification,
/// install handoff. The diagnostics log records every outcome with
/// its real reason.
class StoreUpdateService {
  StoreUpdateService({
    http.Client? client,
    StoreUpdateInstaller? installer,
    this.manifestUrl = defaultManifestUrl,
    Directory Function()? downloadDir,
  })  : _client = client ?? http.Client(),
        _installer = installer ?? MethodChannelStoreUpdateInstaller(),
        _downloadDir = downloadDir;

  final http.Client _client;
  final StoreUpdateInstaller _installer;
  final String manifestUrl;
  final Directory Function()? _downloadDir;

  StoreUpdateInstaller get installer => _installer;

  void _info(String message) => Diagnostics.instance.log(message);
  void _error(String message) => Diagnostics.instance.log(message);

  /// Fetches and parses the manifest. Throws [StoreUpdateException]
  /// with the real reason on any failure (network, HTTP status,
  /// unparseable body) — callers surface it, never swallow it.
  Future<StoreUpdateManifest> fetchManifest() async {
    try {
      final response = await _client
          .get(Uri.parse(manifestUrl))
          .timeout(const Duration(seconds: 20));
      if (response.statusCode != 200) {
        // 404 gets the exact reason: the manifest file itself is
        // missing from Hosting, not a generic server error.
        final reason = response.statusCode == 404
            ? 'تعذر التحقق من التحديثات: HTTP 404 — الملف مش متاح'
            : 'Update check failed: server returned HTTP ${response.statusCode}.';
        _error('Update check failed: $reason');
        throw StoreUpdateException(reason);
      }
      final manifest = StoreUpdateManifest.tryParse(response.body);
      if (manifest == null) {
        const reason =
            'Update check failed: the version manifest could not be read.';
        _error('Update check failed: $reason');
        throw const StoreUpdateException(reason);
      }
      _info('Update check: latest is ${manifest.versionName}'
          '+${manifest.versionCode}');
      return manifest;
    } on StoreUpdateException {
      rethrow;
    } catch (e) {
      final reason = 'Update check failed: $e';
      _error('Update check failed: $reason');
      throw StoreUpdateException(reason);
    }
  }

  /// Downloads the manifest's APK over HTTPS with progress
  /// (0.0–1.0, or null when the server gives no length), verifies
  /// SHA-256 + size, and returns the verified file. On ANY failure
  /// the partial/bad file is deleted and a [StoreUpdateException]
  /// with the reason is thrown — a bad file is never installed.
  Future<File> downloadAndVerify(
    StoreUpdateManifest manifest, {
    void Function(double? progress)? onProgress,
  }) async {
    final dir = _downloadDir != null
        ? _downloadDir()
        : await getTemporaryDirectory();
    final updatesDir = Directory('${dir.path}/updates');
    if (!updatesDir.existsSync()) updatesDir.createSync(recursive: true);
    final file = File('${updatesDir.path}/app-release.apk');
    try {
      final request = http.Request('GET', Uri.parse(manifest.apkUrl));
      final streamed = await _client
          .send(request)
          .timeout(const Duration(seconds: 30));
      if (streamed.statusCode != 200) {
        // 404 gets the exact reason: the APK file itself is missing
        // from Hosting, not a generic server error.
        throw StoreUpdateException(
          streamed.statusCode == 404
              ? 'HTTP 404 — الملف مش متاح'
              : 'Download failed: server returned HTTP ${streamed.statusCode}.',
        );
      }
      final total = streamed.contentLength;
      final bytes = <int>[];
      await for (final chunk in streamed.stream) {
        bytes.addAll(chunk);
        if (total != null && total > 0) {
          onProgress?.call(bytes.length / total);
        } else {
          onProgress?.call(null);
        }
      }
      _info('Update download finished: ${bytes.length} bytes');
      final problem = verifyDownloadedApk(bytes, manifest);
      if (problem != null) {
        _error('Update verification failed: $problem');
        throw StoreUpdateException(problem);
      }
      file.writeAsBytesSync(bytes, flush: true);
      _info('Update verified: SHA-256 matches the published release');
      return file;
    } catch (e) {
      try {
        if (file.existsSync()) file.deleteSync();
      } catch (_) {}
      if (e is StoreUpdateException) {
        _error('Update download failed: ${e.reason}');
        rethrow;
      }
      final reason = 'Download failed: $e';
      _error('Update download failed: $reason');
      throw StoreUpdateException(reason);
    }
  }

  Future<bool> canInstallUnknownApps() =>
      _installer.canInstallUnknownApps();

  Future<void> openUnknownAppsSettings() =>
      _installer.openUnknownAppsSettings();

  /// Hands the VERIFIED file to Android's system install prompt.
  /// Android shows its own one-tap confirmation — this call does not
  /// and cannot install silently.
  Future<void> installVerifiedApk(File apkFile) async {
    _info('Update install prompt requested for verified APK');
    await _installer.installApk(apkFile);
  }

  @visibleForTesting
  http.Client get clientForTest => _client;
}

// ---- 1.1.6: minimum admin app version (storeSettings) ----
//
// `minAdminAppVersion` is a semver string in storeSettings. At
// sign-in the app blocks below it with the Arabic message; offline
// or unreadable settings allow sign-in from cache with a stale
// warning. Owner bypass: none — the owner updates like everyone.
// (The per-template bundle integer in templates_service.dart is a
// different field and keeps its name.)

/// Minimum admin app version for 1.1.6.
const String minAdminAppVersion = '1.1.6';

/// Exact block message shown when the installed version is below
/// [minAdminAppVersion].
const String minVersionBlockMessage =
    'يوجد إصدار جديد من البرنامج — حدّث للمتابعة';

/// Semver compare, ignoring build metadata (`1.1.6+8` == `1.1.6`).
/// Returns negative when [a] < [b], 0 when equal, positive when [a]
/// > [b]. Missing parts default to zero.
int compareSemver(String a, String b) {
  List<int> parts(String v) {
    final core = v.split('+').first;
    return core.split('.').map((p) => int.tryParse(p.trim()) ?? 0).toList();
  }

  final pa = parts(a);
  final pb = parts(b);
  final len = pa.length > pb.length ? pa.length : pb.length;
  for (var i = 0; i < len; i++) {
    final x = i < pa.length ? pa[i] : 0;
    final y = i < pb.length ? pb[i] : 0;
    if (x != y) return x.compareTo(y);
  }
  return 0;
}

/// True when [current] is below [minimum].
bool isVersionBelowMinimum(String current, String minimum) =>
    compareSemver(current, minimum) < 0;

/// Sign-in decision for the min-version check.
enum MinVersionDecision {
  /// Version is fine (or no minimum is set).
  allow,

  /// Settings unreadable/offline: allow from cache with a stale
  /// warning; block only when the value is readable and below.
  allowStale,

  /// Readable minimum and the version is below it: refuse sign-in.
  block,
}

/// Pure decision: block only when [minimum] is readable and the
/// current version is below it.
MinVersionDecision decideMinVersionSignIn({
  required String currentVersion,
  required String? minimum,
}) {
  if (minimum == null || minimum.trim().isEmpty) {
    return MinVersionDecision.allowStale;
  }
  return isVersionBelowMinimum(currentVersion, minimum.trim())
      ? MinVersionDecision.block
      : MinVersionDecision.allow;
}
