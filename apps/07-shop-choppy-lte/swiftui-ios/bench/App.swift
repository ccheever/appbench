import SwiftUI
import AVKit

private let BASE_URL = ProcessInfo.processInfo.environment["SHOP_BASE_URL"] ?? "http://127.0.0.1:8891"

private struct ShopProduct: Decodable, Identifiable {
    let id: String
    let index: Int
    let brand: String
    let title: String
    let category: String
    let price: Int
    let origPrice: Int
    let rating: String
    let reviews: Int
    let badge: String
    let heroImage: String
    let t1: String
    let t2: String
    let t3: String
    let hasVideo: Bool
    let videoUrl: String
}

private struct CatalogResp: Decodable { let rows: [ShopProduct] }

private struct LoopingVideoView: UIViewRepresentable {
    let url: URL
    func makeUIView(context: Context) -> UIView {
        let v = PlayerHostView()
        let p = AVPlayer(url: url)
        p.isMuted = true
        p.actionAtItemEnd = .none
        v.playerLayer.player = p
        v.playerLayer.videoGravity = .resizeAspectFill
        p.play()
        return v
    }
    func updateUIView(_ uiView: UIView, context: Context) {}
    static func dismantleUIView(_ uiView: UIView, coordinator: ()) {
        if let v = uiView as? PlayerHostView { v.playerLayer.player?.pause(); v.playerLayer.player = nil }
    }
    final class PlayerHostView: UIView {
        override class var layerClass: AnyClass { AVPlayerLayer.self }
        var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
    }
}

private struct ProductCard: View {
    let p: ShopProduct
    let inBag: Bool
    let onToggle: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ZStack(alignment: .topLeading) {
                AsyncImage(url: URL(string: p.heroImage)) { phase in
                    if let img = phase.image {
                        img.resizable().scaledToFill()
                    } else {
                        Color(white: 0.94)
                    }
                }
                .frame(height: 240)
                .frame(maxWidth: .infinity)
                .clipped()
                .cornerRadius(12)

                if p.hasVideo, let vurl = URL(string: p.videoUrl) {
                    LoopingVideoView(url: vurl)
                        .frame(height: 240)
                        .frame(maxWidth: .infinity)
                        .clipped()
                        .cornerRadius(12)
                }

                if p.hasVideo || !p.badge.isEmpty {
                    Text(p.hasVideo ? "▶ VIDEO" : p.badge)
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(Color(red: 0.07, green: 0.09, blue: 0.15).opacity(0.85))
                        .cornerRadius(6)
                        .padding(10)
                }
            }

            HStack(spacing: 6) {
                ForEach([p.t1, p.t2, p.t3], id: \.self) { u in
                    AsyncImage(url: URL(string: u)) { phase in
                        if let img = phase.image { img.resizable().scaledToFill() } else { Color(white: 0.94) }
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 64)
                    .clipped()
                    .cornerRadius(8)
                }
            }

            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(p.brand.uppercased()) · \(p.category)")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(.secondary)
                    Text(p.title)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(.primary)
                    HStack(spacing: 10) {
                        Text(p.origPrice > p.price ? "$\(p.price) (was $\(p.origPrice))" : "$\(p.price)")
                            .font(.system(size: 15, weight: .bold).monospacedDigit())
                        Text("★ \(p.rating) (\(p.reviews))")
                            .font(.system(size: 13))
                            .foregroundColor(.secondary)
                    }
                }
                Spacer()
                Button(inBag ? "In Bag ✓" : "Add to Bag", action: onToggle)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(.white)
                    .frame(width: 102, height: 36)
                    .background(Color(red: 0.07, green: 0.09, blue: 0.15))
                    .cornerRadius(8)
            }
        }
        .padding(.vertical, 10)
        .padding(.horizontal, 16)
        .frame(maxWidth: 632)
        .accessibilityIdentifier(p.index == 0 ? "product-p0" : "")
    }
}

struct ContentView: View {
    @State private var products: [ShopProduct] = []
    @State private var bag: Set<String> = []

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("Shop Choppy-LTE (SwiftUI)")
                    .font(.system(size: 17, weight: .semibold))
                Spacer()
                Text("Bag: \(bag.count)")
                    .font(.system(size: 13).monospacedDigit())
                    .foregroundColor(.secondary)
            }
            .padding(.horizontal, 16)
            .frame(height: 44)
            .background(Color.white)
            Divider()

            List(products) { p in
                ProductCard(p: p, inBag: bag.contains(p.id)) {
                    if bag.contains(p.id) { bag.remove(p.id) } else { bag.insert(p.id) }
                }
                .listRowInsets(EdgeInsets())
            }
            .listStyle(.plain)
            .accessibilityIdentifier("shop-feed")
        }
        .task {
            guard let url = URL(string: "\(BASE_URL)/api/shop/catalog") else { return }
            if let (data, _) = try? await URLSession.shared.data(from: url),
               let parsed = try? JSONDecoder().decode(CatalogResp.self, from: data) {
                products = parsed.rows
            }
        }
    }
}

@main
struct ShopSwiftUIApp: App {
    var body: some Scene { WindowGroup { ContentView() } }
}
