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
        items = List.unmodifiable(((j['items'] as List?) ?? [])
            .map((e) => ServiceItem.fromJson(Map<String, dynamic>.from(e as Map))));
}

class Notifier extends ChangeNotifier {
  void ping() => notifyListeners();
}

/// `app` notifies for data/loading/density; themeN for theme; windowsN for windows.
class AppState extends ChangeNotifier {
  final themeN = Notifier(), windowsN = Notifier();
  final _client = http.Client();
  bool dark = false, compact = false, loading = false;
  String defaultRegion = 'All';
  String? error;
  StatusPayload? data;
  List<int> windows = const [1];
  int _nextWindow = 2;

  late final String baseUrl = () {
    final b = getFixtureBaseUrl();
    return b.endsWith('/') ? b.substring(0, b.length - 1) : b;
  }();

  Future<void> loadPrefs() async {
    final t = await readPref('appbench_theme');
    final d = await readPref('appbench_density');
    final r = await readPref('appbench_region');
    dark = t == 'dark';
    compact = d == 'compact';
    if (r != null && kRegions.contains(r)) defaultRegion = r;
  }

  Future<void> fetch() async {
    if (loading) return;
    loading = true;
    error = null;
    notifyListeners();
    try {
      final res = await _client.get(Uri.parse('$baseUrl/api/v1/pocket/status'),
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
    themeN.ping();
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
    windowsN.ping();
  }

  void closeWindow(int id) {
    windows = windows.where((w) => w != id).toList();
    windowsN.ping();
  }
}

final app = AppState();

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  // Fire the network request immediately, in parallel with prefs loading.
  app.fetch();
  await app.loadPrefs();
  runApp(const PocketLaunchApp());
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

final _themes = <bool, ThemeData>{};
ThemeData themeFor(bool dark) => _themes[dark] ??= buildTheme(dark);

final bool _isMac = !kIsWeb && defaultTargetPlatform == TargetPlatform.macOS;

void _newWindow() => app.newWindow();

final Map<ShortcutActivator, VoidCallback> _shortcuts = {
  const SingleActivator(LogicalKeyboardKey.keyN, meta: true): _newWindow,
  const SingleActivator(LogicalKeyboardKey.keyN, control: true): _newWindow,
};

class PocketLaunchApp extends StatelessWidget {
  const PocketLaunchApp({super.key});

  @override
  Widget build(BuildContext context) {
    final home = CallbackShortcuts(
      bindings: _shortcuts,
      child: const Focus(autofocus: true, child: WindowHost()),
    );
    return ListenableBuilder(
      listenable: app.themeN,
      builder: (context, child) => MaterialApp(
        title: 'PocketLaunch',
        debugShowCheckedModeBanner: false,
        theme: themeFor(app.dark),
        home: child,
      ),
      child: home,
    );
  }
}

/// Hosts up to 3 independent shell windows sharing one process/runtime.
class WindowHost extends StatelessWidget {
  const WindowHost({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: app.windowsN,
      builder: (context, _) {
        final ws = app.windows;
        Widget body = Scaffold(
          body: SafeArea(
            child: Row(children: [
              for (var i = 0; i < ws.length; i++) ...[
                if (i > 0) const VerticalDivider(width: 1),
                Expanded(child: Shell(key: ValueKey(ws[i]), primary: i == 0, windowId: ws[i])),
              ],
            ]),
          ),
        );
        if (_isMac) {
          body = PlatformMenuBar(menus: [
            const PlatformMenu(label: 'PocketLaunch', menus: [
              PlatformProvidedMenuItem(type: PlatformProvidedMenuItemType.quit),
            ]),
            PlatformMenu(label: 'File', menus: [
              PlatformMenuItem(
                label: 'New Window',
                shortcut: const SingleActivator(LogicalKeyboardKey.keyN, meta: true),
                onSelected: ws.length < kMaxWindows ? app.newWindow : null,
              ),
            ]),
          ], child: body);
        }
        return body;
      },
    );
  }
}

(Color, Color) pillColors(String state, bool dark) => switch (state) {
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
  final List<String> log = []; // appended; rendered newest-first

  void _log(String msg) => log.add('#${++seq}  $msg');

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
        final close = widget.primary ? null : () => app.closeWindow(widget.windowId);
        if (c.maxWidth < 620) {
          return Column(children: [
            if (close != null)
              Row(children: [
                const SizedBox(width: 16),
                Expanded(child: Text('Window ${widget.windowId}', style: TextStyle(color: cs.onSurfaceVariant))),
                IconButton(tooltip: 'Close window', icon: const Icon(Icons.close), onPressed: close),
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
              if (close != null)
                TextButton.icon(
                  onPressed: close,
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
    final theme = Theme.of(context);
    final cs = theme.colorScheme;
    final dark = theme.brightness == Brightness.dark;
    final d = app.data;
    final all = d?.items ?? const <ServiceItem>[];
    final items = filter == 'All' ? all : all.where((s) => s.region == filter).toList(growable: false);
    final compact = app.compact;
    final rowStyle = _RowStyle(
      cs: cs,
      dark: dark,
      divider: theme.dividerColor,
      compact: compact,
      meta: TextStyle(color: cs.onSurfaceVariant, fontSize: 13),
      title: TextStyle(fontWeight: FontWeight.w600, fontSize: 15, color: cs.onSurface),
      region: TextStyle(color: cs.onPrimaryContainer, fontSize: 12),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('PocketLaunch', style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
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
          _kpi(cs, 'kpi-operational', 'Operational', d?.operational, pillColors('operational', dark).$2),
          _kpi(cs, 'kpi-degraded', 'Degraded', d?.degraded, pillColors('degraded', dark).$2),
          _kpi(cs, 'kpi-maintenance', 'Maintenance', d?.maintenance, pillColors('maintenance', dark).$2),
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
                        itemBuilder: (context, i) => _ServiceRow(
                          key: ValueKey(items[i].id),
                          s: items[i],
                          st: rowStyle,
                          semId: _id('service-row-${items[i].id}'),
                        ),
                      ),
          ),
        ),
      ]),
    );
  }

  Widget _kpi(ColorScheme cs, String id, String label, int? n, Color accent) {
    final txt = n == null ? '—' : '$n';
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
          label: txt,
          container: true,
          excludeSemantics: true,
          child: Text(txt, style: TextStyle(fontSize: 28, fontWeight: FontWeight.w700, color: cs.onSurface)),
        ),
      ]),
    );
  }

  // ---------------- Activity ----------------
  Widget _activity(BuildContext context) {
    final theme = Theme.of(context);
    final cs = theme.colorScheme;
    final entryStyle = TextStyle(color: cs.onSurface);
    final pad = app.compact ? 8.0 : 12.0;
    final n = log.length;
    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Activity', style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 16),
        _card(theme, Wrap(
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
                child: Text('$ping', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w700, color: cs.onSurface)),
              ),
            ]),
          ],
        )),
        const SizedBox(height: 16),
        Text('Session log', style: TextStyle(fontWeight: FontWeight.w600, color: cs.onSurfaceVariant)),
        const SizedBox(height: 8),
        Expanded(
          child: n == 0
              ? Center(child: Text('No activity yet', style: TextStyle(color: cs.onSurfaceVariant)))
              : ListView.separated(
                  itemCount: n,
                  separatorBuilder: (_, _) => const SizedBox(height: 6),
                  itemBuilder: (context, i) => _card(theme, Text(log[n - 1 - i], style: entryStyle), pad: pad),
                ),
        ),
      ]),
    );
  }

  Widget _card(ThemeData theme, Widget child, {double pad = 16}) => Container(
        padding: EdgeInsets.all(pad),
        decoration: BoxDecoration(
          color: theme.colorScheme.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: theme.dividerColor),
        ),
        child: child,
      );

  // ---------------- Settings ----------------
  Widget _settings(BuildContext context) {
    final theme = Theme.of(context);
    final cs = theme.colorScheme;
    final label = TextStyle(color: cs.onSurfaceVariant, fontSize: 13);
    final value = TextStyle(color: cs.onSurface, fontWeight: FontWeight.w600);
    final season = app.data?.seasonId ?? (app.loading ? 'Loading…' : 'Unavailable');
    return ListView(padding: const EdgeInsets.all(20), children: [
      Text('Settings', style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
      const SizedBox(height: 16),
      _card(theme, pad: 4, Column(children: [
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
      _card(theme, Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('AppBench Season', style: label),
        Semantics(
          identifier: _id('about-season'),
          label: season,
          container: true,
          excludeSemantics: true,
          child: Text(season, style: value),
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

class _RowStyle {
  final ColorScheme cs;
  final bool dark, compact;
  final Color divider;
  final TextStyle meta, title, region;
  const _RowStyle({
    required this.cs,
    required this.dark,
    required this.compact,
    required this.divider,
    required this.meta,
    required this.title,
    required this.region,
  });
}

class _ServiceRow extends StatelessWidget {
  final ServiceItem s;
  final _RowStyle st;
  final String? semId;
  const _ServiceRow({super.key, required this.s, required this.st, required this.semId});

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = pillColors(s.state, st.dark);
    final compact = st.compact;
    return Semantics(
      identifier: semId,
      label: '${s.service}, ${s.region}, ${s.state}',
      container: true,
      child: Container(
        margin: EdgeInsets.only(bottom: compact ? 6 : 10),
        padding: EdgeInsets.symmetric(horizontal: 16, vertical: compact ? 8 : 16),
        decoration: BoxDecoration(
          color: st.cs.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: st.divider),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Text(s.service, style: st.title)),
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
              decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(99)),
              child: Text(s.state, style: TextStyle(color: fg, fontWeight: FontWeight.w700, fontSize: 12)),
            ),
          ]),
          SizedBox(height: compact ? 4 : 8),
          Wrap(spacing: 12, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(color: st.cs.primaryContainer, borderRadius: BorderRadius.circular(6)),
              child: Text(s.region, style: st.region),
            ),
            Text('${s.latencyMs} ms', style: st.meta),
            Text('${s.uptimePct}%', style: st.meta),
            if (!compact) Text('Updated ${s.updatedAt}', style: st.meta),
          ]),
        ]),
      ),
    );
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
