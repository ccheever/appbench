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

class PocketLaunchApp extends StatefulWidget {
  const PocketLaunchApp({super.key});
  @override
  State<PocketLaunchApp> createState() => _PocketLaunchAppState();
}

class _PocketLaunchAppState extends State<PocketLaunchApp> {
  bool dark = false;
  bool compact = false;
  bool loaded = false;
  int tab = 0;
  String selectedRegion = 'All';
  String defaultRegion = 'All';
  Map<String, dynamic> summary = {'operational': 0, 'degraded': 0, 'maintenance': 0};
  List<dynamic> items = [];
  String seasonId = '';
  String generatedAt = '';
  bool loading = false;
  String? error;
  int pingCount = 0;
  int seq = 0;
  List<String> log = [];

  final regions = const ['All', 'us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'];

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    try {
      final t = await readPref('appbench_theme');
      if (t == 'dark') dark = true;
      if (t == 'light') dark = false;
      final r = await readPref('appbench_region');
      if (r != null && r.isNotEmpty) {
        selectedRegion = r;
        defaultRegion = r;
      }
      final d = await readPref('appbench_density');
      if (d == 'compact') compact = true;
    } catch (_) {}
    setState(() => loaded = true);
    await fetchStatus(first: true);
  }

  void _addLog(String s) {
    seq++;
    setState(() => log.insert(0, '#$seq $s'));
  }

  Future<void> fetchStatus({bool first = false}) async {
    setState(() { loading = true; error = null; });
    try {
      final base = getFixtureBaseUrl();
      final uri = Uri.parse('$base/api/v1/pocket/status');
      final resp = await http.get(uri, headers: {'X-AppBench-Run-Nonce': getRunNonce()});
      if (resp.statusCode != 200) throw Exception('HTTP ${resp.statusCode}');
      final data = json.decode(resp.body) as Map<String, dynamic>;
      setState(() {
        summary = Map<String, dynamic>.from(data['summary'] as Map);
        items = List<dynamic>.from(data['items'] as List);
        seasonId = '${data['seasonId'] ?? ''}';
        generatedAt = '${data['generatedAt'] ?? ''}';
        loading = false;
      });
      if (!first) _addLog('Manual refresh (server: $generatedAt)');
    } catch (e) {
      setState(() { loading = false; error = '$e'; });
    }
  }

  void setDark(bool v) {
    setState(() => dark = v);
    _addLog('Theme -> ${v ? 'dark' : 'light'}');
    try { writePref('appbench_theme', v ? 'dark' : 'light'); } catch (_) {}
  }

  void setCompact(bool v) {
    setState(() => compact = v);
    _addLog('Density -> ${v ? 'compact' : 'comfortable'}');
    try { writePref('appbench_density', v ? 'compact' : 'comfortable'); } catch (_) {}
  }

  void setRegion(String r) {
    setState(() => selectedRegion = r);
    _addLog('Filter -> $r');
  }

  void setDefaultRegion(String r) {
    setState(() { defaultRegion = r; selectedRegion = r; });
    _addLog('Default region -> $r');
    try { writePref('appbench_region', r); } catch (_) {}
  }

  void switchTab(int i) {
    if (tab == i) return;
    setState(() => tab = i);
    _addLog('Tab -> ${['overview', 'activity', 'settings'][i]}');
  }

  void ping() {
    setState(() => pingCount++);
    _addLog('Ping check #$pingCount');
  }

  List<dynamic> get filtered {
    if (selectedRegion == 'All') return items;
    return items.where((e) => '${e['region']}' == selectedRegion).toList();
  }

  @override
  Widget build(BuildContext context) {
    final lightScheme = ColorScheme.fromSeed(seedColor: Colors.indigo, brightness: Brightness.light);
    final darkScheme = ColorScheme.fromSeed(seedColor: Colors.indigo, brightness: Brightness.dark);
    return MaterialApp(
      title: 'PocketLaunch',
      theme: ThemeData(colorScheme: lightScheme, useMaterial3: true),
      darkTheme: ThemeData(colorScheme: darkScheme, useMaterial3: true),
      themeMode: dark ? ThemeMode.dark : ThemeMode.light,
      home: Semantics(
        identifier: 'app-root',
        label: 'PocketLaunch root',
        container: true,
        child: Scaffold(
          appBar: AppBar(title: const Text('PocketLaunch')),
          body: !loaded
              ? const Center(child: CircularProgressIndicator())
              : Column(
                  children: [
                    Expanded(child: _body()),
                    _tabBar(),
                  ],
                ),
        ),
      ),
    );
  }

  Widget _tabBar() {
    Widget btn(String id, String label, int i, IconData icon) {
      final sel = tab == i;
      return Expanded(
        child: Semantics(
          identifier: id,
          label: label,
          button: true,
          container: true,
          child: InkWell(
            onTap: () => switchTab(i),
            child: Container(
              padding: const EdgeInsets.symmetric(vertical: 12),
              decoration: BoxDecoration(
                color: sel ? Theme.of(context).colorScheme.primaryContainer : Colors.transparent,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(icon, size: 22),
                  Text(label, style: const TextStyle(fontSize: 12)),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return Container(
      decoration: BoxDecoration(border: Border(top: BorderSide(color: Colors.grey.shade400))),
      child: Row(
        children: [
          btn('tab-overview', 'Overview', 0, Icons.dashboard),
          btn('tab-activity', 'Activity', 1, Icons.list_alt),
          btn('tab-settings', 'Settings', 2, Icons.settings),
        ],
      ),
    );
  }

  Widget _body() {
    if (tab == 1) return _activity();
    if (tab == 2) return _settings();
    return _overview();
  }

  Widget _overview() {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: _kpi('kpi-operational', 'Operational', '${summary['operational'] ?? 0}', Colors.green)),
              const SizedBox(width: 8),
              Expanded(child: _kpi('kpi-degraded', 'Degraded', '${summary['degraded'] ?? 0}', Colors.orange)),
              const SizedBox(width: 8),
              Expanded(child: _kpi('kpi-maintenance', 'Maintenance', '${summary['maintenance'] ?? 0}', Colors.blue)),
            ],
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            children: regions.map((r) {
              final id = r == 'All' ? 'filter-region-all' : 'filter-region-$r';
              final sel = selectedRegion == r;
              return Semantics(
                identifier: id,
                label: r,
                button: true,
                container: true,
                child: ChoiceChip(
                  label: Text(r),
                  selected: sel,
                  onSelected: (_) => setRegion(r),
                ),
              );
            }).toList(),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: Text('Updated: $generatedAt', style: const TextStyle(fontSize: 12)),
              ),
              Semantics(
                identifier: 'btn-refresh',
                label: 'Refresh',
                button: true,
                container: true,
                child: ElevatedButton.icon(
                  onPressed: loading ? null : () => fetchStatus(),
                  icon: loading
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.refresh, size: 18),
                  label: const Text('Refresh'),
                ),
              ),
            ],
          ),
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text('Error: $error', style: const TextStyle(color: Colors.red)),
            ),
          const SizedBox(height: 8),
          Semantics(
            identifier: 'service-list',
            label: 'service list',
            container: true,
            child: Column(
              children: filtered.map((e) => _row(e)).toList(),
            ),
          ),
        ],
      ),
    );
  }

  Widget _kpi(String id, String title, String value, Color c) {
    return Semantics(
      identifier: id,
      label: value,
      container: true,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            children: [
              Text(title, style: const TextStyle(fontSize: 12)),
              Text(value, style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold, color: c)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _row(dynamic e) {
    final id = '${e['id']}';
    final state = '${e['state']}';
    Color pill = state == 'operational' ? Colors.green : state == 'degraded' ? Colors.orange : Colors.blue;
    final pad = compact ? 6.0 : 14.0;
    return Semantics(
      identifier: 'service-row-$id',
      label: '${e['service']} $state',
      container: true,
      child: Card(
        margin: const EdgeInsets.symmetric(vertical: 4),
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 12, vertical: pad),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(child: Text('${e['service']}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15))),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(color: pill, borderRadius: BorderRadius.circular(12)),
                    child: Text(state, style: const TextStyle(color: Colors.white, fontSize: 12)),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Wrap(
                spacing: 8,
                children: [
                  Chip(label: Text('${e['region']}', style: const TextStyle(fontSize: 12))),
                  Text('${e['latencyMs']} ms'),
                  Text('${e['uptimePct']}%'),
                ],
              ),
              Text('updated: ${e['updatedAt']}', style: const TextStyle(fontSize: 11, color: Colors.grey)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _activity() {
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Semantics(
                identifier: 'ping-count',
                label: '$pingCount',
                container: true,
                child: Text('Checks: $pingCount', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
              ),
              const SizedBox(width: 12),
              Semantics(
                identifier: 'btn-ping-check',
                label: 'Ping Check',
                button: true,
                container: true,
                child: ElevatedButton(
                  onPressed: ping,
                  child: const Text('Ping Check'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          const Text('Activity Log', style: TextStyle(fontWeight: FontWeight.bold)),
          const SizedBox(height: 8),
          Expanded(
            child: log.isEmpty
                ? const Text('No activity yet.')
                : ListView.builder(
                    itemCount: log.length,
                    itemBuilder: (_, i) => Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Text(log[i]),
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _settings() {
    String base = '';
    try { base = getFixtureBaseUrl(); } catch (_) {}
    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            identifier: 'toggle-theme',
            label: dark ? 'dark' : 'light',
            container: true,
            child: SwitchListTile(
              title: Text('Dark theme (${dark ? 'dark' : 'light'})'),
              value: dark,
              onChanged: setDark,
            ),
          ),
          Semantics(
            identifier: 'toggle-density',
            label: compact ? 'compact' : 'comfortable',
            container: true,
            child: SwitchListTile(
              title: Text('Compact density (${compact ? 'compact' : 'comfortable'})'),
              value: compact,
              onChanged: setCompact,
            ),
          ),
          const SizedBox(height: 8),
          Semantics(
            identifier: 'select-default-region',
            label: defaultRegion,
            container: true,
            child: Row(
              children: [
                const Text('Default region: '),
                DropdownButton<String>(
                  value: regions.contains(defaultRegion) ? defaultRegion : 'All',
                  items: regions.map((r) => DropdownMenuItem(value: r, child: Text(r))).toList(),
                  onChanged: (v) { if (v != null) setDefaultRegion(v); },
                ),
              ],
            ),
          ),
          const Divider(height: 32),
          const Text('About / Build Info', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          const SizedBox(height: 8),
          Semantics(
            identifier: 'about-season',
            label: seasonId.isEmpty ? 'unknown' : seasonId,
            container: true,
            child: Text('AppBench Season: ${seasonId.isEmpty ? 'unknown' : seasonId}'),
          ),
          const SizedBox(height: 4),
          Text('Fixture URL: $base'),
          Text('Generated: $generatedAt'),
        ],
      ),
    );
  }
}
