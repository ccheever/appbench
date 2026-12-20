import SwiftUI
import Foundation

enum AppBenchEnv {
    static var fixtureBaseUrl: String { ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747" }
    static var runNonce: String { ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local" }
}

// MARK: - Models
struct HeroBanner: Codable { var title: String; var subtitle: String; var imageUrl: String; var svgUrl: String? }
struct StoreConfig: Codable {
    var seasonId: String; var fixedClockIso: String; var productCount: Int
    var currency: String; var taxRate: Double; var featuredCategory: String
    var discountCode: String; var discountPct: Double; var categories: [String]; var heroBanner: HeroBanner
}
struct SpecKV: Codable { var label: String; var value: String }
struct ProductItem: Codable, Identifiable {
    var id: String; var sku: String; var title: String; var brand: String
    var category: String; var priceCents: Int; var rating: Double
    var reviewCount: Int; var inStock: Bool; var badge: String?
    var summary: String?; var description: String?; var specs: [SpecKV]?
    var imageUrl: String?; var galleryUrls: [String]?; var accentHex: String?
}
struct ProductsResponse: Codable { var total: Int; var offset: Int; var limit: Int; var hasMore: Bool; var items: [ProductItem] }
struct CheckoutResponse: Codable { var orderId: String; var acceptedAt: String?; var promoApplied: Bool?; var subtotalCents: Int; var discountCents: Int; var taxCents: Int; var totalCents: Int }

// MARK: - API
enum API {
    static func req(_ path: String, query: [String:String]=[:], method: String="GET", body: Data?=nil) -> URLRequest {
        var c = URLComponents(string: AppBenchEnv.fixtureBaseUrl + path)!
        if !query.isEmpty { c.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) } }
        var r = URLRequest(url: c.url!, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 30)
        r.httpMethod = method
        r.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        if let b = body { r.httpBody = b; r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        return r
    }
    static func decode<T: Decodable>(_ t: T.Type, _ req: URLRequest) async throws -> T {
        let (d,_) = try await URLSession.shared.data(for: req)
        return try JSONDecoder().decode(T.self, from: d)
    }
    static func config() async throws -> StoreConfig { try await decode(StoreConfig.self, req("/api/v1/evercart/config")) }
    static func products(offset: Int, category: String, q: String, sort: String) async throws -> ProductsResponse {
        var qq: [String:String] = ["offset":"\(offset)","limit":"40"]
        if category != "All" && !category.isEmpty { qq["category"] = category }
        if !q.isEmpty { qq["q"] = q }
        if !sort.isEmpty { qq["sort"] = sort }
        return try await decode(ProductsResponse.self, req("/api/v1/evercart/products", query: qq))
    }
    static func product(id: String) async throws -> ProductItem { try await decode(ProductItem.self, req("/api/v1/evercart/products/\(id)")) }
    static func checkout(items: [[String:Any]], promo: String) async throws -> CheckoutResponse {
        let b = try JSONSerialization.data(withJSONObject: ["items":items,"promoCode":promo])
        return try await decode(CheckoutResponse.self, req("/api/v1/evercart/checkout", method: "POST", body: b))
    }
    static func bmpURL(id: String, angle: String, size: Int) -> URL {
        URL(string: "\(AppBenchEnv.fixtureBaseUrl)/assets/product/\(id)/\(angle).bmp?size=\(size)&nonce=\(AppBenchEnv.runNonce)")!
    }
    static func urlWithNonce(_ path: String) -> URL {
        let sep = path.contains("?") ? "&" : "?"
        return URL(string: AppBenchEnv.fixtureBaseUrl + path + "\(sep)nonce=\(AppBenchEnv.runNonce)")!
    }
}

// MARK: - Image loader with nonce header + URLCache
@MainActor class ImgCache { static var imgs: [String:UIImage] = [:] }
struct RemoteImage: View {
    let url: URL; var size: CGFloat = 256
    @State private var img: UIImage?
    var body: some View {
        Group {
            if let im = img ?? ImgCache.imgs[url.absoluteString] { Image(uiImage: im).resizable().aspectRatio(contentMode: .fill) }
            else { Rectangle().fill(Color.gray.opacity(0.15)).overlay(ProgressView()) }
        }
        .task(id: url.absoluteString) {
            if ImgCache.imgs[url.absoluteString] != nil { img = ImgCache.imgs[url.absoluteString]; return }
            var r = URLRequest(url: url, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 30)
            r.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
            do {
                let (d,_) = try await URLSession.shared.data(for: r)
                if let u = UIImage(data: d) {
                    let scaled = await Task.detached(priority: .utility) { () -> UIImage in
                        let s = u; return s
                    }.value
                    ImgCache.imgs[url.absoluteString] = scaled
                    img = scaled
                }
            } catch {}
        }
    }
}

// MARK: - Store
@MainActor class Store: ObservableObject {
    @Published var config: StoreConfig?
    @Published var items: [ProductItem] = []
    @Published var total = 500; @Published var hasMore = true; @Published var loading = false
    @Published var category = "All"; @Published var query = ""; @Published var sortKey = "Featured"
    @Published var cart: [String:Int] = [:]
    @Published var catalog: [String:ProductItem] = [:]
    @Published var selected: ProductItem?
    @Published var showCart = false
    @Published var promo = ""; @Published var promoApplied = false; @Published var promoError = ""
    @Published var orderId: String?; @Published var checkingOut = false
    var sortParam: String {
        switch sortKey { case "Price: Low→High": return "price_asc"; case "Price: High→Low": return "price_desc"; case "Rating": return "rating"; default: return "" }
    }
    var cartCount: Int { cart.values.reduce(0,+) }
    func subtotal() -> Int { cart.reduce(0){ $0 + (catalog[$1.key]?.priceCents ?? 0)*$1.value } }
    func discount() -> Int { promoApplied ? Int(Double(subtotal()) * (config?.discountPct ?? 15)/100.0) : 0 }
    func tax() -> Int { Int(Double(subtotal()-discount()) * (config?.taxRate ?? 0.0825)) }
    func grandTotal() -> Int { subtotal()-discount()+tax() }
    static func money(_ c: Int) -> String { let f = NumberFormatter(); f.numberStyle = .currency; f.currencyCode = "USD"; return f.string(from: NSNumber(value: Double(c)/100.0)) ?? "$\(c)" }

    func loadConfig() async { do { config = try await API.config() } catch {} }
    func reload() async {
        loading = true; defer { loading = false }
        do {
            let r = try await API.products(offset: 0, category: category, q: query, sort: sortParam)
            items = r.items; total = r.total; hasMore = r.hasMore
            for p in r.items { catalog[p.id] = p }
        } catch {}
    }
    func loadMore(id: String) async {
        guard !loading, hasMore, items.last?.id == id else { return }
        loading = true; defer { loading = false }
        do {
            let r = try await API.products(offset: items.count, category: category, q: query, sort: sortParam)
            var seen = Set(items.map(\.id)); var add:[ProductItem]=[]
            for p in r.items where !seen.contains(p.id) { seen.insert(p.id); add.append(p); catalog[p.id]=p }
            items += add; hasMore = r.hasMore
        } catch {}
    }
    func add(_ id: String, qty: Int=1) { cart[id, default: 0]+=qty; if let p = items.first(where:{$0.id==id}) { catalog[id]=p } }
    func checkout() async {
        checkingOut = true; defer { checkingOut = false }
        do {
            let arr = cart.map{ ["productId":$0.key,"quantity":$0.value] as [String:Any] }
            let r = try await API.checkout(items: arr, promo: promoApplied ? promo : "")
            orderId = r.orderId
        } catch {}
    }
}

// MARK: - App
@main struct AppBenchSwiftUIApp: App {
    @AppStorage("ec-theme") var theme = "system"
    @StateObject var store = Store()
    var body: some Scene {
        WindowGroup {
            ContentView().environmentObject(store)
                .preferredColorScheme(theme=="dark" ? .dark : theme=="light" ? .light : nil)
                .accessibilityIdentifier("app-root")
        }
    }
}

struct ContentView: View {
    @EnvironmentObject var s: Store
    var body: some View {
        NavigationStack {
            StorefrontView()
                .navigationDestination(item: $s.selected) { _ in PDPView() }
        }
        .sheet(isPresented: $s.showCart) { CartSheet() }
        .task { await s.loadConfig(); await s.reload() }
    }
}
extension ProductItem: Hashable { func hash(into h: inout Hasher){h.combine(id)}; static func ==(a:ProductItem,b:ProductItem)->Bool{a.id==b.id} }

// MARK: - Storefront
struct StorefrontView: View {
    @EnvironmentObject var s: Store
    @State private var searchTask: Task<Void,Never>?
    var cols: [GridItem] {
        #if os(iOS)
        return [GridItem(.flexible(),spacing:12),GridItem(.flexible(),spacing:12)]
        #else
        return [GridItem(.adaptive(minimum: 220),spacing:12)]
        #endif
    }
    var body: some View {
        VStack(spacing:0) {
            HStack {
                Text("EverCart").font(.title.bold())
                Spacer()
                Button(action:{s.showCart=true}){ Image(systemName:"cart").overlay(alignment:.topTrailing){ Text("\(s.cartCount)").font(.caption2).padding(4).background(Color.red).foregroundColor(.white).clipShape(Circle()).accessibilityIdentifier("cart-badge") } }
                .accessibilityIdentifier("btn-open-cart")
            }.padding(.horizontal)
            HStack {
                TextField("Search", text: $s.query)
                    .textFieldStyle(.roundedBorder).accessibilityIdentifier("input-search")
                    .onChange(of: s.query){ searchTask?.cancel(); searchTask = Task{ try? await Task.sleep(nanoseconds:400_000_000); await s.reload() } }
                Picker("Sort", selection: $s.sortKey) {
                    ForEach(["Featured","Price: Low→High","Price: High→Low","Rating"],id:\.self){Text($0)}
                }.accessibilityIdentifier("select-sort")
                .onChange(of: s.sortKey){ Task{ await s.reload() } }
            }.padding(.horizontal,8)
            if let c = s.config {
                VStack(alignment:.leading){
                    Text(c.heroBanner.title).font(.headline); Text(c.heroBanner.subtitle).font(.subheadline).foregroundColor(.secondary)
                    RemoteImage(url: API.urlWithNonce(c.heroBanner.imageUrl), size: 512).frame(height:140).clipped().cornerRadius(10)
                }.padding(.horizontal).accessibilityIdentifier("hero-banner")
            }
            ScrollView(.horizontal, showsIndicators:false){
                HStack{
                    ForEach(s.config?.categories ?? ["All"],id:\.self){ cat in
                        Button(cat){ s.category=cat; Task{ await s.reload() } }
                        .padding(.horizontal,12).padding(.vertical,6)
                        .background(s.category==cat ? Color.blue : Color.gray.opacity(0.2)).foregroundColor(s.category==cat ? .white : .primary).cornerRadius(16)
                        .accessibilityIdentifier("cat-chip-\(cat.lowercased())")
                    }
                }.padding(.horizontal)
            }.padding(.vertical,6)
            ScrollView{
                LazyVGrid(columns: cols, spacing:12){
                    ForEach(s.items){ p in ProductCard(p: p) }
                }.padding(.horizontal)
                .accessibilityIdentifier("product-grid")
                if s.hasMore { ProgressView().onAppear{ Task{ if let l=s.items.last{ await s.loadMore(id:l.id)} } } }
            }
        }
        .accessibilityIdentifier("screen-storefront")
    }
}

struct ProductCard: View {
    @EnvironmentObject var s: Store
    let p: ProductItem
    var body: some View {
        VStack(alignment:.leading,spacing:4){
            ZStack(alignment:.topLeading){
                RemoteImage(url: API.bmpURL(id: p.id, angle: "main", size: 256)).aspectRatio(1,contentMode:.fill).frame(maxWidth:.infinity).clipped()
                if let b=p.badge{ Text(b).font(.caption2.bold()).padding(4).background(Color.black.opacity(0.7)).foregroundColor(.white).cornerRadius(6).padding(6) }
            }.cornerRadius(8)
            Text("\(p.brand) \(p.title)").font(.subheadline).lineLimit(2)
            Text(Store.money(p.priceCents)).font(.headline)
            HStack(spacing:2){ Text("★").foregroundColor(.orange); Text(String(format:"%.1f",p.rating)).font(.caption); Text("(\(p.reviewCount))").font(.caption).foregroundColor(.secondary) }
            Button("Add"){ s.add(p.id) }.buttonStyle(.borderedProminent).font(.caption).accessibilityIdentifier("btn-quick-add-\(p.id)")
        }
        .padding(8).background(Color(.systemBackground)).cornerRadius(12).shadow(radius:1)
        .accessibilityIdentifier("product-card-\(p.id)")
        .onTapGesture{ s.selected=p; Task{ do{ let full=try await API.product(id:p.id); s.catalog[p.id]=full; if s.selected?.id==p.id{ s.selected=full } }catch{} } }
        .onAppear{ Task{ await s.loadMore(id:p.id) } }
    }
}

// MARK: - PDP
struct PDPView: View {
    @EnvironmentObject var s: Store
    @State private var angle = 0; @State private var qty = 1; @State private var full: ProductItem?
    var p: ProductItem { full ?? s.selected ?? s.items.first! }
    var angles = ["main","angle-2","angle-3"]
    var body: some View {
        ScrollView{
            VStack(alignment:.leading,spacing:10){
                Button("‹ Back"){ s.selected=nil }.accessibilityIdentifier("btn-pdp-back")
                RemoteImage(url: API.bmpURL(id: p.id, angle: angles[angle], size: 512)).aspectRatio(1,contentMode:.fill).frame(maxWidth:.infinity).clipped().cornerRadius(12)
                HStack(spacing:8){
                    ForEach(0..<3,id:\.self){ i in
                        RemoteImage(url: API.bmpURL(id: p.id, angle: angles[i], size: 256)).frame(width:64,height:64).clipped().cornerRadius(8)
                        .overlay(RoundedRectangle(cornerRadius:8).stroke(angle==i ? Color.blue : Color.clear,lineWidth:2))
                        .onTapGesture{ angle=i }.accessibilityIdentifier("pdp-thumb-\(i)")
                    }
                }
                Text("\(p.brand) \(p.title)").font(.title2.bold())
                Text(p.sku).font(.caption).foregroundColor(.secondary)
                Text(Store.money(p.priceCents)).font(.title3.bold())
                Text(p.inStock ? "In Stock" : "Out of Stock").foregroundColor(p.inStock ? .green : .red).font(.subheadline)
                Text(p.description ?? p.summary ?? "").font(.body)
                if let specs = (full?.specs ?? p.specs){ ForEach(specs,id:\.label){ kv in HStack{ Text(kv.label).bold(); Spacer(); Text(kv.value) }.font(.caption).padding(.vertical,2); Divider() } }
                HStack{
                    Button("−"){ if qty>1{qty-=1} }.accessibilityIdentifier("pdp-qty-dec")
                    Text("\(qty)").accessibilityIdentifier("pdp-qty-value")
                    Button("+"){ qty+=1 }.accessibilityIdentifier("pdp-qty-inc")
                    Spacer()
                    Button("Add to Cart"){ s.add(p.id, qty: qty) }.buttonStyle(.borderedProminent).accessibilityIdentifier("btn-pdp-add-cart")
                }
            }.padding()
        }
        .accessibilityIdentifier("screen-pdp")
        .task{ do{ full = try await API.product(id: p.id); s.catalog[p.id]=full! }catch{} }
    }
}

// MARK: - Cart
struct CartSheet: View {
    @EnvironmentObject var s: Store
    var body: some View {
        NavigationStack{
            VStack{
                List{
                    ForEach(Array(s.cart.keys.sorted()),id:\.self){ id in
                        let q = s.cart[id] ?? 0; let pr = s.catalog[id]
                        HStack{
                            RemoteImage(url: API.bmpURL(id: id, angle: "main", size: 256)).frame(width:48,height:48).clipped().cornerRadius(6)
                            VStack(alignment:.leading){ Text(pr?.title ?? id).font(.subheadline).lineLimit(1); Text(Store.money(pr?.priceCents ?? 0)).font(.caption) }
                            Spacer()
                            Button("−"){ if q<=1{ s.cart.removeValue(forKey:id)} else{s.cart[id]=q-1} }
                            Text("\(q)")
                            Button("+"){ s.cart[id]=q+1 }
                            Button("✕"){ s.cart.removeValue(forKey:id) }
                        }
                    }
                }
                HStack{
                    TextField("Promo", text: $s.promo).textFieldStyle(.roundedBorder).accessibilityIdentifier("input-promo")
                    Button("Apply"){
                        if s.promo.uppercased()==(s.config?.discountCode ?? "WINTER15").uppercased(){ s.promoApplied=true; s.promoError="" } else { s.promoApplied=false; s.promoError="Invalid code" }
                    }.accessibilityIdentifier("btn-apply-promo")
                }.padding(.horizontal)
                if !s.promoError.isEmpty{ Text(s.promoError).foregroundColor(.red).font(.caption) }
                VStack(spacing:4){
                    HStack{ Text("Subtotal"); Spacer(); Text(Store.money(s.subtotal())) }
                    if s.promoApplied{ HStack{ Text("Discount"); Spacer(); Text("−\(Store.money(s.discount()))") } }
                    HStack{ Text("Tax"); Spacer(); Text(Store.money(s.tax())) }
                    HStack{ Text("Total").bold(); Spacer(); Text(Store.money(s.grandTotal())).bold() }.accessibilityIdentifier("cart-total")
                }.padding(.horizontal).font(.subheadline)
                Button(s.checkingOut ? "Checking out…" : "Checkout"){ Task{ await s.checkout() } }.buttonStyle(.borderedProminent).accessibilityIdentifier("btn-checkout").padding()
                if let o=s.orderId{ Text(o).accessibilityIdentifier("order-confirmation-id").font(.headline).foregroundColor(.green) }
            }.navigationTitle("Cart")
        }.accessibilityIdentifier("drawer-cart")
    }
}
