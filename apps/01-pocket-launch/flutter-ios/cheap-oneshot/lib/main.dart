import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'dart:convert';
import 'package:http/http.dart' as http;
import 'appbench_env.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  runApp(const PocketLaunchApp());
}

Widget sem(String id, Widget child, {String? label, bool button = false}) {
  return Semantics(
    identifier: id,
    label: label ?? id,
    container: true,
    button: button,
    child: child,
  );
}

class PocketLaunchApp extends StatefulWidget {
  const PocketLaunchApp({super.key});
  @override
  State<PocketLaunchApp> createState() => _PocketLaunchAppState();
}

class _PocketLaunchAppState extends State<PocketLaunchApp> {
  int tab = 0;
  bool dark = false;
  bool compact = false;
  String regionFilter = 'All';
  String defaultRegion = 'All';
  int pingCount = 0;
  bool loading = true;
  String? error;
  Map<String, dynamic> summary = {'operational': 0, 'degraded': 0, 'maintenance': 0};
  List<dynamic> items = [];
  String seasonId = '';
  String generatedAt = '';
  String fixtureUrl = '';
  List<String> log = [];

  static const regions = ['All', 'us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'];

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    fixtureUrl = getFixtureBaseUrl();
    try {
      final t = await readPref('appbench_theme');
      final r = await readPref('appbench_region');
      final d = await readPref('appbench_density');
      if (mounted) {
        setState(() {
          dark = (t == 'dark');
          if (r != null && r.isNotEmpty) {
            defaultRegion = r;
            regionFilter = r;
          }
          compact = (d == 'compact');
        });
      }
    } catch (_) {}
    _addLog('App launched');
    await fetchStatus(isRefresh: false);
  }

  void _addLog(String e) {
    setState(() => log.insert(0, e));
  }

  Future<void> fetchStatus({bool isRefresh = true}) async {
    setState(() { loading = true; error = null; });
    final base = getFixtureBaseUrl();
    fixtureUrl = base;
    try {
      final res = await http.get(
        Uri.parse('$base/api/v1/pocket/status'),
        headers: {'X-AppBench-Run-Nonce': getRunNonce()},
      );
      if (res.statusCode == 200) {
        final data = json.decode(res.body) as Map<String, dynamic>;
        setState(() {
          summary = Map<String, dynamic>.from(data['summary'] ?? {});
          items = List<dynamic>.from(data['items'] ?? []);
          seasonId = '${data['seasonId'] ?? ''}';
          generatedAt = '${data['generatedAt'] ?? ''}';
          loading = false;
        });
        if (isRefresh) _addLog('Manual refresh — ${items.length} services');
      } else {
        setState(() { error = 'Error ${res.statusCode}'; loading = false; });
      }
    } catch (e) {
      setState(() { error = 'Network error'; loading = false; });
    }
  }

  void toggleTheme(bool v) {
    setState(() => dark = v);
    try { writePref('appbench_theme', v ? 'dark' : 'light'); } catch (_) {}
    _addLog('Theme toggled to ${v ? 'dark' : 'light'}');
  }

  void setRegion(String v) {
    setState(() { regionFilter = v; defaultRegion = v; });
    try { writePref('appbench_region', v); } catch (_) {}
    _addLog('Filter changed to $v');
  }

  void toggleDensity(bool v) {
    setState(() => compact = v);
    try { writePref('appbench_density', v ? 'compact' : 'comfortable'); } catch (_) {}
    _addLog('Density toggled to ${v ? 'compact' : 'comfortable'}');
  }

  void switchTab(int i) {
    if (i == tab) return;
    setState(() => tab = i);
    _addLog('Switched to ${['Overview', 'Activity', 'Settings'][i]} tab');
  }

  void ping() {
    setState(() => pingCount++);
    _addLog('Ping check #$pingCount');
  }

  List<dynamic> get filtered {
    if (regionFilter == 'All') return items;
    return items.where((e) => '${e['region']}' == regionFilter).toList();
  }

  Color pillColor(String s) {
    if (s == 'operational') return Colors.green;
    if (s == 'degraded') return Colors.orange;
    return Colors.red;
  }

  @override
  Widget build(BuildContext context) {
    final theme = dark ? ThemeData.dark(useMaterial3: true) : ThemeData.light(useMaterial3: true);
    return MaterialApp(
      title: 'PocketLaunch',
      theme: theme.copyWith(
        scaffoldBackgroundColor: dark ? const Color(0xFF121212) : const Color(0xFFF6F7F9),
      ),
      home: sem('app-root',
        Scaffold(
          appBar: AppBar(title: const Text('PocketLaunch')),
          body: _body(),
          bottomNavigationBar: BottomNavigationBar(
            currentIndex: tab,
            onTap: switchTab,
            items: [
              BottomNavigationBarItem(
                icon: sem('tab-overview', const Icon(Icons.dashboard), button: true),
                label: 'Overview',
              ),
              BottomNavigationBarItem(
                icon: sem('tab-activity', const Icon(Icons.timeline), button: true),
                label: 'Activity',
              ),
              BottomNavigationBarItem(
                icon: sem('tab-settings', const Icon(Icons.settings), button: true),
                label: 'Settings',
              ),
            ],
          ),
        ),
        label: 'app-root',
      ),
    );
  }

  Widget _body() {
    if (tab == 1) return _activity();
    if (tab == 2) return _settings();
    return _overview();
  }

  Widget _overview() {
    final op = summary['operational'] ?? 0;
    final dg = summary['degraded'] ?? 0;
    final mt = summary['maintenance'] ?? 0;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            children: [
              Expanded(child: _kpi('kpi-operational', 'Operational', '$op', Colors.green)),
              const SizedBox(width: 8),
              Expanded(child: _kpi('kpi-degraded', 'Degraded', '$dg', Colors.orange)),
              const SizedBox(width: 8),
              Expanded(child: _kpi('kpi-maintenance', 'Maintenance', '$mt', Colors.red)),
            ],
          ),
        ),
        SizedBox(
          height: 52,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            children: regions.map((r) {
              final id = r == 'All' ? 'filter-region-all' : 'filter-region-${r.toLowerCase()}';
              final sel = regionFilter == r;
              final chip = ChoiceChip(
                label: Text(r),
                selected: sel,
                onSelected: (_) => setRegion(r),
              );
              return Padding(
                padding: const EdgeInsets.only(right: 8),
                child: (id == 'filter-region-all' || id == 'filter-region-us-west-2')
                    ? sem(id, SizedBox(width: 110, height: 44, child: chip), button: true)
                    : SizedBox(width: 130, height: 44, child: chip),
              );
            }).toList(),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  generatedAt.isEmpty ? '' : 'Updated: $generatedAt',
                  style: const TextStyle(fontSize: 12),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              sem('btn-refresh',
                SizedBox(
                  width: 120, height: 44,
                  child: ElevatedButton(
                    onPressed: loading ? null : () => fetchStatus(),
                    child: loading
                        ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                        : const Text('Refresh'),
                  ),
                ),
                button: true),
            ],
          ),
        ),
        if (error != null)
          Padding(padding: const EdgeInsets.all(8), child: Text(error!, style: const TextStyle(color: Colors.red))),
        Expanded(
          child: sem('service-list',
            loading && items.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : ListView.builder(
                    itemCount: filtered.length,
                    padding: const EdgeInsets.all(12),
                    itemBuilder: (c, i) {
                      final e = filtered[i] as Map<String, dynamic>;
                      final id = '${e['id']}';
                      final pad = compact ? 6.0 : 14.0;
                      return sem('service-row-$id',
                        Card(
                          margin: const EdgeInsets.only(bottom: 8),
                          child: Padding(
                            padding: EdgeInsets.all(pad),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Expanded(
                                      child: Text('${e['service']}',
                                          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                                    ),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                      decoration: BoxDecoration(
                                        color: pillColor('${e['state']}').withOpacity(0.18),
                                        borderRadius: BorderRadius.circular(12),
                                      ),
                                      child: Text('${e['state']}',
                                          style: TextStyle(
                                              color: pillColor('${e['state']}'),
                                              fontWeight: FontWeight.bold, fontSize: 12)),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Wrap(
                                  spacing: 8, runSpacing: 4,
                                  children: [
                                    Chip(label: Text('${e['region']}', style: const TextStyle(fontSize: 12))),
                                    Text('${e['latencyMs']} ms', style: const TextStyle(fontSize: 13)),
                                    Text('${e['uptimePct']}%', style: const TextStyle(fontSize: 13)),
                                  ],
                                ),
                                const SizedBox(height: 2),
                                Text('Updated: ${e['updatedAt'] ?? ''}', style: const TextStyle(fontSize: 11)),
                              ],
                            ),
                          ),
                        ),
                        label: 'service-row-$id');
                    },
                  ),
            label: 'service-list'),
        ),
      ],
    );
  }

  Widget _kpi(String id, String title, String value, Color c) {
    return sem(id,
      Card(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 8),
          child: Column(
            children: [
              Text(title, style: const TextStyle(fontSize: 12)),
              const SizedBox(height: 4),
              Text(value, style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold, color: c)),
            ],
          ),
        ),
      ),
      label: value);
  }

  Widget _activity() {
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  const Text('Ping Checks', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  sem('ping-count', Text('$pingCount', style: const TextStyle(fontSize: 36, fontWeight: FontWeight.bold)), label: '$pingCount'),
                  const SizedBox(height: 8),
                  sem('btn-ping-check',
                    SizedBox(
                      height: 48, width: 200,
                      child: ElevatedButton(onPressed: ping, child: const Text('Ping Check')),
                    ),
                    button: true),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          const Text('Interaction Log', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
          const SizedBox(height: 8),
          Expanded(
            child: log.isEmpty
                ? const Text('No activity yet.')
                : ListView.builder(
                    itemCount: log.length,
                    itemBuilder: (c, i) => Card(
                      child: ListTile(dense: true, title: Text(log[i], style: const TextStyle(fontSize: 13))),
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _settings() {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                const Expanded(child: Text('Dark Theme', style: TextStyle(fontSize: 16))),
                sem('toggle-theme', Switch(value: dark, onChanged: toggleTheme), label: dark ? 'dark' : 'light'),
              ],
            ),
          ),
        ),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                const Expanded(child: Text('Compact Density', style: TextStyle(fontSize: 16))),
                sem('toggle-density', Switch(value: compact, onChanged: toggleDensity), label: compact ? 'compact' : 'comfortable'),
              ],
            ),
          ),
        ),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Default Region', style: TextStyle(fontSize: 16)),
                const SizedBox(height: 8),
                Semantics(
                  identifier: 'select-default-region',
                  label: defaultRegion,
                  container: true,
                  child: DropdownButton<String>(
                    value: regions.contains(defaultRegion) ? defaultRegion : 'All',
                    isExpanded: true,
                    items: regions.map((r) => DropdownMenuItem(value: r, child: Text(r))).toList(),
                    onChanged: (v) { if (v != null) setRegion(v); },
                  ),
                ),
              ],
            ),
          ),
        ),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('About / Build Info', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                sem('about-season', Text('AppBench Season: ${seasonId.isEmpty ? '—' : seasonId}'), label: seasonId.isEmpty ? '—' : seasonId),
                const SizedBox(height: 4),
                Text('Fixture: $fixtureUrl', style: const TextStyle(fontSize: 12)),
                if (generatedAt.isNotEmpty) Text('Generated: $generatedAt', style: const TextStyle(fontSize: 12)),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
