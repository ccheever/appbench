import SwiftUI
import ImageIO

// MARK: - Environment

enum AppBenchEnv {
    static let fixtureBaseUrl: String =
        ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747"
    static let runNonce: String =
        ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local"
}

// MARK: - Models

struct HeroBanner: Codable, Hashable {
    let title: String
    let subtitle: String
    let imageUrl: String
    let svgUrl: String?
}

struct StoreConfig: Codable {
    let seasonId: String?
    let currency: String?
    let taxRate: Double
    let featuredCategory: String?
    let discountCode: String
    let discountPct: Double
    let categories: [String]
    let heroBanner: HeroBanner
}

struct ProductSpec: Codable, Hashable { let label: String; let value: String }

struct Product: Codable, Hashable, Identifiable {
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
    let accentHex: String?

    static func == (l: Product, r: Product) -> Bool { l.id == r.id }
    func hash(into h: inout Hasher) { h.combine(id) }
    var accent: Color { Color(hex: accentHex) }
    func imageURL(_ name: String, size: Int) -> URL? {
        API.asset("/assets/product/\(id)/\(name).bmp", size: size)
    }
}

struct ProductPage: Codable { let total: Int; let offset: Int; let hasMore: Bool; let items: [Product] }
struct CheckoutItem: Codable { let productId: String; let quantity: Int }
struct CheckoutRequest: Codable { let items: [CheckoutItem]; let promoCode: String? }
struct CheckoutResponse: Codable {
    let orderId: String
    let acceptedAt: String?
    let promoApplied: Bool?
    let subtotalCents: Int
    let discountCents: Int
    let taxCents: Int
    let totalCents: Int
}

enum SortMode: String, CaseIterable, Identifiable {
    case featured, priceAsc = "price-asc", priceDesc = "price-desc", rating
    var id: String { rawValue }
    var label: String {
        switch self {
        case .featured: "Featured"
        case .priceAsc: "Price: Low→High"
        case .priceDesc: "Price: High→Low"
        case .rating: "Rating"
        }
    }
}

// MARK: - Helpers

enum Money {
    private static let formatter: NumberFormatter = {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = "USD"
        f.locale = Locale(identifier: "en_US")
        return f
    }()
    static func format(_ cents: Int) -> String {
        let n = NSDecimalNumber(mantissa: UInt64(abs(cents)), exponent: -2, isNegative: cents < 0)
        return formatter.string(from: n) ?? "$0.00"
    }
}

extension Color {
    init(hex: String?) {
        let s = (hex ?? "#2563EB").trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        let v = UInt64(s, radix: 16) ?? 0x2563EB
        self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
    }
}

// MARK: - Networking

enum API {
    static func url(_ path: String, _ items: [URLQueryItem] = []) -> URL? {
        guard var c = URLComponents(string: AppBenchEnv.fixtureBaseUrl + path) else { return nil }
        if !items.isEmpty { c.queryItems = (c.queryItems ?? []) + items }
        return c.url
    }
    static func asset(_ path: String, size: Int) -> URL? {
        url(path, [URLQueryItem(name: "size", value: "\(size)"), URLQueryItem(name: "nonce", value: AppBenchEnv.runNonce)])
    }
    static func request(_ url: URL) -> URLRequest {
        var r = URLRequest(url: url)
        r.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        return r
    }
    fileprivate static func check(_ resp: URLResponse) throws {
        if let h = resp as? HTTPURLResponse, !(200..<300).contains(h.statusCode) { throw URLError(.badServerResponse) }
    }
    static func get<T: Decodable>(_ path: String, _ items: [URLQueryItem] = []) async throws -> T {
        guard let u = url(path, items) else { throw URLError(.badURL) }
        let (data, resp) = try await URLSession.shared.data(for: request(u))
        try check(resp)
        return try JSONDecoder().decode(T.self, from: data)
    }
    static func checkout(_ body: CheckoutRequest) async throws -> CheckoutResponse {
        guard let u = url("/api/v1/evercart/checkout") else { throw URLError(.badURL) }
        var r = request(u)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONEncoder().encode(body)
        let (data, resp) = try await URLSession.shared.data(for: r)
        try check(resp)
        return try JSONDecoder().decode(CheckoutResponse.self, from: data)
    }
}

/// Disk HTTP cache (survives relaunch), in-flight de-duplication, off-main decode, bounded memory.
final class ImagePipeline: @unchecked Sendable {
    static let shared = ImagePipeline()
    private final class Box { let image: CGImage; init(_ i: CGImage) { image = i } }
    private let cache = NSCache<NSURL, Box>()
    private let session: URLSession
    private let lock = NSLock()
    private var inflight: [URL: Task<CGImage, Error>] = [:]

    private init() {
        cache.totalCostLimit = 48 << 20
        let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
            .appendingPathComponent("evercart-images")
        let cfg = URLSessionConfiguration.default
        cfg.urlCache = URLCache(memoryCapacity: 2 << 20, diskCapacity: 512 << 20, directory: dir)
        cfg.requestCachePolicy = .useProtocolCachePolicy
        cfg.httpMaximumConnectionsPerHost = 6
        session = URLSession(configuration: cfg)
    }

    func cached(_ url: URL) -> CGImage? { cache.object(forKey: url as NSURL)?.image }

    func prefetch(_ url: URL?, maxPixel: Int) {
        guard let url, cached(url) == nil else { return }
        _ = task(for: url, maxPixel: maxPixel)
    }

    private func task(for url: URL, maxPixel: Int) -> Task<CGImage, Error> {
        lock.withLock {
            if let t = inflight[url] { return t }
            let t = Task.detached(priority: .userInitiated) { [self] in
                defer { lock.withLock { inflight[url] = nil } }
                return try await fetch(url, maxPixel: maxPixel)
            }
            inflight[url] = t
            return t
        }
    }

    func load(_ url: URL, maxPixel: Int) async throws -> CGImage {
        if let hit = cached(url) { return hit }
        let t = task(for: url, maxPixel: maxPixel)
        return try await withTaskCancellationHandler { try await t.value } onCancel: { t.cancel() }
    }

    private func fetch(_ url: URL, maxPixel: Int) async throws -> CGImage {
        let (data, resp) = try await session.data(for: API.request(url))
        try Task.checkCancellation()
        try API.check(resp)
        let opts: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixel
        ]
        guard let src = CGImageSourceCreateWithData(data as CFData, nil),
              let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary)
        else { throw URLError(.cannotDecodeContentData) }
        cache.setObject(Box(img), forKey: url as NSURL, cost: img.bytesPerRow * img.height)
        return img
    }
}

// MARK: - State

@MainActor @Observable final class StoreModel {
    var config: StoreConfig?
    var products: [Product] = []
    var total = 0
    var hasMore = true
    var isLoading = false
    var errorMessage: String?
    var category = "All"
    var query = ""
    var sort: SortMode = .featured

    @ObservationIgnored private var ids = Set<String>()
    @ObservationIgnored private var indexById: [String: Int] = [:]
    @ObservationIgnored private var nextOffset = 0
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var searchTask: Task<Void, Never>?
    @ObservationIgnored private var lastQuery = ""
    @ObservationIgnored private var bootstrapped = false

    init() { Task { await bootstrap() } }

    var categories: [String] {
        config?.categories ?? ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"]
    }

    func bootstrap() async {
        guard !bootstrapped else { return }
        bootstrapped = true
        async let cfg: StoreConfig = API.get("/api/v1/evercart/config")
        await reload()
        do {
            let c = try await cfg
            ImagePipeline.shared.prefetch(API.asset(c.heroBanner.imageUrl, size: 512), maxPixel: 512)
            config = c
        } catch { errorMessage = "Couldn't load store config." }
    }

    func reload() async {
        generation += 1
        products = []; ids = []; indexById = [:]; nextOffset = 0
        hasMore = true; isLoading = false; errorMessage = nil
        await loadMore()
    }

    func loadMore() async {
        guard hasMore, !isLoading else { return }
        isLoading = true
        let gen = generation
        var items = [URLQueryItem(name: "offset", value: "\(nextOffset)"),
                     URLQueryItem(name: "limit", value: "40"),
                     URLQueryItem(name: "sort", value: sort.rawValue)]
        if category != "All" { items.append(URLQueryItem(name: "category", value: category)) }
        let q = query.trimmingCharacters(in: .whitespaces)
        if !q.isEmpty { items.append(URLQueryItem(name: "q", value: q)) }
        do {
            let page: ProductPage = try await API.get("/api/v1/evercart/products", items)
            guard gen == generation else { return }
            let fresh = page.items.filter { ids.insert($0.id).inserted }
            if products.isEmpty {
                for p in fresh.prefix(6) { ImagePipeline.shared.prefetch(p.imageURL("main", size: 256), maxPixel: 256) }
            }
            for (i, p) in fresh.enumerated() { indexById[p.id] = products.count + i }
            products.append(contentsOf: fresh)
            nextOffset = page.offset + page.items.count
            total = page.total
            hasMore = page.hasMore && !page.items.isEmpty
        } catch {
            guard gen == generation else { return }
            errorMessage = "Couldn't load products."
        }
        isLoading = false
    }

    func loadMoreIfNeeded(after p: Product) {
        guard hasMore, !isLoading, let idx = indexById[p.id], idx >= products.count - 10 else { return }
        Task { await loadMore() }
    }

    func select(category c: String) {
        guard c != category else { return }
        category = c
        Task { await reload() }
    }

    func scheduleSearch() {
        guard query != lastQuery else { return }
        lastQuery = query
        searchTask?.cancel()
        searchTask = Task {
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            await reload()
        }
    }
}

struct CartLine: Identifiable { let product: Product; var quantity: Int; var id: String { product.id } }

@MainActor @Observable final class CartModel {
    var lines: [CartLine] = []
    var isPresented = false
    var promoInput = ""
    var appliedPromo: String?
    var promoMessage: String?
    var isCheckingOut = false
    var order: CheckoutResponse?
    var checkoutError: String?

    var count: Int { lines.reduce(0) { $0 + $1.quantity } }
    var subtotalCents: Int { lines.reduce(0) { $0 + $1.product.priceCents * $1.quantity } }
    func discountCents(_ c: StoreConfig?) -> Int {
        guard appliedPromo != nil, let c else { return 0 }
        return Int((Double(subtotalCents) * c.discountPct / 100).rounded())
    }
    func taxCents(_ c: StoreConfig?) -> Int {
        Int((Double(subtotalCents - discountCents(c)) * (c?.taxRate ?? 0)).rounded())
    }
    func totalCents(_ c: StoreConfig?) -> Int { subtotalCents - discountCents(c) + taxCents(c) }

    func add(_ p: Product, quantity: Int = 1) {
        order = nil
        if let i = lines.firstIndex(where: { $0.id == p.id }) { lines[i].quantity += quantity }
        else { lines.append(CartLine(product: p, quantity: quantity)) }
    }
    func setQuantity(_ id: String, _ q: Int) {
        guard let i = lines.firstIndex(where: { $0.id == id }) else { return }
        if q <= 0 { lines.remove(at: i) } else { lines[i].quantity = min(q, 99) }
    }
    func applyPromo(_ c: StoreConfig?) {
        let code = promoInput.trimmingCharacters(in: .whitespaces).uppercased()
        guard let c, !code.isEmpty else { promoMessage = "Enter a promo code."; return }
        if code == c.discountCode.uppercased() {
            appliedPromo = c.discountCode
            promoMessage = "\(c.discountCode) applied — \(Int(c.discountPct))% off"
        } else {
            appliedPromo = nil
            promoMessage = "“\(code)” isn't a valid code."
        }
    }
    func checkout() async {
        guard !lines.isEmpty, !isCheckingOut else { return }
        isCheckingOut = true; checkoutError = nil
        let body = CheckoutRequest(items: lines.map { CheckoutItem(productId: $0.id, quantity: $0.quantity) },
                                   promoCode: appliedPromo)
        do {
            order = try await API.checkout(body)
            lines = []; appliedPromo = nil; promoInput = ""; promoMessage = nil
        } catch { checkoutError = "Checkout failed. Please try again." }
        isCheckingOut = false
    }
}

// MARK: - App

@main
struct AppBenchSwiftUIApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
            #if os(macOS)
                .frame(minWidth: 900, minHeight: 640)
            #endif
        }
    }
}

struct RootView: View {
    @State private var store = StoreModel()
    @State private var cart = CartModel()
    @AppStorage("evercart.theme") private var theme = "system"

    private var scheme: ColorScheme? { theme == "light" ? .light : theme == "dark" ? .dark : nil }

    var body: some View {
        NavigationStack {
            StorefrontView(theme: $theme)
                .navigationDestination(for: Product.self) { PDPView(product: $0) }
        }
        .environment(store)
        .environment(cart)
        .sheet(isPresented: $cart.isPresented) {
            CartSheet()
                .environment(store)
                .environment(cart)
                .preferredColorScheme(scheme)
        }
        .preferredColorScheme(scheme)
    }
}

// MARK: - Shared Views

struct RemoteImage: View {
    let url: URL?
    let maxPixel: Int
    var accent: Color = .gray
    @State private var image: CGImage?
    @State private var failed = false

    init(url: URL?, maxPixel: Int, accent: Color = .gray) {
        self.url = url; self.maxPixel = maxPixel; self.accent = accent
        _image = State(initialValue: url.flatMap { ImagePipeline.shared.cached($0) })
    }

    var body: some View {
        Color.clear
            .overlay {
                if let image {
                    Image(decorative: image, scale: 1).resizable().interpolation(.high).scaledToFill()
                } else {
                    ZStack {
                        accent.opacity(0.12)
                        Image(systemName: failed ? "photo" : "shippingbox").foregroundStyle(accent.opacity(0.35))
                    }
                }
            }
            .clipped()
            .task(id: url) { await load() }
    }

    private func load() async {
        guard let url else { return }
        if let hit = ImagePipeline.shared.cached(url) { if image !== hit { image = hit }; return }
        image = nil; failed = false
        for attempt in 0..<3 {
            do {
                let img = try await ImagePipeline.shared.load(url, maxPixel: maxPixel)
                withAnimation(.easeOut(duration: 0.18)) { image = img }
                return
            } catch {
                if Task.isCancelled { return }
                try? await Task.sleep(for: .milliseconds(300 * (attempt + 1)))
            }
        }
        failed = true
    }
}

struct CartButton: View {
    @Environment(CartModel.self) private var cart
    var body: some View {
        ZStack(alignment: .topTrailing) {
            Button { cart.isPresented = true } label: {
                Image(systemName: "bag.fill").font(.title3).frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Open cart")
            .accessibilityIdentifier("btn-open-cart")
            Text("\(cart.count)")
                .font(.caption2.bold()).monospacedDigit().foregroundStyle(.white)
                .padding(.horizontal, 5).frame(minWidth: 18, minHeight: 18)
                .background(Capsule().fill(cart.count > 0 ? Color.red : Color.gray))
                .offset(x: 2, y: 2)
                .allowsHitTesting(false)
                .accessibilityIdentifier("cart-badge")
        }
    }
}

struct BadgeView: View {
    let text: String
    private var color: Color {
        switch text { case "New": .green; case "Best Seller": .orange; default: .blue }
    }
    var body: some View {
        Text(text.uppercased()).font(.caption2.weight(.heavy)).tracking(0.5).foregroundStyle(.white)
            .padding(.horizontal, 8).padding(.vertical, 4).background(Capsule().fill(color))
    }
}

struct RatingView: View {
    let rating: Double; let count: Int
    var body: some View {
        HStack(spacing: 3) {
            Image(systemName: "star.fill").foregroundStyle(.yellow)
            Text(String(format: "%.1f", rating)).fontWeight(.semibold)
            Text("(\(count))").foregroundStyle(.secondary)
        }
        .font(.caption).monospacedDigit()
    }
}

// MARK: - Storefront

struct StorefrontView: View {
    @Environment(StoreModel.self) private var store
    @Binding var theme: String

    private func columns(_ w: CGFloat) -> Int { w >= 1200 ? 4 : w >= 900 ? 3 : 2 }

    var body: some View {
        VStack(spacing: 0) {
            StoreHeader(theme: $theme)
            GeometryReader { geo in
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 16) {
                            Color.clear.frame(height: 0).id("top")
                            HeroBannerView()
                            CategoryBar { proxy.scrollTo("top", anchor: .top) }
                            ProductGrid(columnCount: columns(geo.size.width))
                        }
                        .padding(16)
                    }
                    .scrollDismissesKeyboard(.immediately)
                }
            }
        }
        .background(Color.gray.opacity(0.08))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("screen-storefront")
        .onChange(of: store.sort) { Task { await store.reload() } }
        .onChange(of: store.query) { store.scheduleSearch() }
        #if os(iOS)
        .toolbar(.hidden, for: .navigationBar)
        #endif
    }
}

struct StoreHeader: View {
    @Environment(StoreModel.self) private var store
    @Binding var theme: String

    var body: some View {
        @Bindable var store = store
        VStack(spacing: 10) {
            HStack {
                Text("EverCart").font(.largeTitle.bold())
                Spacer()
                Button {
                    theme = theme == "system" ? "light" : theme == "light" ? "dark" : "system"
                } label: {
                    Image(systemName: theme == "light" ? "sun.max.fill" : theme == "dark" ? "moon.fill" : "circle.lefthalf.filled")
                        .font(.title3).frame(width: 44, height: 44)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Theme: \(theme)")
                .accessibilityIdentifier("btn-theme")
                CartButton()
            }
            HStack(spacing: 10) {
                HStack {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField("Search products", text: $store.query)
                        .textFieldStyle(.plain)
                        .autocorrectionDisabled()
                        .accessibilityIdentifier("input-search")
                    if !store.query.isEmpty {
                        Button { store.query = "" } label: { Image(systemName: "xmark.circle.fill") }
                            .buttonStyle(.plain).foregroundStyle(.secondary).accessibilityLabel("Clear search")
                    }
                }
                .padding(.horizontal, 12).padding(.vertical, 10)
                .background(RoundedRectangle(cornerRadius: 12).fill(Color.primary.opacity(0.07)))
                Menu {
                    Picker("Sort", selection: $store.sort) {
                        ForEach(SortMode.allCases) { Text($0.label).tag($0) }
                    }
                } label: {
                    Label(store.sort.label, systemImage: "arrow.up.arrow.down")
                        .font(.subheadline.weight(.semibold)).lineLimit(1)
                }
                .fixedSize()
                .accessibilityIdentifier("select-sort")
            }
        }
        .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 10)
        .background(.bar)
    }
}

struct HeroBannerView: View {
    @Environment(StoreModel.self) private var store
    var body: some View {
        ZStack(alignment: .bottomLeading) {
            RemoteImage(url: store.config.flatMap { API.asset($0.heroBanner.imageUrl, size: 512) }, maxPixel: 512, accent: .blue)
            LinearGradient(colors: [.black.opacity(0.75), .black.opacity(0.1)], startPoint: .bottom, endPoint: .top)
            VStack(alignment: .leading, spacing: 4) {
                Text("FEATURED · \((store.config?.featuredCategory ?? "Collection").uppercased())")
                    .font(.caption.weight(.heavy)).tracking(1).opacity(0.85)
                Text(store.config?.heroBanner.title ?? "Loading collection…").font(.title2.bold())
                Text(store.config?.heroBanner.subtitle ?? " ").font(.subheadline).opacity(0.9).lineLimit(2)
            }
            .foregroundStyle(.white).padding(20)
        }
        .frame(height: 200).frame(maxWidth: .infinity)
        .clipShape(RoundedRectangle(cornerRadius: 20))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("hero-banner")
    }
}

struct CategoryBar: View {
    @Environment(StoreModel.self) private var store
    let onSelect: () -> Void
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(store.categories, id: \.self) { c in
                    let selected = c == store.category
                    Button {
                        onSelect(); store.select(category: c)
                    } label: {
                        Text(c).font(.subheadline.weight(.semibold))
                            .padding(.horizontal, 14).padding(.vertical, 8)
                            .background(Capsule().fill(selected ? Color.accentColor : Color.primary.opacity(0.07)))
                            .foregroundStyle(selected ? Color.white : Color.primary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selected ? .isSelected : [])
                    .accessibilityIdentifier("cat-chip-\(c.lowercased())")
                }
            }
        }
    }
}

struct ProductGrid: View {
    @Environment(StoreModel.self) private var store
    let columnCount: Int

    var body: some View {
        let cols = Array(repeating: GridItem(.flexible(), spacing: 12, alignment: .top), count: columnCount)
        VStack(spacing: 16) {
            LazyVGrid(columns: cols, spacing: 12) {
                ForEach(store.products) { p in
                    ProductCard(product: p).onAppear { store.loadMoreIfNeeded(after: p) }
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("product-grid")
            Group {
                if store.isLoading {
                    ProgressView().padding()
                } else if let err = store.errorMessage {
                    VStack(spacing: 8) {
                        Text(err).foregroundStyle(.secondary)
                        Button("Retry") { Task { store.products.isEmpty ? await store.reload() : await store.loadMore() } }
                            .buttonStyle(.borderedProminent)
                    }
                } else if store.products.isEmpty {
                    Text("No products match your filters.").foregroundStyle(.secondary).padding(.vertical, 40)
                } else if !store.hasMore {
                    Text("You've seen all \(store.total) products").font(.footnote).foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity)
            .onAppear { if !store.products.isEmpty { Task { await store.loadMore() } } }
        }
    }
}

struct ProductCard: View {
    let product: Product
    @Environment(CartModel.self) private var cart
    @State private var added = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            NavigationLink(value: product) {
                VStack(alignment: .leading, spacing: 6) {
                    ZStack(alignment: .topLeading) {
                        RemoteImage(url: product.imageURL("main", size: 256), maxPixel: 256, accent: product.accent)
                            .aspectRatio(1, contentMode: .fit)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                        if let b = product.badge, !b.isEmpty { BadgeView(text: b).padding(8) }
                    }
                    Text(product.brand.uppercased()).font(.caption2.weight(.bold)).tracking(0.6).foregroundStyle(.secondary)
                    Text(product.title).font(.subheadline.weight(.semibold))
                        .lineLimit(2, reservesSpace: true).multilineTextAlignment(.leading)
                    RatingView(rating: product.rating, count: product.reviewCount)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            HStack {
                Text(Money.format(product.priceCents)).font(.headline).monospacedDigit()
                Spacer(minLength: 4)
                Button {
                    cart.add(product)
                    added = true
                    Task { try? await Task.sleep(for: .seconds(1)); added = false }
                } label: {
                    Label(added ? "Added" : "Add", systemImage: added ? "checkmark" : "plus")
                        .font(.caption.weight(.bold)).padding(.horizontal, 10).padding(.vertical, 6)
                        .background(Capsule().fill(product.inStock ? Color.accentColor : Color.gray))
                        .foregroundStyle(.white)
                }
                .buttonStyle(.plain)
                .disabled(!product.inStock)
                .accessibilityIdentifier("btn-quick-add-\(product.id)")
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 16).fill(.background))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.primary.opacity(0.08)))
        .shadow(color: .black.opacity(0.06), radius: 6, y: 2)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("product-card-\(product.id)")
    }
}

// MARK: - Product Detail

struct PDPView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(CartModel.self) private var cart
    @State private var product: Product
    @State private var selected = 0
    @State private var qty = 1
    @State private var added = false
    private let angles = ["main", "angle-2", "angle-3"]

    init(product: Product) { _product = State(initialValue: product) }

    /// Gallery and thumbnails share the same 512px URL → one fetch + one decode per angle.
    private func galleryURL(_ i: Int) -> URL? { product.imageURL(angles[i], size: 512) }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Button { dismiss() } label: {
                    Label("Back", systemImage: "chevron.left").font(.headline).padding(.vertical, 10)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("btn-pdp-back")
                Spacer()
                CartButton()
            }
            .padding(.horizontal, 16).background(.bar)
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    gallery
                    info
                }
                .padding(16).frame(maxWidth: 720).frame(maxWidth: .infinity)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("screen-pdp")
        .navigationBarBackButtonHidden(true)
        #if os(iOS)
        .toolbar(.hidden, for: .navigationBar)
        #endif
        .task {
            if let full: Product = try? await API.get("/api/v1/evercart/products/\(product.id)") { product = full }
        }
    }

    private var gallery: some View {
        VStack(spacing: 12) {
            Group {
                #if os(iOS)
                TabView(selection: $selected) {
                    ForEach(0..<3, id: \.self) { i in
                        RemoteImage(url: galleryURL(i), maxPixel: 512, accent: product.accent).tag(i)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: .never))
                #else
                RemoteImage(url: galleryURL(selected), maxPixel: 512, accent: product.accent)
                    .id(selected)
                #endif
            }
            .aspectRatio(1, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 20))
            HStack(spacing: 10) {
                ForEach(0..<3, id: \.self) { i in
                    Button { withAnimation { selected = i } } label: {
                        RemoteImage(url: galleryURL(i), maxPixel: 512, accent: product.accent)
                            .frame(width: 72, height: 72)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                            .overlay(RoundedRectangle(cornerRadius: 10)
                                .stroke(selected == i ? Color.accentColor : Color.primary.opacity(0.1), lineWidth: selected == i ? 3 : 1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Gallery image \(i + 1)")
                    .accessibilityIdentifier("pdp-thumb-\(i)")
                }
            }
        }
    }

    private var info: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(product.brand.uppercased()).font(.caption.weight(.bold)).tracking(0.8).foregroundStyle(.secondary)
            Text(product.title).font(.title2.bold())
            Text("SKU \(product.sku)").font(.footnote.monospaced()).foregroundStyle(.secondary)
            HStack {
                Text(Money.format(product.priceCents)).font(.title.bold()).monospacedDigit()
                Spacer()
                RatingView(rating: product.rating, count: product.reviewCount)
            }
            Label(product.inStock ? "In Stock" : "Out of Stock", systemImage: "circle.fill")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(product.inStock ? Color.green : Color.red)
            if let d = product.description ?? product.summary { Text(d).font(.body).foregroundStyle(.secondary) }
            if let specs = product.specs, !specs.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(specs.enumerated()), id: \.offset) { i, s in
                        HStack {
                            Text(s.label).foregroundStyle(.secondary)
                            Spacer()
                            Text(s.value).fontWeight(.medium).multilineTextAlignment(.trailing)
                        }
                        .font(.subheadline).padding(.horizontal, 12).padding(.vertical, 9)
                        .background(i.isMultiple(of: 2) ? Color.primary.opacity(0.04) : Color.clear)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.primary.opacity(0.08)))
            }
            HStack(spacing: 14) {
                HStack(spacing: 0) {
                    Button { qty = max(1, qty - 1) } label: { Image(systemName: "minus").frame(width: 44, height: 44) }
                        .buttonStyle(.plain).disabled(qty <= 1).accessibilityIdentifier("pdp-qty-dec")
                    Text("\(qty)").font(.headline).monospacedDigit().frame(minWidth: 32)
                        .accessibilityIdentifier("pdp-qty-value")
                    Button { qty = min(99, qty + 1) } label: { Image(systemName: "plus").frame(width: 44, height: 44) }
                        .buttonStyle(.plain).accessibilityIdentifier("pdp-qty-inc")
                }
                .background(Capsule().fill(Color.primary.opacity(0.07)))
                Button {
                    cart.add(product, quantity: qty)
                    added = true
                    Task { try? await Task.sleep(for: .seconds(1.2)); added = false }
                } label: {
                    Text(added ? "Added ✓" : "Add to Cart").font(.headline).frame(maxWidth: .infinity, minHeight: 48)
                        .background(RoundedRectangle(cornerRadius: 14).fill(product.inStock ? Color.accentColor : Color.gray))
                        .foregroundStyle(.white)
                }
                .buttonStyle(.plain)
                .disabled(!product.inStock)
                .accessibilityIdentifier("btn-pdp-add-cart")
            }
            .padding(.top, 4)
        }
    }
}

// MARK: - Cart

struct CartSheet: View {
    @Environment(StoreModel.self) private var store
    @Environment(CartModel.self) private var cart

    var body: some View {
        @Bindable var cart = cart
        let cfg = store.config
        VStack(spacing: 0) {
            HStack {
                Text("Your Cart").font(.title2.bold())
                Text("\(cart.count) items").foregroundStyle(.secondary)
                Spacer()
                Button { cart.isPresented = false } label: { Image(systemName: "xmark.circle.fill").font(.title2) }
                    .buttonStyle(.plain).foregroundStyle(.secondary).accessibilityLabel("Close cart")
                    .accessibilityIdentifier("btn-close-cart")
            }
            .padding(16)
            Divider()
            ScrollView {
                LazyVStack(spacing: 12) {
                    if let order = cart.order {
                        VStack(alignment: .leading, spacing: 4) {
                            Label("Order confirmed", systemImage: "checkmark.seal.fill").font(.headline)
                            Text(order.orderId).font(.title3.monospaced().bold())
                                .accessibilityIdentifier("order-confirmation-id")
                            Text("Charged \(Money.format(order.totalCents))").font(.subheadline)
                        }
                        .foregroundStyle(.white).frame(maxWidth: .infinity, alignment: .leading).padding(14)
                        .background(RoundedRectangle(cornerRadius: 14).fill(Color.green.gradient))
                    }
                    if cart.lines.isEmpty && cart.order == nil {
                        VStack(spacing: 8) {
                            Image(systemName: "bag").font(.largeTitle).foregroundStyle(.secondary)
                            Text("Your cart is empty").foregroundStyle(.secondary)
                        }
                        .padding(.vertical, 40)
                    }
                    ForEach(cart.lines) { line in CartLineRow(line: line) }
                }
                .padding(16)
            }
            Divider()
            VStack(spacing: 10) {
                HStack {
                    TextField("Promo code", text: $cart.promoInput)
                        .textFieldStyle(.roundedBorder)
                        .autocorrectionDisabled()
                        #if os(iOS)
                        .textInputAutocapitalization(.characters)
                        #endif
                        .onSubmit { cart.applyPromo(cfg) }
                        .accessibilityIdentifier("input-promo")
                    Button("Apply") { cart.applyPromo(cfg) }
                        .buttonStyle(.bordered)
                        .accessibilityIdentifier("btn-apply-promo")
                }
                if let msg = cart.promoMessage {
                    Text(msg).font(.caption).foregroundStyle(cart.appliedPromo != nil ? Color.green : Color.red)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                row("Subtotal", Money.format(cart.subtotalCents))
                if let code = cart.appliedPromo {
                    row("Discount (\(code))", "−" + Money.format(cart.discountCents(cfg))).foregroundStyle(.green)
                }
                row("Tax (\(String(format: "%.2f", (cfg?.taxRate ?? 0) * 100))%)", Money.format(cart.taxCents(cfg)))
                HStack {
                    Text("Total").font(.headline)
                    Spacer()
                    Text(Money.format(cart.totalCents(cfg))).font(.title3.bold()).monospacedDigit()
                        .accessibilityIdentifier("cart-total")
                }
                if let err = cart.checkoutError { Text(err).font(.caption).foregroundStyle(.red) }
                Button { Task { await cart.checkout() } } label: {
                    HStack {
                        if cart.isCheckingOut { ProgressView().tint(.white) }
                        Text("Checkout").font(.headline)
                    }
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .background(RoundedRectangle(cornerRadius: 14).fill(cart.lines.isEmpty ? Color.gray : Color.accentColor))
                    .foregroundStyle(.white)
                }
                .buttonStyle(.plain)
                .disabled(cart.lines.isEmpty || cart.isCheckingOut)
                .accessibilityIdentifier("btn-checkout")
            }
            .padding(16)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("drawer-cart")
        .presentationDetents([.large])
        #if os(macOS)
        .frame(minWidth: 460, minHeight: 620)
        #endif
    }

    private func row(_ label: String, _ value: String) -> some View {
        HStack { Text(label).foregroundStyle(.secondary); Spacer(); Text(value).monospacedDigit() }.font(.subheadline)
    }
}

struct CartLineRow: View {
    let line: CartLine
    @Environment(CartModel.self) private var cart

    var body: some View {
        HStack(spacing: 12) {
            RemoteImage(url: line.product.imageURL("main", size: 256), maxPixel: 256, accent: line.product.accent)
                .frame(width: 64, height: 64).clipShape(RoundedRectangle(cornerRadius: 10))
            VStack(alignment: .leading, spacing: 4) {
                Text(line.product.title).font(.subheadline.weight(.semibold)).lineLimit(2)
                Text(Money.format(line.product.priceCents)).font(.caption).foregroundStyle(.secondary).monospacedDigit()
                HStack(spacing: 0) {
                    Button { cart.setQuantity(line.id, line.quantity - 1) } label: { Image(systemName: "minus").frame(width: 32, height: 28) }
                        .buttonStyle(.plain).accessibilityIdentifier("cart-dec-\(line.id)")
                    Text("\(line.quantity)").font(.subheadline.bold()).monospacedDigit().frame(minWidth: 24)
                        .accessibilityIdentifier("cart-qty-\(line.id)")
                    Button { cart.setQuantity(line.id, line.quantity + 1) } label: { Image(systemName: "plus").frame(width: 32, height: 28) }
                        .buttonStyle(.plain).accessibilityIdentifier("cart-inc-\(line.id)")
                }
                .background(Capsule().fill(Color.primary.opacity(0.07)))
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 8) {
                Text(Money.format(line.product.priceCents * line.quantity)).font(.subheadline.bold()).monospacedDigit()
                Button { cart.setQuantity(line.id, 0) } label: { Image(systemName: "trash") }
                    .buttonStyle(.plain).foregroundStyle(.red).accessibilityLabel("Remove \(line.product.title)")
                    .accessibilityIdentifier("cart-remove-\(line.id)")
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 14).fill(Color.primary.opacity(0.04)))
    }
}
