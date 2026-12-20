import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:http/http.dart' as http;
import 'appbench_env.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  runApp(const EverCartApp());
}

Semantics sem(String id, Widget child, {String? label, bool button = false}) {
  return Semantics(identifier: id, label: label ?? id, container: true, button: button, child: child);
}

String get base => getFixtureBaseUrl();
String get nonce => getRunNonce();
Map<String, String> get hdrs => {'X-AppBench-Run-Nonce': nonce};

String money(int cents) {
  final s = (cents / 100).toStringAsFixed(2);
  final parts = s.split('.');
  String ip = parts[0];
  String out = '';
  while (ip.length > 3) {
    out = ',${ip.substring(ip.length - 3)}$out';
    ip = ip.substring(0, ip.length - 3);
  }
  return '\$$ip$out.${parts[1]}';
}

String rasterUrl(String id, String view, int size) {
  return '$base/assets/product/$id/$view.bmp?size=$size&nonce=${Uri.encodeComponent(nonce)}';
}

String heroRaster(String raw) {
  String r = raw;
  if (r.contains('.svg')) r = r.replaceAll('.svg', '.bmp');
  if (!r.startsWith('http')) r = '$base$r';
  final sep = r.contains('?') ? '&' : '?';
  return '$r${sep}size=512&nonce=${Uri.encodeComponent(nonce)}';
}

class Product {
  final String id, sku, title, brand, category, imageUrl, summary, description, badge;
  final int priceCents, reviewCount;
  final double rating;
  final bool inStock;
  final List<String> gallery;
  final List<Map<String, String>> specs;
  Product({required this.id, required this.sku, required this.title, required this.brand, required this.category, required this.imageUrl, required this.summary, required this.description, required this.badge, required this.priceCents, required this.reviewCount, required this.rating, required this.inStock, required this.gallery, required this.specs});
  factory Product.fromJson(Map<String, dynamic> j) {
    List<String> gal = [];
    final gl = j['galleryUrls'] as List?;
    if (gl != null) {
      for (final e in gl) {
        gal.add('$e');
      }
    }
    if (gal.isEmpty) gal = ['${j['imageUrl']}'];
    List<Map<String, String>> sp = [];
    final sl = j['specs'] as List?;
    if (sl != null) {
      for (final e in sl) {
        sp.add({'label': '${e['label']}', 'value': '${e['value']}'});
      }
    }
    return Product(
      id: '${j['id']}',
      sku: '${j['sku'] ?? ''}',
      title: '${j['title'] ?? ''}',
      brand: '${j['brand'] ?? ''}',
      category: '${j['category'] ?? ''}',
      imageUrl: '${j['imageUrl'] ?? ''}',
      summary: '${j['summary'] ?? ''}',
      description: '${j['description'] ?? j['summary'] ?? ''}',
      badge: '${j['badge'] ?? ''}',
      priceCents: (j['priceCents'] is int) ? j['priceCents'] as int : int.tryParse('${j['priceCents']}') ?? 0,
      reviewCount: (j['reviewCount'] is int) ? j['reviewCount'] as int : int.tryParse('${j['reviewCount']}') ?? 0,
      rating: (j['rating'] is num) ? (j['rating'] as num).toDouble() : double.tryParse('${j['rating']}') ?? 0,
      inStock: j['inStock'] != false,
      gallery: gal,
      specs: sp,
    );
  }
}

class StoreConfig {
  final String discountCode;
  final int discountPct;
  final double taxRate;
  final List<String> categories;
  final Map<String, dynamic> hero;
  StoreConfig({required this.discountCode, required this.discountPct, required this.taxRate, required this.categories, required this.hero});
  factory StoreConfig.fromJson(Map<String, dynamic> j) {
    List<String> cats = [];
    final cl = j['categories'] as List?;
    if (cl != null) {
      for (final e in cl) {
        cats.add('$e');
      }
    }
    if (cats.isEmpty) cats = ['All'];
    Map<String, dynamic> h = {};
    if (j['heroBanner'] is Map) h = Map<String, dynamic>.from(j['heroBanner'] as Map);
    return StoreConfig(
      discountCode: '${j['discountCode'] ?? 'WINTER15'}',
      discountPct: (j['discountPct'] is int) ? j['discountPct'] as int : int.tryParse('${j['discountPct']}') ?? 15,
      taxRate: (j['taxRate'] is num) ? (j['taxRate'] as num).toDouble() : 0.0825,
      categories: cats,
      hero: h,
    );
  }
}

class CartStore extends ChangeNotifier {
  final Map<String, Product> prods = {};
  final Map<String, int> qty = {};
  void add(Product p, int n) {
    prods[p.id] = p;
    qty[p.id] = (qty[p.id] ?? 0) + n;
    notifyListeners();
  }

  void setQty(String id, int n) {
    if (n <= 0) {
      qty.remove(id);
      prods.remove(id);
    } else {
      qty[id] = n;
    }
    notifyListeners();
  }

  void remove(String id) {
    qty.remove(id);
    prods.remove(id);
    notifyListeners();
  }

  int get count => qty.values.fold(0, (a, b) => a + b);
  int get subtotal => qty.entries.fold(0, (a, e) => a + (prods[e.key]?.priceCents ?? 0) * e.value);
}

final CartStore cart = CartStore();

class EverCartApp extends StatefulWidget {
  const EverCartApp({super.key});
  @override
  State<EverCartApp> createState() => _AppS();
}

class _AppS extends State<EverCartApp> {
  bool dark = false;
  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final v = await readPref('appbench_theme');
      if (mounted && v == 'dark') setState(() => dark = true);
    } catch (_) {}
  }

  void toggle() {
    setState(() => dark = !dark);
    try {
      writePref('appbench_theme', dark ? 'dark' : 'light');
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: cart,
      builder: (ctx, w) {
        return MaterialApp(
          title: 'EverCart',
          debugShowCheckedModeBanner: false,
          theme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: Colors.blue), useMaterial3: true),
          darkTheme: ThemeData.dark(useMaterial3: true),
          themeMode: dark ? ThemeMode.dark : ThemeMode.light,
          home: StorefrontPage(onToggleTheme: toggle, dark: dark),
        );
      },
    );
  }
}

class StorefrontPage extends StatefulWidget {
  final VoidCallback onToggleTheme;
  final bool dark;
  const StorefrontPage({super.key, required this.onToggleTheme, required this.dark});
  @override
  State<StorefrontPage> createState() => _StoreS();
}

class _StoreS extends State<StorefrontPage> {
  StoreConfig? config;
  List<Product> items = [];
  bool loading = true;
  bool loadingMore = false;
  bool hasMore = true;
  String category = 'All';
  String query = '';
  String sort = 'Featured';
  final ScrollController sc = ScrollController();
  final TextEditingController searchC = TextEditingController();
  Timer? deb;

  String sortParam() {
    if (sort.startsWith('Price: Low')) return 'price_asc';
    if (sort.startsWith('Price: High')) return 'price_desc';
    if (sort == 'Rating') return 'rating';
    return 'featured';
  }

  @override
  void initState() {
    super.initState();
    sc.addListener(_onScroll);
    _init();
  }

  Future<void> _init() async {
    try {
      final r = await http.get(Uri.parse('$base/api/v1/evercart/config'), headers: hdrs);
      if (r.statusCode == 200) {
        config = StoreConfig.fromJson(json.decode(r.body) as Map<String, dynamic>);
      }
    } catch (_) {}
    if (mounted) setState(() {});
    await reload();
  }

  Future<void> reload() async {
    if (!mounted) return;
    setState(() {
      loading = true;
      items = [];
      hasMore = true;
    });
    await _fetch(0, true);
    if (sc.hasClients) {
      try {
        sc.jumpTo(0);
      } catch (_) {}
    }
    if (mounted) setState(() => loading = false);
  }

  Future<void> _fetch(int offset, bool fresh) async {
    if (loadingMore) return;
    if (mounted) setState(() => loadingMore = true);
    try {
      final cat = category == 'All' ? '' : category;
      final uri = Uri.parse('$base/api/v1/evercart/products?offset=$offset&limit=40&category=${Uri.encodeComponent(cat)}&q=${Uri.encodeComponent(query)}&sort=${Uri.encodeComponent(sortParam())}');
      final r = await http.get(uri, headers: hdrs);
      if (r.statusCode == 200) {
        final j = json.decode(r.body) as Map<String, dynamic>;
        final raw = (j['items'] as List?) ?? [];
        final list = raw.map((e) => Product.fromJson(e as Map<String, dynamic>)).toList();
        if (mounted) {
          setState(() {
            if (fresh) {
              items = list;
            } else {
              items.addAll(list);
            }
            hasMore = (j['hasMore'] ?? false) == true && list.isNotEmpty;
          });
        }
      }
    } catch (_) {}
    if (mounted) setState(() => loadingMore = false);
  }

  void _onScroll() {
    if (!sc.hasClients) return;
    if (sc.position.pixels > sc.position.maxScrollExtent - 800 && hasMore && !loadingMore && !loading) {
      _fetch(items.length, false);
    }
  }

  Widget buildSearchRow() {
    final searchField = sem(
      'input-search',
      TextField(
        controller: searchC,
        decoration: const InputDecoration(hintText: 'Search products', border: OutlineInputBorder(), isDense: true),
        onChanged: (v) {
          deb?.cancel();
          deb = Timer(const Duration(milliseconds: 400), () {
            query = v;
            reload();
          });
        },
      ),
    );
    final sortBtn = sem(
      'select-sort',
      PopupMenuButton<String>(
        initialValue: sort,
        tooltip: 'Sort',
        onSelected: (v) {
          setState(() => sort = v);
          reload();
        },
        itemBuilder: (ctx) {
          return ['Featured', 'Price: Low→High', 'Price: High→Low', 'Rating'].map((e) => PopupMenuItem(value: e, child: Text(e))).toList();
        },
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
          decoration: BoxDecoration(border: Border.all(color: Colors.grey), borderRadius: BorderRadius.circular(4)),
          child: Text(sort),
        ),
      ),
      label: sort,
      button: true,
    );
    return Padding(
      padding: const EdgeInsets.all(8),
      child: Row(
        children: [Expanded(child: searchField), const SizedBox(width: 8), sortBtn],
      ),
    );
  }

  Widget buildHero() {
    if (config == null) return const SizedBox.shrink();
    final title = '${config!.hero['title'] ?? 'Featured'}';
    final sub = '${config!.hero['subtitle'] ?? ''}';
    final img = heroRaster('${config!.hero['imageUrl'] ?? '/assets/product/prod_0001/main.bmp'}');
    final inner = Container(
      width: double.infinity,
      margin: const EdgeInsets.symmetric(horizontal: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: Theme.of(context).colorScheme.primaryContainer, borderRadius: BorderRadius.circular(8)),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)), Text(sub)],
            ),
          ),
          SizedBox(
            width: 90,
            height: 90,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: Image.network(img, headers: hdrs, fit: BoxFit.cover, errorBuilder: (a, b, c) => Container(color: Colors.grey.shade300)),
            ),
          ),
        ],
      ),
    );
    return sem('hero-banner', inner);
  }

  Widget buildChips() {
    final cats = config?.categories ?? ['All'];
    List<Widget> chips = [];
    for (final c in cats) {
      final id = 'cat-chip-${c.toLowerCase()}';
      final sel = category == c;
      chips.add(Padding(
        padding: const EdgeInsets.only(right: 6),
        child: sem(id, FilterChip(label: Text(c), selected: sel, onSelected: (v) {
          setState(() => category = c);
          reload();
        }), label: c, button: true),
      ));
    }
    return SizedBox(
      height: 44,
      child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6), children: chips),
    );
  }

  Widget buildGrid(int cols) {
    if (loading && items.isEmpty) return const Expanded(child: Center(child: CircularProgressIndicator()));
    final grid = GridView.builder(
      controller: sc,
      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: cols, childAspectRatio: 0.62, crossAxisSpacing: 8, mainAxisSpacing: 8),
      padding: const EdgeInsets.all(8),
      itemCount: items.length + (hasMore ? 1 : 0),
      itemBuilder: (ctx, i) {
        if (i >= items.length) {
          if (hasMore && !loadingMore) {
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (mounted) _fetch(items.length, false);
            });
          }
          return const Center(child: CircularProgressIndicator());
        }
        return buildCard(items[i]);
      },
    );
    return Expanded(child: sem('product-grid', grid, label: 'product grid'));
  }

  Widget buildCard(Product p) {
    final img = Image.network(rasterUrl(p.id, 'main', 256), headers: hdrs, fit: BoxFit.cover, gaplessPlayback: true, errorBuilder: (a, b, c) => Container(color: Colors.grey.shade200, child: const Icon(Icons.image)));
    Widget badgeW = const SizedBox.shrink();
    if (p.badge.isNotEmpty) {
      badgeW = Positioned(
        top: 6,
        left: 6,
        child: Container(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), decoration: BoxDecoration(color: Colors.black87, borderRadius: BorderRadius.circular(4)), child: Text(p.badge, style: const TextStyle(color: Colors.white, fontSize: 10))),
      );
    }
    final addBtn = sem(
      'btn-quick-add-${p.id}',
      SizedBox(width: double.infinity, child: ElevatedButton(onPressed: () {
        cart.add(p, 1);
        ScaffoldMessenger.of(context).hideCurrentSnackBar();
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Added to cart'), duration: Duration(milliseconds: 600)));
      }, child: const Text('Add'))),
      label: 'Add ${p.id}',
      button: true,
    );
    final card = Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => PdpPage(productId: p.id, seed: p))),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            AspectRatio(aspectRatio: 1, child: Stack(children: [Container(color: Colors.grey.shade200, width: double.infinity), Positioned.fill(child: img), badgeW])),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('${p.brand} ${p.title}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                  Text(money(p.priceCents), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold)),
                  Text('★ ${p.rating} (${p.reviewCount})', style: const TextStyle(fontSize: 11, color: Colors.grey)),
                  const SizedBox(height: 4),
                  addBtn,
                ],
              ),
            ),
          ],
        ),
      ),
    );
    return sem('product-card-${p.id}', card, label: p.title);
  }

  @override
  Widget build(BuildContext context) {
    final w = MediaQuery.of(context).size.width;
    final cols = w >= 1200 ? 4 : (w >= 900 ? 3 : 2);
    final openCartBtn = sem('btn-open-cart', IconButton(icon: const Icon(Icons.shopping_cart), onPressed: () => openCartSheet(context)), label: 'Open cart', button: true);
    final badge = sem('cart-badge', Text('${cart.count}', style: const TextStyle(fontSize: 1, color: Colors.transparent)), label: '${cart.count}');
    final body = Column(
      children: [buildSearchRow(), buildHero(), buildChips(), buildGrid(cols), badge],
    );
    final scaf = Scaffold(
      appBar: AppBar(
        title: const Text('EverCart'),
        actions: [IconButton(icon: Icon(widget.dark ? Icons.light_mode : Icons.dark_mode), onPressed: widget.onToggleTheme), openCartBtn],
      ),
      body: body,
    );
    return sem('screen-storefront', scaf, label: 'storefront');
  }
}

String viewName(int i) {
  if (i == 1) return 'angle-2';
  if (i == 2) return 'angle-3';
  return 'main';
}

class PdpPage extends StatefulWidget {
  final String productId;
  final Product? seed;
  const PdpPage({super.key, required this.productId, this.seed});
  @override
  State<PdpPage> createState() => _PdpS();
}

class _PdpS extends State<PdpPage> {
  Product? p;
  int gal = 0;
  int qty = 1;
  @override
  void initState() {
    super.initState();
    p = widget.seed;
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await http.get(Uri.parse('$base/api/v1/evercart/products/${widget.productId}'), headers: hdrs);
      if (r.statusCode == 200 && mounted) {
        setState(() => p = Product.fromJson(json.decode(r.body) as Map<String, dynamic>));
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final prod = p;
    Widget content;
    if (prod == null) {
      content = const Center(child: CircularProgressIndicator());
    } else {
      List<Widget> thumbs = [];
      for (int i = 0; i < 3; i++) {
        final t = InkWell(
          onTap: () => setState(() => gal = i),
          child: Container(decoration: BoxDecoration(border: Border.all(color: gal == i ? Colors.blue : Colors.grey)), width: 64, height: 64, child: Image.network(rasterUrl(prod.id, viewName(i), 256), headers: hdrs, fit: BoxFit.cover, errorBuilder: (a, b, c) => Container(color: Colors.grey.shade200))),
        );
        thumbs.add(Padding(padding: const EdgeInsets.all(4), child: sem('pdp-thumb-$i', t, label: 'thumb $i', button: true)));
      }
      List<Widget> specRows = [];
      for (final s in prod.specs) {
        specRows.add(Row(children: [Expanded(child: Text('${s['label']}', style: const TextStyle(fontWeight: FontWeight.w600))), Expanded(child: Text('${s['value']}'))]));
      }
      final decBtn = sem('pdp-qty-dec', IconButton(icon: const Icon(Icons.remove), onPressed: () => setState(() => qty = qty > 1 ? qty - 1 : 1)), label: 'dec', button: true);
      final valTxt = sem('pdp-qty-value', Text('$qty'), label: '$qty');
      final incBtn = sem('pdp-qty-inc', IconButton(icon: const Icon(Icons.add), onPressed: () => setState(() => qty++)), label: 'inc', button: true);
      final addBtn = sem('btn-pdp-add-cart', ElevatedButton(onPressed: () {
        cart.add(prod, qty);
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Added to cart'), duration: Duration(milliseconds: 600)));
      }, child: const Text('Add to Cart')), label: 'Add to Cart', button: true);
      content = ListView(
        children: [
          AspectRatio(aspectRatio: 1, child: Image.network(rasterUrl(prod.id, viewName(gal), 512), key: ValueKey(gal), headers: hdrs, fit: BoxFit.cover, gaplessPlayback: true, errorBuilder: (a, b, c) => Container(color: Colors.grey.shade200))),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: thumbs),
          Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(prod.title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                Text('SKU: ${prod.sku} - ${prod.brand} - ${prod.category}', style: const TextStyle(color: Colors.grey)),
                Text(money(prod.priceCents), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold)),
                Text(prod.inStock ? 'In Stock' : 'Out of Stock', style: TextStyle(color: prod.inStock ? Colors.green : Colors.red)),
                const SizedBox(height: 8),
                Text(prod.description),
                const SizedBox(height: 8),
                ...specRows,
                const SizedBox(height: 12),
                Row(children: [decBtn, valTxt, incBtn, const SizedBox(width: 12), Expanded(child: addBtn)]),
              ],
            ),
          ),
        ],
      );
    }
    final backBtn = sem('btn-pdp-back', IconButton(icon: const Icon(Icons.arrow_back), onPressed: () => Navigator.pop(context)), label: 'Back', button: true);
    final scaf = Scaffold(appBar: AppBar(title: Text(prod?.title ?? 'Product'), leading: backBtn), body: content);
    return sem('screen-pdp', scaf, label: 'pdp');
  }
}

Future<void> openCartSheet(BuildContext context) async {
  await showModalBottomSheet(context: context, isScrollControlled: true, builder: (_) => const CartSheet());
}

class CartSheet extends StatefulWidget {
  const CartSheet({super.key});
  @override
  State<CartSheet> createState() => _CartS();
}

class _CartS extends State<CartSheet> {
  final TextEditingController promoC = TextEditingController();
  bool promoApplied = false;
  String? promoMsg;
  String? orderId;
  bool busy = false;
  StoreConfig? config;
  @override
  void initState() {
    super.initState();
    _loadCfg();
  }

  Future<void> _loadCfg() async {
    try {
      final r = await http.get(Uri.parse('$base/api/v1/evercart/config'), headers: hdrs);
      if (r.statusCode == 200 && mounted) {
        setState(() => config = StoreConfig.fromJson(json.decode(r.body) as Map<String, dynamic>));
      }
    } catch (_) {}
  }

  int discountCents(int sub) {
    if (!promoApplied || config == null) return 0;
    return ((sub * config!.discountPct) / 100).round();
  }

  @override
  Widget build(BuildContext context) {
    return sem(
      'drawer-cart',
      DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.85,
        builder: (ctx, sc2) {
          return ListenableBuilder(
            listenable: cart,
            builder: (c2, w) {
              final sub = cart.subtotal;
              final disc = discountCents(sub);
              final tax = (((sub - disc) * (config?.taxRate ?? 0.0825))).round();
              final total = sub - disc + tax;
              List<Widget> rows = [];
              rows.add(const Text('Cart', style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)));
              if (cart.qty.isEmpty) {
                rows.add(const Padding(padding: EdgeInsets.all(16), child: Text('Cart is empty')));
              }
              for (final e in cart.qty.entries) {
                final pr = cart.prods[e.key];
                if (pr == null) continue;
                final q = e.value;
                rows.add(ListTile(
                  leading: SizedBox(width: 48, height: 48, child: Image.network(rasterUrl(pr.id, 'main', 256), headers: hdrs, fit: BoxFit.cover, errorBuilder: (a, b, c) => Container(color: Colors.grey.shade200))),
                  title: Text(pr.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: Text(money(pr.priceCents)),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(icon: const Icon(Icons.remove), onPressed: () => cart.setQty(e.key, q - 1)),
                      Text('$q'),
                      IconButton(icon: const Icon(Icons.add), onPressed: () => cart.setQty(e.key, q + 1)),
                      IconButton(icon: const Icon(Icons.delete), onPressed: () => cart.remove(e.key)),
                    ],
                  ),
                ));
              }
              final promoField = sem('input-promo', TextField(controller: promoC, decoration: const InputDecoration(hintText: 'Promo code', border: OutlineInputBorder(), isDense: true)), label: 'promo');
              final applyBtn = sem('btn-apply-promo', ElevatedButton(onPressed: () {
                final code = promoC.text.trim();
                final ok = config != null && code.toUpperCase() == config!.discountCode.toUpperCase();
                setState(() {
                  promoApplied = ok;
                  promoMsg = ok ? 'Applied' : 'Invalid code';
                });
              }, child: const Text('Apply')), label: 'Apply promo', button: true);
              rows.add(Row(children: [Expanded(child: promoField), const SizedBox(width: 8), applyBtn]));
              if (promoMsg != null) rows.add(Text(promoMsg!));
              rows.add(const SizedBox(height: 8));
              rows.add(Text('Subtotal: ${money(sub)}'));
              if (promoApplied) rows.add(Text('Discount: -${money(disc)}'));
              rows.add(Text('Tax: ${money(tax)}'));
              rows.add(sem('cart-total', Text('Total: ${money(total)}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)), label: money(total)));
              rows.add(const SizedBox(height: 8));
              rows.add(sem('btn-checkout', SizedBox(width: double.infinity, child: ElevatedButton(onPressed: (busy || cart.qty.isEmpty) ? null : () async {
                setState(() => busy = true);
                try {
                  final body = json.encode({'items': cart.qty.entries.map((en) => {'productId': en.key, 'quantity': en.value}).toList(), 'promoCode': promoApplied ? promoC.text.trim() : ''});
                  final r = await http.post(Uri.parse('$base/api/v1/evercart/checkout'), headers: {...hdrs, 'Content-Type': 'application/json'}, body: body);
                  if (r.statusCode == 200 && mounted) {
                    final j = json.decode(r.body) as Map<String, dynamic>;
                    setState(() => orderId = '${j['orderId']}');
                  }
                } catch (_) {}
                if (mounted) setState(() => busy = false);
              }, child: Text(busy ? 'Checking out...' : 'Checkout'))), label: 'Checkout', button: true));
              if (orderId != null) rows.add(sem('order-confirmation-id', Text('Order: $orderId', style: const TextStyle(fontWeight: FontWeight.bold)), label: orderId!));
              return Container(padding: const EdgeInsets.all(12), child: ListView(controller: sc2, children: rows));
            },
          );
        },
      ),
      label: 'cart drawer',
    );
  }
}
