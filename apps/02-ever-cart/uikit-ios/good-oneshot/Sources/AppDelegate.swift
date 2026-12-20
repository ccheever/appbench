import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        // Real HTTP cache (ETag / Cache-Control) persisted across relaunches.
        URLCache.shared = URLCache(memoryCapacity: 32 << 20, diskCapacity: 512 << 20, directory: nil)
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
        nav.setNavigationBarHidden(true, animated: false)
        nav.view.accessibilityIdentifier = "app-root"
        window.rootViewController = nav
        window.tintColor = Palette.accent
        Theme.apply(to: window)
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

// MARK: - Theme & helpers

@MainActor
enum Theme {
    private static let key = "evercart.theme"

    static func apply(to window: UIWindow?) {
        switch UserDefaults.standard.string(forKey: key) {
        case "dark": window?.overrideUserInterfaceStyle = .dark
        case "light": window?.overrideUserInterfaceStyle = .light
        default: window?.overrideUserInterfaceStyle = .unspecified
        }
    }

    static func toggle(_ window: UIWindow?) {
        guard let window else { return }
        let isDark = window.traitCollection.userInterfaceStyle == .dark
        UserDefaults.standard.set(isDark ? "light" : "dark", forKey: key)
        apply(to: window)
    }
}

@MainActor
enum Palette {
    static var accent: UIColor {
        UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: "#818CF8") : UIColor(hex: "#4F46E5") }
    }

    static func badge(_ text: String) -> UIColor {
        switch text {
        case "New": return .systemGreen
        case "Best Seller": return .systemOrange
        default: return UIColor(hex: "#4F46E5")
        }
    }
}

extension UIColor {
    convenience init(hex: String) {
        let s = hex.replacingOccurrences(of: "#", with: "")
        let v = UInt64(s, radix: 16) ?? 0x888888
        self.init(red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255,
                  blue: CGFloat(v & 0xFF) / 255, alpha: 1)
    }
}

@MainActor
func makeLabel(_ font: UIFont, _ color: UIColor = .label, lines: Int = 1) -> UILabel {
    let l = UILabel()
    l.font = font
    l.textColor = color
    l.numberOfLines = lines
    return l
}

final class PillLabel: UILabel {
    var insets = UIEdgeInsets(top: 3, left: 8, bottom: 3, right: 8)
    override func drawText(in rect: CGRect) { super.drawText(in: rect.inset(by: insets)) }
    override var intrinsicContentSize: CGSize {
        let s = super.intrinsicContentSize
        return CGSize(width: s.width + insets.left + insets.right, height: s.height + insets.top + insets.bottom)
    }
}

@MainActor
enum Money {
    private static let formatter: NumberFormatter = {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = "USD"
        f.locale = Locale(identifier: "en_US")
        return f
    }()

    static func format(_ cents: Int) -> String {
        formatter.string(from: NSNumber(value: Double(cents) / 100)) ?? "$0.00"
    }

    static func rating(_ p: Product, size: CGFloat) -> NSAttributedString {
        let s = NSMutableAttributedString(string: "★ ", attributes: [
            .foregroundColor: UIColor.systemOrange, .font: UIFont.systemFont(ofSize: size, weight: .bold)])
        s.append(NSAttributedString(string: String(format: "%.1f", p.rating), attributes: [
            .foregroundColor: UIColor.label, .font: UIFont.systemFont(ofSize: size, weight: .semibold)]))
        s.append(NSAttributedString(string: " (\(p.reviewCount))", attributes: [
            .foregroundColor: UIColor.secondaryLabel, .font: UIFont.systemFont(ofSize: size)]))
        return s
    }
}

// MARK: - Models

struct HeroBanner: Codable, Sendable { let title: String; let subtitle: String; let imageUrl: String }

struct StoreConfig: Codable, Sendable {
    let seasonId: String
    let taxRate: Double
    let discountCode: String
    let discountPct: Double
    let categories: [String]
    let heroBanner: HeroBanner
}

struct ProductSpec: Codable, Hashable, Sendable { let label: String; let value: String }

struct Product: Codable, Hashable, Sendable {
    let id: String
    let sku: String
    let title: String
    let brand: String
    let category: String
    let priceCents: Int
    let rating: Double
    let reviewCount: Int
    let inStock: Bool
    let badge: String?
    let summary: String?
    let description: String?
    let specs: [ProductSpec]?

    func imageURL(_ angle: String, size: Int) -> URL {
        ImageLoader.url("/assets/product/\(id)/\(angle).bmp", size: size)
    }
}

struct ProductPage: Codable, Sendable { let offset: Int; let hasMore: Bool; let items: [Product] }
struct CheckoutItem: Codable, Sendable { let productId: String; let quantity: Int }
struct CheckoutRequest: Codable, Sendable { let items: [CheckoutItem]; let promoCode: String? }
struct CheckoutResponse: Codable, Sendable { let orderId: String; let totalCents: Int? }

// MARK: - Networking

enum API {
    static func url(_ path: String, query: [URLQueryItem] = []) -> URL {
        var base = AppBenchEnv.fixtureBaseUrl
        if base.hasSuffix("/") { base.removeLast() }
        let fallback = URL(string: "http://127.0.0.1:4747")!
        guard var c = URLComponents(string: path.hasPrefix("http") ? path : base + path) else { return fallback }
        if !query.isEmpty { c.queryItems = (c.queryItems ?? []) + query }
        return c.url ?? fallback
    }

    static func request(_ url: URL) -> URLRequest {
        var req = URLRequest(url: url)
        req.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        return req
    }

    static func get<T: Decodable & Sendable>(_ path: String, query: [URLQueryItem] = []) async throws -> T {
        try await send(request(url(path, query: query)))
    }

    static func post<T: Decodable & Sendable, B: Encodable & Sendable>(_ path: String, body: B) async throws -> T {
        var req = request(url(path))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(body)
        return try await send(req)
    }

    private static func send<T: Decodable & Sendable>(_ req: URLRequest) async throws -> T {
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
}

final class ImageLoader: @unchecked Sendable {
    static let shared = ImageLoader()
    private let cache: NSCache<NSString, UIImage> = {
        let c = NSCache<NSString, UIImage>()
        c.totalCostLimit = 140 << 20 // bounded decoded-image memory
        return c
    }()

    static func url(_ path: String, size: Int) -> URL {
        API.url(path, query: [URLQueryItem(name: "size", value: "\(size)"),
                              URLQueryItem(name: "nonce", value: AppBenchEnv.runNonce)])
    }

    func cached(_ url: URL) -> UIImage? { cache.object(forKey: url.absoluteString as NSString) }

    private func decodeAndCache(_ data: Data?, key: NSString) -> UIImage? {
        guard let data, let raw = UIImage(data: data) else { return nil }
        let img = raw.preparingForDisplay() ?? raw // decode off the main thread
        let px = img.size.width * img.scale * img.size.height * img.scale
        cache.setObject(img, forKey: key, cost: Int(px * 4))
        return img
    }

    func fetch(_ url: URL, completion: @escaping @MainActor (UIImage?) -> Void) -> URLSessionDataTask {
        let key = url.absoluteString as NSString
        let task = URLSession.shared.dataTask(with: API.request(url)) { [self] data, _, _ in
            let image = self.decodeAndCache(data, key: key)
            DispatchQueue.main.async { completion(image) }
        }
        task.resume()
        return task
    }
}

final class RemoteImageView: UIImageView {
    private var task: URLSessionDataTask?
    private var token = 0
    private var currentURL: URL?

    override init(frame: CGRect) {
        super.init(frame: frame)
        contentMode = .scaleAspectFill
        clipsToBounds = true
        backgroundColor = .tertiarySystemFill
        translatesAutoresizingMaskIntoConstraints = false
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func load(_ url: URL) {
        if url == currentURL, image != nil || task != nil { return }
        cancel()
        if url != currentURL { image = nil }
        currentURL = url
        if let img = ImageLoader.shared.cached(url) { image = img; return }
        let myToken = token
        task = ImageLoader.shared.fetch(url) { [weak self] img in
            guard let self, self.token == myToken else { return }
            self.task = nil
            guard let img else { return }
            UIView.transition(with: self, duration: 0.18, options: .transitionCrossDissolve, animations: {
                self.image = img
            }, completion: nil)
        }
    }

    func cancel() {
        token += 1
        task?.cancel()
        task = nil
    }

    func resume() { if let u = currentURL, image == nil, task == nil { load(u) } }
}

// MARK: - Cart

@MainActor
final class CartStore {
    static let shared = CartStore()
    static let didChange = Notification.Name("EverCartDidChange")

    struct Line { let product: Product; var qty: Int }

    private(set) var lines: [Line] = []
    var config: StoreConfig?
    var promoApplied = false { didSet { notify() } }

    var count: Int { lines.reduce(0) { $0 + $1.qty } }
    var subtotalCents: Int { lines.reduce(0) { $0 + $1.product.priceCents * $1.qty } }
    var discountCents: Int {
        guard promoApplied, let c = config else { return 0 }
        return Int((Double(subtotalCents) * c.discountPct / 100).rounded())
    }
    var taxCents: Int { Int((Double(subtotalCents - discountCents) * (config?.taxRate ?? 0)).rounded()) }
    var totalCents: Int { subtotalCents - discountCents + taxCents }

    func add(_ product: Product, qty: Int = 1) {
        if let i = lines.firstIndex(where: { $0.product.id == product.id }) {
            lines[i].qty = min(lines[i].qty + qty, 99)
        } else {
            lines.append(Line(product: product, qty: qty))
        }
        notify()
    }

    func setQty(_ id: String, _ qty: Int) {
        guard let i = lines.firstIndex(where: { $0.product.id == id }) else { return }
        if qty <= 0 { lines.remove(at: i) } else { lines[i].qty = min(qty, 99) }
        notify()
    }

    func clear() {
        lines = []
        promoApplied = false
    }

    private func notify() { NotificationCenter.default.post(name: Self.didChange, object: nil) }
}
