import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:http/http.dart' as http;

import 'appbench_env.dart';

const kRegions = ['all', 'us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'];
const kTabs = ['Overview', 'Activity', 'Settings'];
const kTabIds = ['tab-overview', 'tab-activity', 'tab-settings'];
const kTabIcons = [Icons.dashboard_outlined, Icons.timeline, Icons.settings_outlined];

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  runApp(const PocketLaunchApp());
}

class ServiceItem {
  final String id, service, region, state, updatedAt;
  final int latencyMs;
  final num uptimePct;
  ServiceItem.fromJson(Map<String, dynamic> j)
      : id = '${j['id']}',
        service = '${j['service'] ?? ''}',
        region = '${j['region'] ?? ''}',
        state = '${j['state'] ?? ''}',
        updatedAt = '${j['updatedAt'] ?? ''}',
        latencyMs = (j['latencyMs'] as num? ?? 0).toInt(),
        uptimePct = j['uptimePct'] as num? ?? 0;
}

class StatusData {
  final String generatedAt, seasonId;
  final int operational, degraded, maintenance;
  final List<ServiceItem> items;
  StatusData.fromJson(Map<String, dynamic> j)
      : generatedAt = '${j['generatedAt'] ?? ''}',
        seasonId = '${j['seasonId'] ?? ''}',
        operational = ((j['summary'] ?? {})['operational'] as num? ?? 0).toInt(),
        degraded = ((j['summary'] ?? {})['degraded'] as num? ?? 0).toInt(),
        maintenance = ((j['summary'] ?? {})['maintenance'] as num? ?? 0).toInt(),
        items = ((j['items'] as List?) ?? [])
            .map((e) => ServiceItem.fromJson(e as Map<String, dynamic>))
            .toList();
}

String fmtTs(String ts) => ts.isEmpty ? '—' : '${ts.replaceFirst('T', ' ').replaceFirst('Z', '')} UTC';

(Color, Color) statusColors(String state, bool dark) => switch (state) {
      'operational' => dark ? (const Color(0xFF1B3A26), const Color(0xFF9BE3AE)) : (const Color(0xFFE6F4EA), const Color(0xFF1E6B34)),
      'degraded' => dark ? (const Color(0xFF4A2E0F), const Color(0xFFFFCB8A)) : (const Color(0xFFFFF0E0), const Color(0xFF8A4500)),
      'maintenance' => dark ? (const Color(0xFF1A2C4D), const Color(0xFFA8C8FF)) : (const Color(0xFFE3EEFF), const Color(0xFF1F4FA3)),
      _ => dark ? (const Color(0xFF33343A), const Color(0xFFE0E0E6)) : (const Color(0xFFEDEDF0), const Color(0xFF3A3A44)),
    };

Future<String?> readPrefSafe(String key) async {
  try {
    final dynamic r = readPref(key);
    final dynamic v = r is Future ? await r : r;
    return v?.toString();
  } catch (_) {
    return null;
  }
}

void writePrefSafe(String key, String value) {
  try {
    writePref(key, value);
  } catch (_) {}
}

/// Single semantics node with identifier + tap action; visual child semantics excluded.
Widget tapTarget({
  required String id,
  required String label,
  required VoidCallback onTap,
  bool? toggled,
  bool? selected,
  required Widget child,
}) =>
    Semantics(
      identifier: id,
      label: label,
      container: true,
      button: toggled == null,
      toggled: toggled,
      selected: selected,
      onTap: onTap,
      child: ExcludeSemantics(child: child),
    );

Widget textNode(String id, String value, Widget child) => Semantics(
      identifier: id,
      label: value,
      container: true,
      child: ExcludeSemantics(child: child),
    );

class PocketLaunchApp extends StatefulWidget {
  const PocketLaunchApp({super.key});
  @override
  State<PocketLaunchApp> createState() => _PocketLaunchAppState();
}

class _PocketLaunchAppState extends State<PocketLaunchApp> {
  bool dark = false, compact = false, loading = false;
  int tab = 0, pingCount = 0;
  String filter = 'all', defaultRegion = 'all';
  String? error;
  StatusData? data;
  final List<String> log = [];

  String get baseUrl {
    final b = getFixtureBaseUrl();
    final s = b.isEmpty ? 'http://127.0.0.1:4747' : b;
    return s.endsWith('/') ? s.substring(0, s.length - 1) : s;
  }

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    final t = await readPrefSafe('appbench_theme');
    final r = await readPrefSafe('appbench_default_region');
    final d = await readPrefSafe('appbench_density');
    if (!mounted) return;
    setState(() {
      dark = t == 'dark';
      if (r != null && kRegions.contains(r)) defaultRegion = filter = r;
      compact = d == 'compact';
    });
    await _fetch();
  }

  Future<void> _fetch() async {
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final res = await http.get(Uri.parse('$baseUrl/api/v1/pocket/status'),
          headers: {'X-AppBench-Run-Nonce': getRunNonce()});
      if (res.statusCode != 200) throw Exception('HTTP ${res.statusCode}');
      final parsed = StatusData.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
      if (!mounted) return;
      setState(() => data = parsed);
    } catch (e) {
      if (!mounted) return;
      setState(() => error = 'Could not load status: $e');
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  void _log(String msg) => log.add('#${log.length + 1}  $msg');

  void _setTab(int i) {
    if (i == tab) return;
    setState(() {
      tab = i;
      _log('Switched to ${kTabs[i]} tab');
    });
  }

  void _setFilter(String r) => setState(() {
        filter = r;
        _log('Region filter → ${r == 'all' ? 'All' : r}');
      });

  void _toggleTheme() {
    setState(() {
      dark = !dark;
      _log('Theme → ${dark ? 'Dark' : 'Light'}');
    });
    writePrefSafe('appbench_theme', dark ? 'dark' : 'light');
  }

  void _toggleDensity() {
    setState(() {
      compact = !compact;
      _log('Density → ${compact ? 'Compact' : 'Comfortable'}');
    });
    writePrefSafe('appbench_density', compact ? 'compact' : 'comfortable');
  }

  void _setDefaultRegion(String r) {
    setState(() {
      defaultRegion = r;
      filter = r;
      _log('Default region → ${r == 'all' ? 'All' : r}');
    });
    writePrefSafe('appbench_default_region', r);
  }

  void _refresh() {
    setState(() => _log('Manual refresh'));
    _fetch();
  }

  void _ping() => setState(() {
        pingCount++;
        _log('Ping check #$pingCount');
      });

  ThemeData _theme(Brightness b) => ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF4F46E5), brightness: b),
        scaffoldBackgroundColor: b == Brightness.dark ? const Color(0xFF111218) : const Color(0xFFF5F6FA),
        cardTheme: CardThemeData(
          elevation: 0,
          margin: EdgeInsets.zero,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: BorderSide(color: b == Brightness.dark ? const Color(0xFF2C2E38) : const Color(0xFFE3E5EC)),
          ),
          color: b == Brightness.dark ? const Color(0xFF1B1C24) : Colors.white,
        ),
      );

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'PocketLaunch',
        debugShowCheckedModeBanner: false,
        theme: _theme(Brightness.light),
        darkTheme: _theme(Brightness.dark),
        themeMode: dark ? ThemeMode.dark : ThemeMode.light,
        home: Builder(builder: _shell),
      );

  Widget _shell(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= 760;
    final cs = Theme.of(context).colorScheme;
    final page = SafeArea(
      child: switch (tab) {
        0 => _overview(context),
        1 => _activity(context),
        _ => _settings(context),
      },
    );
    final navItems = List.generate(3, (i) => _navItem(context, i, wide));
    return Semantics(
      identifier: 'app-root',
      label: 'PocketLaunch',
      container: true,
      explicitChildNodes: true,
      child: Scaffold(
        body: wide
            ? Row(children: [
                Container(
                  width: 220,
                  color: cs.surfaceContainerLow,
                  padding: const EdgeInsets.fromLTRB(12, 24, 12, 12),
                  child: SafeArea(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(12, 0, 12, 20),
                        child: Row(children: [
                          Icon(Icons.rocket_launch, color: cs.primary),
                          const SizedBox(width: 8),
                          Flexible(
                              child: Text('PocketLaunch',
                                  style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
                        ]),
                      ),
                      ...navItems,
                    ]),
                  ),
                ),
                VerticalDivider(width: 1, color: cs.outlineVariant),
                Expanded(child: page),
              ])
            : page,
        bottomNavigationBar: wide
            ? null
            : Container(
                decoration: BoxDecoration(
                  color: cs.surfaceContainer,
                  border: Border(top: BorderSide(color: cs.outlineVariant)),
                ),
                child: SafeArea(child: Row(children: navItems.map((w) => Expanded(child: w)).toList())),
              ),
      ),
    );
  }

  Widget _navItem(BuildContext context, int i, bool wide) {
    final cs = Theme.of(context).colorScheme;
    final sel = tab == i;
    final fg = sel ? cs.onSecondaryContainer : cs.onSurfaceVariant;
    final content = wide
        ? Row(children: [
            Icon(kTabIcons[i], color: fg),
            const SizedBox(width: 12),
            Flexible(child: Text(kTabs[i], style: TextStyle(color: fg, fontWeight: sel ? FontWeight.w700 : FontWeight.w500))),
          ])
        : Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(kTabIcons[i], color: fg),
            const SizedBox(height: 2),
            Text(kTabs[i],
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 12, color: fg, fontWeight: sel ? FontWeight.w700 : FontWeight.w500)),
          ]);
    return Padding(
      padding: const EdgeInsets.all(4),
      child: tapTarget(
        id: kTabIds[i],
        label: kTabs[i],
        selected: sel,
        onTap: () => _setTab(i),
        child: Material(
          color: sel ? cs.secondaryContainer : Colors.transparent,
          borderRadius: BorderRadius.circular(12),
          child: InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: () => _setTab(i),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 52),
              child: Padding(
                padding: EdgeInsets.symmetric(horizontal: wide ? 14 : 4, vertical: 6),
                child: Align(alignment: wide ? Alignment.centerLeft : Alignment.center, child: content),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _header(BuildContext context, String title, String subtitle, {Widget? trailing}) {
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 12),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: tt.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 2),
            Text(subtitle, style: tt.bodyMedium?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)),
          ]),
        ),
        ?trailing,
      ]),
    );
  }

  // ---------------- Overview ----------------
  Widget _overview(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final d = data;
    final items = d?.items.where((s) => filter == 'all' || s.region == filter).toList() ?? [];
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _header(context, 'PocketLaunch', d == null ? 'Service status' : 'Updated ${fmtTs(d.generatedAt)}',
          trailing: tapTarget(
            id: 'btn-refresh',
            label: loading ? 'Refreshing' : 'Refresh',
            onTap: _refresh,
            child: FilledButton.tonalIcon(
              onPressed: loading ? null : _refresh,
              style: FilledButton.styleFrom(minimumSize: const Size(48, 48)),
              icon: loading
                  ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.refresh),
              label: Text(loading ? 'Loading' : 'Refresh'),
            ),
          )),
      if (loading) const LinearProgressIndicator(minHeight: 2) else const SizedBox(height: 2),
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 4),
        child: Row(children: [
          _kpi(context, 'kpi-operational', 'Operational', d?.operational, 'operational', Icons.check_circle_outline),
          const SizedBox(width: 10),
          _kpi(context, 'kpi-degraded', 'Degraded', d?.degraded, 'degraded', Icons.warning_amber_rounded),
          const SizedBox(width: 10),
          _kpi(context, 'kpi-maintenance', 'Maintenance', d?.maintenance, 'maintenance', Icons.build_outlined),
        ]),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 8),
        child: Wrap(spacing: 8, runSpacing: 8, children: kRegions.map((r) {
          final label = r == 'all' ? 'All' : r;
          return tapTarget(
            id: 'filter-region-$r',
            label: label,
            selected: filter == r,
            onTap: () => _setFilter(r),
            child: ChoiceChip(
              label: Text(label),
              selected: filter == r,
              materialTapTargetSize: MaterialTapTargetSize.padded,
              onSelected: (_) => _setFilter(r),
            ),
          );
        }).toList()),
      ),
      if (error != null)
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 4),
          child: Card(
            color: cs.errorContainer,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Row(children: [
                Icon(Icons.error_outline, color: cs.onErrorContainer),
                const SizedBox(width: 10),
                Expanded(child: Text(error!, style: TextStyle(color: cs.onErrorContainer))),
              ]),
            ),
          ),
        ),
      Expanded(
        child: Semantics(
          identifier: 'service-list',
          label: 'Service list, ${items.length} services',
          container: true,
          explicitChildNodes: true,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (items.isEmpty)
                Padding(
                  padding: const EdgeInsets.all(32),
                  child: Text(
                    d == null ? (loading ? 'Loading services…' : 'No data loaded') : 'No services in this region',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: cs.onSurfaceVariant),
                  ),
                ),
              for (final s in items)
                Padding(padding: EdgeInsets.only(bottom: compact ? 6 : 12), child: _row(context, s)),
            ]),
          ),
        ),
      ),
    ]);
  }

  Widget _kpi(BuildContext context, String id, String label, int? value, String state, IconData icon) {
    final (bg, fg) = statusColors(state, dark);
    final cs = Theme.of(context).colorScheme;
    return Expanded(
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(8)),
              child: Icon(icon, size: 18, color: fg),
            ),
            const SizedBox(height: 10),
            textNode(
              id,
              value == null ? '—' : '$value',
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(value == null ? '—' : '$value',
                    style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
              ),
            ),
            FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Text(label, style: TextStyle(color: cs.onSurfaceVariant, fontWeight: FontWeight.w500)),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _row(BuildContext context, ServiceItem s) {
    final cs = Theme.of(context).colorScheme;
    final (bg, fg) = statusColors(s.state, dark);
    final muted = TextStyle(color: cs.onSurfaceVariant, fontSize: 13);
    Widget metric(IconData i, String t) => Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(i, size: 15, color: cs.onSurfaceVariant),
          const SizedBox(width: 4),
          Text(t, style: muted.copyWith(fontWeight: FontWeight.w600)),
        ]);
    return Semantics(
      identifier: 'service-row-${s.id}',
      label: '${s.service}, ${s.region}, ${s.state}, ${s.latencyMs} ms, ${s.uptimePct}%',
      container: true,
      child: ExcludeSemantics(
        child: Card(
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 16, vertical: compact ? 8 : 18),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(
                  child: Text(s.service,
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
                  child: Text(s.state, style: TextStyle(color: fg, fontWeight: FontWeight.w700, fontSize: 12)),
                ),
              ]),
              SizedBox(height: compact ? 4 : 10),
              Wrap(spacing: 12, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(
                    border: Border.all(color: cs.outlineVariant),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(s.region, style: muted.copyWith(color: cs.onSurface, fontWeight: FontWeight.w600)),
                ),
                metric(Icons.speed, '${s.latencyMs} ms'),
                metric(Icons.trending_up, '${s.uptimePct}%'),
                if (!compact) Text(fmtTs(s.updatedAt), style: muted),
              ]),
            ]),
          ),
        ),
      ),
    );
  }

  // ---------------- Activity ----------------
  Widget _activity(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final entries = log.reversed.toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _header(context, 'Activity', 'Session interaction log'),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Ping checks', style: TextStyle(color: cs.onSurfaceVariant, fontWeight: FontWeight.w500)),
                  textNode('ping-count', '$pingCount',
                      Text('$pingCount', style: tt.displaySmall?.copyWith(fontWeight: FontWeight.w800))),
                ]),
              ),
              tapTarget(
                id: 'btn-ping-check',
                label: 'Ping Check',
                onTap: _ping,
                child: FilledButton.icon(
                  onPressed: _ping,
                  style: FilledButton.styleFrom(minimumSize: const Size(48, 52)),
                  icon: const Icon(Icons.network_ping),
                  label: const Text('Ping Check'),
                ),
              ),
            ]),
          ),
        ),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 8),
        child: Text('Log (${log.length})', style: tt.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
      ),
      Expanded(
        child: Semantics(
          identifier: 'activity-log',
          container: true,
          explicitChildNodes: true,
          child: entries.isEmpty
              ? Center(child: Text('No activity yet', style: TextStyle(color: cs.onSurfaceVariant)))
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
                  itemCount: entries.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 6),
                  itemBuilder: (_, i) => Card(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      child: Row(children: [
                        Icon(Icons.bolt, size: 18, color: cs.primary),
                        const SizedBox(width: 10),
                        Expanded(child: Text(entries[i])),
                      ]),
                    ),
                  ),
                ),
        ),
      ),
    ]);
  }

  // ---------------- Settings ----------------
  Widget _settings(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    Widget section(String t) => Padding(
          padding: const EdgeInsets.fromLTRB(4, 16, 4, 8),
          child: Text(t.toUpperCase(),
              style: tt.labelMedium?.copyWith(color: cs.onSurfaceVariant, fontWeight: FontWeight.w700, letterSpacing: 0.8)),
        );
    Widget toggle(String id, String title, String sub, IconData icon, bool value, VoidCallback onTap) => tapTarget(
          id: id,
          label: title,
          toggled: value,
          onTap: onTap,
          child: ListTile(
            minTileHeight: 56,
            leading: Icon(icon),
            title: Text(title),
            subtitle: Text(sub),
            trailing: Switch(value: value, onChanged: (_) => onTap()),
            onTap: onTap,
          ),
        );
    Widget info(String label, String value, {String? id}) {
      final v = Text(value, style: tt.bodyMedium?.copyWith(fontWeight: FontWeight.w600));
      return ListTile(
        title: Text(label),
        subtitle: id == null ? v : textNode(id, value, v),
      );
    }

    return ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
      _header(context, 'Settings', 'Appearance & preferences'),
      section('Appearance'),
      Card(
        child: Column(children: [
          toggle('toggle-theme', 'Dark mode', dark ? 'Dark theme active' : 'Light theme active', Icons.dark_mode_outlined,
              dark, _toggleTheme),
          Divider(height: 1, color: cs.outlineVariant),
          toggle('toggle-density', 'Compact density', compact ? 'Compact rows' : 'Comfortable rows',
              Icons.density_medium, compact, _toggleDensity),
        ]),
      ),
      section('Preferences'),
      Card(
        child: ListTile(
          minTileHeight: 56,
          leading: const Icon(Icons.public),
          title: const Text('Default region'),
          trailing: Semantics(
            identifier: 'select-default-region',
            label: 'Default region',
            container: true,
            child: DropdownButton<String>(
              value: defaultRegion,
              underline: const SizedBox.shrink(),
              borderRadius: BorderRadius.circular(12),
              items: kRegions
                  .map((r) => DropdownMenuItem(value: r, child: Text(r == 'all' ? 'All' : r)))
                  .toList(),
              onChanged: (v) {
                if (v != null) _setDefaultRegion(v);
              },
            ),
          ),
        ),
      ),
      section('About / Build Info'),
      Card(
        child: Column(children: [
          info('AppBench Season', data?.seasonId.isNotEmpty == true ? data!.seasonId : (loading ? 'Loading…' : 'Unavailable'),
              id: 'about-season'),
          Divider(height: 1, color: cs.outlineVariant),
          info('Fixture URL', baseUrl, id: 'about-fixture-url'),
          Divider(height: 1, color: cs.outlineVariant),
          info('Data generated', fmtTs(data?.generatedAt ?? '')),
          Divider(height: 1, color: cs.outlineVariant),
          info('App', 'PocketLaunch · spec 1.0.0'),
        ]),
      ),
    ]);
  }
}
