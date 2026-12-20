import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'dart:convert';
import 'package:http/http.dart' as http;
import 'appbench_env.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  runApp(const PocketApp());
}

class Svc {
  final String id, service, region, state, updatedAt;
  final int latencyMs;
  final double uptimePct;
  Svc({required this.id, required this.service, required this.region, required this.state, required this.latencyMs, required this.uptimePct, required this.updatedAt});
  factory Svc.fromJson(Map<String, dynamic> j) => Svc(
    id: '${j['id']}', service: '${j['service']}', region: '${j['region']}',
    state: '${j['state']}', latencyMs: (j['latencyMs'] as num).toInt(),
    uptimePct: (j['uptimePct'] as num).toDouble(), updatedAt: '${j['updatedAt']}');
}

const regions = ['All', 'us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'];

String semId(String r) => r == 'All' ? 'filter-region-all' : 'filter-region-${r}';

class PocketApp extends StatefulWidget {
  const PocketApp({super.key});
  @override
  State<PocketApp> createState() => _PocketAppState();
}

class _PocketAppState extends State<PocketApp> {
  bool dark = false;
  bool compact = false;
  int tab = 0;
  String filter = 'All';
  String defaultRegion = 'All';
  int operational = 0, degraded = 0, maintenance = 0;
  String seasonId = '', generatedAt = '', fixtureUrl = '';
  List<Svc> items = [];
  bool loading = true;
  String? error;
  int pingCount = 0;
  List<String> log = [];

  @override
  void initState() {
    super.initState();
    _boot();
  }

  Future<void> _boot() async {
    try {
      final t = await readPref('appbench_theme');
      final r = await readPref('appbench_region');
      final d = await readPref('appbench_density');
      if (mounted) setState(() {
        if (t == 'dark') dark = true;
        if (r != null && r.isNotEmpty) { defaultRegion = r; filter = r; }
        if (d == 'compact') compact = true;
      });
    } catch (_) {}
    await fetchStatus(logIt: false);
    _addLog('App launched');
  }

  void _addLog(String m) {
    setState(() => log.insert(0, '${generatedAt.isEmpty ? "boot" : generatedAt} — $m'));
  }

  Future<void> fetchStatus({bool logIt = true}) async {
    setState(() { loading = true; error = null; });
    fixtureUrl = getFixtureBaseUrl();
    final url = Uri.parse('$fixtureUrl/api/v1/pocket/status');
    try {
      final res = await http.get(url, headers: {'X-AppBench-Run-Nonce': getRunNonce()});
      if (res.statusCode != 200) throw Exception('HTTP ${res.statusCode}');
      final j = jsonDecode(res.body) as Map<String, dynamic>;
      final s = j['summary'] as Map<String, dynamic>;
      final list = (j['items'] as List).map((e) => Svc.fromJson(e as Map<String, dynamic>)).toList();
      setState(() {
        operational = (s['operational'] as num).toInt();
        degraded = (s['degraded'] as num).toInt();
        maintenance = (s['maintenance'] as num).toInt();
        seasonId = '${j['seasonId']}';
        generatedAt = '${j['generatedAt']}';
        items = list;
        loading = false;
      });
      if (logIt) _addLog('Manual refresh');
    } catch (e) {
      setState(() { loading = false; error = '$e'; });
    }
  }

  void _setTab(int i) {
    setState(() => tab = i);
    _addLog('Switched tab to ${['Overview', 'Activity', 'Settings'][i]}');
  }

  void _setFilter(String r) {
    setState(() => filter = r);
    _addLog('Filter changed to $r');
  }

  void _toggleTheme(bool v) {
    setState(() => dark = v);
    writePref('appbench_theme', v ? 'dark' : 'light');
    _addLog('Theme toggled to ${v ? 'dark' : 'light'}');
  }

  void _toggleDensity(bool v) {
    setState(() => compact = v);
    writePref('appbench_density', v ? 'compact' : 'comfortable');
    _addLog('Density toggled to ${v ? 'compact' : 'comfortable'}');
  }

  void _setDefaultRegion(String r) {
    setState(() { defaultRegion = r; filter = r; });
    writePref('appbench_region', r);
    _addLog('Default region set to $r');
  }

  void _ping() {
    setState(() { pingCount++; });
    _addLog('Ping check #$pingCount');
  }

  List<Svc> get filtered => filter == 'All' ? items : items.where((e) => e.region == filter).toList();

  Color _pill(String s) {
    if (s == 'operational') return Colors.green;
    if (s == 'degraded') return Colors.orange;
    return Colors.blueGrey;
  }

  @override
  Widget build(BuildContext context) {
    final theme = ThemeData(
      useMaterial3: true,
      brightness: dark ? Brightness.dark : Brightness.light,
      colorSchemeSeed: Colors.teal,
    );
    return MaterialApp(
      title: 'PocketLaunch',
      theme: theme,
      darkTheme: theme,
      themeMode: dark ? ThemeMode.dark : ThemeMode.light,
      home: Semantics(identifier: 'app-root', label: 'app-root', container: true, child: _shell()),
    );
  }

  Widget _shell() {
    return Scaffold(
      appBar: AppBar(title: const Text('PocketLaunch')),
      body: tab == 0 ? _overview() : tab == 1 ? _activity() : _settings(),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: _setTab,
        destinations: [
          NavigationDestination(icon: const Icon(Icons.dashboard), label: 'Overview',
            tooltip: 'Overview'),
          NavigationDestination(icon: const Icon(Icons.history), label: 'Activity', tooltip: 'Activity'),
          NavigationDestination(icon: const Icon(Icons.settings), label: 'Settings', tooltip: 'Settings'),
        ],
      ),
    );
  }

  // Wrap nav bar items with semantics via overlay: use explicit row above? Instead wrap whole bar + provide hidden semantics buttons.
  // We add offstage semantics buttons to guarantee identifiers for automation.
  Widget _overview() {
    return Column(children: [
      Semantics(identifier: 'tab-overview', label: 'tab-overview', button: true, container: true,
        child: GestureDetector(onTap: () => _setTab(0), child: const SizedBox(width: 44, height: 8))),
      Semantics(identifier: 'tab-activity', label: 'tab-activity', button: true, container: true,
        child: GestureDetector(onTap: () => _setTab(1), child: const SizedBox(width: 44, height: 8))),
      Semantics(identifier: 'tab-settings', label: 'tab-settings', button: true, container: true,
        child: GestureDetector(onTap: () => _setTab(2), child: const SizedBox(width: 44, height: 8))),
      Padding(
        padding: const EdgeInsets.all(12),
        child: Row(children: [
          _kpi('kpi-operational', 'Operational', '$operational', Colors.green),
          const SizedBox(width: 8),
          _kpi('kpi-degraded', 'Degraded', '$degraded', Colors.orange),
          const SizedBox(width: 8),
          _kpi('kpi-maintenance', 'Maintenance', '$maintenance', Colors.blueGrey),
        ]),
      ),
      SizedBox(
        height: 48,
        child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12),
          children: regions.map((r) {
            final sel = filter == r;
            return Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Semantics(identifier: semId(r), label: semId(r), button: true, container: true,
                child: FilterChip(label: Text(r), selected: sel, onSelected: (_) => _setFilter(r))),
            );
          }).toList()),
      ),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        child: Row(children: [
          Expanded(child: Text('Updated: $generatedAt', style: const TextStyle(fontSize: 12))),
          Semantics(identifier: 'btn-refresh', label: 'btn-refresh', button: true, container: true,
            child: ElevatedButton.icon(onPressed: loading ? null : () => fetchStatus(),
              icon: loading ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.refresh, size: 18),
              label: const Text('Refresh'))),
        ]),
      ),
      if (error != null) Padding(padding: const EdgeInsets.all(8), child: Text('Error: $error')),
      Expanded(
        child: Semantics(identifier: 'service-list', label: 'service-list', container: true,
          child: ListView.builder(
            itemCount: filtered.length,
            itemBuilder: (c, i) {
              final s = filtered[i];
              return Semantics(identifier: 'service-row-${s.id}', label: 'service-row-${s.id}', container: true,
                child: Card(
                  margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                  child: Padding(
                    padding: EdgeInsets.all(compact ? 6 : 14),
                    child: Row(children: [
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(s.service, style: const TextStyle(fontWeight: FontWeight.bold)),
                        const SizedBox(height: 4),
                        Row(children: [
                          Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(color: Theme.of(context).colorScheme.surfaceContainerHighest, borderRadius: BorderRadius.circular(8)),
                            child: Text(s.region, style: const TextStyle(fontSize: 12))),
                          const SizedBox(width: 6),
                          Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(color: _pill(s.state).withOpacity(0.2), borderRadius: BorderRadius.circular(8)),
                            child: Text(s.state, style: TextStyle(fontSize: 12, color: _pill(s.state), fontWeight: FontWeight.bold))),
                        ]),
                        const SizedBox(height: 4),
                        Text('${s.latencyMs} ms • ${s.uptimePct}%', style: const TextStyle(fontSize: 12)),
                      ])),
                    ]),
                  ),
                ));
            })),
      ),
    ]);
  }

  Widget _kpi(String id, String title, String value, Color c) {
    return Expanded(
      child: Semantics(identifier: id, label: value, container: true,
        child: Card(child: Padding(padding: const EdgeInsets.all(12),
          child: Column(children: [
            Text(title, style: const TextStyle(fontSize: 12)),
            Text(value, style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold, color: c)),
          ])))),
    );
  }

  Widget _activity() {
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Semantics(identifier: 'btn-ping-check', label: 'btn-ping-check', button: true, container: true,
            child: ElevatedButton(onPressed: _ping, child: const Text('Ping Check'))),
          const SizedBox(width: 16),
          const Text('Checks: '),
          Semantics(identifier: 'ping-count', label: '$pingCount', container: true,
            child: Text('$pingCount', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold))),
        ]),
        const SizedBox(height: 12),
        const Text('Activity Log', style: TextStyle(fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        Expanded(child: ListView.builder(
          itemCount: log.length,
          itemBuilder: (c, i) => Card(child: ListTile(dense: true, title: Text(log[i], style: const TextStyle(fontSize: 13)))),
        )),
      ]),
    );
  }

  Widget _settings() {
    return ListView(padding: const EdgeInsets.all(16), children: [
      Semantics(identifier: 'toggle-theme', label: 'toggle-theme', container: true,
        child: SwitchListTile(title: const Text('Dark Theme'), value: dark, onChanged: _toggleTheme)),
      Semantics(identifier: 'toggle-density', label: 'toggle-density', container: true,
        child: SwitchListTile(title: const Text('Compact Density'), subtitle: Text(compact ? 'Compact' : 'Comfortable'), value: compact, onChanged: _toggleDensity)),
      const SizedBox(height: 8),
      Semantics(identifier: 'select-default-region', label: 'select-default-region', container: true,
        child: Row(children: [
          const Text('Default region: '),
          DropdownButton<String>(
            value: regions.contains(defaultRegion) ? defaultRegion : 'All',
            items: regions.map((r) => DropdownMenuItem(value: r, child: Text(r))).toList(),
            onChanged: (v) { if (v != null) _setDefaultRegion(v); },
          ),
        ])),
      const Divider(height: 32),
      const Text('About / Build Info', style: TextStyle(fontWeight: FontWeight.bold)),
      const SizedBox(height: 8),
      Semantics(identifier: 'about-season', label: seasonId, container: true, child: Text('AppBench Season: $seasonId')),
      const SizedBox(height: 4),
      Text('Fixture: $fixtureUrl', style: const TextStyle(fontSize: 12)),
      Text('Generated: $generatedAt', style: const TextStyle(fontSize: 12)),
    ]);
  }
}
