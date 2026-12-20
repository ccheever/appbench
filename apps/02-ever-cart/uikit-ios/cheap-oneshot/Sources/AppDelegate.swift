import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool { true }
    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: "Default", sessionRole: connectingSceneSession.role)
        c.delegateClass = SceneDelegate.self
        return c
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let ws = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: ws)
        w.rootViewController = UINavigationController(rootViewController: StorefrontVC())
        self.window = w
        w.makeKeyAndVisible()
    }
}

enum AppBenchEnv {
    static var fixtureBaseUrl: String { ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747" }
    static var runNonce: String { ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local" }
}

struct HeroBanner: Decodable { var title: String; var subtitle: String; var imageUrl: String; var svgUrl: String? }
struct StoreConfig: Decodable { var seasonId: String; var productCount: Int; var currency: String; var taxRate: Double; var featuredCategory: String; var discountCode: String; var discountPct: Double; var categories: [String]; var heroBanner: HeroBanner }
struct SpecItem: Decodable { var label: String; var value: String }
struct ProductItem: Decodable {
    var id: String; var sku: String; var title: String; var brand: String; var category: String
    var priceCents: Int; var rating: Double; var reviewCount: Int; var inStock: Bool
    var badge: String?; var summary: String?; var description: String?; var specs: [SpecItem]?
    var imageUrl: String?; var galleryUrls: [String]?; var accentHex: String?
}
struct ProductsResp: Decodable { var total: Int; var offset: Int; var limit: Int; var hasMore: Bool; var items: [ProductItem] }
struct CheckoutResp: Decodable { var orderId: String; var promoApplied: Bool?; var subtotalCents: Int; var discountCents: Int; var taxCents: Int; var totalCents: Int }

enum EverAPI {
    static func get<T: Decodable>(_ path: String, as type: T.Type, done: @escaping (T?) -> Void) {
        guard let u = URL(string: AppBenchEnv.fixtureBaseUrl + path) else { done(nil); return }
        var r = URLRequest(url: u)
        r.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        URLSession.shared.dataTask(with: r) { d, _, _ in
            guard let d = d, let v = try? JSONDecoder().decode(T.self, from: d) else { DispatchQueue.main.async { done(nil) }; return }
            DispatchQueue.main.async { done(v) }
        }.resume()
    }
    static func products(offset: Int, limit: Int = 40, category: String, q: String, sort: String, done: @escaping (ProductsResp?) -> Void) {
        var c = URLComponents(string: AppBenchEnv.fixtureBaseUrl + "/api/v1/evercart/products")!
        var qi = [URLQueryItem(name: "offset", value: "\(offset)"), URLQueryItem(name: "limit", value: "\(limit)")]
        if category != "All" && !category.isEmpty { qi.append(URLQueryItem(name: "category", value: category)) }
        if !q.isEmpty { qi.append(URLQueryItem(name: "q", value: q)) }
        if !sort.isEmpty && sort != "featured" { qi.append(URLQueryItem(name: "sort", value: sort)) }
        c.queryItems = qi
        var r = URLRequest(url: c.url!)
        r.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        URLSession.shared.dataTask(with: r) { d, _, _ in
            guard let d = d, let v = try? JSONDecoder().decode(ProductsResp.self, from: d) else { DispatchQueue.main.async { done(nil) }; return }
            DispatchQueue.main.async { done(v) }
        }.resume()
    }
    static func checkout(items: [[String: Any]], promo: String, done: @escaping (CheckoutResp?) -> Void) {
        let u = URL(string: AppBenchEnv.fixtureBaseUrl + "/api/v1/evercart/checkout")!
        var r = URLRequest(url: u); r.httpMethod = "POST"
        r.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["items": items, "promoCode": promo])
        URLSession.shared.dataTask(with: r) { d, _, _ in
            guard let d = d, let v = try? JSONDecoder().decode(CheckoutResp.self, from: d) else { DispatchQueue.main.async { done(nil) }; return }
            DispatchQueue.main.async { done(v) }
        }.resume()
    }
    static func assetURL(for id: String, file: String, size: Int) -> URL {
        URL(string: "\(AppBenchEnv.fixtureBaseUrl)/assets/product/\(id)/\(file)?size=\(size)&nonce=\(AppBenchEnv.runNonce)")!
    }
    static func assetURL(path: String, size: Int) -> URL {
        if path.hasPrefix("http") { return URL(string: path)! }
        let sep = path.contains("?") ? "&" : "?"
        return URL(string: "\(AppBenchEnv.fixtureBaseUrl)\(path)\(sep)size=\(size)&nonce=\(AppBenchEnv.runNonce)")!
    }
}

final class CImageView: UIImageView {
    static let cache = NSCache<NSString, UIImage>()
    var task: URLSessionDataTask?
    var key = ""
    func load(url: URL) {
        let k = url.absoluteString; key = k
        if let im = CImageView.cache.object(forKey: k as NSString) { self.image = im; self.backgroundColor = .clear; return }
        task?.cancel(); self.image = nil; self.backgroundColor = UIColor.systemGray5
        var r = URLRequest(url: url)
        r.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        task = URLSession.shared.dataTask(with: r) { [weak self] d, _, _ in
            guard let self = self, let d = d, let im = UIImage(data: d) else { return }
            let dec: UIImage
            if let cg = im.cgImage { dec = UIImage(cgImage: cg) } else { dec = im }
            CImageView.cache.setObject(dec, forKey: k as NSString)
            DispatchQueue.main.async { if self.key == k { self.backgroundColor = .clear; self.image = dec } }
        }
        task?.resume()
    }
}

final class CartStore {
    static let shared = CartStore()
    var qty: [String: Int] = [:]
    var prods: [String: ProductItem] = [:]
    var config: StoreConfig?
    var promoApplied = false
    var promoText = ""
    var count: Int { qty.values.reduce(0, +) }
    func add(_ p: ProductItem, n: Int = 1) { prods[p.id] = p; qty[p.id, default: 0] += n }
    func subtotal() -> Int { qty.reduce(0) { $0 + (prods[$1.key]?.priceCents ?? 0) * $1.value } }
    func discount() -> Int {
        guard promoApplied, let c = config else { return 0 }
        return Int((Double(subtotal()) * c.discountPct / 100.0).rounded())
    }
    func tax() -> Int {
        guard let c = config else { return 0 }
        return Int(Double(subtotal() - discount()) * c.taxRate)
    }
    func total() -> Int { subtotal() - discount() + tax() }
}
func money(_ cents: Int) -> String {
    let f = NumberFormatter(); f.numberStyle = .currency; f.currencyCode = "USD"
    return f.string(from: NSNumber(value: Double(cents) / 100.0)) ?? "$\(cents)"
}

final class StorefrontVC: UIViewController, UICollectionViewDataSource, UICollectionViewDelegate, UITextFieldDelegate {
    var config: StoreConfig?
    var items: [ProductItem] = []
    var hasMore = true; var loading = false
    var category = "All"; var query = ""; var sort = "featured"
    let sorts = [("Featured", "featured"), ("Price: Low-High", "price_asc"), ("Price: High-Low", "price_desc"), ("Rating", "rating")]
    var sortIdx = 0
    var searchTimer: Timer?
    let searchField = UITextField()
    let sortBtn = UIButton(type: .system)
    let cartBtn = UIButton(type: .system)
    let badge = UILabel()
    let heroBox = UIView()
    let heroTitle = UILabel(); let heroSub = UILabel(); let heroImg = CImageView()
    let chipScroll = UIScrollView(); let chipStack = UIStackView()
    var grid: UICollectionView!
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.accessibilityIdentifier = "screen-storefront"
        title = "EverCart"
        buildTop(); buildHero(); buildChips(); buildGrid()
        fetchConfig(); fetchProducts(reset: true)
    }
    override func viewWillAppear(_ animated: Bool) { super.viewWillAppear(animated); updateBadge() }
    func buildTop() {
        let bar = UIStackView(); bar.axis = .horizontal; bar.spacing = 8; bar.alignment = .center
        bar.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(bar)
        let t = UILabel(); t.text = "EverCart"; t.font = .boldSystemFont(ofSize: 20)
        searchField.placeholder = "Search"; searchField.borderStyle = .roundedRect
        searchField.accessibilityIdentifier = "input-search"
        searchField.addTarget(self, action: #selector(onSearch), for: .editingChanged)
        searchField.widthAnchor.constraint(equalToConstant: 120).isActive = true
        sortBtn.setTitle("Featured", for: .normal); sortBtn.accessibilityIdentifier = "select-sort"
        sortBtn.addTarget(self, action: #selector(onSort), for: .touchUpInside)
        cartBtn.setTitle("Cart", for: .normal)
        cartBtn.accessibilityIdentifier = "btn-open-cart"
        cartBtn.addTarget(self, action: #selector(openCart), for: .touchUpInside)
        badge.text = "0"; badge.font = .boldSystemFont(ofSize: 12); badge.textColor = .white
        badge.backgroundColor = .systemRed; badge.textAlignment = .center; badge.layer.cornerRadius = 9; badge.clipsToBounds = true
        badge.accessibilityIdentifier = "cart-badge"
        badge.widthAnchor.constraint(equalToConstant: 22).isActive = true
        badge.heightAnchor.constraint(equalToConstant: 18).isActive = true
        bar.addArrangedSubview(t); bar.addArrangedSubview(searchField); bar.addArrangedSubview(sortBtn); bar.addArrangedSubview(cartBtn); bar.addArrangedSubview(badge)
        NSLayoutConstraint.activate([bar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 4), bar.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 8), bar.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -8)])
    }
    func buildHero() {
        heroBox.accessibilityIdentifier = "hero-banner"
        heroBox.translatesAutoresizingMaskIntoConstraints = false; heroBox.layer.cornerRadius = 12; heroBox.clipsToBounds = true; heroBox.backgroundColor = .systemGray6
        view.addSubview(heroBox)
        heroTitle.font = .boldSystemFont(ofSize: 18); heroTitle.numberOfLines = 1
        heroSub.font = .systemFont(ofSize: 13); heroSub.textColor = .secondaryLabel; heroSub.numberOfLines = 2
        heroImg.contentMode = .scaleAspectFill; heroImg.clipsToBounds = true
        let st = UIStackView(arrangedSubviews: [heroTitle, heroSub]); st.axis = .vertical; st.spacing = 2
        st.translatesAutoresizingMaskIntoConstraints = false; heroImg.translatesAutoresizingMaskIntoConstraints = false
        heroBox.addSubview(heroImg); heroBox.addSubview(st)
        NSLayoutConstraint.activate([
            heroBox.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 52),
            heroBox.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 12),
            heroBox.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -12),
            heroBox.heightAnchor.constraint(equalToConstant: 110),
            heroImg.trailingAnchor.constraint(equalTo: heroBox.trailingAnchor), heroImg.topAnchor.constraint(equalTo: heroBox.topAnchor), heroImg.bottomAnchor.constraint(equalTo: heroBox.bottomAnchor), heroImg.widthAnchor.constraint(equalToConstant: 150),
            st.leadingAnchor.constraint(equalTo: heroBox.leadingAnchor, constant: 12), st.centerYAnchor.constraint(equalTo: heroBox.centerYAnchor), st.trailingAnchor.constraint(equalTo: heroImg.leadingAnchor, constant: -8)
        ])
    }
    func buildChips() {
        chipScroll.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(chipScroll)
        chipStack.axis = .horizontal; chipStack.spacing = 8; chipStack.translatesAutoresizingMaskIntoConstraints = false
        chipScroll.addSubview(chipStack)
        NSLayoutConstraint.activate([
            chipScroll.topAnchor.constraint(equalTo: heroBox.bottomAnchor, constant: 8),
            chipScroll.leadingAnchor.constraint(equalTo: view.leadingAnchor), chipScroll.trailingAnchor.constraint(equalTo: view.trailingAnchor), chipScroll.heightAnchor.constraint(equalToConstant: 38),
            chipStack.topAnchor.constraint(equalTo: chipScroll.topAnchor), chipStack.bottomAnchor.constraint(equalTo: chipScroll.bottomAnchor), chipStack.leadingAnchor.constraint(equalTo: chipScroll.leadingAnchor, constant: 12), chipStack.trailingAnchor.constraint(equalTo: chipScroll.trailingAnchor, constant: -12)
        ])
    }
    func reloadChips() {
        let cats = config?.categories ?? ["All","Audio","Keyboards","Displays","Lighting","Travel","Wearables"]
        for v in chipStack.arrangedSubviews { v.removeFromSuperview() }
        for c in cats {
            var cfg = UIButton.Configuration.filled()
            cfg.title = c
            cfg.contentInsets = NSDirectionalEdgeInsets(top: 6, leading: 12, bottom: 6, trailing: 12)
            cfg.baseBackgroundColor = (c == category) ? .systemBlue : .systemGray5
            cfg.baseForegroundColor = (c == category) ? .white : .label
            cfg.cornerStyle = .capsule
            let b = UIButton(configuration: cfg)
            b.accessibilityIdentifier = "cat-chip-\(c.lowercased())"
            b.addTarget(self, action: #selector(chipTap(_:)), for: .touchUpInside)
            chipStack.addArrangedSubview(b)
        }
    }
    func buildGrid() {
        let lay = UICollectionViewFlowLayout(); lay.minimumInteritemSpacing = 8; lay.minimumLineSpacing = 8; lay.sectionInset = UIEdgeInsets(top: 8, left: 12, bottom: 12, right: 12)
        grid = UICollectionView(frame: .zero, collectionViewLayout: lay)
        grid.accessibilityIdentifier = "product-grid"
        grid.translatesAutoresizingMaskIntoConstraints = false
        grid.dataSource = self; grid.delegate = self
        grid.register(ProductCell.self, forCellWithReuseIdentifier: "c")
        view.addSubview(grid)
        NSLayoutConstraint.activate([grid.topAnchor.constraint(equalTo: chipScroll.bottomAnchor, constant: 4), grid.leadingAnchor.constraint(equalTo: view.leadingAnchor), grid.trailingAnchor.constraint(equalTo: view.trailingAnchor), grid.bottomAnchor.constraint(equalTo: view.bottomAnchor)])
    }
    func fetchConfig() {
        reloadChips()
        EverAPI.get("/api/v1/evercart/config", as: StoreConfig.self) { [weak self] c in
            guard let self = self, let c = c else { return }
            self.config = c; CartStore.shared.config = c
            self.heroTitle.text = c.heroBanner.title; self.heroSub.text = c.heroBanner.subtitle
            self.heroImg.load(url: EverAPI.assetURL(path: c.heroBanner.imageUrl, size: 512))
            self.reloadChips()
        }
    }
    func fetchProducts(reset: Bool) {
        if loading { return }; loading = true
        let off = reset ? 0 : items.count
        EverAPI.products(offset: off, category: category, q: query, sort: sort) { [weak self] r in
            guard let self = self else { return }; self.loading = false
            guard let r = r else { return }
            if reset { self.items = r.items; self.grid.setContentOffset(.zero, animated: false) }
            else { self.items += r.items }
            self.hasMore = r.hasMore
            for p in r.items { CartStore.shared.prods[p.id] = p }
            self.grid.reloadData()
        }
    }
    @objc func onSearch() {
        searchTimer?.invalidate()
        let txt = searchField.text ?? ""
        searchTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: false) { [weak self] _ in
            self?.query = txt; self?.fetchProducts(reset: true)
        }
    }
    @objc func onSort() {
        sortIdx = (sortIdx + 1) % sorts.count
        sortBtn.setTitle(sorts[sortIdx].0, for: .normal); sort = sorts[sortIdx].1
        fetchProducts(reset: true)
    }
    @objc func chipTap(_ b: UIButton) {
        let t = b.configuration?.title ?? "All"
        category = t; reloadChips(); fetchProducts(reset: true)
    }
    @objc func openCart() { present(CartVC(), animated: true) }
    @objc func quickAdd(_ b: UIButton) {
        let id = (b.accessibilityIdentifier ?? "").replacingOccurrences(of: "btn-quick-add-", with: "")
        if let p = CartStore.shared.prods[id] { CartStore.shared.add(p); updateBadge() }
    }
    func updateBadge() { badge.text = "\(CartStore.shared.count)" }
    func collectionView(_ cv: UICollectionView, numberOfItemsInSection s: Int) -> Int { items.count }
    func collectionView(_ cv: UICollectionView, cellForItemAt ip: IndexPath) -> UICollectionViewCell {
        let cell = cv.dequeueReusableCell(withReuseIdentifier: "c", for: ip) as! ProductCell
        let p = items[ip.item]
        cell.configure(p)
        cell.addBtn.removeTarget(nil, action: nil, for: .allEvents)
        cell.addBtn.addTarget(self, action: #selector(quickAdd(_:)), for: .touchUpInside)
        return cell
    }
    func collectionView(_ cv: UICollectionView, didSelectItemAt ip: IndexPath) {
        let p = items[ip.item]
        navigationController?.pushViewController(PDPVC(product: p), animated: true)
    }
    func scrollViewDidScroll(_ sv: UIScrollView) {
        if sv == grid && hasMore && !loading {
            if sv.contentOffset.y + sv.bounds.height > sv.contentSize.height - 800 { fetchProducts(reset: false) }
        }
    }
}
extension StorefrontVC: UICollectionViewDelegateFlowLayout {
    func collectionView(_ cv: UICollectionView, layout l: UICollectionViewLayout, sizeForItemAt ip: IndexPath) -> CGSize {
        let w = (cv.bounds.width - 32) / 2; return CGSize(width: w, height: 300)
    }
}

final class ProductCell: UICollectionViewCell {
    let img = CImageView(); let badgeL = UILabel(); let titleL = UILabel(); let priceL = UILabel(); let rateL = UILabel(); let addBtn = UIButton(type: .system)
    override init(frame: CGRect) {
        super.init(frame: frame)
        contentView.backgroundColor = .secondarySystemBackground; contentView.layer.cornerRadius = 10; contentView.clipsToBounds = true
        img.contentMode = .scaleAspectFill; img.clipsToBounds = true
        badgeL.font = .boldSystemFont(ofSize: 10); badgeL.textColor = .white; badgeL.backgroundColor = .systemOrange; badgeL.layer.cornerRadius = 4; badgeL.clipsToBounds = true
        titleL.font = .systemFont(ofSize: 12); titleL.numberOfLines = 2
        priceL.font = .boldSystemFont(ofSize: 14)
        rateL.font = .systemFont(ofSize: 11); rateL.textColor = .secondaryLabel
        addBtn.setTitle("Add", for: .normal)
        for v in [img, badgeL, titleL, priceL, rateL, addBtn] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; contentView.addSubview(v) }
        NSLayoutConstraint.activate([
            img.topAnchor.constraint(equalTo: contentView.topAnchor), img.leadingAnchor.constraint(equalTo: contentView.leadingAnchor), img.trailingAnchor.constraint(equalTo: contentView.trailingAnchor), img.heightAnchor.constraint(equalTo: contentView.widthAnchor),
            badgeL.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 6), badgeL.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 6),
            titleL.topAnchor.constraint(equalTo: img.bottomAnchor, constant: 4), titleL.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 6), titleL.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -6),
            priceL.topAnchor.constraint(equalTo: titleL.bottomAnchor, constant: 2), priceL.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 6),
            rateL.topAnchor.constraint(equalTo: priceL.bottomAnchor, constant: 2), rateL.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 6),
            addBtn.centerYAnchor.constraint(equalTo: priceL.centerYAnchor), addBtn.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -6)
        ])
    }
    required init?(coder: NSCoder) { fatalError() }
    override func prepareForReuse() { super.prepareForReuse(); img.task?.cancel(); img.image = nil }
    func configure(_ p: ProductItem) {
        accessibilityIdentifier = "product-card-\(p.id)"
        titleL.text = "\(p.brand) \(p.title)"
        priceL.text = money(p.priceCents)
        rateL.text = "★ \(p.rating) (\(p.reviewCount))"
        badgeL.text = p.badge.map { " \($0) " } ?? ""; badgeL.isHidden = p.badge == nil
        addBtn.accessibilityIdentifier = "btn-quick-add-\(p.id)"
        img.load(url: EverAPI.assetURL(for: p.id, file: "main.bmp", size: 256))
    }
}

final class PDPVC: UIViewController {
    var product: ProductItem
    var qty = 1
    let mainImg = CImageView()
    var thumbs: [UIButton] = []
    let qtyL = UILabel()
    init(product: ProductItem) { self.product = product; super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { fatalError() }
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground; view.accessibilityIdentifier = "screen-pdp"
        navigationItem.hidesBackButton = true
        let sc = UIScrollView(); sc.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(sc)
        NSLayoutConstraint.activate([sc.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor), sc.leadingAnchor.constraint(equalTo: view.leadingAnchor), sc.trailingAnchor.constraint(equalTo: view.trailingAnchor), sc.bottomAnchor.constraint(equalTo: view.bottomAnchor)])
        let st = UIStackView(); st.axis = .vertical; st.spacing = 8; st.translatesAutoresizingMaskIntoConstraints = false; sc.addSubview(st)
        NSLayoutConstraint.activate([st.topAnchor.constraint(equalTo: sc.topAnchor, constant: 8), st.leadingAnchor.constraint(equalTo: sc.leadingAnchor, constant: 12), st.trailingAnchor.constraint(equalTo: sc.trailingAnchor, constant: -12), st.bottomAnchor.constraint(equalTo: sc.bottomAnchor, constant: -12), st.widthAnchor.constraint(equalTo: sc.widthAnchor, constant: -24)])
        let back = UIButton(type: .system); back.setTitle("Back", for: .normal); back.accessibilityIdentifier = "btn-pdp-back"; back.addTarget(self, action: #selector(goBack), for: .touchUpInside); back.contentHorizontalAlignment = .left
        mainImg.contentMode = .scaleAspectFill; mainImg.clipsToBounds = true; mainImg.heightAnchor.constraint(equalToConstant: 300).isActive = true; mainImg.layer.cornerRadius = 10
        let tstrip = UIStackView(); tstrip.axis = .horizontal; tstrip.spacing = 8; tstrip.distribution = .fillEqually
        for i in 0..<3 {
            let b = UIButton(type: .system); b.accessibilityIdentifier = "pdp-thumb-\(i)"
            b.layer.borderWidth = 1; b.layer.borderColor = UIColor.systemGray4.cgColor; b.layer.cornerRadius = 8; b.clipsToBounds = true
            b.heightAnchor.constraint(equalToConstant: 70).isActive = true
            b.tag = i; b.addTarget(self, action: #selector(thumbTap(_:)), for: .touchUpInside)
            thumbs.append(b); tstrip.addArrangedSubview(b)
        }
        let title = UILabel(); title.text = "\(product.brand) \(product.title)"; title.font = .boldSystemFont(ofSize: 18); title.numberOfLines = 0
        let sku = UILabel(); sku.text = product.sku; sku.font = .systemFont(ofSize: 12); sku.textColor = .secondaryLabel
        let price = UILabel(); price.text = money(product.priceCents); price.font = .boldSystemFont(ofSize: 20)
        let stock = UILabel(); stock.text = product.inStock ? "In Stock" : "Out of Stock"; stock.textColor = product.inStock ? .systemGreen : .systemRed
        let desc = UILabel(); desc.text = (product.description ?? product.summary ?? ""); desc.numberOfLines = 0; desc.font = .systemFont(ofSize: 14)
        let specs = UILabel(); specs.text = (product.specs ?? []).map { "\($0.label): \($0.value)" }.joined(separator: "\n"); specs.numberOfLines = 0; specs.font = .systemFont(ofSize: 12); specs.textColor = .secondaryLabel
        let qrow = UIStackView(); qrow.axis = .horizontal; qrow.spacing = 12; qrow.alignment = .center
        let dec = UIButton(type: .system); dec.setTitle("-", for: .normal); dec.accessibilityIdentifier = "pdp-qty-dec"; dec.addTarget(self, action: #selector(decQ), for: .touchUpInside); dec.titleLabel?.font = .boldSystemFont(ofSize: 22)
        let inc = UIButton(type: .system); inc.setTitle("+", for: .normal); inc.accessibilityIdentifier = "pdp-qty-inc"; inc.addTarget(self, action: #selector(incQ), for: .touchUpInside); inc.titleLabel?.font = .boldSystemFont(ofSize: 22)
        qtyL.text = "1"; qtyL.accessibilityIdentifier = "pdp-qty-value"
        qrow.addArrangedSubview(dec); qrow.addArrangedSubview(qtyL); qrow.addArrangedSubview(inc)
        let add = UIButton(type: .system); add.setTitle("Add to Cart", for: .normal); add.accessibilityIdentifier = "btn-pdp-add-cart"
        add.backgroundColor = .systemBlue; add.setTitleColor(.white, for: .normal); add.layer.cornerRadius = 10; add.heightAnchor.constraint(equalToConstant: 48).isActive = true
        add.addTarget(self, action: #selector(addCart), for: .touchUpInside)
        st.addArrangedSubview(back); st.addArrangedSubview(mainImg); st.addArrangedSubview(tstrip); st.addArrangedSubview(title); st.addArrangedSubview(sku); st.addArrangedSubview(price); st.addArrangedSubview(stock); st.addArrangedSubview(desc); st.addArrangedSubview(specs); st.addArrangedSubview(qrow); st.addArrangedSubview(add)
        loadGallery(idx: 0); fetchFull()
    }
    func files() -> [String] { ["main.bmp", "angle-2.bmp", "angle-3.bmp"] }
    func loadGallery(idx: Int) {
        mainImg.load(url: EverAPI.assetURL(for: product.id, file: files()[idx], size: 512))
        for (i, b) in thumbs.enumerated() {
            let u = EverAPI.assetURL(for: product.id, file: files()[i], size: 512)
            var r = URLRequest(url: u); r.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
            URLSession.shared.dataTask(with: r) { d, _, _ in
                guard let d = d, let im = UIImage(data: d) else { return }
                DispatchQueue.main.async { b.setBackgroundImage(im, for: .normal) }
            }.resume()
            b.layer.borderWidth = (i == idx) ? 3 : 1
            b.layer.borderColor = (i == idx) ? UIColor.systemBlue.cgColor : UIColor.systemGray4.cgColor
        }
    }
    func fetchFull() {
        EverAPI.get("/api/v1/evercart/products/\(product.id)", as: ProductItem.self) { [weak self] p in
            guard let self = self, let p = p else { return }
            self.product = p; CartStore.shared.prods[p.id] = p
        }
    }
    @objc func thumbTap(_ b: UIButton) { loadGallery(idx: b.tag) }
    @objc func decQ() { qty = max(1, qty - 1); qtyL.text = "\(qty)" }
    @objc func incQ() { qty += 1; qtyL.text = "\(qty)" }
    @objc func addCart() { CartStore.shared.add(product, n: qty) }
    @objc func goBack() { navigationController?.popViewController(animated: true) }
}

final class CartVC: UIViewController {
    let stack = UIStackView()
    let promoField = UITextField()
    let totalL = UILabel()
    let confirmL = UILabel()
    let subL = UILabel(); let discL = UILabel(); let taxL = UILabel()
    var itemRows: [UIView] = []
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground; view.accessibilityIdentifier = "drawer-cart"
        let sc = UIScrollView(); sc.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(sc)
        NSLayoutConstraint.activate([sc.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor), sc.leadingAnchor.constraint(equalTo: view.leadingAnchor), sc.trailingAnchor.constraint(equalTo: view.trailingAnchor), sc.bottomAnchor.constraint(equalTo: view.bottomAnchor)])
        stack.axis = .vertical; stack.spacing = 10; stack.translatesAutoresizingMaskIntoConstraints = false; sc.addSubview(stack)
        NSLayoutConstraint.activate([stack.topAnchor.constraint(equalTo: sc.topAnchor, constant: 12), stack.leadingAnchor.constraint(equalTo: sc.leadingAnchor, constant: 12), stack.trailingAnchor.constraint(equalTo: sc.trailingAnchor, constant: -12), stack.bottomAnchor.constraint(equalTo: sc.bottomAnchor, constant: -12), stack.widthAnchor.constraint(equalTo: sc.widthAnchor, constant: -24)])
        let t = UILabel(); t.text = "Cart"; t.font = .boldSystemFont(ofSize: 20); stack.addArrangedSubview(t)
        buildItemRows()
        promoField.placeholder = "Promo code"; promoField.borderStyle = .roundedRect; promoField.accessibilityIdentifier = "input-promo"
        promoField.text = CartStore.shared.promoText
        let apply = UIButton(type: .system); apply.setTitle("Apply", for: .normal); apply.accessibilityIdentifier = "btn-apply-promo"; apply.addTarget(self, action: #selector(applyPromo), for: .touchUpInside)
        let prow = UIStackView(arrangedSubviews: [promoField, apply]); prow.axis = .horizontal; prow.spacing = 8; stack.addArrangedSubview(prow)
        subL.font = .systemFont(ofSize: 14); discL.font = .systemFont(ofSize: 14); taxL.font = .systemFont(ofSize: 14)
        totalL.font = .boldSystemFont(ofSize: 18); totalL.accessibilityIdentifier = "cart-total"
        stack.addArrangedSubview(subL); stack.addArrangedSubview(discL); stack.addArrangedSubview(taxL); stack.addArrangedSubview(totalL)
        let co = UIButton(type: .system); co.setTitle("Checkout", for: .normal); co.accessibilityIdentifier = "btn-checkout"
        co.backgroundColor = .systemBlue; co.setTitleColor(.white, for: .normal); co.layer.cornerRadius = 10; co.heightAnchor.constraint(equalToConstant: 48).isActive = true
        co.addTarget(self, action: #selector(checkout), for: .touchUpInside); stack.addArrangedSubview(co)
        confirmL.accessibilityIdentifier = "order-confirmation-id"; confirmL.font = .boldSystemFont(ofSize: 14); confirmL.textColor = .systemGreen; confirmL.numberOfLines = 0; stack.addArrangedSubview(confirmL)
        refreshTotals(resp: nil)
    }
    func buildItemRows() {
        for (id, q) in CartStore.shared.qty {
            guard let p = CartStore.shared.prods[id] else { continue }
            let row = UIStackView(); row.axis = .horizontal; row.spacing = 8; row.alignment = .center
            let th = CImageView(); th.contentMode = .scaleAspectFill; th.clipsToBounds = true; th.widthAnchor.constraint(equalToConstant: 50).isActive = true; th.heightAnchor.constraint(equalToConstant: 50).isActive = true; th.layer.cornerRadius = 6
            th.load(url: EverAPI.assetURL(for: id, file: "main.bmp", size: 256))
            let ti = UILabel(); ti.text = "\(p.title) x\(q) \(money(p.priceCents))"; ti.font = .systemFont(ofSize: 13); ti.numberOfLines = 0
            let m = UIButton(type: .system); m.setTitle("-", for: .normal)
            let pl = UIButton(type: .system); pl.setTitle("+", for: .normal)
            let rm = UIButton(type: .system); rm.setTitle("Remove", for: .normal)
            m.tag = 1; pl.tag = 2; rm.tag = 3
            let pid = id
            m.addTarget(self, action: #selector(decItem(_:)), for: .touchUpInside); m.accessibilityIdentifier = "btn-dec"
            pl.addTarget(self, action: #selector(incItem(_:)), for: .touchUpInside)
            rm.addTarget(self, action: #selector(rmItem(_:)), for: .touchUpInside)
            m.restorationIdentifier = pid; pl.restorationIdentifier = pid; rm.restorationIdentifier = pid
            row.addArrangedSubview(th); row.addArrangedSubview(ti); row.addArrangedSubview(m); row.addArrangedSubview(pl); row.addArrangedSubview(rm)
            stack.addArrangedSubview(row); itemRows.append(row)
        }
    }
    @objc func decItem(_ b: UIButton) {
        let pid = b.restorationIdentifier ?? ""; CartStore.shared.qty[pid, default: 1] -= 1
        if (CartStore.shared.qty[pid] ?? 0) <= 0 { CartStore.shared.qty.removeValue(forKey: pid) }
        refreshTotals(resp: nil)
    }
    @objc func incItem(_ b: UIButton) {
        let pid = b.restorationIdentifier ?? ""; CartStore.shared.qty[pid, default: 0] += 1
        refreshTotals(resp: nil)
    }
    @objc func rmItem(_ b: UIButton) {
        let pid = b.restorationIdentifier ?? ""; CartStore.shared.qty.removeValue(forKey: pid)
        refreshTotals(resp: nil)
    }
    func refreshTotals(resp: CheckoutResp?) {
        let s = CartStore.shared
        if let r = resp {
            subL.text = "Subtotal: \(money(r.subtotalCents))"
            discL.text = "Discount: \(money(r.discountCents))"
            taxL.text = "Tax: \(money(r.taxCents))"
            totalL.text = money(r.totalCents)
        } else {
            subL.text = "Subtotal: \(money(s.subtotal()))"
            discL.text = "Discount: \(money(s.discount()))"
            taxL.text = "Tax: \(money(s.tax()))"
            totalL.text = money(s.total())
        }
    }
    @objc func applyPromo() {
        let v = (promoField.text ?? "").trimmingCharacters(in: .whitespaces)
        CartStore.shared.promoText = v
        if let c = CartStore.shared.config, v.uppercased() == c.discountCode.uppercased() { CartStore.shared.promoApplied = true }
        else { CartStore.shared.promoApplied = false }
        refreshTotals(resp: nil)
    }
    @objc func checkout() {
        let items = CartStore.shared.qty.map { ["productId": $0.key, "quantity": $0.value] }
        let promo = CartStore.shared.promoApplied ? CartStore.shared.promoText : ""
        EverAPI.checkout(items: items, promo: promo) { [weak self] r in
            guard let self = self, let r = r else { return }
            self.confirmL.text = r.orderId
            self.refreshTotals(resp: r)
        }
    }
}
