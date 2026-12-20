import 'package:web/web.dart' as web;

String getFixtureBaseUrl() =>
    Uri.base.queryParameters['fixtureBaseUrl'] ?? 'http://127.0.0.1:4747';

String getRunNonce() =>
    Uri.base.queryParameters['runNonce'] ?? 'dev-local';

String? readPref(String key) {
  try {
    return web.window.localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

void writePref(String key, String value) {
  try {
    web.window.localStorage.setItem(key, value);
  } catch (_) {}
}
