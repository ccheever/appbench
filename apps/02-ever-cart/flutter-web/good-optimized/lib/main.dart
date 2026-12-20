import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:http/http.dart' as http;

import 'appbench_env.dart';

// ───────────── Networking helpers ─────────────

final String kBase = _trim(getFixtureBaseUrl());
String _trim(String s) => s.endsWith('/') ? s.substring(0, s.length - 1) : s;
final Map<String, String> kHeaders = {'X-AppBench-Run-Nonce': getRunNonce()};
final String kNonceQ = 'nonce=${Uri.encodeComponent(getRunNonce())}';
const kAngles = ['main', 'angle-2', 'angle-3'];
const kSorts = [
  ('featured', 'Featured'),
  ('price_asc', 'Price: Low→High'),
  ('price_desc', 'Price: High→Low'),
  ('rating', 'Rating'),
];

String assetUrl(String path, {int? size}) {
  final p = path.startsWith('http') ? path : '$kBase$path';
  final sep = p.contains('?') ? '&' : '?';
  return '$p$sep${size != null ? 'size=$size&' : ''}$kNonceQ';
}

String productImage(String id, int angle, int size) =>
    assetUrl('/assets/product/$id/${kAngles[angle]}.bmp', size: size);

Future<dynamic> apiGet(String path, [Map<String, String>? q]) async {
  final uri = Uri.parse('$kBase$path').replace(queryParameters: q);
  final r = await http.get(uri, headers: kHeaders);
  if (r.statusCode != 200) throw Exception('HTTP ${r.statusCode}');
  return jsonDecode(r.body);
}

final _thousands = RegExp(r'\B(?=(\d{3})+(?!\d))');
String money(int cents) {
  final neg = cents < 0;
  cents = cents.abs();
  final d = (cents ~/ 100).toString().replaceAllMapped(_thousands, (_) => ',');
  return '${neg ? '-' : ''}\$$d.${(cents % 100).toString().padLeft(2, '0')}';
}

Color _hex(Object? h) {
  try {
    return Color(int.parse('FF${(h as String).replaceFirst('#', '')}', radix: 16));
  } catch (_) {
    return const Color(0xFF2563EB);
  }
}

/// Semantic node carrying the test identifier AND the action itself.
Widget tid(String id, Widget child,
        {String? label, VoidCallback? onTap, bool button = false, bool? selected, bool exclude = true}) =>
    Semantics(
      identifier: id,
      container: true,
      label: label,
      button: button || onTap != null ? true : null,
      selected: selected,
      onTap: onTap,
      child: exclude ? ExcludeSemantics(child: child) : child,
    );

// ───────────── Models ─────────────

class Product {
  final String id, sku, title, brand, category, summary, description;
  final String? badge;
  final int priceCents, reviewCount;
  final double rating;
  final bool inStock;
  final List<MapEntry<String, String>> specs;
  final Color accent;

  Product.fromJson(Map<String, dynamic> j)
      : id = '${j['id']}',
        sku = '${j['sku'] ?? ''}',
        title = '${j['title'] ?? ''}',
        brand = '${j['brand'] ?? ''}',
        category = '${j['category'] ?? ''}',
        summary = '${j['summary'] ?? ''}',
        description = '${j['description'] ?? ''}',
        badge = (j['badge'] is String && (j['badge'] as String).isNotEmpty) ? j['badge'] : null,
        priceCents = (j['priceCents'] as num? ?? 0).toInt(),
        reviewCount = (j['reviewCount'] as num? ?? 0).toInt(),
        rating = (j['rating'] as num? ?? 0).toDouble(),
        inStock = j['inStock'] != false,
        specs = ((j['specs'] as List?) ?? [])
            .map((s) => MapEntry('${s['label']}', '${s['value']}'))
            .toList(),
        accent = _hex(j['accentHex']);
}

class StoreConfig {
  final double taxRate;
  final String discountCode, featuredCategory, heroTitle, heroSubtitle, heroImage;
  final num discountPct;
  final List<String> categories;

  StoreConfig.fromJson(Map<String, dynamic> j)
      : taxRate = (j['taxRate'] as num? ?? 0).toDouble(),
        discountCode = '${j['discountCode'] ?? ''}',
        discountPct = j['discountPct'] as num? ?? 0,
        featuredCategory = '${j['featuredCategory'] ?? 'Audio'}',
        categories = ((j['categories'] as List?) ??
                ['All', 'Audio', 'Keyboards', 'Displays', 'Lighting', 'Travel', 'Wearables'])
            .map((e) => '$e')
            .toList(),
        heroTitle = '${j['heroBanner']?['title'] ?? 'EverCart'}',
        heroSubtitle = '${j['heroBanner']?['subtitle'] ?? ''}',
        heroImage = '${j['heroBanner']?['imageUrl'] ?? '/assets/product/prod_0001/main.bmp'}';
}

class CartLine {
  final Product p;
  int qty;
  CartLine(this.p, this.qty);
}

class Store extends ChangeNotifier {
  StoreConfig? config;
  final Map<String, CartLine> lines = {};
  String? promo, orderId, error;
  int? orderTotal;
  bool busy = false;

  int get count => lines.values.fold(0, (a, l) => a + l.qty);
  int get subtotal => lines.values.fold(0, (a, l) => a + l.p.priceCents * l.qty);
  int get discount =>
      promo == null || config == null ? 0 : (subtotal * config!.discountPct / 100).round();
  int get tax => config == null ? 0 : ((subtotal - discount) * config!.taxRate).round();
  int get total => subtotal - discount + tax;

  void add(Product p, int q) {
    final l = lines[p.id];
    if (l == null) {
      lines[p.id] = CartLine(p, q);
    } else {
      l.qty += q;
    }
    orderId = null;
    notifyListeners();
  }

  void setQty(String id, int q) {
    if (q <= 0) {
      lines.remove(id);
    } else {
      lines[id]?.qty = q;
    }
    notifyListeners();
  }

  bool applyPromo(String code) {
    final c = config;
    if (c == null ||
        c.discountCode.isEmpty ||
        code.trim().toUpperCase() != c.discountCode.toUpperCase()) {
      return false;
    }
    promo = c.discountCode;
    notifyListeners();
    return true;
  }

  Future<void> checkout() async {
    busy = true;
    error = null;
    notifyListeners();
    try {
      final r = await http.post(
        Uri.parse('$kBase/api/v1/evercart/checkout'),
        headers: {...kHeaders, 'Content-Type': 'application/json'},
        body: jsonEncode({
          'items': lines.values.map((l) => {'productId': l.p.id, 'quantity': l.qty}).toList(),
          if (promo != null) 'promoCode': promo,
        }),
      );
      if (r.statusCode >= 300) throw Exception('HTTP ${r.statusCode}');
      final j = jsonDecode(r.body);
      orderId = '${j['orderId']}';
      orderTotal = (j['totalCents'] as num?)?.toInt();
      lines.clear();
      promo = null;
    } catch (e) {
      error = 'Checkout failed: $e';
    } finally {
      busy = false;
      notifyListeners();
    }
  }
}

// ───────────── App ─────────────

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  PaintingBinding.instance.imageCache
    ..maximumSizeBytes = 64 << 20
    ..maximumSize = 200;
  runApp(const EverCartApp());
}

class EverCartApp extends StatefulWidget {
  const EverCartApp({super.key});
  @override
  State<EverCartApp> createState() => _EverCartAppState();
}

class _EverCartAppState extends State<EverCartApp> {
  final store = Store();
  bool dark = false;
  late final light = _theme(Brightness.light), darkT = _theme(Brightness.dark);

  @override
  void initState() {
    super.initState();
    try {
      Future<Object?>.value(readPref('appbench_theme')).then((v) {
        if (mounted && (v == 'dark') != dark) setState(() => dark = v == 'dark');
      });
    } catch (_) {}
  }

  void _toggle() {
    setState(() => dark = !dark);
    writePref('appbench_theme', dark ? 'dark' : 'light');
  }

  static ThemeData _theme(Brightness b) {
    final cs = ColorScheme.fromSeed(seedColor: const Color(0xFF2563EB), brightness: b);
    final isDark = b == Brightness.dark;
    return ThemeData(
      colorScheme: cs,
      scaffoldBackgroundColor: isDark ? const Color(0xFF0B1120) : const Color(0xFFF5F6FA),
      appBarTheme: AppBarTheme(
        backgroundColor: isDark ? const Color(0xFF0F172A) : Colors.white,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 1,
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        margin: EdgeInsets.zero,
        color: isDark ? const Color(0xFF151C2E) : Colors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: cs.outlineVariant.withValues(alpha: isDark ? 0.4 : 0.6)),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'EverCart',
        debugShowCheckedModeBanner: false,
        theme: light,
        darkTheme: darkT,
        themeMode: dark ? ThemeMode.dark : ThemeMode.light,
        home: Storefront(store: store, dark: dark, onToggleTheme: _toggle),
      );
}

void openCart(BuildContext context, Store store) => showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      constraints: const BoxConstraints(maxWidth: 640),
      builder: (_) => CartSheet(store: store),
    );

void _snack(BuildContext context, String msg) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
        content: Text(msg),
        behavior: SnackBarBehavior.floating,
        duration: const Duration(milliseconds: 1400)));
}

// ───────────── Shared widgets ─────────────

class NetImage extends StatelessWidget {
  const NetImage(this.url, {super.key, required this.accent});
  final String url;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    final bg = accent.withValues(alpha: 0.12);
    return Image.network(
      url,
      headers: kHeaders,
      fit: BoxFit.cover,
      width: double.infinity,
      height: double.infinity,
      gaplessPlayback: true,
      filterQuality: FilterQuality.medium,
      frameBuilder: (c, child, frame, sync) => frame == null && !sync
          ? ColoredBox(
              color: bg,
              child: Center(
                  child: Icon(Icons.image_outlined, color: accent.withValues(alpha: 0.45))))
          : child,
      errorBuilder: (c, e, s) => ColoredBox(
          color: bg, child: Center(child: Icon(Icons.broken_image_outlined, color: accent))),
    );
  }
}

class BadgePill extends StatelessWidget {
  const BadgePill(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (text) {
      'Featured' => (const Color(0xFF4F46E5), Colors.white),
      'New' => (const Color(0xFF047857), Colors.white),
      'Best Seller' => (const Color(0xFFF59E0B), const Color(0xFF1F1300)),
      _ => (const Color(0xFF1F2937), Colors.white),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
      child: Text(text,
          style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: .3)),
    );
  }
}

class Stars extends StatelessWidget {
  const Stars(this.p, {super.key});
  final Product p;
  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return Row(mainAxisSize: MainAxisSize.min, children: [
      const Icon(Icons.star_rounded, size: 16, color: Color(0xFFF59E0B)),
      const SizedBox(width: 2),
      Text(p.rating.toStringAsFixed(1),
          style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
      Text(' (${p.reviewCount})', style: TextStyle(fontSize: 12.5, color: muted)),
    ]);
  }
}

class CartButton extends StatelessWidget {
  const CartButton({super.key, required this.store, this.withIds = true});
  final Store store;
  final bool withIds;
  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return ListenableBuilder(
      listenable: store,
      builder: (context, _) {
        final n = store.count;
        void open() => openCart(context, store);
        Widget badge = Container(
          constraints: const BoxConstraints(minWidth: 18),
          padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
          decoration: BoxDecoration(
              color: n > 0 ? cs.error : cs.outline, borderRadius: BorderRadius.circular(999)),
          child: Text('$n',
              textAlign: TextAlign.center,
              style: TextStyle(color: cs.onError, fontSize: 11, fontWeight: FontWeight.w700)),
        );
        Widget btn = IconButton(
            tooltip: 'Open cart',
            onPressed: open,
            icon: const Icon(Icons.shopping_bag_outlined));
        if (withIds) {
          badge = tid('cart-badge', badge, label: '$n');
          btn = tid('btn-open-cart', btn, label: 'Open cart', onTap: open);
        }
        return Stack(clipBehavior: Clip.none, alignment: Alignment.center, children: [
          btn,
          Positioned(right: 0, top: 2, child: IgnorePointer(child: badge)),
        ]);
      },
    );
  }
}

// ───────────── Storefront ─────────────

class Storefront extends StatefulWidget {
  const Storefront(
      {super.key, required this.store, required this.dark, required this.onToggleTheme});
  final Store store;
  final bool dark;
  final VoidCallback onToggleTheme;
  @override
  State<Storefront> createState() => _StorefrontState();
}

class _StorefrontState extends State<Storefront> {
  final _scroll = ScrollController();
  final _search = TextEditingController();
  final _sortKey = GlobalKey<PopupMenuButtonState<String>>();
  final List<Product> products = [];
  final Set<String> ids = {};
  StoreConfig? config;
  String? configError, pageError;
  String category = 'All', query = '', sort = 'featured';
  int offset = 0, total = 0, _gen = 0;
  bool hasMore = true, loading = false;
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(_maybeLoadMore);
    _init();
  }

  @override
  void dispose() {
    _scroll.dispose();
    _search.dispose();
    _debounce?.cancel();
    super.dispose();
  }

  Future<void> _init() async {
    setState(() => configError = null);
    try {
      final c = StoreConfig.fromJson(await apiGet('/api/v1/evercart/config'));
      widget.store.config = c;
      config = c;
      _load(reset: true);
    } catch (e) {
      setState(() => configError = '$e');
    }
  }

  void _maybeLoadMore() {
    if (!loading && hasMore && _scroll.hasClients && _scroll.position.extentAfter < 1200) _load();
  }

  Future<void> _load({bool reset = false}) async {
    if (reset) {
      _gen++;
      products.clear();
      ids.clear();
      offset = 0;
      total = 0;
      hasMore = true;
      loading = false;
      pageError = null;
      if (_scroll.hasClients) _scroll.jumpTo(0);
    }
    if (loading || !hasMore) return;
    final gen = _gen;
    setState(() => loading = true);
    try {
      final j = await apiGet('/api/v1/evercart/products', {
        'offset': '$offset',
        'limit': '40',
        if (category != 'All') 'category': category,
        if (query.isNotEmpty) 'q': query,
        'sort': sort,
      });
      if (gen != _gen) return;
      final items = ((j['items'] as List?) ?? []).map((e) => Product.fromJson(e)).toList();
      for (final p in items) {
        if (ids.add(p.id)) products.add(p);
      }
      offset += items.length;
      total = (j['total'] as num? ?? products.length).toInt();
      hasMore = j['hasMore'] == true && items.isNotEmpty;
      pageError = null;
    } catch (e) {
      if (gen == _gen) pageError = '$e';
    } finally {
      if (gen == _gen && mounted) {
        setState(() => loading = false);
        if (pageError == null) {
          WidgetsBinding.instance.addPostFrameCallback((_) => _maybeLoadMore());
        }
      }
    }
  }

  void _selectCat(String c) {
    if (c == category) return;
    setState(() => category = c);
    _load(reset: true);
  }

  void _onSearch(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      if (v.trim() == query) return;
      setState(() => query = v.trim());
      _load(reset: true);
    });
  }

  void _openPdp(Product p) => Navigator.of(context)
      .push(MaterialPageRoute(builder: (_) => PdpScreen(product: p, store: widget.store)));

  void _quickAdd(Product p) {
    widget.store.add(p, 1);
    _snack(context, 'Added ${p.title} to cart');
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final wide = MediaQuery.sizeOf(context).width >= 900;
    final sortLabel = kSorts.firstWhere((s) => s.$1 == sort).$2;
    return Semantics(
      identifier: 'screen-storefront',
      label: 'Storefront',
      container: true,
      child: Scaffold(
        appBar: AppBar(
          titleSpacing: 16,
          title: Row(children: [
            Icon(Icons.local_mall_rounded, color: cs.primary),
            const SizedBox(width: 8),
            const Text('EverCart',
                style: TextStyle(fontWeight: FontWeight.w800, letterSpacing: -.5)),
          ]),
          actions: [
            tid(
              'select-sort',
              PopupMenuButton<String>(
                key: _sortKey,
                tooltip: 'Sort products',
                initialValue: sort,
                onSelected: (v) {
                  if (v == sort) return;
                  setState(() => sort = v);
                  _load(reset: true);
                },
                itemBuilder: (_) =>
                    [for (final s in kSorts) PopupMenuItem(value: s.$1, child: Text(s.$2))],
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    const Icon(Icons.sort_rounded),
                    if (wide) ...[const SizedBox(width: 6), Text(sortLabel)],
                  ]),
                ),
              ),
              label: 'Sort: $sortLabel',
              onTap: () => _sortKey.currentState?.showButtonMenu(),
            ),
            IconButton(
              tooltip: widget.dark ? 'Light mode' : 'Dark mode',
              onPressed: widget.onToggleTheme,
              icon: Icon(widget.dark ? Icons.light_mode_outlined : Icons.dark_mode_outlined),
            ),
            CartButton(store: widget.store),
            const SizedBox(width: 12),
          ],
          bottom: PreferredSize(
            preferredSize: const Size.fromHeight(60),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
              child: Align(
                alignment: Alignment.centerLeft,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 720),
                  child: Semantics(
                    identifier: 'input-search',
                    container: true,
                    child: TextField(
                      controller: _search,
                      onChanged: _onSearch,
                      onSubmitted: _onSearch,
                      textInputAction: TextInputAction.search,
                      decoration: InputDecoration(
                        hintText: 'Search products, brands…',
                        prefixIcon: const Icon(Icons.search),
                        filled: true,
                        isDense: true,
                        fillColor: cs.surfaceContainerHighest.withValues(alpha: .6),
                        border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
        body: config == null
            ? Center(
                child: configError == null
                    ? const CircularProgressIndicator()
                    : Column(mainAxisSize: MainAxisSize.min, children: [
                        Text('Could not load store: $configError'),
                        const SizedBox(height: 12),
                        FilledButton(onPressed: _init, child: const Text('Retry')),
                      ]))
            : LayoutBuilder(builder: (context, c) => _grid(context, c.maxWidth)),
      ),
    );
  }

  Widget _grid(BuildContext context, double w) {
    final cfg = config!;
    final cs = Theme.of(context).colorScheme;
    final cols = w >= 1200 ? 4 : (w >= 900 ? 3 : 2);
    final pad = w > 1400 ? (w - 1368) / 2 : 16.0;
    const gap = 14.0;
    final cellW = (w - pad * 2 - gap * (cols - 1)) / cols;
    return Semantics(
      identifier: 'product-grid',
      label: 'Product grid',
      container: true,
      child: CustomScrollView(
        controller: _scroll,
        cacheExtent: 400,
        slivers: [
          SliverPadding(
            padding: EdgeInsets.fromLTRB(pad, 16, pad, 4),
            sliver: SliverToBoxAdapter(child: _hero(cfg, w >= 900)),
          ),
          SliverToBoxAdapter(
            child: SizedBox(
              height: 56,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: EdgeInsets.symmetric(horizontal: pad, vertical: 10),
                itemCount: cfg.categories.length,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (_, i) {
                  final c = cfg.categories[i];
                  return tid(
                    'cat-chip-${c.toLowerCase()}',
                    ChoiceChip(
                        label: Text(c), selected: c == category, onSelected: (_) => _selectCat(c)),
                    label: c,
                    selected: c == category,
                    onTap: () => _selectCat(c),
                  );
                },
              ),
            ),
          ),
          SliverPadding(
            padding: EdgeInsets.fromLTRB(pad, 4, pad, 10),
            sliver: SliverToBoxAdapter(
              child: Text(
                products.isEmpty && loading
                    ? 'Loading products…'
                    : 'Showing ${products.length} of $total${category == 'All' ? '' : ' in $category'}',
                style: TextStyle(color: cs.onSurfaceVariant, fontSize: 13),
              ),
            ),
          ),
          SliverPadding(
            padding: EdgeInsets.symmetric(horizontal: pad),
            sliver: SliverGrid(
              gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: cols,
                mainAxisSpacing: gap,
                crossAxisSpacing: gap,
                mainAxisExtent: cellW + 152,
              ),
              delegate: SliverChildBuilderDelegate(
                (_, i) {
                  final p = products[i];
                  return ProductCard(
                      key: ValueKey(p.id),
                      p: p,
                      onTap: () => _openPdp(p),
                      onAdd: () => _quickAdd(p));
                },
                childCount: products.length,
                findChildIndexCallback: null,
              ),
            ),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 28),
              child: Center(
                child: loading
                    ? const CircularProgressIndicator()
                    : pageError != null
                        ? TextButton.icon(
                            onPressed: _load,
                            icon: const Icon(Icons.refresh),
                            label: const Text('Retry loading'))
                        : Text(
                            products.isEmpty
                                ? 'No products match your filters.'
                                : "You've reached the end",
                            style: TextStyle(color: cs.onSurfaceVariant)),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _hero(StoreConfig cfg, bool wide) {
    final cs = Theme.of(context).colorScheme;
    void shop() => _selectCat(cfg.featuredCategory);
    return Semantics(
      identifier: 'hero-banner',
      label: '${cfg.heroTitle}. ${cfg.heroSubtitle}',
      container: true,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(20),
        child: SizedBox(
          height: wide ? 260 : 210,
          child: Stack(fit: StackFit.expand, children: [
            ExcludeSemantics(child: NetImage(assetUrl(cfg.heroImage), accent: cs.primary)),
            const DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                    colors: [Color(0xD9000000), Color(0x33000000), Color(0x00000000)]),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.end,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  ExcludeSemantics(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      BadgePill('Featured · ${cfg.featuredCategory}'),
                      const SizedBox(height: 10),
                      Text(cfg.heroTitle,
                          maxLines: 2,
                          style: TextStyle(
                              color: Colors.white,
                              fontSize: wide ? 32 : 24,
                              fontWeight: FontWeight.w800,
                              height: 1.1)),
                      const SizedBox(height: 6),
                      ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 520),
                        child: Text(cfg.heroSubtitle,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: Color(0xE6FFFFFF), fontSize: 14.5)),
                      ),
                    ]),
                  ),
                  const SizedBox(height: 12),
                  Semantics(
                    container: true,
                    button: true,
                    label: 'Shop ${cfg.featuredCategory}',
                    onTap: shop,
                    child: ExcludeSemantics(
                      child: FilledButton(
                        style: FilledButton.styleFrom(
                            backgroundColor: Colors.white, foregroundColor: Colors.black),
                        onPressed: shop,
                        child: Text('Shop ${cfg.featuredCategory}'),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ]),
        ),
      ),
    );
  }
}

class ProductCard extends StatelessWidget {
  const ProductCard({super.key, required this.p, required this.onTap, required this.onAdd});
  final Product p;
  final VoidCallback onTap, onAdd;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return tid(
      'product-card-${p.id}',
      Card(
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          excludeFromSemantics: true,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            AspectRatio(
              aspectRatio: 1,
              child: ExcludeSemantics(
                child: Stack(fit: StackFit.expand, children: [
                  NetImage(productImage(p.id, 0, 256), accent: p.accent),
                  if (p.badge != null) Positioned(left: 10, top: 10, child: BadgePill(p.badge!)),
                  if (!p.inStock)
                    const Positioned(right: 10, top: 10, child: BadgePill('Sold out')),
                ]),
              ),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 10, 10, 10),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  ExcludeSemantics(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(p.brand.toUpperCase(),
                          maxLines: 1,
                          style: TextStyle(
                              fontSize: 11,
                              letterSpacing: .8,
                              fontWeight: FontWeight.w700,
                              color: cs.primary)),
                      const SizedBox(height: 2),
                      Text(p.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                              fontSize: 14, fontWeight: FontWeight.w600, height: 1.3)),
                      const SizedBox(height: 4),
                      Stars(p),
                    ]),
                  ),
                  const Spacer(),
                  Row(children: [
                    Expanded(
                      child: ExcludeSemantics(
                        child: Text(money(p.priceCents),
                            style: const TextStyle(
                                fontSize: 17, fontWeight: FontWeight.w800, letterSpacing: -.3)),
                      ),
                    ),
                    tid(
                      'btn-quick-add-${p.id}',
                      FilledButton.tonalIcon(
                        onPressed: p.inStock ? onAdd : null,
                        style: FilledButton.styleFrom(
                            visualDensity: VisualDensity.compact,
                            padding: const EdgeInsets.symmetric(horizontal: 12)),
                        icon: const Icon(Icons.add, size: 18),
                        label: const Text('Add'),
                      ),
                      label: 'Add ${p.title} to cart',
                      button: true,
                      onTap: p.inStock ? onAdd : null,
                    ),
                  ]),
                ]),
              ),
            ),
          ]),
        ),
      ),
      label: '${p.brand} ${p.title}, ${p.category}, ${money(p.priceCents)}',
      onTap: onTap,
      exclude: false,
    );
  }
}

// ───────────── Product Detail ─────────────

class PdpScreen extends StatefulWidget {
  const PdpScreen({super.key, required this.product, required this.store});
  final Product product;
  final Store store;
  @override
  State<PdpScreen> createState() => _PdpScreenState();
}

class _PdpScreenState extends State<PdpScreen> {
  late Product p = widget.product;
  final _pc = PageController();
  bool hydrating = true;
  int index = 0, qty = 1;

  @override
  void initState() {
    super.initState();
    apiGet('/api/v1/evercart/products/${p.id}').then((j) {
      if (mounted) setState(() => p = Product.fromJson(j));
    }).catchError((_) {}).whenComplete(() {
      if (mounted) setState(() => hydrating = false);
    });
  }

  @override
  void dispose() {
    _pc.dispose();
    super.dispose();
  }

  void _select(int i) {
    setState(() => index = i);
    _pc.animateToPage(i, duration: const Duration(milliseconds: 260), curve: Curves.easeOut);
  }

  void _add() {
    widget.store.add(p, qty);
    _snack(context, 'Added $qty × ${p.title}');
  }

  @override
  Widget build(BuildContext context) {
    void back() => Navigator.of(context).maybePop();
    return Semantics(
      identifier: 'screen-pdp',
      label: 'Product detail: ${p.title}',
      container: true,
      child: Scaffold(
        appBar: AppBar(
          leading: tid(
              'btn-pdp-back',
              IconButton(tooltip: 'Back', icon: const Icon(Icons.arrow_back), onPressed: back),
              label: 'Back',
              onTap: back),
          title: Text(p.brand, style: const TextStyle(fontWeight: FontWeight.w700)),
          actions: [CartButton(store: widget.store, withIds: false), const SizedBox(width: 12)],
          bottom: hydrating
              ? const PreferredSize(
                  preferredSize: Size.fromHeight(2),
                  child: LinearProgressIndicator(minHeight: 2))
              : null,
        ),
        body: LayoutBuilder(builder: (context, c) {
          if (c.maxWidth >= 900) {
            return SingleChildScrollView(
              padding: const EdgeInsets.all(28),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 1200),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Expanded(child: _gallery()),
                    const SizedBox(width: 36),
                    Expanded(child: _info()),
                  ]),
                ),
              ),
            );
          }
          return ListView(
              padding: const EdgeInsets.all(16),
              children: [_gallery(), const SizedBox(height: 20), _info()]);
        }),
      ),
    );
  }

  Widget _gallery() {
    final cs = Theme.of(context).colorScheme;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      AspectRatio(
        aspectRatio: 1,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(18),
          child: PageView.builder(
            controller: _pc,
            itemCount: 3,
            onPageChanged: (i) => setState(() => index = i),
            itemBuilder: (_, i) => NetImage(productImage(p.id, i, 512), accent: p.accent),
          ),
        ),
      ),
      const SizedBox(height: 12),
      Row(children: [
        for (var i = 0; i < 3; i++)
          Padding(
            padding: const EdgeInsets.only(right: 10),
            child: tid(
              'pdp-thumb-$i',
              InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: () => _select(i),
                child: Container(
                  width: 76,
                  height: 76,
                  padding: const EdgeInsets.all(2),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(
                        color: index == i ? cs.primary : cs.outlineVariant,
                        width: index == i ? 2.5 : 1),
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(9),
                    child: NetImage(productImage(p.id, i, 256), accent: p.accent),
                  ),
                ),
              ),
              label: 'View image ${i + 1}',
              selected: index == i,
              onTap: () => _select(i),
            ),
          ),
      ]),
    ]);
  }

  Widget _info() {
    final t = Theme.of(context).textTheme;
    final cs = Theme.of(context).colorScheme;
    const green = Color(0xFF16A34A);
    void dec() {
      if (qty > 1) setState(() => qty--);
    }

    void inc() => setState(() => qty++);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (p.badge != null) ...[BadgePill(p.badge!), const SizedBox(height: 10)],
      Text(p.brand.toUpperCase(),
          style: TextStyle(
              color: cs.primary, fontWeight: FontWeight.w700, letterSpacing: 1, fontSize: 12)),
      const SizedBox(height: 4),
      Text(p.title, style: t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
      const SizedBox(height: 6),
      Text('SKU ${p.sku} · ${p.category}',
          style: t.bodySmall?.copyWith(color: cs.onSurfaceVariant)),
      const SizedBox(height: 8),
      Stars(p),
      const SizedBox(height: 14),
      Text(money(p.priceCents), style: t.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
      const SizedBox(height: 6),
      Row(children: [
        Icon(Icons.circle, size: 10, color: p.inStock ? green : cs.error),
        const SizedBox(width: 6),
        Text(p.inStock ? 'In stock · ships today' : 'Out of stock',
            style: TextStyle(fontWeight: FontWeight.w600, color: p.inStock ? green : cs.error)),
      ]),
      const SizedBox(height: 16),
      Text(p.description.isNotEmpty ? p.description : p.summary,
          style: t.bodyMedium?.copyWith(height: 1.5)),
      const SizedBox(height: 20),
      Row(children: [
        Container(
          decoration: BoxDecoration(
              border: Border.all(color: cs.outlineVariant),
              borderRadius: BorderRadius.circular(12)),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            tid('pdp-qty-dec',
                IconButton(icon: const Icon(Icons.remove), onPressed: qty > 1 ? dec : null),
                label: 'Decrease quantity', onTap: dec),
            tid(
                'pdp-qty-value',
                SizedBox(
                    width: 32,
                    child: Text('$qty',
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16))),
                label: '$qty'),
            tid('pdp-qty-inc', IconButton(icon: const Icon(Icons.add), onPressed: inc),
                label: 'Increase quantity', onTap: inc),
          ]),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: tid(
            'btn-pdp-add-cart',
            FilledButton.icon(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
              onPressed: p.inStock ? _add : null,
              icon: const Icon(Icons.add_shopping_cart),
              label: const Text('Add to Cart'),
            ),
            label: 'Add to Cart',
            button: true,
            onTap: p.inStock ? _add : null,
          ),
        ),
      ]),
      if (p.specs.isNotEmpty) ...[
        const SizedBox(height: 24),
        Text('Specifications', style: t.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        Container(
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
              border: Border.all(color: cs.outlineVariant),
              borderRadius: BorderRadius.circular(12)),
          child: Column(children: [
            for (var i = 0; i < p.specs.length; i++)
              Container(
                color: i.isEven ? cs.surfaceContainerHighest.withValues(alpha: .35) : null,
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  SizedBox(
                      width: 130,
                      child: Text(p.specs[i].key,
                          style: TextStyle(color: cs.onSurfaceVariant, fontSize: 13))),
                  Expanded(
                      child: Text(p.specs[i].value,
                          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13))),
                ]),
              ),
          ]),
        ),
      ],
    ]);
  }
}

// ───────────── Cart Sheet ─────────────

class CartSheet extends StatefulWidget {
  const CartSheet({super.key, required this.store});
  final Store store;
  @override
  State<CartSheet> createState() => _CartSheetState();
}

class _CartSheetState extends State<CartSheet> {
  final _promo = TextEditingController();
  String? promoMsg;
  bool promoOk = false;

  @override
  void dispose() {
    _promo.dispose();
    super.dispose();
  }

  void _apply() {
    final ok = widget.store.applyPromo(_promo.text);
    setState(() {
      promoOk = ok;
      promoMsg = ok ? 'Promo ${widget.store.promo} applied' : 'That code is not valid';
    });
  }

  Widget _row(String l, String v, {Color? color, bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(children: [
          Text(l,
              style: TextStyle(
                  color: color, fontSize: bold ? 18 : 14, fontWeight: bold ? FontWeight.w800 : null)),
          const Spacer(),
          Text(v,
              style: TextStyle(
                  fontWeight: bold ? FontWeight.w800 : FontWeight.w600,
                  fontSize: bold ? 18 : 14,
                  color: color)),
        ]),
      );

  Widget _iconBtn(String id, String label, IconData icon, VoidCallback onTap, {Color? color}) =>
      tid(
          id,
          IconButton(
              tooltip: label,
              visualDensity: VisualDensity.compact,
              icon: Icon(icon, color: color),
              onPressed: onTap),
          label: label,
          onTap: onTap);

  @override
  Widget build(BuildContext context) {
    final s = widget.store;
    final cs = Theme.of(context).colorScheme;
    final mq = MediaQuery.of(context);
    const green = Color(0xFF16A34A);
    return Semantics(
      identifier: 'drawer-cart',
      label: 'Shopping cart',
      container: true,
      child: ListenableBuilder(
        listenable: s,
        builder: (context, _) {
          final cfg = s.config;
          final canCheckout = s.lines.isNotEmpty && !s.busy;
          return ConstrainedBox(
            constraints: BoxConstraints(maxHeight: mq.size.height * 0.88),
            child: Padding(
              padding: EdgeInsets.only(bottom: mq.viewInsets.bottom),
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
                child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(children: [
                        const Text('Your Cart',
                            style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                        const SizedBox(width: 8),
                        Text('${s.count} item${s.count == 1 ? '' : 's'}',
                            style: TextStyle(color: cs.onSurfaceVariant)),
                        const Spacer(),
                        IconButton(
                            tooltip: 'Close',
                            icon: const Icon(Icons.close),
                            onPressed: () => Navigator.of(context).pop()),
                      ]),
                      if (s.orderId != null)
                        Container(
                          margin: const EdgeInsets.symmetric(vertical: 10),
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: green.withValues(alpha: .12),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: green.withValues(alpha: .5)),
                          ),
                          child: Row(children: [
                            const Icon(Icons.check_circle, color: green),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                const Text('Order confirmed',
                                    style: TextStyle(fontWeight: FontWeight.w700)),
                                tid(
                                    'order-confirmation-id',
                                    Text(s.orderId!,
                                        style: const TextStyle(
                                            fontFamily: 'monospace', fontWeight: FontWeight.w700)),
                                    label: s.orderId!),
                                if (s.orderTotal != null) Text('Charged ${money(s.orderTotal!)}'),
                              ]),
                            ),
                          ]),
                        ),
                      if (s.lines.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 24),
                          child: Column(children: [
                            Icon(Icons.shopping_bag_outlined,
                                size: 44, color: cs.onSurfaceVariant),
                            const SizedBox(height: 8),
                            Text('Your cart is empty',
                                style: TextStyle(color: cs.onSurfaceVariant)),
                          ]),
                        )
                      else
                        for (final l in s.lines.values)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 6),
                            child: Row(children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(10),
                                child: SizedBox(
                                    width: 56,
                                    height: 56,
                                    child: NetImage(productImage(l.p.id, 0, 256),
                                        accent: l.p.accent)),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(l.p.title,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(fontWeight: FontWeight.w600)),
                                      Text('${money(l.p.priceCents)} each',
                                          style: TextStyle(
                                              color: cs.onSurfaceVariant, fontSize: 12.5)),
                                    ]),
                              ),
                              _iconBtn('cart-qty-dec-${l.p.id}', 'Decrease',
                                  Icons.remove_circle_outline, () => s.setQty(l.p.id, l.qty - 1)),
                              Text('${l.qty}', style: const TextStyle(fontWeight: FontWeight.w700)),
                              _iconBtn('cart-qty-inc-${l.p.id}', 'Increase',
                                  Icons.add_circle_outline, () => s.setQty(l.p.id, l.qty + 1)),
                              _iconBtn('cart-remove-${l.p.id}', 'Remove', Icons.delete_outline,
                                  () => s.setQty(l.p.id, 0),
                                  color: cs.error),
                            ]),
                          ),
                      const Divider(height: 28),
                      Row(children: [
                        Expanded(
                          child: Semantics(
                            identifier: 'input-promo',
                            container: true,
                            child: TextField(
                              controller: _promo,
                              textCapitalization: TextCapitalization.characters,
                              onSubmitted: (_) => _apply(),
                              decoration: InputDecoration(
                                hintText: 'Promo code',
                                isDense: true,
                                prefixIcon: const Icon(Icons.sell_outlined),
                                border:
                                    OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        tid('btn-apply-promo',
                            FilledButton.tonal(onPressed: _apply, child: const Text('Apply')),
                            label: 'Apply', onTap: _apply),
                      ]),
                      if (promoMsg != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text(promoMsg!,
                              style: TextStyle(color: promoOk ? green : cs.error, fontSize: 13)),
                        ),
                      const SizedBox(height: 14),
                      _row('Subtotal', money(s.subtotal)),
                      if (s.promo != null && cfg != null)
                        _row('Discount (${s.promo} · ${cfg.discountPct}%)', '-${money(s.discount)}',
                            color: green),
                      _row(
                          'Tax (${((cfg?.taxRate ?? 0) * 100).toStringAsFixed(2)}%)', money(s.tax)),
                      const Divider(height: 20),
                      tid('cart-total', _row('Total', money(s.total), bold: true),
                          label: money(s.total)),
                      if (s.error != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: Text(s.error!, style: TextStyle(color: cs.error)),
                        ),
                      const SizedBox(height: 16),
                      tid(
                        'btn-checkout',
                        FilledButton.icon(
                          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                          onPressed: canCheckout ? s.checkout : null,
                          icon: s.busy
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(strokeWidth: 2))
                              : const Icon(Icons.lock_outline),
                          label: Text(s.busy ? 'Placing order…' : 'Checkout · ${money(s.total)}'),
                        ),
                        label: 'Checkout',
                        button: true,
                        onTap: canCheckout ? s.checkout : null,
                      ),
                    ]),
              ),
            ),
          );
        },
      ),
    );
  }
}
