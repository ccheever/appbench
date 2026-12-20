import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        // Real HTTP cache (ETag / immutable) persisted across relaunches for warm-cache runs.
        URLCache.shared = URLCache(memoryCapacity: 16 << 20, diskCapacity: 512 << 20, directory: nil)
        return true
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default", sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        let nav = UINavigationController(rootViewController: StorefrontViewController())
        nav.isNavigationBarHidden = true
        nav.interactivePopGestureRecognizer?.delegate = nil
        nav.view.accessibilityIdentifier = "app-root"
        window.rootViewController = nav
        window.overrideUserInterfaceStyle = Theme.style
        self.window = window
        window.makeKeyAndVisible()
    }
}

enum AppBenchEnv {
    static var fixtureBaseUrl: String {
        ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747"
    }

    static var runNonce: String {
        ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local"
    }
}

enum Theme {
    private static let key = "evercart.theme"
    static var style: UIUserInterfaceStyle {
        UIUserInterfaceStyle(rawValue: UserDefaults.standard.integer(forKey: key)) ?? .unspecified
    }
    static func toggle(_ window: UIWindow?) {
        let s: UIUserInterfaceStyle = window?.traitCollection.userInterfaceStyle == .dark ? .light : .dark
        UserDefaults.standard.set(s.rawValue, forKey: key)
        window?.overrideUserInterfaceStyle = s
    }
}

// MARK: - Models

struct HeroBanner: Decodable { let title: String; let subtitle: String; let imageUrl: String }
struct StoreConfig: Decodable {
    let taxRate: Double
    let discountCode: String
    let discountPct: Double
    let categories: [String]
    let heroBanner: HeroBanner
}
struct SpecRow: Decodable { let label: String; let value: String }
struct Product: Decodable {
    let id: String, sku: String, title: String, brand: String, category: String
    let priceCents: Int, rating: Double, reviewCount: Int, inStock: Bool
    let badge: String?, summary: String?, description: String?, specs: [SpecRow]?
}
struct ProductPage: Decodable { let offset: Int; let hasMore: Bool; let items: [Product] }
struct CheckoutResponse: Decodable { let orderId: String; let totalCents: Int }

enum Store { static var config: StoreConfig? }

func money(_ cents: Int) -> String {
    Fmt.money.string(from: NSNumber(value: Double(cents) / 100)) ?? "$0.00"
}
enum Fmt {
    static let money: NumberFormatter = {
        let f = NumberFormatter()
        f.numberStyle = .currency; f.currencyCode = "USD"; f.locale = Locale(identifier: "en_US")
        return f
    }()
}

// MARK: - Networking

enum API {
    static func url(_ path: String, _ items: [URLQueryItem] = []) -> URL {
        var c = URLComponents(string: AppBenchEnv.fixtureBaseUrl + path)!
        if !items.isEmpty { c.queryItems = (c.queryItems ?? []) + items }
        return c.url!
    }
    static func asset(_ path: String, size: Int?) -> URL {
        var q: [URLQueryItem] = []
        if let size { q.append(URLQueryItem(name: "size", value: "\(size)")) }
        q.append(URLQueryItem(name: "nonce", value: AppBenchEnv.runNonce))
        return url(path, q)
    }
    static func request(_ url: URL, fresh: Bool) -> URLRequest {
        var r = URLRequest(url: url, cachePolicy: fresh ? .reloadIgnoringLocalCacheData : .useProtocolCachePolicy)
        r.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        return r
    }
    @discardableResult
    static func send<T: Decodable>(_ req: URLRequest, _ type: T.Type, _ done: @escaping (T?) -> Void) -> URLSessionDataTask {
        let t = URLSession.shared.dataTask(with: req) { data, _, _ in
            let v = data.flatMap { try? JSONDecoder().decode(T.self, from: $0) }
            DispatchQueue.main.async { done(v) }
        }
        t.resume()
        return t
    }
    @discardableResult
    static func get<T: Decodable>(_ path: String, _ items: [URLQueryItem], _ type: T.Type, _ done: @escaping (T?) -> Void) -> URLSessionDataTask {
        send(request(url(path, items), fresh: true), type, done)
    }
}

/// Main-thread coordinated image pipeline: decoded-memory LRU, in-flight dedupe,
/// cancellation when no waiters remain, priority bumping, off-main decode.
final class ImageLoader {
    static let shared = ImageLoader()
    struct Token { let key: String; let id: Int }
    private let cache = NSCache<NSString, UIImage>()
    private var waiters: [String: [Int: (UIImage) -> Void]] = [:]
    private var tasks: [String: URLSessionDataTask] = [:]
    private var nextId = 0
    private let decodeQueue = DispatchQueue(label: "img.decode", qos: .userInitiated, attributes: .concurrent)

    init() { cache.totalCostLimit = 96 << 20 }

    func cached(_ url: URL) -> UIImage? { cache.object(forKey: url.absoluteString as NSString) }

    @discardableResult
    func load(_ url: URL, maxPixel: CGFloat = 0, priority: Float = URLSessionTask.defaultPriority,
              _ done: @escaping (UIImage) -> Void) -> Token? {
        let key = url.absoluteString
        if let img = cache.object(forKey: key as NSString) { done(img); return nil }
        nextId += 1
        let token = Token(key: key, id: nextId)
        waiters[key, default: [:]][nextId] = done
        if let t = tasks[key] {
            if priority > t.priority { t.priority = priority }
            return token
        }
        let t = URLSession.shared.dataTask(with: API.request(url, fresh: false)) { [weak self] data, _, _ in
            guard let self else { return }
            guard let data else { DispatchQueue.main.async { self.finish(key, nil) }; return }
            self.decodeQueue.async {
                let img = Self.decode(data, maxPixel)
                DispatchQueue.main.async { self.finish(key, img) }
            }
        }
        t.priority = priority
        tasks[key] = t
        t.resume()
        return token
    }

    func cancel(_ token: Token?) {
        guard let token else { return }
        waiters[token.key]?[token.id] = nil
        if waiters[token.key]?.isEmpty ?? true {
            waiters[token.key] = nil
            tasks.removeValue(forKey: token.key)?.cancel()
        }
    }

    private func finish(_ key: String, _ img: UIImage?) {
        tasks[key] = nil
        let ws = waiters.removeValue(forKey: key)
        guard let img else { return }
        let cost = Int(img.size.width * img.size.height * img.scale * img.scale * 4)
        cache.setObject(img, forKey: key as NSString, cost: cost)
        ws?.values.forEach { $0(img) }
    }

    private static func decode(_ data: Data, _ maxPixel: CGFloat) -> UIImage? {
        guard let img = UIImage(data: data) else { return nil }
        let px = max(img.size.width, img.size.height) * img.scale
        if maxPixel > 0, px > maxPixel {
            let s = maxPixel / px
            return img.preparingThumbnail(of: CGSize(width: img.size.width * s, height: img.size.height * s)) ?? img
        }
        return img.preparingForDisplay() ?? img
    }
}

// MARK: - Cart

final class Cart {
    static let shared = Cart()
    static let changed = Notification.Name("evercart.cart.changed")
    struct Line { let product: Product; var qty: Int }
    private(set) var lines: [Line] = []
    var promoApplied = false { didSet { notify() } }

    var count: Int { lines.reduce(0) { $0 + $1.qty } }
    var subtotal: Int { lines.reduce(0) { $0 + $1.qty * $1.product.priceCents } }
    var discount: Int {
        promoApplied ? Int((Double(subtotal) * (Store.config?.discountPct ?? 0) / 100).rounded()) : 0
    }
    var tax: Int { Int((Double(subtotal - discount) * (Store.config?.taxRate ?? 0)).rounded()) }
    var total: Int { subtotal - discount + tax }

    func add(_ p: Product, qty: Int = 1) {
        if let i = lines.firstIndex(where: { $0.product.id == p.id }) { lines[i].qty += qty }
        else { lines.append(Line(product: p, qty: qty)) }
        notify()
    }
    func setQty(_ id: String, _ qty: Int) {
        guard let i = lines.firstIndex(where: { $0.product.id == id }) else { return }
        if qty <= 0 { lines.remove(at: i) } else { lines[i].qty = qty }
        notify()
    }
    func clear() {
        lines = []
        promoApplied = false
    }
    private func notify() { NotificationCenter.default.post(name: Cart.changed, object: nil) }
}

extension UIView {
    func addAll(_ views: UIView...) {
        views.forEach { $0.translatesAutoresizingMaskIntoConstraints = false; addSubview($0) }
    }
    func pin(_ v: UIView, _ i: CGFloat = 0) {
        NSLayoutConstraint.activate([
            leadingAnchor.constraint(equalTo: v.leadingAnchor, constant: i),
            trailingAnchor.constraint(equalTo: v.trailingAnchor, constant: -i),
            topAnchor.constraint(equalTo: v.topAnchor, constant: i),
            bottomAnchor.constraint(equalTo: v.bottomAnchor, constant: -i),
        ])
    }
}

func label(_ font: UIFont, _ color: UIColor = .label, lines: Int = 1) -> UILabel {
    let l = UILabel(); l.font = font; l.textColor = color; l.numberOfLines = lines
    return l
}
