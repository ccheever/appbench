import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:http/http.dart' as http;

import 'appbench_env.dart';

const kRegions = ['all', 'us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'];
final http.Client _client = http.Client();
final String _baseUrl = getFixtureBaseUrl();

Future<String?> _pref(String key) async {
  try {
    final dynamic v = await Future<dynamic>.value(readPref(key));
    return v?.toString();
  } catch (_) {
    return null;
  }
}

void _save(String key, String value) {
  try {
    writePref(key, value);
  } catch (_) {}
}

Future<StatusData> _load() async {
  final res = await _client.get(Uri.parse('$_baseUrl/api/v1/pocket/status'),
      headers: {'X-AppBench-Run-Nonce': getRunNonce()});
  if (res.statusCode != 200) throw 'HTTP ${res.statusCode}';
  return StatusData.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  // Start network immediately, overlapping pref reads and first frame.
  final initial = _load();
  initial.ignore();
  final prefs = await Future.wait([_pref('appbench_theme'), _pref('appbench_region'), _pref('appbench_density')]);
  runApp(PocketLaunchApp(
    initial: initial,
    dark: prefs[0] == 'dark',
    region: kRegions.contains(prefs[1]) ? prefs[1]! : 'all',
    compact: prefs[2] == 'compact',
  ));
}

class ServiceItem {
  final String id, service, region, state, updatedAt;
  final int latencyMs;
  final double uptimePct;
  ServiceItem.fromJson(Map<String, dynamic> j)
      : id = '${j['id']}',
        service = '${j['service']}',
        region = '${j['region']}',
        state = '${j['state']}',
        updatedAt = '${j['updatedAt'] ?? ''}',
        latencyMs = (j['latencyMs'] as num? ?? 0).round(),
        uptimePct = (j['uptimePct'] as num? ?? 0).toDouble();
}

class StatusData {
  final String generatedAt, seasonId;
  final int operational, degraded, maintenance;
  final List<ServiceItem> items;
  StatusData.fromJson(Map<String, dynamic> j)
      : generatedAt = '${j['generatedAt'] ?? ''}',
        seasonId = '${j['seasonId'] ?? ''}',
        operational = ((j['summary']?['operational']) as num? ?? 0).toInt(),
        degraded = ((j['summary']?['degraded']) as num? ?? 0).toInt(),
        maintenance = ((j['summary']?['maintenance']) as num? ?? 0).toInt(),
        items = ((j['items'] as List?) ?? [])
            .map((e) => ServiceItem.fromJson(e as Map<String, dynamic>))
            .toList(growable: false);
}

final _tsRe = RegExp(r'(\.\d+)?Z$');
String fmtTs(String iso) => iso.isEmpty ? '—' : iso.replaceFirst('T', ' ').replaceFirst(_tsRe, ' UTC');

ThemeData _buildTheme(Brightness b) {
  final scheme = ColorScheme.fromSeed(seedColor: const Color(0xFF4F46E5), brightness: b);
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: b == Brightness.dark ? const Color(0xFF0F1115) : const Color(0xFFF5F6FA),
    cardTheme: CardThemeData(
      elevation: 0,
      color: b == Brightness.dark ? const Color(0xFF1B1E26) : Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: scheme.outlineVariant.withValues(alpha: 0.6)),
      ),
      margin: EdgeInsets.zero,
    ),
  );
}

final ThemeData _light = _buildTheme(Brightness.light);
final ThemeData _dark = _buildTheme(Brightness.dark);

// (background, dot, text)
(Color, Color, Color) pillColors(String state, bool dark) {
  switch (state) {
    case 'operational':
      return dark
          ? (const Color(0xFF064E3B), const Color(0xFF34D399), const Color(0xFFA7F3D0))
          : (const Color(0xFFD1FAE5), const Color(0xFF059669), const Color(0xFF065F46));
    case 'degraded':
      return dark
          ? (const Color(0xFF78350F), const Color(0xFFFBBF24), const Color(0xFFFDE68A))
          : (const Color(0xFFFEF3C7), const Color(0xFFD97706), const Color(0xFF92400E));
    default:
      return dark
          ? (const Color(0xFF1E3A8A), const Color(0xFF60A5FA), const Color(0xFFBFDBFE))
          : (const Color(0xFFDBEAFE), const Color(0xFF2563EB), const Color(0xFF1E40AF));
  }
}

class PocketLaunchApp extends StatefulWidget {
  final bool dark, compact;
  final String region;
  final Future<StatusData> initial;
  const PocketLaunchApp(
      {super.key, required this.initial, required this.dark, required this.region, required this.compact});
  @override
  State<PocketLaunchApp> createState() => _AppState();
}

class _AppState extends State<PocketLaunchApp> {
  late bool dark = widget.dark;
  late bool compact = widget.compact;
  late String defaultRegion = widget.region;
  late String filter = widget.region;
  int tab = 0, pings = 0;
  bool loading = true;
  String? error;
  StatusData? data;
  final List<String> log = [];
  final List<bool> visited = [true, false, false];
  List<ServiceItem>? _rowsCache;
  String? _rowsFilter;
  StatusData? _rowsData;

  @override
  void initState() {
    super.initState();
    _run(widget.initial);
  }

  void _log(String msg) => log.insert(0, '#${log.length + 1}  $msg');

  void _fetch() {
    if (loading) return;
    setState(() {
      loading = true;
      error = null;
    });
    _run(_load());
  }

  Future<void> _run(Future<StatusData> f) async {
    StatusData? parsed;
    String? err;
    try {
      parsed = await f;
    } catch (e) {
      err = 'Could not load status ($e)';
    }
    if (!mounted) return;
    setState(() {
      if (parsed != null) data = parsed;
      error = err;
      loading = false;
    });
  }

  List<ServiceItem> get _rows {
    final d = data;
    if (d == null) return const [];
    if (_rowsData != d || _rowsFilter != filter) {
      _rowsData = d;
      _rowsFilter = filter;
      _rowsCache = filter == 'all' ? d.items : d.items.where((s) => s.region == filter).toList(growable: false);
    }
    return _rowsCache!;
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'PocketLaunch',
      debugShowCheckedModeBanner: false,
      theme: _light,
      darkTheme: _dark,
      themeMode: dark ? ThemeMode.dark : ThemeMode.light,
      home: Builder(builder: (context) {
        const names = ['Overview', 'Activity', 'Settings'];
        const ids = ['tab-overview', 'tab-activity', 'tab-settings'];
        const icons = [Icons.dashboard_outlined, Icons.receipt_long_outlined, Icons.settings_outlined];
        const selIcons = [Icons.dashboard, Icons.receipt_long, Icons.settings];
        return Semantics(
          identifier: 'app-root',
          label: 'PocketLaunch',
          container: true,
          child: Scaffold(
            body: SafeArea(
              bottom: false,
              child: IndexedStack(index: tab, children: [
                _overview(context),
                visited[1] ? _activity(context) : const SizedBox.shrink(),
                visited[2] ? _settings(context) : const SizedBox.shrink(),
              ]),
            ),
            bottomNavigationBar: NavigationBar(
              selectedIndex: tab,
              onDestinationSelected: (i) {
                if (i == tab) return;
                setState(() {
                  _log('Switched tab: ${names[tab]} → ${names[i]}');
                  tab = i;
                  visited[i] = true;
                });
              },
              destinations: [
                for (var i = 0; i < 3; i++)
                  Semantics(
                    identifier: ids[i],
                    label: names[i],
                    button: true,
                    selected: tab == i,
                    container: true,
                    child: NavigationDestination(
                        icon: Icon(icons[i]), selectedIcon: Icon(selIcons[i]), label: names[i]),
                  ),
              ],
            ),
          ),
        );
      }),
    );
  }

  // ---------------- Overview ----------------
  Widget _overview(BuildContext context) {
    final t = Theme.of(context);
    final d = data;
    final rows = _rows;
    final hasError = error != null;
    final hasEmpty = d != null && rows.isEmpty;
    final lead = (hasError ? 1 : 0) + (hasEmpty ? 1 : 0);
    final isDark = t.brightness == Brightness.dark;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 12, 12, 4),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('PocketLaunch', style: t.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
              Text(d == null ? 'Live service status' : 'Generated ${fmtTs(d.generatedAt)}',
                  style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
            ]),
          ),
          Semantics(
            identifier: 'btn-refresh',
            label: loading ? 'Refreshing' : 'Refresh',
            button: true,
            container: true,
            child: IconButton.filledTonal(
              iconSize: 24,
              constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
              tooltip: 'Refresh',
              onPressed: loading
                  ? null
                  : () {
                      _log('Manual refresh');
                      _fetch();
                    },
              icon: loading
                  ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
                  : const Icon(Icons.refresh),
            ),
          ),
        ]),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
        child: Row(children: [
          _kpi(t, 'kpi-operational', 'Operational', d?.operational, 'operational'),
          const SizedBox(width: 10),
          _kpi(t, 'kpi-degraded', 'Degraded', d?.degraded, 'degraded'),
          const SizedBox(width: 10),
          _kpi(t, 'kpi-maintenance', 'Maintenance', d?.maintenance, 'maintenance'),
        ]),
      ),
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        child: Row(children: [
          for (final r in kRegions)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Semantics(
                identifier: 'filter-region-$r',
                label: r == 'all' ? 'All' : r,
                button: true,
                selected: filter == r,
                container: true,
                child: ChoiceChip(
                  label: Text(r == 'all' ? 'All' : r),
                  selected: filter == r,
                  onSelected: (_) {
                    if (filter == r) return;
                    setState(() {
                      filter = r;
                      _log('Filter changed: ${r == 'all' ? 'All' : r}');
                    });
                  },
                ),
              ),
            ),
        ]),
      ),
      if (loading && d == null) const LinearProgressIndicator(),
      Expanded(
        child: Semantics(
          identifier: 'service-list',
          label: 'Service status list, ${rows.length} services',
          container: true,
          child: ListView.builder(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
            itemCount: lead + rows.length,
            itemBuilder: (context, i) {
              if (hasError && i == 0) {
                return Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(children: [
                      Icon(Icons.cloud_off, color: t.colorScheme.error),
                      const SizedBox(height: 8),
                      Text(error!, textAlign: TextAlign.center),
                      const SizedBox(height: 8),
                      FilledButton(onPressed: loading ? null : _fetch, child: const Text('Retry')),
                    ]),
                  ),
                );
              }
              if (hasEmpty && i == lead - 1) {
                return Padding(
                  padding: const EdgeInsets.all(32),
                  child: Text('No services in this region',
                      textAlign: TextAlign.center, style: TextStyle(color: t.colorScheme.onSurfaceVariant)),
                );
              }
              final s = rows[i - lead];
              return Padding(
                key: ValueKey(s.id),
                padding: EdgeInsets.only(bottom: compact ? 6 : 12),
                child: _ServiceRow(s: s, compact: compact, dark: isDark),
              );
            },
          ),
        ),
      ),
    ]);
  }

  Widget _kpi(ThemeData t, String id, String label, int? n, String state) {
    final c = pillColors(state, t.brightness == Brightness.dark);
    return Expanded(
      child: Semantics(
        identifier: id,
        label: n == null ? '' : '$n',
        container: true,
        child: ExcludeSemantics(
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(width: 10, height: 10, decoration: BoxDecoration(color: c.$2, shape: BoxShape.circle)),
                const SizedBox(height: 6),
                Text(n == null ? '–' : '$n',
                    style: t.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(label,
                      style: t.textTheme.labelMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                ),
              ]),
            ),
          ),
        ),
      ),
    );
  }

  // ---------------- Activity ----------------
  Widget _activity(BuildContext context) {
    final t = Theme.of(context);
    final header = <Widget>[
      Text('Activity', style: t.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
      const SizedBox(height: 16),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Ping checks', style: t.textTheme.labelLarge?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                Semantics(
                  identifier: 'ping-count',
                  label: '$pings',
                  container: true,
                  child: ExcludeSemantics(
                    child: Text('$pings', style: t.textTheme.displaySmall?.copyWith(fontWeight: FontWeight.w800)),
                  ),
                ),
              ]),
            ),
            Semantics(
              identifier: 'btn-ping-check',
              label: 'Ping Check',
              button: true,
              container: true,
              child: FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size(48, 48)),
                onPressed: () => setState(() {
                  pings++;
                  _log('Ping check #$pings');
                }),
                icon: const Icon(Icons.network_ping),
                label: const Text('Ping Check'),
              ),
            ),
          ]),
        ),
      ),
      const SizedBox(height: 20),
      Text('Session log', style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
      const SizedBox(height: 8),
      if (log.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 24),
          child: Text('No actions yet. Switch tabs, change filters, or run a ping check.',
              style: TextStyle(color: t.colorScheme.onSurfaceVariant)),
        ),
    ];
    return ListView.builder(
      padding: const EdgeInsets.all(20),
      itemCount: header.length + log.length,
      itemBuilder: (context, i) {
        if (i < header.length) return header[i];
        return Card(
          margin: const EdgeInsets.only(bottom: 8),
          child: ListTile(leading: Icon(Icons.bolt, color: t.colorScheme.primary), title: Text(log[i - header.length])),
        );
      },
    );
  }

  // ---------------- Settings ----------------
  Widget _settings(BuildContext context) {
    final t = Theme.of(context);
    final muted = t.colorScheme.onSurfaceVariant;
    Widget section(String title, List<Widget> children) => Padding(
          padding: const EdgeInsets.only(bottom: 20),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(
              padding: const EdgeInsets.only(left: 4, bottom: 8),
              child: Text(title.toUpperCase(),
                  style: t.textTheme.labelMedium?.copyWith(color: muted, letterSpacing: 1.1)),
            ),
            Card(child: Column(children: children)),
          ]),
        );
    final season = data?.seasonId;
    return ListView(padding: const EdgeInsets.all(20), children: [
      Text('Settings', style: t.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
      const SizedBox(height: 16),
      section('Appearance', [
        Semantics(
          identifier: 'toggle-theme',
          label: 'Dark mode',
          toggled: dark,
          container: true,
          child: SwitchListTile(
            secondary: Icon(dark ? Icons.dark_mode : Icons.light_mode),
            title: const Text('Dark mode'),
            subtitle: Text(dark ? 'Dark theme active' : 'Light theme active'),
            value: dark,
            onChanged: (v) => setState(() {
              dark = v;
              _save('appbench_theme', v ? 'dark' : 'light');
              _log('Theme: ${v ? 'Dark' : 'Light'}');
            }),
          ),
        ),
        const Divider(height: 1),
        Semantics(
          identifier: 'toggle-density',
          label: 'Compact density',
          toggled: compact,
          container: true,
          child: SwitchListTile(
            secondary: const Icon(Icons.density_medium),
            title: const Text('Compact rows'),
            subtitle: Text(compact ? 'Compact density' : 'Comfortable density'),
            value: compact,
            onChanged: (v) => setState(() {
              compact = v;
              _save('appbench_density', v ? 'compact' : 'comfortable');
              _log('Density: ${v ? 'Compact' : 'Comfortable'}');
            }),
          ),
        ),
      ]),
      section('Region', [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          child: Semantics(
            identifier: 'select-default-region',
            label: 'Default region',
            container: true,
            child: DropdownButtonFormField<String>(
              initialValue: defaultRegion,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Default region', border: InputBorder.none),
              items: [
                for (final r in kRegions) DropdownMenuItem(value: r, child: Text(r == 'all' ? 'All' : r)),
              ],
              onChanged: (v) {
                if (v == null) return;
                setState(() {
                  defaultRegion = v;
                  filter = v;
                  _save('appbench_region', v);
                  _log('Default region: ${v == 'all' ? 'All' : v}');
                });
              },
            ),
          ),
        ),
      ]),
      section('About / Build Info', [
        ListTile(
          leading: const Icon(Icons.emoji_events_outlined),
          title: const Text('AppBench Season'),
          subtitle: Semantics(
            identifier: 'about-season',
            label: season ?? (loading ? 'Loading' : 'Unavailable'),
            container: true,
            child: ExcludeSemantics(
              child: Text(season ?? (loading ? 'Loading…' : 'Unavailable'),
                  style: t.textTheme.bodyLarge?.copyWith(fontWeight: FontWeight.w700, color: t.colorScheme.onSurface)),
            ),
          ),
        ),
        const Divider(height: 1),
        ListTile(leading: const Icon(Icons.link), title: const Text('Fixture URL'), subtitle: Text(_baseUrl)),
        const Divider(height: 1),
        ListTile(
          leading: const Icon(Icons.schedule),
          title: const Text('Data generated'),
          subtitle: Text(fmtTs(data?.generatedAt ?? '')),
        ),
      ]),
    ]);
  }
}

class _ServiceRow extends StatelessWidget {
  final ServiceItem s;
  final bool compact, dark;
  const _ServiceRow({required this.s, required this.compact, required this.dark});

  Widget _meta(ThemeData t, IconData icon, String text) => Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 16, color: t.colorScheme.onSurfaceVariant),
        const SizedBox(width: 4),
        Text(text, style: t.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
      ]);

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final c = pillColors(s.state, dark);
    return Semantics(
      identifier: 'service-row-${s.id}',
      label: '${s.service}, ${s.region}, ${s.state}, ${s.latencyMs} ms, ${s.uptimePct}%',
      container: true,
      child: ExcludeSemantics(
        child: RepaintBoundary(
          child: Card(
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: 16, vertical: compact ? 10 : 18),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  Text(s.service, style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(color: c.$1, borderRadius: BorderRadius.circular(999)),
                    child: Text(s.state, style: TextStyle(color: c.$3, fontWeight: FontWeight.w700, fontSize: 12)),
                  ),
                ]),
                SizedBox(height: compact ? 6 : 10),
                Wrap(spacing: 14, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                        color: t.colorScheme.secondaryContainer, borderRadius: BorderRadius.circular(6)),
                    child: Text(s.region,
                        style: t.textTheme.labelMedium?.copyWith(color: t.colorScheme.onSecondaryContainer)),
                  ),
                  _meta(t, Icons.speed, '${s.latencyMs} ms'),
                  _meta(t, Icons.trending_up, '${s.uptimePct}%'),
                ]),
                if (!compact) ...[
                  const SizedBox(height: 8),
                  Text('Updated ${fmtTs(s.updatedAt)}',
                      style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                ],
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
