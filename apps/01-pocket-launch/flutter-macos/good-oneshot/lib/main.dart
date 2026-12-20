import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;

import 'appbench_env.dart';

const kRegions = ['All', 'us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'];
const kMaxWindows = 3;

class ServiceItem {
  final String id, service, region, state, updatedAt;
  final num latencyMs, uptimePct;
  ServiceItem.fromJson(Map<String, dynamic> j)
      : id = '${j['id']}',
        service = '${j['service']}',
        region = '${j['region']}',
        state = '${j['state']}',
        updatedAt = '${j['updatedAt'] ?? ''}',
        latencyMs = (j['latencyMs'] as num?) ?? 0,
        uptimePct = (j['uptimePct'] as num?) ?? 0;
}

class StatusPayload {
  final String generatedAt, seasonId;
  final int operational, degraded, maintenance;
  final List<ServiceItem> items;
  StatusPayload.fromJson(Map<String, dynamic> j)
      : generatedAt = '${j['generatedAt'] ?? ''}',
        seasonId = '${j['seasonId'] ?? ''}',
        operational = ((j['summary']?['operational']) as num? ?? 0).toInt(),
        degraded = ((j['summary']?['degraded']) as num? ?? 0).toInt(),
        maintenance = ((j['summary']?['maintenance']) as num? ?? 0).toInt(),
        items = ((j['items'] as List?) ?? [])
            .map((e) => ServiceItem.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList();
}

class AppState extends ChangeNotifier {
  bool dark = false, compact = false, loading = false;
  String defaultRegion = 'All';
  String? error;
  StatusPayload? data;
  List<int> windows = [1];
  int _nextWindow = 2;

  String get baseUrl {
    final b = getFixtureBaseUrl();
    return b.endsWith('/') ? b.substring(0, b.length - 1) : b;
  }

  Future<void> loadPrefs() async {
    final t = await readPref('appbench_theme');
    final d = await readPref('appbench_density');
    final r = await readPref('appbench_region');
    dark = t == 'dark';
    compact = d == 'compact';
    if (r != null && kRegions.contains(r)) defaultRegion = r;
  }

  Future<void> fetch() async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      final res = await http.get(Uri.parse('$baseUrl/api/v1/pocket/status'),
          headers: {'X-AppBench-Run-Nonce': getRunNonce()});
      if (res.statusCode != 200) throw 'HTTP ${res.statusCode}';
      data = StatusPayload.fromJson(Map<String, dynamic>.from(jsonDecode(res.body) as Map));
    } catch (e) {
      error = 'Could not load status ($e)';
    }
    loading = false;
    notifyListeners();
  }

  void setDark(bool v) {
    dark = v;
    writePref('appbench_theme', v ? 'dark' : 'light');
    notifyListeners();
  }

  void setCompact(bool v) {
    compact = v;
    writePref('appbench_density', v ? 'compact' : 'comfortable');
    notifyListeners();
  }

  void setDefaultRegion(String r) {
    defaultRegion = r;
    writePref('appbench_region', r);
    notifyListeners();
  }

  void newWindow() {
    if (windows.length >= kMaxWindows) return;
    windows = [...windows, _nextWindow++];
    notifyListeners();
  }

  void closeWindow(int id) {
    windows = windows.where((w) => w != id).toList();
    notifyListeners();
  }
}

final app = AppState();

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  await app.loadPrefs();
  runApp(const PocketLaunchApp());
  app.fetch();
}

ThemeData buildTheme(bool dark) {
  final scheme = ColorScheme.fromSeed(
    seedColor: const Color(0xFF4F46E5),
    brightness: dark ? Brightness.dark : Brightness.light,
  ).copyWith(
    surface: dark ? const Color(0xFF181B22) : Colors.white,
    onSurface: dark ? const Color(0xFFF1F3F8) : const Color(0xFF14161C),
    onSurfaceVariant: dark ? const Color(0xFFB4BAC6) : const Color(0xFF4A5060),
  );
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: dark ? const Color(0xFF0E1015) : const Color(0xFFF4F5F9),
    dividerColor: dark ? const Color(0xFF2A2F3A) : const Color(0xFFE2E5EC),
  );
}

class PocketLaunchApp extends StatelessWidget {
  const PocketLaunchApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: app,
      builder: (context, _) {
        Widget home = const WindowHost();
        if (!kIsWeb && defaultTargetPlatform == TargetPlatform.macOS) {
          home = PlatformMenuBar(menus: [
            const PlatformMenu(label: 'PocketLaunch', menus: [
              PlatformProvidedMenuItem(type: PlatformProvidedMenuItemType.quit),
            ]),
            PlatformMenu(label: 'File', menus: [
              PlatformMenuItem(
                label: 'New Window',
                shortcut: const SingleActivator(LogicalKeyboardKey.keyN, meta: true),
                onSelected: app.windows.length < kMaxWindows ? app.newWindow : null,
              ),
            ]),
          ], child: home);
        }
        return MaterialApp(
          title: 'PocketLaunch',
          debugShowCheckedModeBanner: false,
          theme: buildTheme(false),
          darkTheme: buildTheme(true),
          themeMode: app.dark ? ThemeMode.dark : ThemeMode.light,
          home: CallbackShortcuts(
            bindings: {
              const SingleActivator(LogicalKeyboardKey.keyN, meta: true): app.newWindow,
              const SingleActivator(LogicalKeyboardKey.keyN, control: true): app.newWindow,
            },
            child: Focus(autofocus: true, child: home),
          ),
        );
      },
    );
  }
}

/// Hosts up to 3 independent shell windows sharing one process/runtime.
class WindowHost extends StatelessWidget {
  const WindowHost({super.key});

  @override
  Widget build(BuildContext context) {
    final ws = app.windows;
    return Scaffold(
      body: SafeArea(
        child: Row(children: [
          for (var i = 0; i < ws.length; i++) ...[
            if (i > 0) const VerticalDivider(width: 1),
            Expanded(
              child: Shell(
                key: ValueKey(ws[i]),
                primary: i == 0,
                windowId: ws[i],
              ),
            ),
          ],
        ]),
      ),
    );
  }
}

class Shell extends StatefulWidget {
  final bool primary;
  final int windowId;
  const Shell({super.key, required this.primary, required this.windowId});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  static const tabs = ['Overview', 'Activity', 'Settings'];
  static const icons = [Icons.dashboard_outlined, Icons.timeline, Icons.settings_outlined];
  int tab = 0, ping = 0, seq = 0;
  late String filter = app.defaultRegion;
  final List<String> log = [];

  void _log(String msg) => log.insert(0, '#${++seq}  $msg');

  void _setTab(int i) {
    if (i == tab) return;
    setState(() {
      _log('Tab → ${tabs[i]}');
      tab = i;
    });
  }

  String? _id(String id) => widget.primary ? id : null;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final body = ListenableBuilder(
      listenable: app,
      builder: (context, _) => switch (tab) {
        0 => _overview(context),
        1 => _activity(context),
        _ => _settings(context),
      },
    );
    return Semantics(
      identifier: _id('app-root'),
      label: 'PocketLaunch',
      container: true,
      child: LayoutBuilder(builder: (context, c) {
        final navButtons = [
          for (var i = 0; i < 3; i++)
            _NavButton(
              id: _id('tab-${tabs[i].toLowerCase()}'),
              label: tabs[i],
              icon: icons[i],
              selected: tab == i,
              onTap: () => _setTab(i),
            ),
        ];
        final closeBtn = widget.primary
            ? null
            : IconButton(
                tooltip: 'Close window',
                icon: const Icon(Icons.close),
                onPressed: () => app.closeWindow(widget.windowId),
              );
        if (c.maxWidth < 620) {
          return Column(children: [
            if (closeBtn != null)
              Row(children: [
                const SizedBox(width: 16),
                Expanded(child: Text('Window ${widget.windowId}', style: TextStyle(color: cs.onSurfaceVariant))),
                closeBtn,
              ]),
            Expanded(child: body),
            Material(
              color: cs.surface,
              child: SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 8),
                  child: Row(children: [for (final b in navButtons) Expanded(child: b)]),
                ),
              ),
            ),
          ]);
        }
        return Row(children: [
          Container(
            width: 200,
            color: cs.surface,
            padding: const EdgeInsets.fromLTRB(12, 20, 12, 12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Icon(Icons.rocket_launch, color: cs.primary),
                const SizedBox(width: 8),
                Expanded(
                  child: Text('PocketLaunch',
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: cs.onSurface)),
                ),
              ]),
              const SizedBox(height: 24),
              for (final b in navButtons) Padding(padding: const EdgeInsets.only(bottom: 4), child: b),
              const Spacer(),
              if (closeBtn != null)
                TextButton.icon(
                  onPressed: () => app.closeWindow(widget.windowId),
                  icon: const Icon(Icons.close),
                  label: Text('Close window ${widget.windowId}'),
                ),
            ]),
          ),
          const VerticalDivider(width: 1),
          Expanded(child: body),
        ]);
      }),
    );
  }

  // ---------------- Overview ----------------
  Widget _overview(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final d = app.data;
    final items = (d?.items ?? []).where((s) => filter == 'All' || s.region == filter).toList();
    final pad = app.compact ? 8.0 : 16.0;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('PocketLaunch',
                  style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
              if (d != null)
                Text('Generated ${d.generatedAt}', style: TextStyle(color: cs.onSurfaceVariant, fontSize: 13)),
            ]),
          ),
          Semantics(
            identifier: _id('btn-refresh'),
            label: 'Refresh',
            button: true,
            container: true,
            child: FilledButton.tonalIcon(
              onPressed: app.loading
                  ? null
                  : () {
                      setState(() => _log('Manual refresh'));
                      app.fetch();
                    },
              icon: app.loading
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.refresh),
              label: Text(app.loading ? 'Loading…' : 'Refresh'),
            ),
          ),
        ]),
        const SizedBox(height: 16),
        Wrap(spacing: 12, runSpacing: 12, children: [
          _kpi(context, 'kpi-operational', 'Operational', d?.operational, _pill('operational', context).$2),
          _kpi(context, 'kpi-degraded', 'Degraded', d?.degraded, _pill('degraded', context).$2),
          _kpi(context, 'kpi-maintenance', 'Maintenance', d?.maintenance, _pill('maintenance', context).$2),
        ]),
        const SizedBox(height: 16),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final r in kRegions)
            Semantics(
              identifier: _id('filter-region-${r == 'All' ? 'all' : r}'),
              label: r,
              button: true,
              selected: filter == r,
              container: true,
              child: ChoiceChip(
                label: Text(r),
                selected: filter == r,
                onSelected: (_) {
                  if (filter == r) return;
                  setState(() {
                    filter = r;
                    _log('Filter → $r');
                  });
                },
              ),
            ),
        ]),
        const SizedBox(height: 12),
        if (app.error != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(app.error!, style: TextStyle(color: cs.error)),
          ),
        Expanded(
          child: Semantics(
            identifier: _id('service-list'),
            label: 'Service list, ${items.length} services',
            container: true,
            child: d == null && app.loading
                ? const Center(child: CircularProgressIndicator())
                : items.isEmpty
                    ? Center(child: Text('No services in this region', style: TextStyle(color: cs.onSurfaceVariant)))
                    : ListView.builder(
                        padding: const EdgeInsets.only(bottom: 20),
                        itemCount: items.length,
                        itemBuilder: (context, i) => _row(context, items[i], pad),
                      ),
          ),
        ),
      ]),
    );
  }

  Widget _kpi(BuildContext context, String id, String label, int? n, Color accent) {
    final cs = Theme.of(context).colorScheme;
    return Container(
      constraints: const BoxConstraints(minWidth: 150),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: cs.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border(left: BorderSide(color: accent, width: 4)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Text(label, style: TextStyle(color: cs.onSurfaceVariant, fontSize: 13, fontWeight: FontWeight.w600)),
        const SizedBox(height: 4),
        Semantics(
          identifier: _id(id),
          label: n == null ? '—' : '$n',
          container: true,
          excludeSemantics: true,
          child: Text(n == null ? '—' : '$n',
              style: TextStyle(fontSize: 28, fontWeight: FontWeight.w700, color: cs.onSurface)),
        ),
      ]),
    );
  }

  (Color, Color) _pill(String state, BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return switch (state) {
      'operational' => dark
          ? (const Color(0xFF123D25), const Color(0xFF86EFAC))
          : (const Color(0xFFDCFCE7), const Color(0xFF166534)),
      'degraded' => dark
          ? (const Color(0xFF45300A), const Color(0xFFFCD34D))
          : (const Color(0xFFFEF3C7), const Color(0xFF92400E)),
      _ => dark
          ? (const Color(0xFF16305C), const Color(0xFF93C5FD))
          : (const Color(0xFFDBEAFE), const Color(0xFF1E40AF)),
    };
  }

  Widget _row(BuildContext context, ServiceItem s, double pad) {
    final cs = Theme.of(context).colorScheme;
    final (bg, fg) = _pill(s.state, context);
    final meta = TextStyle(color: cs.onSurfaceVariant, fontSize: 13);
    return Semantics(
      identifier: _id('service-row-${s.id}'),
      label: '${s.service}, ${s.region}, ${s.state}',
      container: true,
      child: Container(
        margin: EdgeInsets.only(bottom: app.compact ? 6 : 10),
        padding: EdgeInsets.symmetric(horizontal: 16, vertical: pad),
        decoration: BoxDecoration(
          color: cs.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: Theme.of(context).dividerColor),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(
              child: Text(s.service,
                  style: TextStyle(fontWeight: FontWeight.w600, fontSize: 15, color: cs.onSurface)),
            ),
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
              decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(99)),
              child: Text(s.state, style: TextStyle(color: fg, fontWeight: FontWeight.w700, fontSize: 12)),
            ),
          ]),
          SizedBox(height: app.compact ? 4 : 8),
          Wrap(spacing: 12, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(
                color: cs.primaryContainer,
                borderRadius: BorderRadius.circular(6),
              ),
              child: Text(s.region, style: TextStyle(color: cs.onPrimaryContainer, fontSize: 12)),
            ),
            Text('${s.latencyMs} ms', style: meta),
            Text('${s.uptimePct}%', style: meta),
            if (!app.compact) Text('Updated ${s.updatedAt}', style: meta),
          ]),
        ]),
      ),
    );
  }

  // ---------------- Activity ----------------
  Widget _activity(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Activity', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 16),
        _card(context, Wrap(
          spacing: 20,
          runSpacing: 12,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Semantics(
              identifier: _id('btn-ping-check'),
              label: 'Ping Check',
              button: true,
              container: true,
              child: FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size(140, 48)),
                onPressed: () => setState(() {
                  ping++;
                  _log('Ping check #$ping');
                }),
                icon: const Icon(Icons.wifi_tethering),
                label: const Text('Ping Check'),
              ),
            ),
            Row(mainAxisSize: MainAxisSize.min, children: [
              Text('Checks: ', style: TextStyle(color: cs.onSurfaceVariant, fontSize: 16)),
              Semantics(
                identifier: _id('ping-count'),
                label: '$ping',
                container: true,
                excludeSemantics: true,
                child: Text('$ping',
                    style: TextStyle(fontSize: 28, fontWeight: FontWeight.w700, color: cs.onSurface)),
              ),
            ]),
          ],
        )),
        const SizedBox(height: 16),
        Text('Session log', style: TextStyle(fontWeight: FontWeight.w600, color: cs.onSurfaceVariant)),
        const SizedBox(height: 8),
        Expanded(
          child: log.isEmpty
              ? Center(child: Text('No activity yet', style: TextStyle(color: cs.onSurfaceVariant)))
              : ListView.separated(
                  itemCount: log.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 6),
                  itemBuilder: (context, i) => _card(
                      context, Text(log[i], style: TextStyle(color: cs.onSurface)),
                      pad: app.compact ? 8 : 12),
                ),
        ),
      ]),
    );
  }

  Widget _card(BuildContext context, Widget child, {double pad = 16}) => Container(
        padding: EdgeInsets.all(pad),
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: Theme.of(context).dividerColor),
        ),
        child: child,
      );

  // ---------------- Settings ----------------
  Widget _settings(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final label = TextStyle(color: cs.onSurfaceVariant, fontSize: 13);
    final value = TextStyle(color: cs.onSurface, fontWeight: FontWeight.w600);
    return ListView(padding: const EdgeInsets.all(20), children: [
      Text('Settings', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
      const SizedBox(height: 16),
      _card(context, pad: 4, Column(children: [
        Semantics(
          identifier: _id('toggle-theme'),
          label: 'Dark mode',
          toggled: app.dark,
          container: true,
          child: SwitchListTile(
            title: const Text('Dark mode'),
            subtitle: Text(app.dark ? 'Dark theme active' : 'Light theme active'),
            value: app.dark,
            onChanged: (v) {
              setState(() => _log('Theme → ${v ? 'Dark' : 'Light'}'));
              app.setDark(v);
            },
          ),
        ),
        const Divider(height: 1),
        Semantics(
          identifier: _id('toggle-density'),
          label: 'Compact density',
          toggled: app.compact,
          container: true,
          child: SwitchListTile(
            title: const Text('Compact density'),
            subtitle: Text(app.compact ? 'Compact rows' : 'Comfortable rows'),
            value: app.compact,
            onChanged: (v) {
              setState(() => _log('Density → ${v ? 'Compact' : 'Comfortable'}'));
              app.setCompact(v);
            },
          ),
        ),
        const Divider(height: 1),
        ListTile(
          title: const Text('Default region'),
          trailing: Semantics(
            identifier: _id('select-default-region'),
            label: 'Default region ${app.defaultRegion}',
            container: true,
            child: DropdownButton<String>(
              value: app.defaultRegion,
              underline: const SizedBox(),
              items: [for (final r in kRegions) DropdownMenuItem(value: r, child: Text(r))],
              onChanged: (r) {
                if (r == null) return;
                setState(() {
                  filter = r;
                  _log('Default region → $r');
                });
                app.setDefaultRegion(r);
              },
            ),
          ),
        ),
      ])),
      const SizedBox(height: 20),
      Text('About / Build Info', style: TextStyle(fontWeight: FontWeight.w600, color: cs.onSurfaceVariant)),
      const SizedBox(height: 8),
      _card(context, Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('AppBench Season', style: label),
        Semantics(
          identifier: _id('about-season'),
          label: app.data?.seasonId ?? (app.loading ? 'Loading…' : 'Unavailable'),
          container: true,
          excludeSemantics: true,
          child: Text(app.data?.seasonId ?? (app.loading ? 'Loading…' : 'Unavailable'), style: value),
        ),
        const SizedBox(height: 12),
        Text('Fixture URL', style: label),
        SelectableText(app.baseUrl, style: value),
        if (app.data != null) ...[
          const SizedBox(height: 12),
          Text('Data generated', style: label),
          Text(app.data!.generatedAt, style: value),
        ],
        const SizedBox(height: 12),
        Text('Windows', style: label),
        Text('${app.windows.length} of $kMaxWindows open (⌘N for new window)', style: value),
      ])),
    ]);
  }
}

class _NavButton extends StatelessWidget {
  final String? id;
  final String label;
  final IconData icon;
  final bool selected;
  final VoidCallback onTap;
  const _NavButton({
    required this.id,
    required this.label,
    required this.icon,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final fg = selected ? cs.onPrimaryContainer : cs.onSurfaceVariant;
    return Semantics(
      identifier: id,
      label: label,
      button: true,
      selected: selected,
      container: true,
      excludeSemantics: true,
      child: Material(
        color: selected ? cs.primaryContainer : Colors.transparent,
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 44),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                Icon(icon, size: 20, color: fg),
                const SizedBox(width: 10),
                Flexible(
                  child: Text(label,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: fg, fontWeight: selected ? FontWeight.w700 : FontWeight.w500)),
                ),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
