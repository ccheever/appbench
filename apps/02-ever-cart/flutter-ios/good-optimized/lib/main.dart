import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:http/http.dart' as http;

import 'appbench_env.dart';

late final Future<dynamic> _bootConfig;
late final Future<dynamic> _bootProducts;
const _defaultQuery = {'offset': '0', 'limit': '40', 'sort': 'featured'};

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  // Bounded decoded-image memory: 256² RGBA ≈ 256 KB per card.
  PaintingBinding.instance.imageCache
    ..maximumSizeBytes = 56 << 20
    ..maximumSize = 160;
  // Kick off config + first page in parallel before the first frame.
  _bootConfig = Api.getJson('/api/v1/evercart/config');
  _bootConfig.ignore();
  _bootProducts = Api.getJson('/api/v1/evercart/products', _defaultQuery);
  _bootProducts.ignore();
  runApp(const EverCartApp());
}

// ───────────────────────── API & helpers ─────────────────────────

class Api {
  static final http.Client _client = http.Client(); // keep-alive connection reuse
  static final String base = () {
    final b = getFixtureBaseUrl();
    return b.endsWith('/') ? b.substring(0, b.length - 1) : b;
  }();
  static final Map<String, String> headers = {'X-AppBench-Run-Nonce': getRunNonce()};
  static final String _nonce = Uri.encodeComponent(getRunNonce());

  static String asset(String path, {int? size}) {
    final p = path.startsWith('http') ? path : '$base$path';
    final sep = p.contains('?') ? '&' : '?';
    final s = size != null ? 'size=$size&' : '';
    return '$p$sep${s}nonce=$_nonce';
  }

  static String productImg(String id, String view, int size) =>
      asset('/assets/product/$id/$view.bmp', size: size);

  static Future<dynamic> getJson(String path, [Map<String, String>? q]) async {
    final uri = Uri.parse('$base$path').replace(queryParameters: q);
    final r = await _client.get(uri, headers: headers);
    if (r.statusCode != 200) throw Exception('HTTP ${r.statusCode}');
    return jsonDecode(r.body);
  }

  static Future<dynamic> postJson(String path, Object body) async {
    final r = await _client.post(Uri.parse('$base$path'),
        headers: {...headers, 'Content-Type': 'application/json'}, body: jsonEncode(body));
    if (r.statusCode < 200 || r.statusCode >= 300) throw Exception('HTTP ${r.statusCode}');
    return jsonDecode(r.body);
  }
}

String money(int cents) {
  final neg = cents < 0;
  final abs = cents.abs();
  final whole = (abs ~/ 100).toString();
  final buf = StringBuffer();
  for (var i = 0; i < whole.length; i++) {
    if (i > 0 && (whole.length - i) % 3 == 0) buf.write(',');
    buf.write(whole[i]);
  }
  return '${neg ? '-' : ''}\$$buf.${(abs % 100).toString().padLeft(2, '0')}';
}

Color hexColor(String hex) {
  final h = hex.replaceAll('#', '');
  return Color(int.tryParse(h.length == 6 ? 'FF$h' : h, radix: 16) ?? 0xFF2563EB);
}

Widget tapId(String id, String label, VoidCallback? onTap, Widget child, {bool? selected}) => Semantics(
      identifier: id,
      label: label,
      button: true,
      enabled: onTap != null,
      selected: selected,
      container: true,
      excludeSemantics: true,
      onTap: onTap,
      child: child,
    );

Widget textId(String id, String value, Widget child) =>
    Semantics(identifier: id, label: value, container: true, excludeSemantics: true, child: child);

// ───────────────────────── Models ─────────────────────────

class StoreConfig {
  final double taxRate;
  final String discountCode, featuredCategory, heroTitle, heroSubtitle, heroImage;
  final num discountPct;
  final List<String> categories;
  StoreConfig.fromJson(Map<String, dynamic> j)
      : taxRate = (j['taxRate'] as num?)?.toDouble() ?? 0,
        discountCode = '${j['discountCode'] ?? ''}',
        discountPct = (j['discountPct'] as num?) ?? 0,
        featuredCategory = '${j['featuredCategory'] ?? ''}',
        categories = [for (final c in (j['categories'] as List? ?? const ['All'])) '$c'],
        heroTitle = '${(j['heroBanner'] as Map?)?['title'] ?? 'EverCart'}',
        heroSubtitle = '${(j['heroBanner'] as Map?)?['subtitle'] ?? ''}',
        heroImage = '${(j['heroBanner'] as Map?)?['imageUrl'] ?? '/assets/product/prod_0001/main.bmp'}';
}

class Product {
  final String id, sku, title, brand, category, summary, description;
  final String? badge;
  final int priceCents, reviewCount;
  final double rating;
  final bool inStock;
  final Color accent;
  final List<({String label, String value})> specs;
  Product.fromJson(Map<String, dynamic> j)
      : id = '${j['id']}',
        sku = '${j['sku'] ?? ''}',
        title = '${j['title'] ?? ''}',
        brand = '${j['brand'] ?? ''}',
        category = '${j['category'] ?? ''}',
        summary = '${j['summary'] ?? ''}',
        description = '${j['description'] ?? ''}',
        accent = hexColor('${j['accentHex'] ?? '#2563EB'}'),
        badge = (j['badge'] as String?)?.isEmpty == true ? null : j['badge'] as String?,
        priceCents = (j['priceCents'] as num?)?.toInt() ?? 0,
        reviewCount = (j['reviewCount'] as num?)?.toInt() ?? 0,
        rating = (j['rating'] as num?)?.toDouble() ?? 0,
        inStock = j['inStock'] != false,
        specs = [
          for (final s in (j['specs'] as List? ?? const []))
            (label: '${(s as Map)['label']}', value: '${s['value']}')
        ];
}

class CartLine {
  final Product product;
  int qty;
  CartLine(this.product, this.qty);
}

class CartModel extends ChangeNotifier {
  StoreConfig? config;
  final Map<String, CartLine> lines = {};
  bool promoApplied = false;
  String promoCode = '';

  int get count => lines.values.fold(0, (s, l) => s + l.qty);
  bool get isEmpty => lines.isEmpty;
  int get subtotal => lines.values.fold(0, (s, l) => s + l.product.priceCents * l.qty);
  int get discount => promoApplied ? (subtotal * (config?.discountPct ?? 0) / 100).round() : 0;
  int get tax => ((subtotal - discount) * (config?.taxRate ?? 0)).round();
  int get total => subtotal - discount + tax;

  void add(Product p, int q) {
    final l = lines[p.id];
    if (l == null) {
      lines[p.id] = CartLine(p, q);
    } else {
      l.qty += q;
    }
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
    final c = config?.discountCode ?? '';
    final ok = c.isNotEmpty && code.trim().toUpperCase() == c.toUpperCase();
    promoApplied = ok;
    promoCode = ok ? c : '';
    notifyListeners();
    return ok;
  }

  void clear() {
    lines.clear();
    promoApplied = false;
    promoCode = '';
    notifyListeners();
  }
}

// ───────────────────────── App ─────────────────────────

class EverCartApp extends StatefulWidget {
  const EverCartApp({super.key});
  @override
  State<EverCartApp> createState() => _EverCartAppState();
}

class _EverCartAppState extends State<EverCartApp> {
  final cart = CartModel();
  bool _dark = false;
  static final _light = _theme(Brightness.light);
  static final _darkTheme = _theme(Brightness.dark);

  @override
  void initState() {
    super.initState();
    _loadTheme();
  }

  Future<void> _loadTheme() async {
    try {
      final v = await Future<dynamic>.value(readPref('appbench_theme'));
      if (mounted && v == 'dark') setState(() => _dark = true);
    } catch (_) {}
  }

  void _toggleTheme() {
    setState(() => _dark = !_dark);
    writePref('appbench_theme', _dark ? 'dark' : 'light');
  }

  static ThemeData _theme(Brightness b) => ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF2563EB), brightness: b),
      );

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'EverCart',
        debugShowCheckedModeBanner: false,
        theme: _light,
        darkTheme: _darkTheme,
        themeMode: _dark ? ThemeMode.dark : ThemeMode.light,
        home: StorefrontScreen(cart: cart, dark: _dark, onToggleTheme: _toggleTheme),
      );
}

Future<void> showCartSheet(BuildContext context, CartModel cart) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      constraints: const BoxConstraints(maxWidth: 640),
      builder: (_) => CartSheet(cart: cart),
    );

class CartButton extends StatelessWidget {
  final CartModel cart;
  const CartButton({super.key, required this.cart});
  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    void open() => showCartSheet(context, cart);
    return ListenableBuilder(
      listenable: cart,
      builder: (context, _) => Stack(clipBehavior: Clip.none, children: [
        tapId('btn-open-cart', 'Open cart, ${cart.count} items', open,
            IconButton(onPressed: open, tooltip: 'Cart', icon: const Icon(Icons.shopping_bag_outlined))),
        Positioned(
          right: 2,
          top: 2,
          child: IgnorePointer(
            child: textId(
              'cart-badge',
              '${cart.count}',
              Container(
                constraints: const BoxConstraints(minWidth: 18),
                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                decoration: BoxDecoration(
                    color: cart.count > 0 ? cs.error : cs.outline, borderRadius: BorderRadius.circular(10)),
                child: Text('${cart.count}',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: cs.onError, fontSize: 11, fontWeight: FontWeight.w700)),
              ),
            ),
          ),
        ),
      ]),
    );
  }
}

class NetImage extends StatelessWidget {
  final String url;
  final Color tint;
  final int? cacheWidth;
  const NetImage(this.url, {super.key, required this.tint, this.cacheWidth});
  @override
  Widget build(BuildContext context) {
    final ph = ColoredBox(
      color: Color.alphaBlend(tint.withValues(alpha: 0.14), Theme.of(context).colorScheme.surfaceContainerHighest),
      child: Center(child: Icon(Icons.image_outlined, color: tint.withValues(alpha: 0.5))),
    );
    return Image.network(
      url,
      headers: Api.headers,
      fit: BoxFit.cover,
      width: double.infinity,
      height: double.infinity,
      cacheWidth: cacheWidth,
      gaplessPlayback: true,
      filterQuality: FilterQuality.medium,
      frameBuilder: (c, child, frame, sync) => sync || frame != null ? child : ph,
      errorBuilder: (c, e, s) => ph,
    );
  }
}

// ───────────────────────── Storefront ─────────────────────────

const _sorts = [
  ('featured', 'Featured'),
  ('price_asc', 'Price: Low→High'),
  ('price_desc', 'Price: High→Low'),
  ('rating', 'Rating'),
];

class StorefrontScreen extends StatefulWidget {
  final CartModel cart;
  final bool dark;
  final VoidCallback onToggleTheme;
  const StorefrontScreen({super.key, required this.cart, required this.dark, required this.onToggleTheme});
  @override
  State<StorefrontScreen> createState() => _StorefrontScreenState();
}

class _StorefrontScreenState extends State<StorefrontScreen> {
  final _scroll = ScrollController();
  final _search = TextEditingController();
  final _sortKey = GlobalKey<PopupMenuButtonState<String>>();
  final List<Product> _items = [];
  final Set<String> _ids = {};
  final Map<String, Widget> _cards = {}; // memoized card widgets → no rebuild on parent setState
  Future<dynamic>? _prefetch = _bootProducts;
  StoreConfig? _config;
  String? _error;
  String _category = 'All', _query = '', _sort = 'featured';
  int _nextOffset = 0, _total = 0, _gen = 0;
  bool _hasMore = true, _loading = false;
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(_onScroll);
    _loadConfig(_bootConfig);
  }

  @override
  void dispose() {
    _scroll.dispose();
    _search.dispose();
    _debounce?.cancel();
    super.dispose();
  }

  Future<void> _loadConfig([Future<dynamic>? boot]) async {
    if (_error != null) setState(() => _error = null);
    try {
      final c = StoreConfig.fromJson(
          await (boot ?? Api.getJson('/api/v1/evercart/config')) as Map<String, dynamic>);
      widget.cart.config = c;
      setState(() => _config = c);
      _reload();
    } catch (e) {
      setState(() => _error = 'Could not load store: $e');
    }
  }

  void _onScroll() {
    final p = _scroll.position;
    if (p.pixels > p.maxScrollExtent - 1500) _loadMore();
  }

  void _reload() {
    setState(() {
      _gen++;
      _items.clear();
      _ids.clear();
      _cards.clear();
      _nextOffset = 0;
      _hasMore = true;
      _loading = false;
      _error = null;
    });
    if (_scroll.hasClients) _scroll.jumpTo(0);
    _loadMore();
  }

  Future<void> _loadMore() async {
    if (_loading || !_hasMore || _config == null) return;
    final gen = _gen;
    setState(() => _loading = true);
    try {
      final isDefault = _nextOffset == 0 && _category == 'All' && _query.isEmpty && _sort == 'featured';
      final pre = isDefault ? _prefetch : null;
      _prefetch = null;
      final j = await (pre ??
          Api.getJson('/api/v1/evercart/products', {
            'offset': '$_nextOffset',
            'limit': '40',
            if (_category != 'All') 'category': _category,
            if (_query.isNotEmpty) 'q': _query,
            'sort': _sort,
          })) as Map<String, dynamic>;
      if (gen != _gen || !mounted) return;
      final list = [for (final i in (j['items'] as List? ?? const [])) Product.fromJson(i as Map<String, dynamic>)];
      setState(() {
        for (final p in list) {
          if (_ids.add(p.id)) _items.add(p);
        }
        _nextOffset = ((j['offset'] as num?)?.toInt() ?? _nextOffset) + list.length;
        _total = (j['total'] as num?)?.toInt() ?? _items.length;
        _hasMore = j['hasMore'] == true && list.isNotEmpty;
        _loading = false;
      });
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _scroll.hasClients) _onScroll();
      });
    } catch (e) {
      if (gen == _gen && mounted) {
        setState(() {
          _loading = false;
          _error = 'Failed to load products';
        });
      }
    }
  }

  void _selectCategory(String c) {
    if (c == _category) return;
    setState(() => _category = c);
    _reload();
  }

  void _onSearch(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      if (v.trim() == _query) return;
      _query = v.trim();
      _reload();
    });
  }

  void _openPdp(Product p) =>
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => PdpScreen(product: p, cart: widget.cart)));

  void _quickAdd(Product p) {
    widget.cart.add(p, 1);
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(
          content: Text('Added ${p.title}'),
          duration: const Duration(seconds: 2),
          behavior: SnackBarBehavior.floating));
  }

  Widget _card(int i) {
    final p = _items[i];
    return _cards[p.id] ??= ProductCard(
        key: ValueKey(p.id), product: p, onOpen: () => _openPdp(p), onAdd: () => _quickAdd(p));
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final sortLabel = _sorts.firstWhere((s) => s.$1 == _sort).$2;
    return Semantics(
      identifier: 'screen-storefront',
      container: true,
      child: Scaffold(
        appBar: AppBar(
          titleSpacing: 16,
          title: Row(children: [
            Icon(Icons.storefront_rounded, color: cs.primary),
            const SizedBox(width: 8),
            const Text('EverCart', style: TextStyle(fontWeight: FontWeight.w800, letterSpacing: -0.5)),
          ]),
          actions: [
            IconButton(
                tooltip: 'Toggle theme',
                onPressed: widget.onToggleTheme,
                icon: Icon(widget.dark ? Icons.light_mode_outlined : Icons.dark_mode_outlined)),
            CartButton(cart: widget.cart),
            const SizedBox(width: 8),
          ],
          bottom: PreferredSize(
            preferredSize: const Size.fromHeight(60),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
              child: Row(children: [
                Expanded(
                  child: Semantics(
                    identifier: 'input-search',
                    label: 'Search products',
                    textField: true,
                    container: true,
                    child: TextField(
                      controller: _search,
                      onChanged: _onSearch,
                      textInputAction: TextInputAction.search,
                      decoration: InputDecoration(
                        hintText: 'Search products',
                        prefixIcon: const Icon(Icons.search),
                        isDense: true,
                        filled: true,
                        fillColor: cs.surfaceContainerHighest,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                tapId(
                  'select-sort',
                  'Sort: $sortLabel',
                  () => _sortKey.currentState?.showButtonMenu(),
                  PopupMenuButton<String>(
                    key: _sortKey,
                    initialValue: _sort,
                    onSelected: (v) {
                      setState(() => _sort = v);
                      _reload();
                    },
                    itemBuilder: (_) => [for (final s in _sorts) PopupMenuItem(value: s.$1, child: Text(s.$2))],
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                      decoration: BoxDecoration(
                          color: cs.surfaceContainerHighest, borderRadius: BorderRadius.circular(14)),
                      child: Row(mainAxisSize: MainAxisSize.min, children: [
                        Icon(Icons.swap_vert, size: 18, color: cs.primary),
                        const SizedBox(width: 6),
                        Text(sortLabel, style: const TextStyle(fontWeight: FontWeight.w600)),
                      ]),
                    ),
                  ),
                ),
              ]),
            ),
          ),
        ),
        body: _config == null ? _statusView() : _body(context),
      ),
    );
  }

  Widget _statusView() => Center(
        child: _error == null
            ? const CircularProgressIndicator()
            : Column(mainAxisSize: MainAxisSize.min, children: [
                Text(_error!),
                const SizedBox(height: 12),
                FilledButton(onPressed: _loadConfig, child: const Text('Retry')),
              ]),
      );

  Widget _body(BuildContext context) {
    final c = _config!;
    return LayoutBuilder(builder: (context, box) {
      final w = box.maxWidth;
      final cols = w >= 1200 ? 4 : (w >= 900 ? 3 : 2);
      final pad = w >= 900 ? 24.0 : 16.0;
      final tileW = (w - pad * 2 - 14 * (cols - 1)) / cols;
      final heroDecodeW = ((w - pad * 2) * MediaQuery.devicePixelRatioOf(context)).round().clamp(256, 1600);
      return Semantics(
        identifier: 'product-grid',
        label: 'Products',
        container: true,
        child: CustomScrollView(
          controller: _scroll,
          cacheExtent: 400,
          slivers: [
            SliverPadding(
              padding: EdgeInsets.fromLTRB(pad, 12, pad, 4),
              sliver: SliverToBoxAdapter(child: _hero(c, w >= 900, heroDecodeW)),
            ),
            SliverToBoxAdapter(
              child: SizedBox(
                height: 56,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  padding: EdgeInsets.symmetric(horizontal: pad, vertical: 8),
                  itemCount: c.categories.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 8),
                  itemBuilder: (_, i) {
                    final cat = c.categories[i];
                    final sel = cat == _category;
                    return tapId('cat-chip-${cat.toLowerCase()}', cat, () => _selectCategory(cat),
                        ChoiceChip(label: Text(cat), selected: sel, onSelected: (_) => _selectCategory(cat)),
                        selected: sel);
                  },
                ),
              ),
            ),
            SliverPadding(
              padding: EdgeInsets.fromLTRB(pad, 4, pad, 8),
              sliver: SliverGrid(
                gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: cols,
                  mainAxisSpacing: 14,
                  crossAxisSpacing: 14,
                  mainAxisExtent: tileW + 136,
                ),
                delegate: SliverChildBuilderDelegate(
                  (_, i) => _card(i),
                  childCount: _items.length,
                  findChildIndexCallback: (k) {
                    final id = (k as ValueKey<String>).value;
                    final i = _items.indexWhere((p) => p.id == id);
                    return i < 0 ? null : i;
                  },
                ),
              ),
            ),
            SliverToBoxAdapter(child: _footer()),
          ],
        ),
      );
    });
  }

  Widget _footer() {
    final muted = TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant);
    Widget child;
    if (_loading) {
      child = const CircularProgressIndicator();
    } else if (_error != null) {
      child = Column(children: [
        Text(_error!, style: muted),
        TextButton(onPressed: _loadMore, child: const Text('Retry')),
      ]);
    } else if (_items.isEmpty) {
      child = Text('No products match your filters.', style: muted);
    } else {
      child = Text(_hasMore ? 'Showing ${_items.length} of $_total' : 'All $_total products loaded', style: muted);
    }
    return Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 40), child: Center(child: child));
  }

  Widget _hero(StoreConfig c, bool wide, int decodeW) => Semantics(
        identifier: 'hero-banner',
        label: '${c.heroTitle}. ${c.heroSubtitle}',
        container: true,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(20),
          child: SizedBox(
            height: wide ? 260 : 190,
            child: Stack(fit: StackFit.expand, children: [
              RepaintBoundary(
                  child: NetImage(Api.asset(c.heroImage), tint: const Color(0xFF2563EB), cacheWidth: decodeW)),
              const DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                      colors: [Color(0xD9000000), Color(0x33000000)],
                      begin: Alignment.bottomLeft,
                      end: Alignment.topRight),
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    if (c.featuredCategory.isNotEmpty)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(color: Colors.white24, borderRadius: BorderRadius.circular(20)),
                        child: Text('Featured · ${c.featuredCategory}',
                            style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w600)),
                      ),
                    const SizedBox(height: 8),
                    Text(c.heroTitle,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(color: Colors.white, fontSize: wide ? 32 : 24, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    Text(c.heroSubtitle,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Colors.white70, fontSize: 14)),
                  ],
                ),
              ),
            ]),
          ),
        ),
      );
}

class BadgePill extends StatelessWidget {
  final String text;
  const BadgePill(this.text, {super.key});
  @override
  Widget build(BuildContext context) {
    final color = switch (text) {
      'New' => const Color(0xFF047857),
      'Best Seller' => const Color(0xFFB45309),
      _ => const Color(0xFF4338CA),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(8)),
      child: Text(text, style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700)),
    );
  }
}

class RatingRow extends StatelessWidget {
  final Product p;
  final double size;
  const RatingRow(this.p, {super.key, this.size = 14});
  @override
  Widget build(BuildContext context) => Row(children: [
        Icon(Icons.star_rounded, size: size + 2, color: const Color(0xFFF59E0B)),
        const SizedBox(width: 3),
        Text(p.rating.toStringAsFixed(1), style: TextStyle(fontSize: size, fontWeight: FontWeight.w600)),
        const SizedBox(width: 4),
        Text('(${p.reviewCount})',
            style: TextStyle(fontSize: size - 1, color: Theme.of(context).colorScheme.onSurfaceVariant)),
      ]);
}

class ProductCard extends StatelessWidget {
  final Product product;
  final VoidCallback onOpen, onAdd;
  const ProductCard({super.key, required this.product, required this.onOpen, required this.onAdd});

  @override
  Widget build(BuildContext context) {
    final p = product;
    final cs = Theme.of(context).colorScheme;
    final price = money(p.priceCents);
    return RepaintBoundary(
      child: Semantics(
        identifier: 'product-card-${p.id}',
        label: '${p.brand} ${p.title}, $price',
        button: true,
        container: true,
        onTap: onOpen,
        child: Card(
          margin: EdgeInsets.zero,
          elevation: 0,
          color: cs.surfaceContainerLow,
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16), side: BorderSide(color: cs.outlineVariant)),
          child: InkWell(
            onTap: onOpen,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              AspectRatio(
                aspectRatio: 1,
                child: Stack(fit: StackFit.expand, children: [
                  NetImage(Api.productImg(p.id, 'main', 256), tint: p.accent),
                  if (p.badge != null) Positioned(left: 8, top: 8, child: BadgePill(p.badge!)),
                ]),
              ),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(p.brand.toUpperCase(),
                        maxLines: 1,
                        style: TextStyle(
                            fontSize: 10.5, letterSpacing: 0.8, fontWeight: FontWeight.w700, color: cs.primary)),
                    const SizedBox(height: 2),
                    Text(p.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, height: 1.25)),
                    const Spacer(),
                    RatingRow(p, size: 12),
                    const SizedBox(height: 4),
                    Row(children: [
                      Expanded(child: Text(price, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800))),
                      tapId(
                        'btn-quick-add-${p.id}',
                        'Add ${p.title} to cart',
                        p.inStock ? onAdd : null,
                        FilledButton.tonal(
                          onPressed: p.inStock ? onAdd : null,
                          style: FilledButton.styleFrom(
                              minimumSize: const Size(0, 32),
                              padding: const EdgeInsets.symmetric(horizontal: 12),
                              visualDensity: VisualDensity.compact),
                          child: Text(p.inStock ? 'Add' : 'Sold out'),
                        ),
                      ),
                    ]),
                  ]),
                ),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

// ───────────────────────── PDP ─────────────────────────

class PdpScreen extends StatefulWidget {
  final Product product;
  final CartModel cart;
  const PdpScreen({super.key, required this.product, required this.cart});
  @override
  State<PdpScreen> createState() => _PdpScreenState();
}

class _PdpScreenState extends State<PdpScreen> {
  static const _views = ['main', 'angle-2', 'angle-3'];
  final _pager = PageController();
  late Product _p = widget.product;
  late final List<String> _urls = [for (final v in _views) Api.productImg(widget.product.id, v, 512)];
  int _index = 0, _qty = 1;
  bool _hydrating = true;

  @override
  void initState() {
    super.initState();
    _hydrate();
  }

  @override
  void dispose() {
    _pager.dispose();
    super.dispose();
  }

  Future<void> _hydrate() async {
    Product? full;
    try {
      full = Product.fromJson(await Api.getJson('/api/v1/evercart/products/${widget.product.id}') as Map<String, dynamic>);
    } catch (_) {}
    if (mounted) {
      setState(() {
        if (full != null) _p = full;
        _hydrating = false;
      });
    }
  }

  void _select(int i) {
    setState(() => _index = i);
    if (_pager.hasClients) {
      _pager.animateToPage(i, duration: const Duration(milliseconds: 280), curve: Curves.easeOutCubic);
    }
  }

  void _add() {
    widget.cart.add(_p, _qty);
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(
        behavior: SnackBarBehavior.floating,
        content: Text('Added $_qty × ${_p.title}'),
        action: SnackBarAction(label: 'View cart', onPressed: () => showCartSheet(context, widget.cart)),
      ));
  }

  @override
  Widget build(BuildContext context) {
    void back() => Navigator.of(context).pop();
    return Scaffold(
      appBar: AppBar(
        leading: tapId('btn-pdp-back', 'Back to storefront', back,
            IconButton(onPressed: back, tooltip: 'Back', icon: const Icon(Icons.arrow_back))),
        title: Text(_p.brand),
        actions: [CartButton(cart: widget.cart), const SizedBox(width: 8)],
      ),
      body: Semantics(
        identifier: 'screen-pdp',
        label: _p.title,
        container: true,
        child: LayoutBuilder(builder: (context, box) {
          if (box.maxWidth >= 900) {
            return SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: _gallery()),
                const SizedBox(width: 32),
                Expanded(child: _info(context)),
              ]),
            );
          }
          return ListView(padding: const EdgeInsets.all(16), children: [
            _gallery(),
            const SizedBox(height: 20),
            _info(context),
          ]);
        }),
      ),
    );
  }

  Widget _gallery() {
    final cs = Theme.of(context).colorScheme;
    return Column(children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(20),
        child: AspectRatio(
          aspectRatio: 1,
          child: PageView.builder(
            controller: _pager,
            itemCount: 3,
            onPageChanged: (i) => setState(() => _index = i),
            itemBuilder: (_, i) => NetImage(_urls[i], tint: _p.accent),
          ),
        ),
      ),
      const SizedBox(height: 12),
      Row(mainAxisAlignment: MainAxisAlignment.center, children: [
        for (var i = 0; i < 3; i++)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 6),
            child: tapId(
              'pdp-thumb-$i',
              'Gallery image ${i + 1}',
              () => _select(i),
              selected: i == _index,
              GestureDetector(
                onTap: () => _select(i),
                child: Container(
                  width: 72,
                  height: 72,
                  padding: const EdgeInsets.all(2),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: i == _index ? cs.primary : cs.outlineVariant, width: 2),
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(9),
                    // Shares the same 512 provider as the page → single fetch + decode per view.
                    child: NetImage(_urls[i], tint: _p.accent),
                  ),
                ),
              ),
            ),
          ),
      ]),
    ]);
  }

  Widget _info(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final stockColor = _p.inStock ? const Color(0xFF16A34A) : cs.error;
    void dec() => setState(() => _qty--);
    void inc() => setState(() => _qty++);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        if (_p.badge != null) ...[BadgePill(_p.badge!), const SizedBox(width: 8)],
        Text(_p.category, style: TextStyle(color: cs.primary, fontWeight: FontWeight.w600)),
        if (_hydrating) ...[
          const SizedBox(width: 10),
          const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
        ],
      ]),
      const SizedBox(height: 8),
      Text(_p.title, style: tt.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
      const SizedBox(height: 4),
      Text('SKU ${_p.sku}', style: TextStyle(color: cs.onSurfaceVariant, fontSize: 13)),
      const SizedBox(height: 12),
      Row(children: [
        Text(money(_p.priceCents), style: tt.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
        const Spacer(),
        Icon(_p.inStock ? Icons.check_circle : Icons.cancel, size: 18, color: stockColor),
        const SizedBox(width: 4),
        Text(_p.inStock ? 'In stock' : 'Out of stock', style: TextStyle(color: stockColor, fontWeight: FontWeight.w600)),
      ]),
      const SizedBox(height: 6),
      RatingRow(_p),
      const SizedBox(height: 16),
      Text(_p.description.isNotEmpty ? _p.description : _p.summary, style: tt.bodyLarge?.copyWith(height: 1.45)),
      if (_p.specs.isNotEmpty) ...[
        const SizedBox(height: 20),
        Text('Specifications', style: tt.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        Container(
          decoration:
              BoxDecoration(border: Border.all(color: cs.outlineVariant), borderRadius: BorderRadius.circular(12)),
          child: Column(children: [
            for (var i = 0; i < _p.specs.length; i++)
              Container(
                color: i.isEven ? cs.surfaceContainerLow : null,
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: Row(children: [
                  Expanded(child: Text(_p.specs[i].label, style: TextStyle(color: cs.onSurfaceVariant))),
                  Expanded(
                      child: Text(_p.specs[i].value,
                          textAlign: TextAlign.end, style: const TextStyle(fontWeight: FontWeight.w600))),
                ]),
              ),
          ]),
        ),
      ],
      const SizedBox(height: 24),
      Row(children: [
        Container(
          decoration:
              BoxDecoration(border: Border.all(color: cs.outlineVariant), borderRadius: BorderRadius.circular(14)),
          child: Row(children: [
            tapId('pdp-qty-dec', 'Decrease quantity', _qty > 1 ? dec : null,
                IconButton(onPressed: _qty > 1 ? dec : null, icon: const Icon(Icons.remove))),
            textId('pdp-qty-value', '$_qty',
                SizedBox(
                    width: 32,
                    child: Text('$_qty',
                        textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)))),
            tapId('pdp-qty-inc', 'Increase quantity', inc, IconButton(onPressed: inc, icon: const Icon(Icons.add))),
          ]),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: tapId(
            'btn-pdp-add-cart',
            'Add to Cart',
            _p.inStock ? _add : null,
            FilledButton.icon(
              onPressed: _p.inStock ? _add : null,
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
              icon: const Icon(Icons.add_shopping_cart),
              label: const Text('Add to Cart', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            ),
          ),
        ),
      ]),
      const SizedBox(height: 24),
    ]);
  }
}

// ───────────────────────── Cart sheet ─────────────────────────

class CartSheet extends StatefulWidget {
  final CartModel cart;
  const CartSheet({super.key, required this.cart});
  @override
  State<CartSheet> createState() => _CartSheetState();
}

class _CartSheetState extends State<CartSheet> {
  late final _promo = TextEditingController(text: widget.cart.promoCode);
  String? _promoMsg, _err;
  Map<String, dynamic>? _order;
  bool _busy = false;

  @override
  void dispose() {
    _promo.dispose();
    super.dispose();
  }

  void _apply() {
    final ok = widget.cart.applyPromo(_promo.text);
    setState(() => _promoMsg = ok ? null : 'Invalid promo code');
  }

  Future<void> _checkout() async {
    final cart = widget.cart;
    setState(() {
      _busy = true;
      _err = null;
    });
    try {
      final res = await Api.postJson('/api/v1/evercart/checkout', {
        'items': [
          for (final l in cart.lines.values) {'productId': l.product.id, 'quantity': l.qty}
        ],
        if (cart.promoApplied) 'promoCode': cart.promoCode,
      });
      if (!mounted) return;
      setState(() => _order = res as Map<String, dynamic>);
      _promo.clear();
      cart.clear();
    } catch (e) {
      if (mounted) setState(() => _err = 'Checkout failed. Please try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final h = MediaQuery.sizeOf(context).height;
    return Semantics(
      identifier: 'drawer-cart',
      label: 'Cart',
      container: true,
      child: SizedBox(
        height: h * 0.85,
        child: ListenableBuilder(listenable: widget.cart, builder: (context, _) => _content(context)),
      ),
    );
  }

  Widget _content(BuildContext context) {
    final cart = widget.cart;
    final cs = Theme.of(context).colorScheme;
    final o = _order;
    final useOrder = o != null && cart.isEmpty;
    int ov(String k) => (o?[k] as num?)?.toInt() ?? 0;
    final sub = useOrder ? ov('subtotalCents') : cart.subtotal;
    final disc = useOrder ? ov('discountCents') : cart.discount;
    final tax = useOrder ? ov('taxCents') : cart.tax;
    final total = useOrder ? ov('totalCents') : cart.total;
    final lines = cart.lines.values.toList(growable: false);
    Widget row(String l, String v, {bool bold = false, Color? color}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: Row(children: [
            Expanded(child: Text(l, style: TextStyle(color: color ?? cs.onSurfaceVariant))),
            Text(v, style: TextStyle(fontWeight: bold ? FontWeight.w800 : FontWeight.w600, color: color)),
          ]),
        );
    return Column(children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 8, 8),
        child: Row(children: [
          Text('Your Cart', style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(width: 8),
          Text('${cart.count} items', style: TextStyle(color: cs.onSurfaceVariant)),
          const Spacer(),
          IconButton(onPressed: () => Navigator.of(context).pop(), icon: const Icon(Icons.close)),
        ]),
      ),
      if (o != null)
        Container(
          margin: const EdgeInsets.fromLTRB(16, 0, 16, 8),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
              color: const Color(0xFF16A34A).withValues(alpha: 0.14), borderRadius: BorderRadius.circular(14)),
          child: Row(children: [
            const Icon(Icons.check_circle, color: Color(0xFF16A34A)),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('Order confirmed', style: TextStyle(fontWeight: FontWeight.w700)),
                textId('order-confirmation-id', '${o['orderId']}',
                    SelectableText('${o['orderId']}', style: const TextStyle(fontFamily: 'monospace'))),
              ]),
            ),
          ]),
        ),
      Expanded(
        child: cart.isEmpty
            ? Center(
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Icon(Icons.shopping_bag_outlined, size: 48, color: cs.outline),
                  const SizedBox(height: 8),
                  Text(o != null ? 'Thanks for shopping with EverCart!' : 'Your cart is empty',
                      style: TextStyle(color: cs.onSurfaceVariant)),
                ]),
              )
            : ListView.separated(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                itemCount: lines.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (_, i) => _line(lines[i]),
              ),
      ),
      Container(
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
        decoration:
            BoxDecoration(color: cs.surfaceContainerLow, border: Border(top: BorderSide(color: cs.outlineVariant))),
        child: Column(children: [
          Row(children: [
            Expanded(
              child: Semantics(
                identifier: 'input-promo',
                label: 'Promo code',
                textField: true,
                container: true,
                child: TextField(
                  controller: _promo,
                  textCapitalization: TextCapitalization.characters,
                  onSubmitted: (_) => _apply(),
                  decoration: InputDecoration(
                    hintText: 'Promo code',
                    isDense: true,
                    prefixIcon: const Icon(Icons.local_offer_outlined, size: 20),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 10),
            tapId('btn-apply-promo', 'Apply promo code', _apply,
                OutlinedButton(
                    onPressed: _apply,
                    style: OutlinedButton.styleFrom(minimumSize: const Size(0, 46)),
                    child: const Text('Apply'))),
          ]),
          if (_promoMsg != null || cart.promoApplied)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  _promoMsg ?? '${cart.promoCode} applied · ${cart.config?.discountPct ?? 0}% off',
                  style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: _promoMsg != null ? cs.error : const Color(0xFF16A34A)),
                ),
              ),
            ),
          const SizedBox(height: 12),
          row('Subtotal', money(sub)),
          if (disc > 0) row('Discount', '-${money(disc)}', color: const Color(0xFF16A34A)),
          row('Tax (${((cart.config?.taxRate ?? 0) * 100).toStringAsFixed(2)}%)', money(tax)),
          const Divider(height: 18),
          Row(children: [
            const Expanded(child: Text('Total', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800))),
            textId('cart-total', money(total),
                Text(money(total), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800))),
          ]),
          if (_err != null)
            Padding(padding: const EdgeInsets.only(top: 6), child: Text(_err!, style: TextStyle(color: cs.error))),
          const SizedBox(height: 12),
          tapId(
            'btn-checkout',
            'Checkout',
            cart.isEmpty || _busy ? null : _checkout,
            FilledButton(
              onPressed: cart.isEmpty || _busy ? null : _checkout,
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
              child: _busy
                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Text('Checkout', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            ),
          ),
        ]),
      ),
    ]);
  }

  Widget _line(CartLine l) {
    final p = l.product;
    final cart = widget.cart;
    final cs = Theme.of(context).colorScheme;
    void dec() => cart.setQty(p.id, l.qty - 1);
    void inc() => cart.setQty(p.id, l.qty + 1);
    void rm() => cart.setQty(p.id, 0);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(10),
          child: SizedBox(width: 60, height: 60, child: NetImage(Api.productImg(p.id, 'main', 256), tint: p.accent)),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(p.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 2),
            Text(money(p.priceCents), style: TextStyle(color: cs.onSurfaceVariant)),
          ]),
        ),
        tapId('cart-qty-dec-${p.id}', 'Decrease ${p.title}', dec,
            IconButton(
                visualDensity: VisualDensity.compact, onPressed: dec, icon: const Icon(Icons.remove_circle_outline))),
        textId('cart-qty-${p.id}', '${l.qty}', Text('${l.qty}', style: const TextStyle(fontWeight: FontWeight.w700))),
        tapId('cart-qty-inc-${p.id}', 'Increase ${p.title}', inc,
            IconButton(
                visualDensity: VisualDensity.compact, onPressed: inc, icon: const Icon(Icons.add_circle_outline))),
        tapId('cart-remove-${p.id}', 'Remove ${p.title}', rm,
            IconButton(
                visualDensity: VisualDensity.compact,
                onPressed: rm,
                icon: Icon(Icons.delete_outline, color: cs.error))),
      ]),
    );
  }
}
