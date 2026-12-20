import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'dart:convert';
import 'dart:async';
import 'package:http/http.dart' as http;
import 'appbench_env.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SemanticsBinding.instance.ensureSemantics();
  String themePref = '';
  try {
    final v = await readPref('appbench_theme');
    themePref = (v ?? '').toString();
  } catch (_) {}
  runApp(EverCartApp(initialDark: themePref == 'dark'));
}

String fmtCents(int c) {
  final neg = c < 0;
  c = c.abs();
  final d = c ~/ 100;
  final r = (c % 100).toString().padLeft(2, '0');
  String s = d.toString();
  String out = '';
  int n = 0;
  for (int i = s.length - 1; i >= 0; i--) {
    out = s[i] + out;
    n++;
    if (n % 3 == 0 && i != 0) out = ',$out';
  }
  return (neg ? '-\$' : '\$') + '$out.$r';
}

Semantics sem(String id, Widget child,
    {String? label, bool button = false, bool textField = false}) {
  return Semantics(
    identifier: id,
    label: label ?? id,
    container: true,
    button: button,
    textField: textField,
    child: child,
  );
}

class CartMgr {
  static final Map<String, Map<String, dynamic>> items = {};
  static String promoText = '';
  static bool promoApplied = false;
  static String? orderId;
  static ValueNotifier<int> tick = ValueNotifier(0);
  static int get count =>
      items.values.fold(0, (a, e) => a + ((e['qty'] as int?) ?? 0));
  static int subtotal() => items.values.fold(
      0,
      (a, e) =>
          a + (((e['priceCents'] as int?) ?? 0) * ((e['qty'] as int?) ?? 0)));
  static void bump() => tick.value++;
  static void add(Map<String, dynamic> p, int qty) {
    final id = p['id'].toString();
    if (items.containsKey(id)) {
      items[id]!['qty'] = ((items[id]!['qty'] as int) + qty);
      items[id]!.addAll(p);
      items[id]!['qty'] = ((items[id]!['qty'] as int));
    } else {
      items[id] = {...p, 'qty': qty};
    }
    bump();
  }

  static void clearOrder() {
    orderId = null;
  }
}

class EverCartApp extends StatefulWidget {
  final bool initialDark;
  const EverCartApp({super.key, this.initialDark = false});
  @override
  State<EverCartApp> createState() => _EverCartAppState();
}

class _EverCartAppState extends State<EverCartApp> {
  late bool dark;
  @override
  void initState() {
    super.initState();
    dark = widget.initialDark;
  }

  void toggle() {
    setState(() => dark = !dark);
    try {
      writePref('appbench_theme', dark ? 'dark' : 'light');
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'EverCart',
      theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: Colors.teal),
          useMaterial3: true),
      darkTheme: ThemeData.dark(useMaterial3: true),
      themeMode: dark ? ThemeMode.dark : ThemeMode.light,
      home: StorefrontPage(dark: dark, onToggle: toggle),
    );
  }
}

class StorefrontPage extends StatefulWidget {
  final bool dark;
  final VoidCallback onToggle;
  const StorefrontPage({super.key, required this.dark, required this.onToggle});
  @override
  State<StorefrontPage> createState() => _StorefrontPageState();
}

class _StorefrontPageState extends State<StorefrontPage> {
  Map<String, dynamic>? config;
  List<dynamic> products = [];
  int total = 500;
  bool hasMore = true;
  bool loading = false;
  bool configLoading = true;
  String category = 'All';
  String query = '';
  String sort = 'Featured';
  final ScrollController sc = ScrollController();
  final TextEditingController searchCtrl = TextEditingController();
  Timer? deb;

  String get base => getFixtureBaseUrl();
  String get nonce => getRunNonce();
  Map<String, String> get hdr => {'X-AppBench-Run-Nonce': nonce};

  String sortParam() {
    if (sort.startsWith('Price: Low')) return 'price_asc';
    if (sort.startsWith('Price: High')) return 'price_desc';
    if (sort == 'Rating') return 'rating';
    return 'featured';
  }

  String imgUrl(String id, {int size = 256}) =>
      '$base/assets/product/$id/main.bmp?size=$size&nonce=${Uri.encodeComponent(nonce)}';

  String heroUrl(String path) {
    final sep = path.contains('?') ? '&' : '?';
    return '$base$path${sep}size=512&nonce=${Uri.encodeComponent(nonce)}';
  }

  @override
  void initState() {
    super.initState();
    sc.addListener(() {
      if (sc.position.pixels > sc.position.maxScrollExtent - 800 &&
          !loading &&
          hasMore) {
        loadMore();
      }
    });
    fetchConfig().then((_) => reload());
  }

  Future<void> fetchConfig() async {
    try {
      final r = await http.get(
          Uri.parse('$base/api/v1/evercart/config?nonce=${Uri.encodeComponent(nonce)}'),
          headers: hdr);
      if (r.statusCode == 200) {
        config = json.decode(r.body) as Map<String, dynamic>;
      }
    } catch (_) {}
    if (mounted) setState(() => configLoading = false);
  }

  Future<void> reload() async {
    setState(() {
      products = [];
      hasMore = true;
    });
    await loadMore(reset: true);
  }

  Future<void> loadMore({bool reset = false}) async {
    if (loading) return;
    setState(() => loading = true);
    final off = reset ? 0 : products.length;
    try {
      final uri = Uri.parse('$base/api/v1/evercart/products').replace(
          queryParameters: {
            'offset': '$off',
            'limit': '40',
            'category': category,
            'q': query,
            'sort': sortParam(),
            'nonce': nonce,
          });
      final r = await http.get(uri, headers: hdr);
      if (r.statusCode == 200) {
        final j = json.decode(r.body) as Map<String, dynamic>;
        final items = (j['items'] as List?) ?? [];
        setState(() {
          if (reset) products = items;
          else {
            final seen = products.map((e) => e['id']).toSet();
            for (var it in items) {
              if (!seen.contains(it['id'])) products.add(it);
            }
          }
          total = (j['total'] as int?) ?? products.length;
          hasMore = (j['hasMore'] as bool?) ?? false;
        });
      }
    } catch (_) {}
    if (mounted) setState(() => loading = false);
  }

  void openCart() => showCartSheet(context, config);

  @override
  Widget build(BuildContext context) {
    final cats = (config?['categories'] as List?)
            ?.map((e) => e.toString())
            .toList() ??
        ['All', 'Audio', 'Keyboards', 'Displays', 'Lighting', 'Travel', 'Wearables'];
    return sem(
      'screen-storefront',
      Scaffold(
        appBar: AppBar(
          title: const Text('EverCart'),
          actions: [
            IconButton(
                icon: Icon(widget.dark ? Icons.light_mode : Icons.dark_mode),
                onPressed: widget.onToggle),
            ValueListenableBuilder<int>(
              valueListenable: CartMgr.tick,
              builder: (_, __, ___) => Stack(
                alignment: Alignment.center,
                children: [
                  sem(
                      'btn-open-cart',
                      IconButton(
                          icon: const Icon(Icons.shopping_cart),
                          onPressed: openCart),
                      button: true),
                  Positioned(
                    right: 6,
                    top: 6,
                    child: sem(
                      'cart-badge',
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                            color: Colors.red,
                            borderRadius: BorderRadius.circular(10)),
                        child: Text('${CartMgr.count}',
                            style: const TextStyle(
                                color: Colors.white, fontSize: 11)),
                      ),
                      label: '${CartMgr.count}',
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        body: CustomScrollView(
          controller: sc,
          slivers: [
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: sem(
                            'input-search',
                            TextField(
                              controller: searchCtrl,
                              decoration: const InputDecoration(
                                  hintText: 'Search products',
                                  border: OutlineInputBorder(),
                                  prefixIcon: Icon(Icons.search)),
                              onChanged: (v) {
                                deb?.cancel();
                                deb = Timer(
                                    const Duration(milliseconds: 450), () {
                                  query = v;
                                  reload();
                                });
                              },
                            ),
                            textField: true,
                          ),
                        ),
                        const SizedBox(width: 8),
                        sem(
                          'select-sort',
                          DropdownButton<String>(
                            value: sort,
                            items: const [
                              'Featured',
                              'Price: Low→High',
                              'Price: High→Low',
                              'Rating'
                            ]
                                .map((e) => DropdownMenuItem(
                                    value: e, child: Text(e)))
                                .toList(),
                            onChanged: (v) {
                              if (v == null) return;
                              setState(() => sort = v);
                              reload();
                            },
                          ),
                          label: sort,
                          button: true,
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    if (config != null)
                      sem(
                        'hero-banner',
                        Container(
                          height: 150,
                          decoration: BoxDecoration(
                              color: Colors.teal.shade50,
                              borderRadius: BorderRadius.circular(12)),
                          clipBehavior: Clip.antiAlias,
                          child: Row(
                            children: [
                              Expanded(
                                child: Padding(
                                  padding: const EdgeInsets.all(14),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      Text(
                                          (config!['heroBanner']?['title'] ??
                                                  'Featured')
                                              .toString(),
                                          style: const TextStyle(
                                              fontSize: 20,
                                              fontWeight: FontWeight.bold)),
                                      const SizedBox(height: 4),
                                      Text(
                                          (config!['heroBanner']
                                                      ?['subtitle'] ??
                                                  '')
                                              .toString(),
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis),
                                    ],
                                  ),
                                ),
                              ),
                              SizedBox(
                                width: 150,
                                height: 150,
                                child: Image.network(
                                  heroUrl(config!['heroBanner']['imageUrl']
                                      .toString()),
                                  headers: hdr,
                                  fit: BoxFit.cover,
                                  gaplessPlayback: true,
                                ),
                              ),
                            ],
                          ),
                        ),
                        label:
                            '${config!['heroBanner']?['title']} ${config!['heroBanner']?['subtitle']}',
                      ),
                    const SizedBox(height: 10),
                    SizedBox(
                      height: 40,
                      child: ListView(
                        scrollDirection: Axis.horizontal,
                        children: cats
                            .map((c) => Padding(
                                  padding: const EdgeInsets.only(right: 8),
                                  child: sem(
                                    'cat-chip-${c.toLowerCase()}',
                                    ChoiceChip(
                                      label: Text(c),
                                      selected: category == c,
                                      onSelected: (_) {
                                        setState(() => category = c);
                                        sc.jumpTo(0);
                                        reload();
                                      },
                                    ),
                                    label: c,
                                    button: true,
                                  ),
                                ))
                            .toList(),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            sem(
              'product-grid',
              LayoutBuilder(builder: (ctx, cons) {
                int cols = 2;
                if (cons.maxWidth >= 1100) {
                  cols = 4;
                } else if (cons.maxWidth >= 900) {
                  cols = 3;
                }
                return SliverGrid(
                  gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                      crossAxisCount: cols,
                      childAspectRatio: 0.62,
                      crossAxisSpacing: 10,
                      mainAxisSpacing: 10),
                  delegate: SliverChildBuilderDelegate(
                    (c, i) {
                      if (i >= products.length) {
                        return const Center(
                            child: Padding(
                                padding: EdgeInsets.all(16),
                                child:
                                    CircularProgressIndicator()));
                      }
                      final p = products[i] as Map<String, dynamic>;
                      final id = p['id'].toString();
                      return productCard(p, id);
                    },
                    childCount: products.length + (hasMore ? 2 : 0),
                  ),
                );
              }),
              label: 'product grid ${products.length}',
            ),
            if (loading)
              const SliverToBoxAdapter(
                  child: Center(
                      child: Padding(
                          padding: EdgeInsets.all(16),
                          child: CircularProgressIndicator()))),
          ],
        ),
      ),
    );
  }

  Widget productCard(Map<String, dynamic> p, String id) {
    final price = (p['priceCents'] as int?) ?? 0;
    final rating = (p['rating'] is num) ? (p['rating'] as num).toDouble() : 4.0;
    final rc = (p['reviewCount'] as int?) ?? 0;
    final badge = (p['badge'] ?? '').toString();
    return sem(
      'product-card-$id',
      Card(
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () {
            Navigator.push(
                context,
                MaterialPageRoute(
                    builder: (_) => PdpPage(
                        productId: id, summary: p, config: config)));
          },
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Container(color: Colors.grey.shade200),
                    Image.network(imgUrl(id),
                        headers: hdr,
                        fit: BoxFit.cover,
                        gaplessPlayback: true,
                        errorBuilder: (_, __, ___) => const Icon(
                            Icons.image_not_supported)),
                    if (badge.isNotEmpty)
                      Positioned(
                        left: 6,
                        top: 6,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                              color: Colors.black87,
                              borderRadius: BorderRadius.circular(6)),
                          child: Text(badge,
                              style: const TextStyle(
                                  color: Colors.white, fontSize: 10)),
                        ),
                      ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${p['brand'] ?? ''} ${p['title'] ?? ''}',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 13)),
                    const SizedBox(height: 2),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(fmtCents(price),
                            style: const TextStyle(
                                fontWeight: FontWeight.bold)),
                        Text('★ $rating ($rc)',
                            style: const TextStyle(fontSize: 11)),
                      ],
                    ),
                    const SizedBox(height: 4),
                    sem(
                      'btn-quick-add-$id',
                      SizedBox(
                        width: double.infinity,
                        child: OutlinedButton(
                          onPressed: () {
                            CartMgr.add(p, 1);
                            ScaffoldMessenger.of(context).clearSnackBars();
                            ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                    content: Text('Added to cart'),
                                    duration: Duration(milliseconds: 600)));
                          },
                          child: const Text('Add'),
                        ),
                      ),
                      label: 'Add $id',
                      button: true,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
      label: '${p['title']}',
    );
  }
}

class PdpPage extends StatefulWidget {
  final String productId;
  final Map<String, dynamic>? summary;
  final Map<String, dynamic>? config;
  const PdpPage({super.key, required this.productId, this.summary, this.config});
  @override
  State<PdpPage> createState() => _PdpPageState();
}

class _PdpPageState extends State<PdpPage> {
  Map<String, dynamic>? p;
  int galIdx = 0;
  int qty = 1;
  String get base => getFixtureBaseUrl();
  String get nonce => getRunNonce();
  Map<String, String> get hdr => {'X-AppBench-Run-Nonce': nonce};

  String galUrl(int i) {
    final name = i == 0 ? 'main' : (i == 1 ? 'angle-2' : 'angle-3');
    return '$base/assets/product/${widget.productId}/$name.bmp?size=512&nonce=${Uri.encodeComponent(nonce)}';
  }

  @override
  void initState() {
    super.initState();
    p = widget.summary;
    fetchDetail();
  }

  Future<void> fetchDetail() async {
    try {
      final r = await http.get(
          Uri.parse(
              '$base/api/v1/evercart/products/${widget.productId}?nonce=${Uri.encodeComponent(nonce)}'),
          headers: hdr);
      if (r.statusCode == 200 && mounted) {
        setState(() => p = json.decode(r.body) as Map<String, dynamic>);
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final price = (p?['priceCents'] as int?) ?? 0;
    final specs = (p?['specs'] as List?) ?? [];
    return sem(
      'screen-pdp',
      Scaffold(
        appBar: AppBar(
          leading: sem(
            'btn-pdp-back',
            IconButton(
                icon: const Icon(Icons.arrow_back),
                onPressed: () => Navigator.pop(context)),
            button: true,
          ),
          title: Text((p?['title'] ?? 'Product').toString()),
        ),
        body: p == null
            ? const Center(child: CircularProgressIndicator())
            : SingleChildScrollView(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    AspectRatio(
                      aspectRatio: 1,
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: Image.network(galUrl(galIdx),
                            headers: hdr,
                            fit: BoxFit.cover,
                            gaplessPlayback: true,
                            errorBuilder: (_, __, ___) =>
                                const Icon(Icons.broken_image, size: 64)),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: List.generate(
                          3,
                          (i) => Padding(
                                padding: const EdgeInsets.only(right: 8),
                                child: sem(
                                  'pdp-thumb-$i',
                                  GestureDetector(
                                    onTap: () =>
                                        setState(() => galIdx = i),
                                    child: Container(
                                      width: 64,
                                      height: 64,
                                      decoration: BoxDecoration(
                                          border: Border.all(
                                              color: galIdx == i
                                                  ? Colors.teal
                                                  : Colors.grey,
                                              width: galIdx == i ? 3 : 1),
                                          borderRadius:
                                              BorderRadius.circular(8)),
                                      clipBehavior: Clip.antiAlias,
                                      child: Image.network(galUrl(i),
                                          headers: hdr,
                                          fit: BoxFit.cover,
                                          gaplessPlayback: true),
                                    ),
                                  ),
                                  label: 'thumb $i',
                                  button: true,
                                ),
                              )),
                    ),
                    const SizedBox(height: 10),
                    Text((p!['title'] ?? '').toString(),
                        style: const TextStyle(
                            fontSize: 20, fontWeight: FontWeight.bold)),
                    Text('SKU: ${p!['sku'] ?? ''} • ${p!['brand'] ?? ''}'),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        Text(fmtCents(price),
                            style: const TextStyle(
                                fontSize: 22, fontWeight: FontWeight.bold)),
                        const SizedBox(width: 12),
                        Text(((p!['inStock'] == true) ? 'In Stock' : 'Out of Stock'),
                            style: TextStyle(
                                color: (p!['inStock'] == true)
                                    ? Colors.green
                                    : Colors.red)),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text((p!['description'] ?? p!['summary'] ?? '').toString()),
                    const SizedBox(height: 8),
                    ...specs.map((s) => Padding(
                          padding: const EdgeInsets.symmetric(vertical: 2),
                          child: Row(
                            children: [
                              Expanded(
                                  child: Text((s['label'] ?? '').toString(),
                                      style: const TextStyle(
                                          fontWeight: FontWeight.w600))),
                              Expanded(
                                  flex: 2,
                                  child:
                                      Text((s['value'] ?? '').toString())),
                            ],
                          ),
                        )),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        sem(
                            'pdp-qty-dec',
                            IconButton(
                                icon: const Icon(Icons.remove),
                                onPressed: () => setState(
                                    () => qty = qty > 1 ? qty - 1 : 1)),
                            button: true),
                        sem('pdp-qty-value', Text('$qty',
                            style: const TextStyle(fontSize: 18)),
                            label: '$qty'),
                        sem(
                            'pdp-qty-inc',
                            IconButton(
                                icon: const Icon(Icons.add),
                                onPressed: () =>
                                    setState(() => qty++)),
                            button: true),
                        const SizedBox(width: 12),
                        Expanded(
                          child: sem(
                            'btn-pdp-add-cart',
                            ElevatedButton(
                              onPressed: () {
                                CartMgr.add(p!, qty);
                                ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                        content: Text('Added to cart'),
                                        duration:
                                            Duration(milliseconds: 600)));
                              },
                              child: const Text('Add to Cart'),
                            ),
                            button: true,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
      ),
      label: 'pdp ${widget.productId}',
    );
  }
}

void showCartSheet(BuildContext context, Map<String, dynamic>? config) {
  CartMgr.clearOrder();
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    builder: (_) => CartSheet(config: config),
  );
}

class CartSheet extends StatefulWidget {
  final Map<String, dynamic>? config;
  const CartSheet({super.key, this.config});
  @override
  State<CartSheet> createState() => _CartSheetState();
}

class _CartSheetState extends State<CartSheet> {
  late TextEditingController promoCtrl;
  bool checking = false;
  String? err;
  @override
  void initState() {
    super.initState();
    promoCtrl = TextEditingController(text: CartMgr.promoText);
  }

  double get taxRate =>
      ((widget.config?['taxRate'] as num?) ?? 0.0825).toDouble();
  int get discPct => ((widget.config?['discountPct'] as num?) ?? 15).toInt();
  String get realCode =>
      (widget.config?['discountCode'] ?? 'WINTER15').toString();

  int discountCents(int sub) =>
      CartMgr.promoApplied ? ((sub * discPct) / 100).round() : 0;

  @override
  Widget build(BuildContext context) {
    return sem(
      'drawer-cart',
      Container(
        padding: EdgeInsets.only(
            left: 16,
            right: 16,
            top: 16,
            bottom: MediaQuery.of(context).viewInsets.bottom + 16),
        constraints: const BoxConstraints(maxHeight: 620),
        child: ValueListenableBuilder<int>(
          valueListenable: CartMgr.tick,
          builder: (_, __, ___) {
            final items = CartMgr.items.values.toList();
            final sub = CartMgr.subtotal();
            final disc = discountCents(sub);
            final tax = (((sub - disc) * taxRate).round());
            final grand = sub - disc + tax;
            return SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text('Cart',
                      style:
                          TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  if (items.isEmpty)
                    const Padding(
                        padding: EdgeInsets.all(20),
                        child: Text('Your cart is empty')),
                  ...items.map((e) {
                    final id = e['id'].toString();
                    final base = getFixtureBaseUrl();
                    final nonce = getRunNonce();
                    return ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: SizedBox(
                        width: 48,
                        height: 48,
                        child: Image.network(
                          '$base/assets/product/$id/main.bmp?size=256&nonce=${Uri.encodeComponent(nonce)}',
                          headers: {'X-AppBench-Run-Nonce': nonce},
                          fit: BoxFit.cover,
                          gaplessPlayback: true,
                          errorBuilder: (_, __, ___) =>
                              const Icon(Icons.image),
                        ),
                      ),
                      title: Text((e['title'] ?? id).toString(),
                          maxLines: 1, overflow: TextOverflow.ellipsis),
                      subtitle: Text(fmtCents((e['priceCents'] as int?) ?? 0)),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          IconButton(
                              icon: const Icon(Icons.remove, size: 18),
                              onPressed: () {
                                final q = (e['qty'] as int) - 1;
                                if (q <= 0) {
                                  CartMgr.items.remove(id);
                                } else {
                                  CartMgr.items[id]!['qty'] = q;
                                }
                                CartMgr.bump();
                                setState(() {});
                              }),
                          Text('${e['qty']}'),
                          IconButton(
                              icon: const Icon(Icons.add, size: 18),
                              onPressed: () {
                                CartMgr.items[id]!['qty'] =
                                    (e['qty'] as int) + 1;
                                CartMgr.bump();
                                setState(() {});
                              }),
                          IconButton(
                              icon: const Icon(Icons.delete_outline, size: 18),
                              onPressed: () {
                                CartMgr.items.remove(id);
                                CartMgr.bump();
                                setState(() {});
                              }),
                        ],
                      ),
                    );
                  }),
                  const Divider(),
                  Row(
                    children: [
                      Expanded(
                        child: sem(
                          'input-promo',
                          TextField(
                            controller: promoCtrl,
                            decoration: const InputDecoration(
                                hintText: 'Promo code',
                                border: OutlineInputBorder()),
                          ),
                          textField: true,
                        ),
                      ),
                      const SizedBox(width: 8),
                      sem(
                        'btn-apply-promo',
                        ElevatedButton(
                          onPressed: () {
                            final v = promoCtrl.text.trim().toUpperCase();
                            if (v == realCode.toUpperCase() && v.isNotEmpty) {
                              CartMgr.promoApplied = true;
                              CartMgr.promoText = promoCtrl.text.trim();
                              err = null;
                            } else {
                              CartMgr.promoApplied = false;
                              err = 'Invalid code';
                            }
                            CartMgr.bump();
                            setState(() {});
                          },
                          child: const Text('Apply'),
                        ),
                        button: true,
                      ),
                    ],
                  ),
                  if (err != null)
                    Text(err!,
                        style: const TextStyle(color: Colors.red)),
                  if (CartMgr.promoApplied)
                    const Text('Promo applied',
                        style: TextStyle(color: Colors.green)),
                  const SizedBox(height: 8),
                  Text('Subtotal: ${fmtCents(sub)}'),
                  Text('Discount: -${fmtCents(disc)}'),
                  Text('Tax: ${fmtCents(tax)}'),
                  sem('cart-total', Text('Total: ${fmtCents(grand)}',
                      style: const TextStyle(
                          fontSize: 18, fontWeight: FontWeight.bold)),
                      label: fmtCents(grand)),
                  const SizedBox(height: 8),
                  sem(
                    'btn-checkout',
                    ElevatedButton(
                      onPressed: checking
                          ? null
                          : () async {
                              setState(() => checking = true);
                              try {
                                final base = getFixtureBaseUrl();
                                final nonce = getRunNonce();
                                final body = {
                                  'items': CartMgr.items.values
                                      .map((e) => {
                                            'productId': e['id'].toString(),
                                            'quantity': e['qty']
                                          })
                                      .toList(),
                                  'promoCode': CartMgr.promoApplied
                                      ? CartMgr.promoText.toUpperCase().trim()
                                      : ''
                                };
                                final r = await http.post(
                                    Uri.parse(
                                        '$base/api/v1/evercart/checkout?nonce=${Uri.encodeComponent(nonce)}'),
                                    headers: {
                                      'Content-Type': 'application/json',
                                      'X-AppBench-Run-Nonce': nonce
                                    },
                                    body: json.encode(body));
                                if (r.statusCode == 200) {
                                  final j = json.decode(r.body);
                                  CartMgr.orderId =
                                      (j['orderId'] ?? '').toString();
                                }
                              } catch (_) {}
                              setState(() => checking = false);
                            },
                      child: Text(checking ? 'Checking out...' : 'Checkout'),
                    ),
                    button: true,
                  ),
                  if (CartMgr.orderId != null)
                    sem(
                      'order-confirmation-id',
                      Padding(
                        padding: const EdgeInsets.only(top: 8),
                        child: Text('Order ${CartMgr.orderId!}',
                            style: const TextStyle(
                                fontWeight: FontWeight.bold,
                                color: Colors.green)),
                      ),
                      label: CartMgr.orderId!,
                    ),
                ],
              ),
            );
          },
        ),
      ),
      label: 'cart drawer',
    );
  }
}
