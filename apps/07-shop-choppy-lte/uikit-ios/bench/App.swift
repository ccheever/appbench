import UIKit
import AVFoundation

private let BASE_URL = ProcessInfo.processInfo.environment["SHOP_BASE_URL"] ?? "http://127.0.0.1:8891"

struct ShopProduct: Decodable {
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

private struct CatalogResp: Decodable {
    let rows: [ShopProduct]
}

final class NetImageCache {
    static let shared = NetImageCache()
    private let cache = NSCache<NSString, UIImage>()
    private let session: URLSession

    private init() {
        cache.countLimit = 200
        let cfg = URLSessionConfiguration.default
        cfg.httpMaximumConnectionsPerHost = 6
        cfg.urlCache = URLCache(memoryCapacity: 32 * 1024 * 1024, diskCapacity: 64 * 1024 * 1024)
        session = URLSession(configuration: cfg)
    }

    func fetch(_ urlStr: String, completion: @escaping (UIImage?) -> Void) -> URLSessionDataTask? {
        if let hit = cache.object(forKey: urlStr as NSString) {
            completion(hit)
            return nil
        }
        guard let url = URL(string: urlStr) else { completion(nil); return nil }
        let task = session.dataTask(with: url) { [weak self] data, resp, _ in
            guard let data, let http = resp as? HTTPURLResponse, http.statusCode == 200,
                  let img = UIImage(data: data)?.preparingForDisplay() else {
                DispatchQueue.main.async { completion(nil) }
                return
            }
            self?.cache.setObject(img, forKey: urlStr as NSString)
            DispatchQueue.main.async { completion(img) }
        }
        task.resume()
        return task
    }
}

final class ProductCell: UICollectionViewCell {
    static let reuseId = "ProductCell"
    private let heroView = UIImageView()
    private let videoLayer = AVPlayerLayer()
    private var player: AVPlayer?
    private let badgeLabel = UILabel()
    private let thumbs = [UIImageView(), UIImageView(), UIImageView()]
    private let brandLabel = UILabel()
    private let titleLabel = UILabel()
    private let priceLabel = UILabel()
    private let ratingLabel = UILabel()
    private let bagBtn = UIButton(type: .system)
    private let sep = UIView()
    private var tasks: [URLSessionDataTask] = []
    private var currentId = ""
    var onAdd: (() -> Void)?

    override init(frame: CGRect) {
        super.init(frame: frame)
        contentView.backgroundColor = .white

        heroView.contentMode = .scaleAspectFill
        heroView.clipsToBounds = true
        heroView.layer.cornerRadius = 12
        heroView.backgroundColor = UIColor(white: 0.94, alpha: 1)
        contentView.addSubview(heroView)

        videoLayer.videoGravity = .resizeAspectFill
        heroView.layer.addSublayer(videoLayer)

        badgeLabel.font = .systemFont(ofSize: 11, weight: .bold)
        badgeLabel.textColor = .white
        badgeLabel.backgroundColor = UIColor(red: 0.07, green: 0.09, blue: 0.15, alpha: 0.85)
        badgeLabel.layer.cornerRadius = 6
        badgeLabel.clipsToBounds = true
        badgeLabel.textAlignment = .center
        contentView.addSubview(badgeLabel)

        for iv in thumbs {
            iv.contentMode = .scaleAspectFill
            iv.clipsToBounds = true
            iv.layer.cornerRadius = 8
            iv.backgroundColor = UIColor(white: 0.94, alpha: 1)
            contentView.addSubview(iv)
        }

        brandLabel.font = .systemFont(ofSize: 12, weight: .semibold)
        brandLabel.textColor = UIColor(white: 0.45, alpha: 1)
        contentView.addSubview(brandLabel)

        titleLabel.font = .systemFont(ofSize: 16, weight: .semibold)
        titleLabel.textColor = .black
        contentView.addSubview(titleLabel)

        priceLabel.font = .monospacedDigitSystemFont(ofSize: 16, weight: .bold)
        priceLabel.textColor = .black
        contentView.addSubview(priceLabel)

        ratingLabel.font = .systemFont(ofSize: 13, weight: .medium)
        ratingLabel.textColor = UIColor(white: 0.4, alpha: 1)
        contentView.addSubview(ratingLabel)

        bagBtn.setTitle("Add to Bag", for: .normal)
        bagBtn.setTitleColor(.white, for: .normal)
        bagBtn.titleLabel?.font = .systemFont(ofSize: 13, weight: .semibold)
        bagBtn.backgroundColor = UIColor(red: 0.07, green: 0.09, blue: 0.15, alpha: 1)
        bagBtn.layer.cornerRadius = 8
        bagBtn.addTarget(self, action: #selector(tapped), for: .touchUpInside)
        contentView.addSubview(bagBtn)

        sep.backgroundColor = UIColor(white: 0.9, alpha: 1)
        contentView.addSubview(sep)
    }

    required init?(coder: NSCoder) { fatalError() }

    @objc private func tapped() { onAdd?() }

    override func prepareForReuse() {
        super.prepareForReuse()
        for t in tasks { t.cancel() }
        tasks.removeAll()
        player?.pause()
        player = nil
        videoLayer.player = nil
        videoLayer.isHidden = true
        heroView.image = nil
        for iv in thumbs { iv.image = nil }
        currentId = ""
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let w = contentView.bounds.width
        let cw = min(w - 32, 600)
        let x0 = (w - cw) * 0.5
        heroView.frame = CGRect(x: x0, y: 14, width: cw, height: 240)
        videoLayer.frame = heroView.bounds
        badgeLabel.frame = CGRect(x: x0 + 10, y: 24, width: 74, height: 22)
        let tw = (cw - 12) / 3.0
        for (i, iv) in thumbs.enumerated() {
            iv.frame = CGRect(x: x0 + CGFloat(i) * (tw + 6), y: 262, width: tw, height: 64)
        }
        brandLabel.frame = CGRect(x: x0, y: 334, width: cw - 110, height: 16)
        titleLabel.frame = CGRect(x: x0, y: 352, width: cw - 110, height: 20)
        priceLabel.frame = CGRect(x: x0, y: 376, width: 140, height: 20)
        ratingLabel.frame = CGRect(x: x0 + 146, y: 376, width: 130, height: 20)
        bagBtn.frame = CGRect(x: x0 + cw - 102, y: 344, width: 102, height: 36)
        sep.frame = CGRect(x: 0, y: contentView.bounds.height - 0.5, width: w, height: 0.5)
    }

    func configure(_ p: ShopProduct, inBag: Bool) {
        currentId = p.id
        accessibilityIdentifier = p.index == 0 ? "product-p0" : nil
        brandLabel.text = "\(p.brand.uppercased()) · \(p.category)"
        titleLabel.text = p.title
        priceLabel.text = p.origPrice > p.price ? "$\(p.price)  (was $\(p.origPrice))" : "$\(p.price)"
        ratingLabel.text = "★ \(p.rating) (\(p.reviews))"
        badgeLabel.isHidden = p.badge.isEmpty && !p.hasVideo
        badgeLabel.text = p.hasVideo ? "▶ VIDEO" : p.badge
        bagBtn.setTitle(inBag ? "In Bag ✓" : "Add to Bag", for: .normal)

        let pid = p.id
        if let t = NetImageCache.shared.fetch(p.heroImage, completion: { [weak self] img in
            if self?.currentId == pid { self?.heroView.image = img }
        }) { tasks.append(t) }

        let tUrls = [p.t1, p.t2, p.t3]
        for i in 0..<3 {
            if let t = NetImageCache.shared.fetch(tUrls[i], completion: { [weak self] img in
                if self?.currentId == pid { self?.thumbs[i].image = img }
            }) { tasks.append(t) }
        }

        if p.hasVideo, let vurl = URL(string: p.videoUrl) {
            let pl = AVPlayer(url: vurl)
            pl.isMuted = true
            pl.actionAtItemEnd = .none
            player = pl
            videoLayer.player = pl
            videoLayer.isHidden = false
            pl.play()
        } else {
            videoLayer.isHidden = true
        }
    }
}

final class ShopViewController: UIViewController, UICollectionViewDataSource, UICollectionViewDelegateFlowLayout {
    private let header = UIView()
    private let titleLabel = UILabel()
    private let bagLabel = UILabel()
    private var collectionView: UICollectionView!
    private var products: [ShopProduct] = []
    private var bag = Set<String>()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white

        header.backgroundColor = .white
        view.addSubview(header)
        titleLabel.text = "Shop Choppy-LTE (UIKit)"
        titleLabel.font = .systemFont(ofSize: 17, weight: .semibold)
        header.addSubview(titleLabel)
        bagLabel.text = "Bag: 0"
        bagLabel.font = .monospacedDigitSystemFont(ofSize: 13, weight: .medium)
        bagLabel.textColor = .secondaryLabel
        bagLabel.textAlignment = .right
        header.addSubview(bagLabel)

        let layout = UICollectionViewFlowLayout()
        layout.minimumLineSpacing = 0
        collectionView = UICollectionView(frame: .zero, collectionViewLayout: layout)
        collectionView.backgroundColor = .white
        collectionView.dataSource = self
        collectionView.delegate = self
        collectionView.accessibilityIdentifier = "shop-feed"
        collectionView.register(ProductCell.self, forCellWithReuseIdentifier: ProductCell.reuseId)
        view.addSubview(collectionView)

        loadCatalog()
    }

    private func loadCatalog() {
        guard let url = URL(string: "\(BASE_URL)/api/shop/catalog") else { return }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let data, let parsed = try? JSONDecoder().decode(CatalogResp.self, from: data) else { return }
            DispatchQueue.main.async {
                self?.products = parsed.rows
                self?.collectionView.reloadData()
            }
        }.resume()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let top = view.safeAreaInsets.top
        let w = view.bounds.width
        let h = view.bounds.height
        header.frame = CGRect(x: 0, y: top, width: w, height: 44)
        titleLabel.frame = CGRect(x: 16, y: 0, width: w - 120, height: 44)
        bagLabel.frame = CGRect(x: w - 100, y: 0, width: 84, height: 44)
        collectionView.frame = CGRect(x: 0, y: top + 44, width: w, height: max(100, h - top - 44))
    }

    func collectionView(_ cv: UICollectionView, numberOfItemsInSection section: Int) -> Int { products.count }

    func collectionView(_ cv: UICollectionView, cellForItemAt indexPath: IndexPath) -> UICollectionViewCell {
        let cell = cv.dequeueReusableCell(withReuseIdentifier: ProductCell.reuseId, for: indexPath) as! ProductCell
        let p = products[indexPath.item]
        cell.configure(p, inBag: bag.contains(p.id))
        cell.onAdd = { [weak self] in
            guard let self else { return }
            if self.bag.contains(p.id) { self.bag.remove(p.id) } else { self.bag.insert(p.id) }
            self.bagLabel.text = "Bag: \(self.bag.count)"
            cv.reloadItems(at: [indexPath])
        }
        return cell
    }

    func collectionView(_ cv: UICollectionView, layout: UICollectionViewLayout, sizeForItemAt indexPath: IndexPath) -> CGSize {
        CGSize(width: cv.bounds.width, height: 412)
    }
}

@objc(SceneDelegate)
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let ws = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: ws)
        w.rootViewController = ShopViewController()
        w.makeKeyAndVisible()
        window = w
    }
}

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ app: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: "Default", sessionRole: s.role)
        c.delegateClass = SceneDelegate.self
        return c
    }
}
