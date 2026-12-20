import 'dart:io';

final Map<String, String> _memPrefs = {};

String getFixtureBaseUrl() =>
    Platform.environment['APPBENCH_FIXTURE_BASE_URL'] ?? 'http://127.0.0.1:4747';

String getRunNonce() =>
    Platform.environment['APPBENCH_RUN_NONCE'] ?? 'dev-local';

String? readPref(String key) => _memPrefs[key];

void writePref(String key, String value) {
  _memPrefs[key] = value;
}
