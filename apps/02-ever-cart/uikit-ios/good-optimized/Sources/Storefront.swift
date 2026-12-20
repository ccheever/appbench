import UIKit

final class StorefrontViewController: UIViewController, UICollectionViewDataSource,
    UICollectionViewDelegateFlowLayout, UICollectionViewDataSourcePrefetching, UITextFieldDelegate {
    private static let sorts: [(String, String)] = [
        ("Featured", "featured"), ("Price: Low→High", "price-asc"),
        ("Price: High→Low", "price-desc"), ("Rating", "rating"),
    ]
    private var categories = ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"]
    private var items: [Product] = []
    private var ids = Set<String>()
    private var category = "All", query = "", sort = "featured"
    private var nextOffset = 0, hasMore = true, loading = false, generation = 0
    private var pageTask: URLSessionDataTask?
    private var searchWork: DispatchWorkItem?
    private var prefetch: [IndexPath: ImageLoader.Token] = [:]
    private let layout = UICollectionViewFlowLayout()
    private lazy var grid = UICollectionView(frame: .zero, collectionViewLayout: layout)
    private let search = UITextField()
    private let sortButton = UIButton(type: .system)
    private let badge = UILabel()
    private let empty = label(.systemFont(ofSize: 15), .secondaryLabel)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.accessibilityIdentifier = "screen-storefront"
        buildUI()
        API.get("/api/v1/evercart/config", [], StoreConfig.self) { [weak self] c in
            guard let self, let c else { return }
            Store.config = c
            if !c.categories.isEmpty { self.categories = c.categories }
            self.refreshHeaders()
        }
        loadPage(reset: true)
        NotificationCenter.default.addObserver(self, selector: #selector(cartChanged), name: Cart.changed, object: nil)
    }

    private func buildUI() {
        let title = label(.systemFont(ofSize: 28, weight: .heavy))
        title.text = "EverCart"
        let themeBtn = UIButton(type: .system, primaryAction: UIAction { [weak self] _ in Theme.toggle(self?.view.window) })
        themeBtn.setImage(UIImage(systemName: "circle.lefthalf.filled"), for: .normal)
        themeBtn.accessibilityLabel = "Toggle theme"

        let cartBtn = UIButton(type: .system, primaryAction: UIAction { [weak self] _ in self?.openCart() })
        cartBtn.setImage(UIImage(systemName: "cart", withConfiguration: UIImage.SymbolConfiguration(pointSize: 22)), for: .normal)
        cartBtn.accessibilityIdentifier = "btn-open-cart"
        cartBtn.accessibilityLabel = "Cart"
        badge.font = .systemFont(ofSize: 11, weight: .bold)
        badge.textColor = .white; badge.backgroundColor = .systemRed; badge.textAlignment = .center
        badge.layer.cornerRadius = 9; badge.clipsToBounds = true
        badge.text = "0"
        badge.accessibilityIdentifier = "cart-badge"
        let cartWrap = UIView()
        cartWrap.addAll(cartBtn, badge)
        cartBtn.pin(cartWrap)
        NSLayoutConstraint.activate([
            cartWrap.widthAnchor.constraint(equalToConstant: 44), cartWrap.heightAnchor.constraint(equalToConstant: 44),
            badge.topAnchor.constraint(equalTo: cartWrap.topAnchor, constant: -2),
            badge.trailingAnchor.constraint(equalTo: cartWrap.trailingAnchor, constant: 4),
            badge.heightAnchor.constraint(equalToConstant: 18),
            badge.widthAnchor.constraint(greaterThanOrEqualToConstant: 18),
        ])
        let row1 = UIStackView(arrangedSubviews: [title, UIView(), themeBtn, cartWrap])
        row1.spacing = 8; row1.alignment = .center

        search.placeholder = "Search products"
        search.backgroundColor = .tertiarySystemFill
        search.layer.cornerRadius = 10
        search.clearButtonMode = .whileEditing
        search.returnKeyType = .search
        search.autocorrectionType = .no
        let icon = UIImageView(image: UIImage(systemName: "magnifyingglass"))
        icon.tintColor = .secondaryLabel; icon.contentMode = .center
        icon.frame = CGRect(x: 0, y: 0, width: 34, height: 20)
        search.leftView = icon; search.leftViewMode = .always
        search.accessibilityIdentifier = "input-search"
        search.delegate = self
        search.addTarget(self, action: #selector(searchChanged), for: .editingChanged)
        search.heightAnchor.constraint(equalToConstant: 40).isActive = true

        var sc = UIButton.Configuration.gray()
        sc.image = UIImage(systemName: "arrow.up.arrow.down")
        sc.imagePadding = 4; sc.cornerStyle = .medium; sc.title = "Featured"
        sortButton.configuration = sc
        sortButton.showsMenuAsPrimaryAction = true
        sortButton.menu = makeSortMenu()
        sortButton.accessibilityIdentifier = "select-sort"
        sortButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        let row2 = UIStackView(arrangedSubviews: [search, sortButton])
        row2.spacing = 8

        let top = UIStackView(arrangedSubviews: [row1, row2])
        top.axis = .vertical; top.spacing = 8

        layout.sectionInset = UIEdgeInsets(top: 0, left: 12, bottom: 20, right: 12)
        layout.minimumInteritemSpacing = 12
        layout.minimumLineSpacing = 14
        grid.backgroundColor = .systemBackground
        grid.dataSource = self; grid.delegate = self; grid.prefetchDataSource = self
        grid.keyboardDismissMode = .onDrag
        grid.register(ProductCell.self, forCellWithReuseIdentifier: ProductCell.id)
        grid.register(HeaderView.self, forSupplementaryViewOfKind: UICollectionView.elementKindSectionHeader,
                      withReuseIdentifier: HeaderView.id)
        grid.accessibilityIdentifier = "product-grid"
        empty.text = "No products found"; empty.textAlignment = .center; empty.isHidden = true
        grid.backgroundView = empty

        view.addAll(top, grid)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            top.topAnchor.constraint(equalTo: g.topAnchor, constant: 6),
            top.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16),
            top.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
            grid.topAnchor.constraint(equalTo: top.bottomAnchor, constant: 8),
            grid.leadingAnchor.constraint(equalTo: g.leadingAnchor),
            grid.trailingAnchor.constraint(equalTo: g.trailingAnchor),
            grid.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
    }

    private func makeSortMenu() -> UIMenu {
        UIMenu(children: Self.sorts.map { name, value in
            UIAction(title: name, state: value == sort ? .on : .off) { [weak self] _ in
                guard let self, self.sort != value else { return }
                self.sort = value
                self.sortButton.configuration?.title = name
                self.sortButton.menu = self.makeSortMenu()
                self.loadPage(reset: true)
            }
        })
    }

    // MARK: Data

    private func loadPage(reset: Bool = false) {
        if reset {
            generation += 1
            pageTask?.cancel()
            prefetch.values.forEach { ImageLoader.shared.cancel($0) }
            prefetch.removeAll()
            items = []; ids = []; nextOffset = 0; hasMore = true; loading = false
            grid.reloadData()
            grid.setContentOffset(CGPoint(x: 0, y: -grid.adjustedContentInset.top), animated: false)
        }
        guard hasMore, !loading else { return }
        loading = true
        empty.isHidden = true
        let gen = generation
        let q = [
            URLQueryItem(name: "offset", value: "\(nextOffset)"), URLQueryItem(name: "limit", value: "40"),
            URLQueryItem(name: "category", value: category), URLQueryItem(name: "q", value: query),
            URLQueryItem(name: "sort", value: sort),
        ]
        pageTask = API.get("/api/v1/evercart/products", q, ProductPage.self) { [weak self] page in
            guard let self, gen == self.generation else { return }
            self.loading = false
            guard let page else { return }
            self.nextOffset = page.offset + page.items.count
            self.hasMore = page.hasMore && !page.items.isEmpty
            let fresh = page.items.filter { self.ids.insert($0.id).inserted }
            let start = self.items.count
            self.items.append(contentsOf: fresh)
            if start == 0 { self.grid.reloadData() }
            else if !fresh.isEmpty {
                UIView.performWithoutAnimation {
                    self.grid.insertItems(at: (start..<self.items.count).map { IndexPath(item: $0, section: 0) })
                }
            }
            self.empty.isHidden = !self.items.isEmpty || self.hasMore
            if fresh.isEmpty && self.hasMore { self.loadPage() }
        }
    }

    private func refreshHeaders() {
        for v in grid.visibleSupplementaryViews(ofKind: UICollectionView.elementKindSectionHeader) {
            (v as? HeaderView)?.configure(categories: categories, selected: category)
        }
    }

    private func selectCategory(_ c: String) {
        guard c != category else { return }
        category = c
        refreshHeaders()
        loadPage(reset: true)
    }

    @objc private func searchChanged() {
        searchWork?.cancel()
        let w = DispatchWorkItem { [weak self] in
            guard let self else { return }
            let t = (self.search.text ?? "").trimmingCharacters(in: .whitespaces)
            guard t != self.query else { return }
            self.query = t
            self.loadPage(reset: true)
        }
        searchWork = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3, execute: w)
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool { textField.resignFirstResponder(); return true }

    @objc private func cartChanged() {
        badge.text = "\(Cart.shared.count)"
    }

    private func openCart() {
        let vc = CartViewController()
        if let s = vc.sheetPresentationController {
            s.detents = [.medium(), .large()]
            s.selectedDetentIdentifier = .large
            s.prefersGrabberVisible = true
        }
        present(vc, animated: true)
    }

    // MARK: Collection

    func collectionView(_ cv: UICollectionView, numberOfItemsInSection section: Int) -> Int { items.count }

    func collectionView(_ cv: UICollectionView, cellForItemAt ip: IndexPath) -> UICollectionViewCell {
        let cell = cv.dequeueReusableCell(withReuseIdentifier: ProductCell.id, for: ip) as! ProductCell
        cell.configure(items[ip.item])
        return cell
    }

    func collectionView(_ cv: UICollectionView, viewForSupplementaryElementOfKind kind: String,
                        at ip: IndexPath) -> UICollectionReusableView {
        let h = cv.dequeueReusableSupplementaryView(ofKind: kind, withReuseIdentifier: HeaderView.id, for: ip) as! HeaderView
        h.onSelect = { [weak self] in self?.selectCategory($0) }
        h.configure(categories: categories, selected: category)
        return h
    }

    func collectionView(_ cv: UICollectionView, willDisplay cell: UICollectionViewCell, forItemAt ip: IndexPath) {
        if ip.item >= items.count - 12 { loadPage() }
    }

    func collectionView(_ cv: UICollectionView, didSelectItemAt ip: IndexPath) {
        navigationController?.pushViewController(ProductDetailViewController(product: items[ip.item]), animated: true)
    }

    func collectionView(_ cv: UICollectionView, prefetchItemsAt ips: [IndexPath]) {
        for ip in ips where ip.item < items.count && prefetch[ip] == nil {
            let url = ProductCell.imageURL(items[ip.item].id)
            if let t = ImageLoader.shared.load(url, priority: URLSessionTask.lowPriority, { _ in }) { prefetch[ip] = t }
        }
    }

    func collectionView(_ cv: UICollectionView, cancelPrefetchingForItemsAt ips: [IndexPath]) {
        for ip in ips { ImageLoader.shared.cancel(prefetch.removeValue(forKey: ip)) }
    }

    func collectionView(_ cv: UICollectionView, layout l: UICollectionViewLayout, sizeForItemAt ip: IndexPath) -> CGSize {
        let w = cv.bounds.width
        let n: CGFloat = w >= 900 ? 4 : (w >= 600 ? 3 : 2)
        let iw = floor((w - 24 - (n - 1) * 12) / n)
        return CGSize(width: iw, height: iw + 122)
    }

    func collectionView(_ cv: UICollectionView, layout l: UICollectionViewLayout,
                        referenceSizeForHeaderInSection section: Int) -> CGSize {
        CGSize(width: cv.bounds.width, height: 236)
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: { _ in self.layout.invalidateLayout() })
    }
}

final class ProductCell: UICollectionViewCell {
    static let id = "card"
    static func imageURL(_ id: String) -> URL { API.asset("/assets/product/\(id)/main.bmp", size: 256) }
    private let imageView = UIImageView()
    private let badge = label(.systemFont(ofSize: 11, weight: .bold), .white)
    private let brand = label(.systemFont(ofSize: 11, weight: .semibold), .secondaryLabel)
    private let title = label(.systemFont(ofSize: 14, weight: .semibold), lines: 2)
    private let rating = label(.systemFont(ofSize: 12), .secondaryLabel)
    private let price = label(.monospacedDigitSystemFont(ofSize: 17, weight: .bold))
    private let add = UIButton(type: .system)
    private var token: ImageLoader.Token?
    private var product: Product?

    override init(frame: CGRect) {
        super.init(frame: frame)
        contentView.backgroundColor = .secondarySystemBackground
        contentView.layer.cornerRadius = 14
        contentView.clipsToBounds = true
        imageView.contentMode = .scaleAspectFill
        imageView.clipsToBounds = true
        imageView.backgroundColor = .tertiarySystemFill
        badge.textAlignment = .center
        badge.layer.cornerRadius = 10; badge.clipsToBounds = true
        var c = UIButton.Configuration.filled()
        c.title = "Add"; c.cornerStyle = .capsule; c.buttonSize = .small
        add.configuration = c
        add.addTarget(self, action: #selector(quickAdd), for: .touchUpInside)
        [imageView, badge, brand, title, rating, price, add].forEach(contentView.addSubview)
    }
    required init?(coder: NSCoder) { fatalError() }

    func configure(_ p: Product) {
        product = p
        accessibilityIdentifier = "product-card-\(p.id)"
        add.accessibilityIdentifier = "btn-quick-add-\(p.id)"
        brand.text = p.brand.uppercased()
        title.text = p.title
        price.text = money(p.priceCents)
        rating.text = "★ " + String(format: "%.1f", p.rating) + " (\(p.reviewCount))"
        let b = p.badge ?? ""
        badge.isHidden = b.isEmpty
        badge.text = b
        badge.backgroundColor = b == "New" ? .systemGreen : (b == "Best Seller" ? .systemOrange : .systemBlue)
        ImageLoader.shared.cancel(token); token = nil
        let url = Self.imageURL(p.id)
        if let img = ImageLoader.shared.cached(url) {
            imageView.image = img
        } else {
            imageView.image = nil
            token = ImageLoader.shared.load(url, priority: URLSessionTask.highPriority) { [weak self] img in
                guard let self, self.product?.id == p.id else { return }
                self.imageView.image = img
                self.token = nil
            }
        }
        setNeedsLayout()
    }

    override func prepareForReuse() {
        super.prepareForReuse()
        ImageLoader.shared.cancel(token); token = nil
        imageView.image = nil
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let w = contentView.bounds.width, p: CGFloat = 10, tw = w - 2 * p
        imageView.frame = CGRect(x: 0, y: 0, width: w, height: w)
        if !badge.isHidden {
            let s = badge.sizeThatFits(CGSize(width: w, height: 20))
            badge.frame = CGRect(x: 8, y: 8, width: s.width + 16, height: 20)
        }
        brand.frame = CGRect(x: p, y: w + 8, width: tw, height: 14)
        let th = min(title.sizeThatFits(CGSize(width: tw, height: 100)).height, 38)
        title.frame = CGRect(x: p, y: w + 24, width: tw, height: th)
        rating.frame = CGRect(x: p, y: w + 64, width: tw, height: 16)
        add.frame = CGRect(x: w - p - 60, y: w + 84, width: 60, height: 28)
        price.frame = CGRect(x: p, y: w + 84, width: tw - 66, height: 28)
    }

    @objc private func quickAdd() {
        guard let product else { return }
        Cart.shared.add(product)
    }
}

final class HeaderView: UICollectionReusableView {
    static let id = "header"
    var onSelect: ((String) -> Void)?
    private let hero = UIView(), heroImage = UIImageView(), shade = UIView()
    private let heroTitle = label(.systemFont(ofSize: 24, weight: .heavy), .white, lines: 2)
    private let heroSub = label(.systemFont(ofSize: 14, weight: .medium), UIColor.white.withAlphaComponent(0.9), lines: 2)
    private let chipScroll = UIScrollView(), chipStack = UIStackView()
    private var chipNames: [String] = []
    private var heroURL: URL?

    override init(frame: CGRect) {
        super.init(frame: frame)
        hero.accessibilityIdentifier = "hero-banner"
        hero.backgroundColor = .systemIndigo
        hero.layer.cornerRadius = 16; hero.clipsToBounds = true
        heroImage.contentMode = .scaleAspectFill; heroImage.clipsToBounds = true
        shade.backgroundColor = UIColor.black.withAlphaComponent(0.38)
        let text = UIStackView(arrangedSubviews: [heroTitle, heroSub])
        text.axis = .vertical; text.spacing = 4
        hero.addAll(heroImage, shade, text)
        heroImage.pin(hero); shade.pin(hero)
        chipStack.spacing = 8
        chipStack.isLayoutMarginsRelativeArrangement = true
        chipStack.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 0, leading: 12, bottom: 0, trailing: 12)
        chipScroll.showsHorizontalScrollIndicator = false
        chipScroll.addAll(chipStack)
        addAll(hero, chipScroll)
        let cg = chipScroll.contentLayoutGuide
        NSLayoutConstraint.activate([
            text.leadingAnchor.constraint(equalTo: hero.leadingAnchor, constant: 16),
            text.trailingAnchor.constraint(equalTo: hero.trailingAnchor, constant: -16),
            text.bottomAnchor.constraint(equalTo: hero.bottomAnchor, constant: -14),
            hero.topAnchor.constraint(equalTo: topAnchor, constant: 4),
            hero.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            hero.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            hero.heightAnchor.constraint(equalToConstant: 172),
            chipScroll.topAnchor.constraint(equalTo: hero.bottomAnchor, constant: 12),
            chipScroll.leadingAnchor.constraint(equalTo: leadingAnchor),
            chipScroll.trailingAnchor.constraint(equalTo: trailingAnchor),
            chipScroll.heightAnchor.constraint(equalToConstant: 36),
            chipStack.leadingAnchor.constraint(equalTo: cg.leadingAnchor),
            chipStack.trailingAnchor.constraint(equalTo: cg.trailingAnchor),
            chipStack.topAnchor.constraint(equalTo: cg.topAnchor),
            chipStack.bottomAnchor.constraint(equalTo: cg.bottomAnchor),
            chipStack.heightAnchor.constraint(equalTo: chipScroll.frameLayoutGuide.heightAnchor),
        ])
    }
    required init?(coder: NSCoder) { fatalError() }

    func configure(categories: [String], selected: String) {
        if categories != chipNames {
            chipNames = categories
            chipStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
            for c in categories {
                let b = UIButton(type: .system)
                b.accessibilityIdentifier = "cat-chip-\(c.lowercased())"
                b.addAction(UIAction { [weak self] _ in self?.onSelect?(c) }, for: .touchUpInside)
                chipStack.addArrangedSubview(b)
            }
        }
        for (i, v) in chipStack.arrangedSubviews.enumerated() {
            guard let b = v as? UIButton, i < chipNames.count else { continue }
            let on = chipNames[i] == selected
            var c = on ? UIButton.Configuration.filled() : UIButton.Configuration.gray()
            c.title = chipNames[i]; c.cornerStyle = .capsule; c.buttonSize = .small
            b.configuration = c
            b.accessibilityTraits = on ? [.button, .selected] : .button
        }
        guard let h = Store.config?.heroBanner else { return }
        heroTitle.text = h.title
        heroSub.text = h.subtitle
        let url = API.asset(h.imageUrl, size: nil)
        guard url != heroURL else { return }
        heroURL = url
        ImageLoader.shared.load(url, maxPixel: 1400, priority: URLSessionTask.highPriority) { [weak self] img in
            guard let self, self.heroURL == url else { return }
            self.heroImage.image = img
        }
    }
}
