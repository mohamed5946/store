// 1.1.6 Task 8 — minAdminAppVersion check tests (TDD red first).
// Value is "1.1.6" (semver). Block message is the exact Arabic string.
// Offline/unreadable storeSettings: allow with a stale warning; block
// only when the value is readable and the version is below it.
import 'package:flutter_test/flutter_test.dart';
import 'package:storeadmin/core/store_update.dart';

void main() {
  group('compareSemver', () {
    test('1.1.5 is below 1.1.6', () {
      expect(compareSemver('1.1.5', '1.1.6'), lessThan(0));
      expect(isVersionBelowMinimum('1.1.5', '1.1.6'), isTrue);
    });
    test('equal versions are not below', () {
      expect(compareSemver('1.1.6', '1.1.6'), 0);
      expect(isVersionBelowMinimum('1.1.6', '1.1.6'), isFalse);
    });
    test('newer versions are not below', () {
      expect(isVersionBelowMinimum('1.1.7', '1.1.6'), isFalse);
      expect(isVersionBelowMinimum('1.10.0', '1.1.6'), isFalse);
      expect(isVersionBelowMinimum('2.0.0', '1.1.6'), isFalse);
    });
    test('build metadata is ignored', () {
      expect(isVersionBelowMinimum('1.1.6+8', '1.1.6'), isFalse);
      expect(isVersionBelowMinimum('1.1.6+8', minAdminAppVersion), isFalse);
    });
    test('missing parts default to zero', () {
      expect(isVersionBelowMinimum('1.1', '1.1.6'), isTrue);
      expect(isVersionBelowMinimum('1', '1.1.6'), isTrue);
    });
  });

  group('minAdminAppVersion contract', () {
    test('minimum is 1.1.6', () {
      expect(minAdminAppVersion, '1.1.6');
    });
    test('block message is the exact Arabic string', () {
      expect(minVersionBlockMessage, 'يوجد إصدار جديد من البرنامج — حدّث للمتابعة');
    });
    test('decideSignIn blocks only when readable and below', () {
      expect(
        decideMinVersionSignIn(currentVersion: '1.1.5', minimum: '1.1.6'),
        MinVersionDecision.block,
      );
      expect(
        decideMinVersionSignIn(currentVersion: '1.1.6', minimum: '1.1.6'),
        MinVersionDecision.allow,
      );
      // Offline / unreadable settings: allow with a stale warning.
      expect(
        decideMinVersionSignIn(currentVersion: '1.1.5', minimum: null),
        MinVersionDecision.allowStale,
      );
      expect(
        decideMinVersionSignIn(currentVersion: '1.1.5', minimum: ''),
        MinVersionDecision.allowStale,
      );
    });
  });
}
