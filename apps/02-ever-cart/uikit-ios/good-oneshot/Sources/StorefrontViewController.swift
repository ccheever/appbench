import UIKit

enum SortMode: String, CaseIterable {
    case featured, priceAsc = "price_asc", priceDesc = "price_desc", rating
    var title: String {
        switch self {
        case .featured: return "Featured"
        case .priceAsc: return "Price: Low→High"
        case .priceDesc: return "Price: High→Low"
        case .rating: return "Rating"
        }
    }
}

final class StorefrontViewController: UIViewController, UICollectionViewDataSource, UICollectionViewDelegate, UISearchBarDelegate {
    private var config: StoreConfig?
    private var items: [Product] = []
    private var seenIds = Set<String>()
    private var nextOffset = 0
    private var hasMore = true
    private var isLoading = false
    private var generation = 0
    private var category = "All"
    private var query = ""
    private var sort = SortMode.featured
    private var searchWork: DispatchWorkItem?

    private let searchBar = UISearchBar()
    private let sortButton = UIButton(type: .system)
    private let cartButton = UIButton(type: .system)
    private let badgeLabel = PillLabel()
    private let themeButton = UIButton(type: .system)
    private let chipScroll = UIScrollView()
    private let chipStack = UIStackView()
    private var chips: [String: UIButton] = [:]
    private let emptyLabel = makeLabel(.preferredFont(forTextStyle: .callout), .secondaryLabel, lines: 0)
    private let spinner = UIActivityIndicatorView(style: .medium)
    private lazy var collectionView = UICollectionView(frame: .zero, collectionViewLayout: Self.makeLayout())

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemGroupedBackground
        view.accessibilityIdentifier = "screen-storefront"

        let header = buildHeader()
        header.translatesAutoresizingMaskIntoConstraints = false
        collectionView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(header)
        view.addSubview(collectionView)
        NSLayoutConstraint.activate([
            header.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            header.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            header.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            collectionView.topAnchor.constraint(equalTo: header.bottomAnchor, constant: 4),
            collectionView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            collectionView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            collectionView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        collectionView.backgroundColor = .clear
        collectionView.accessibilityIdentifier = "product-grid"
        collectionView.keyboardDismissMode = .onDrag
        collectionView.dataSource = self
        collectionView.delegate = self
        collectionView.register(ProductCell.self, forCellWithReuseIdentifier: "product")
        collectionView.register(HeroCell.self, forCellWithReuseIdentifier: "hero")
        emptyLabel.textAlignment = .center

        NotificationCenter.default.addObserver(self, selector: #selector(cartChanged), name: CartStore.didChange, object: nil)
        rebuildChips(["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"])
        updateSortMenu()
        cartChanged()
        loadConfig()
        resetAndLoad()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        updateThemeIcon()
    }

    // MARK: Header

    private func buildHeader() -> UIStackView {
        let titleLabel = makeLabel(.systemFont(ofSize: 30, weight: .heavy))
        titleLabel.text = "EverCart"
        titleLabel.accessibilityTraits = .header

        var tc = UIButton.Configuration.gray()
        tc.cornerStyle = .capsule
        themeButton.configuration = tc
        themeButton.accessibilityIdentifier = "btn-theme-toggle"
        themeButton.accessibilityLabel = "Toggle dark mode"
        themeButton.addTarget(self, action: #selector(toggleTheme), for: .touchUpInside)

        var cc = UIButton.Configuration.filled()
        cc.image = UIImage(systemName: "cart.fill")
        cc.cornerStyle = .capsule
        cartButton.configuration = cc
        cartButton.accessibilityIdentifier = "btn-open-cart"
        cartButton.accessibilityLabel = "Open cart"
        cartButton.addTarget(self, action: #selector(openCart), for: .touchUpInside)

        badgeLabel.font = .monospacedDigitSystemFont(ofSize: 11, weight: .bold)
        badgeLabel.textColor = .white
        badgeLabel.textAlignment = .center
        badgeLabel.insets = UIEdgeInsets(top: 2, left: 5, bottom: 2, right: 5)
        badgeLabel.layer.cornerRadius = 9
        badgeLabel.layer.masksToBounds = true
        badgeLabel.accessibilityIdentifier = "cart-badge"

        let cartWrap = UIView()
        cartButton.translatesAutoresizingMaskIntoConstraints = false
        badgeLabel.translatesAutoresizingMaskIntoConstraints = false
        cartWrap.addSubview(cartButton)
        cartWrap.addSubview(badgeLabel)
        NSLayoutConstraint.activate([
            cartButton.topAnchor.constraint(equalTo: cartWrap.topAnchor, constant: 4),
            cartButton.bottomAnchor.constraint(equalTo: cartWrap.bottomAnchor),
            cartButton.leadingAnchor.constraint(equalTo: cartWrap.leadingAnchor),
            cartButton.trailingAnchor.constraint(equalTo: cartWrap.trailingAnchor, constant: -4),
            cartButton.widthAnchor.constraint(equalToConstant: 52),
            cartButton.heightAnchor.constraint(equalToConstant: 40),
            badgeLabel.centerXAnchor.constraint(equalTo: cartButton.trailingAnchor, constant: -6),
            badgeLabel.centerYAnchor.constraint(equalTo: cartButton.topAnchor, constant: 4),
            badgeLabel.widthAnchor.constraint(greaterThanOrEqualToConstant: 18),
            badgeLabel.heightAnchor.constraint(equalToConstant: 18),
        ])

        let topRow = UIStackView(arrangedSubviews: [titleLabel, UIView(), themeButton, cartWrap])
        topRow.alignment = .center
        topRow.spacing = 10
        topRow.isLayoutMarginsRelativeArrangement = true
        topRow.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 6, leading: 16, bottom: 0, trailing: 16)

        searchBar.searchBarStyle = .minimal
        searchBar.placeholder = "Search products"
        searchBar.delegate = self
        searchBar.autocapitalizationType = .none
        searchBar.searchTextField.accessibilityIdentifier = "input-search"
        sortButton.accessibilityIdentifier = "select-sort"
        sortButton.showsMenuAsPrimaryAction = true
        sortButton.setContentHuggingPriority(.required, for: .horizontal)
        sortButton.setContentCompressionResistancePriority(.required, for: .horizontal)

        let searchRow = UIStackView(arrangedSubviews: [searchBar, sortButton])
        searchRow.alignment = .center
        searchRow.isLayoutMarginsRelativeArrangement = true
        searchRow.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 0, leading: 8, bottom: 0, trailing: 16)

        chipStack.spacing = 8
        chipStack.translatesAutoresizingMaskIntoConstraints = false
        chipScroll.showsHorizontalScrollIndicator = false
        chipScroll.contentInset = UIEdgeInsets(top: 0, left: 16, bottom: 0, right: 16)
        chipScroll.addSubview(chipStack)
        NSLayoutConstraint.activate([
            chipScroll.heightAnchor.constraint(equalToConstant: 40),
            chipStack.topAnchor.constraint(equalTo: chipScroll.contentLayoutGuide.topAnchor),
            chipStack.bottomAnchor.constraint(equalTo: chipScroll.contentLayoutGuide.bottomAnchor),
            chipStack.leadingAnchor.constraint(equalTo: chipScroll.contentLayoutGuide.leadingAnchor),
            chipStack.trailingAnchor.constraint(equalTo: chipScroll.contentLayoutGuide.trailingAnchor),
            chipStack.heightAnchor.constraint(equalTo: chipScroll.frameLayoutGuide.heightAnchor),
        ])

        let header = UIStackView(arrangedSubviews: [topRow, searchRow, chipScroll])
        header.axis = .vertical
        header.spacing = 2
        return header
    }

    @objc private func toggleTheme() {
        Theme.toggle(view.window)
        updateThemeIcon()
    }

    private func updateThemeIcon() {
        let dark = view.traitCollection.userInterfaceStyle == .dark
        themeButton.configuration?.image = UIImage(systemName: dark ? "sun.max.fill" : "moon.fill")
    }

    private func rebuildChips(_ cats: [String]) {
        chipStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        chips = [:]
        for c in cats {
            let b = UIButton(type: .system)
            b.accessibilityIdentifier = "cat-chip-\(c.lowercased())"
            b.addAction(UIAction { [weak self] _ in self?.selectCategory(c) }, for: .touchUpInside)
            chips[c] = b
            chipStack.addArrangedSubview(b)
        }
        styleChips()
    }

    private func styleChips() {
        for (c, b) in chips {
            let on = c == category
            var cfg: UIButton.Configuration = on ? .filled() : .gray()
            cfg.title = c
            cfg.cornerStyle = .capsule
            let font = UIFont.systemFont(ofSize: 14, weight: on ? .bold : .medium)
            cfg.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
                var out = incoming
                out.font = font
                return out
            }
            b.configuration = cfg
            b.accessibilityTraits = on ? [.button, .selected] : .button
        }
    }

    private func updateSortMenu() {
        var cfg = UIButton.Configuration.gray()
        cfg.image = UIImage(systemName: "arrow.up.arrow.down",
                            withConfiguration: UIImage.SymbolConfiguration(pointSize: 11, weight: .bold))
        cfg.imagePadding = 5
        cfg.title = sort.title
        cfg.cornerStyle = .capsule
        let font = UIFont.systemFont(ofSize: 13, weight: .semibold)
        cfg.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
            var out = incoming
            out.font = font
            return out
        }
        sortButton.configuration = cfg
        let actions: [UIMenuElement] = SortMode.allCases.map { m in
            UIAction(title: m.title, state: m == sort ? .on : .off) { [weak self] _ in self?.setSort(m) }
        }
        sortButton.menu = UIMenu(title: "Sort by", children: actions)
    }

    // MARK: Actions

    @objc private func cartChanged() {
        let n = CartStore.shared.count
        badgeLabel.text = "\(n)"
        badgeLabel.backgroundColor = n > 0 ? .systemRed : .systemGray
        cartButton.accessibilityValue = "\(n) items"
    }

    private func selectCategory(_ c: String) {
        guard c != category else { return }
        category = c
        styleChips()
        resetAndLoad()
    }

    private func setSort(_ m: SortMode) {
        guard m != sort else { return }
        sort = m
        updateSortMenu()
        resetAndLoad()
    }

    @objc private func openCart() {
        let vc = CartViewController()
        vc.sheetPresentationController?.detents = [.large()]
        vc.sheetPresentationController?.prefersGrabberVisible = true
        present(vc, animated: true)
    }

    func searchBar(_ searchBar: UISearchBar, textDidChange searchText: String) {
        searchWork?.cancel()
        let q = searchText.trimmingCharacters(in: .whitespaces)
        let work = DispatchWorkItem { [weak self] in
            guard let self, q != self.query else { return }
            self.query = q
            self.resetAndLoad()
        }
        searchWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3, execute: work)
    }

    func searchBarSearchButtonClicked(_ searchBar: UISearchBar) { searchBar.resignFirstResponder() }

    // MARK: Data

    private func loadConfig() {
        Task { @MainActor [weak self] in
            let cfg: StoreConfig? = try? await API.get("/api/v1/evercart/config")
            guard let self, let cfg else { return }
            self.config = cfg
            CartStore.shared.config = cfg
            if !cfg.categories.isEmpty { self.rebuildChips(cfg.categories) }
            self.collectionView.reloadSections(IndexSet(integer: 0))
        }
    }

    private func resetAndLoad() {
        generation += 1
        isLoading = false
        hasMore = true
        nextOffset = 0
        items = []
        seenIds = []
        collectionView.reloadData()
        collectionView.setContentOffset(CGPoint(x: 0, y: -collectionView.adjustedContentInset.top), animated: false)
        loadMore()
    }

    private func loadMore() {
        guard !isLoading, hasMore else { return }
        isLoading = true
        updateBackground(failed: false)
        let gen = generation
        var q = [URLQueryItem(name: "offset", value: "\(nextOffset)"), URLQueryItem(name: "limit", value: "40")]
        if category != "All" { q.append(URLQueryItem(name: "category", value: category)) }
        if !query.isEmpty { q.append(URLQueryItem(name: "q", value: query)) }
        q.append(URLQueryItem(name: "sort", value: sort.rawValue))
        let queryItems = q
        Task { @MainActor [weak self] in
            let page: ProductPage? = try? await API.get("/api/v1/evercart/products", query: queryItems)
            self?.applyPage(page, gen: gen)
        }
    }

    private func applyPage(_ page: ProductPage?, gen: Int) {
        guard gen == generation else { return }
        isLoading = false
        guard let page else { updateBackground(failed: true); return }
        nextOffset = page.offset + page.items.count
        hasMore = page.hasMore && !page.items.isEmpty
        let fresh = page.items.filter { seenIds.insert($0.id).inserted }
        if !fresh.isEmpty {
            let start = items.count
            items += fresh
            if start == 0 {
                collectionView.reloadData()
            } else {
                collectionView.insertItems(at: (start..<items.count).map { IndexPath(item: $0, section: 1) })
            }
        }
        updateBackground(failed: false)
    }

    private func updateBackground(failed: Bool) {
        guard items.isEmpty else { collectionView.backgroundView = nil; return }
        if isLoading {
            spinner.startAnimating()
            collectionView.backgroundView = spinner
        } else {
            emptyLabel.text = failed ? "Couldn't load products." : "No products match your filters."
            collectionView.backgroundView = emptyLabel
        }
    }

    // MARK: Layout

    private static func makeLayout() -> UICollectionViewCompositionalLayout {
        UICollectionViewCompositionalLayout { (section: Int, env: NSCollectionLayoutEnvironment) -> NSCollectionLayoutSection? in
            let width = env.container.effectiveContentSize.width
            let inset: CGFloat = width >= 900 ? 24 : 16
            if section == 0 {
                let item = NSCollectionLayoutItem(layoutSize: NSCollectionLayoutSize(
                    widthDimension: .fractionalWidth(1), heightDimension: .fractionalHeight(1)))
                let group = NSCollectionLayoutGroup.horizontal(
                    layoutSize: NSCollectionLayoutSize(widthDimension: .fractionalWidth(1),
                                                       heightDimension: .absolute(width >= 900 ? 280 : 196)),
                    subitems: [item])
                let s = NSCollectionLayoutSection(group: group)
                s.contentInsets = NSDirectionalEdgeInsets(top: 4, leading: inset, bottom: 14, trailing: inset)
                return s
            }
            let cols = width >= 1200 ? 4 : (width >= 900 ? 3 : 2)
            let spacing: CGFloat = 12
            let cellW = floor((width - inset * 2 - spacing * CGFloat(cols - 1)) / CGFloat(cols))
            let h = cellW + 128
            let item = NSCollectionLayoutItem(layoutSize: NSCollectionLayoutSize(
                widthDimension: .absolute(cellW), heightDimension: .absolute(h)))
            let group = NSCollectionLayoutGroup.horizontal(
                layoutSize: NSCollectionLayoutSize(widthDimension: .fractionalWidth(1), heightDimension: .absolute(h)),
                repeatingSubitem: item, count: cols)
            group.interItemSpacing = .fixed(spacing)
            let s = NSCollectionLayoutSection(group: group)
            s.interGroupSpacing = spacing
            s.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: inset, bottom: 28, trailing: inset)
            return s
        }
    }

    // MARK: Collection

    func numberOfSections(in collectionView: UICollectionView) -> Int { 2 }

    func collectionView(_ collectionView: UICollectionView, numberOfItemsInSection section: Int) -> Int {
        section == 0 ? (config == nil ? 0 : 1) : items.count
    }

    func collectionView(_ collectionView: UICollectionView, cellForItemAt indexPath: IndexPath) -> UICollectionViewCell {
        if indexPath.section == 0 {
            let cell = collectionView.dequeueReusableCell(withReuseIdentifier: "hero", for: indexPath) as! HeroCell
            if let config { cell.configure(config) }
            return cell
        }
        let cell = collectionView.dequeueReusableCell(withReuseIdentifier: "product", for: indexPath) as! ProductCell
        let p = items[indexPath.item]
        cell.configure(p)
        cell.onAdd = { CartStore.shared.add(p) }
        return cell
    }

    func collectionView(_ collectionView: UICollectionView, willDisplay cell: UICollectionViewCell, forItemAt indexPath: IndexPath) {
        (cell as? ProductCell)?.imageView.resume()
        if indexPath.section == 1, indexPath.item >= items.count - 12 { loadMore() }
    }

    func collectionView(_ collectionView: UICollectionView, didEndDisplaying cell: UICollectionViewCell, forItemAt indexPath: IndexPath) {
        (cell as? ProductCell)?.imageView.cancel() // cancel scrolled-past requests
    }

    func collectionView(_ collectionView: UICollectionView, didSelectItemAt indexPath: IndexPath) {
        guard indexPath.section == 1 else { return }
        searchBar.resignFirstResponder()
        navigationController?.pushViewController(ProductDetailViewController(product: items[indexPath.item]), animated: true)
    }
}

// MARK: - Cells

final class HeroCell: UICollectionViewCell {
    private let imageView = RemoteImageView()
    private let gradient = CAGradientLayer()
    private let pill = PillLabel()
    private let titleLabel = makeLabel(.systemFont(ofSize: 24, weight: .heavy), .white, lines: 2)
    private let subtitleLabel = makeLabel(.systemFont(ofSize: 14, weight: .medium), UIColor.white.withAlphaComponent(0.9), lines: 2)

    override init(frame: CGRect) {
        super.init(frame: frame)
        accessibilityIdentifier = "hero-banner"
        contentView.layer.cornerRadius = 22
        contentView.layer.cornerCurve = .continuous
        contentView.clipsToBounds = true
        gradient.colors = [UIColor.black.withAlphaComponent(0.05).cgColor, UIColor.black.withAlphaComponent(0.72).cgColor]
        pill.font = .systemFont(ofSize: 11, weight: .bold)
        pill.textColor = .white
        pill.backgroundColor = UIColor.white.withAlphaComponent(0.22)
        pill.layer.cornerRadius = 9
        pill.layer.masksToBounds = true

        let text = UIStackView(arrangedSubviews: [pill, titleLabel, subtitleLabel])
        text.axis = .vertical
        text.alignment = .leading
        text.spacing = 4
        text.translatesAutoresizingMaskIntoConstraints = false
        contentView.addSubview(imageView)
        contentView.layer.addSublayer(gradient)
        contentView.addSubview(text)
        NSLayoutConstraint.activate([
            imageView.topAnchor.constraint(equalTo: contentView.topAnchor),
            imageView.bottomAnchor.constraint(equalTo: contentView.bottomAnchor),
            imageView.leadingAnchor.constraint(equalTo: contentView.leadingAnchor),
            imageView.trailingAnchor.constraint(equalTo: contentView.trailingAnchor),
            text.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 18),
            text.trailingAnchor.constraint(lessThanOrEqualTo: contentView.trailingAnchor, constant: -18),
            text.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -16),
        ])
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func layoutSubviews() {
        super.layoutSubviews()
        gradient.frame = contentView.bounds
    }

    func configure(_ c: StoreConfig) {
        pill.text = "\(c.seasonId) · CODE \(c.discountCode) −\(Int(c.discountPct))%"
        titleLabel.text = c.heroBanner.title
        subtitleLabel.text = c.heroBanner.subtitle
        imageView.load(ImageLoader.url(c.heroBanner.imageUrl, size: 512))
    }
}

final class ProductCell: UICollectionViewCell {
    let imageView = RemoteImageView()
    var onAdd: (() -> Void)?
    private let badge = PillLabel()
    private let brand = makeLabel(.systemFont(ofSize: 11, weight: .semibold), .secondaryLabel)
    private let titleLabel = makeLabel(.systemFont(ofSize: 14, weight: .semibold), lines: 2)
    private let ratingLabel = UILabel()
    private let price = makeLabel(.monospacedDigitSystemFont(ofSize: 16, weight: .bold))
    private let addButton = UIButton(type: .system)

    override init(frame: CGRect) {
        super.init(frame: frame)
        contentView.backgroundColor = .secondarySystemGroupedBackground
        contentView.layer.cornerRadius = 16
        contentView.layer.cornerCurve = .continuous
        contentView.clipsToBounds = true
        layer.shadowColor = UIColor.black.cgColor
        layer.shadowOpacity = 0.08
        layer.shadowRadius = 8
        layer.shadowOffset = CGSize(width: 0, height: 3)

        badge.font = .systemFont(ofSize: 10, weight: .heavy)
        badge.textColor = .white
        badge.layer.cornerRadius = 8
        badge.layer.masksToBounds = true
        badge.translatesAutoresizingMaskIntoConstraints = false

        var cfg = UIButton.Configuration.filled()
        cfg.title = "Add"
        cfg.image = UIImage(systemName: "plus", withConfiguration: UIImage.SymbolConfiguration(pointSize: 10, weight: .bold))
        cfg.imagePadding = 3
        cfg.cornerStyle = .capsule
        cfg.buttonSize = .small
        addButton.configuration = cfg
        addButton.setContentHuggingPriority(.required, for: .horizontal)
        addButton.addTarget(self, action: #selector(tapAdd), for: .touchUpInside)
        price.adjustsFontSizeToFitWidth = true
        price.minimumScaleFactor = 0.75

        let bottom = UIStackView(arrangedSubviews: [price, addButton])
        bottom.alignment = .center
        bottom.spacing = 6
        let info = UIStackView(arrangedSubviews: [brand, titleLabel, ratingLabel, UIView(), bottom])
        info.axis = .vertical
        info.spacing = 3
        info.translatesAutoresizingMaskIntoConstraints = false
        titleLabel.setContentCompressionResistancePriority(.required, for: .vertical)

        contentView.addSubview(imageView)
        contentView.addSubview(badge)
        contentView.addSubview(info)
        NSLayoutConstraint.activate([
            imageView.topAnchor.constraint(equalTo: contentView.topAnchor),
            imageView.leadingAnchor.constraint(equalTo: contentView.leadingAnchor),
            imageView.trailingAnchor.constraint(equalTo: contentView.trailingAnchor),
            imageView.heightAnchor.constraint(equalTo: imageView.widthAnchor),
            badge.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 8),
            badge.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 8),
            info.topAnchor.constraint(equalTo: imageView.bottomAnchor, constant: 8),
            info.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 10),
            info.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -10),
            info.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -10),
        ])
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    @objc private func tapAdd() { onAdd?() }

    override func layoutSubviews() {
        super.layoutSubviews()
        layer.shadowPath = UIBezierPath(roundedRect: bounds, cornerRadius: 16).cgPath
    }

    func configure(_ p: Product) {
        accessibilityIdentifier = "product-card-\(p.id)"
        addButton.accessibilityIdentifier = "btn-quick-add-\(p.id)"
        addButton.accessibilityLabel = "Add \(p.title) to cart"
        imageView.load(p.imageURL("main", size: 256))
        let badgeText = p.badge ?? ""
        badge.isHidden = badgeText.isEmpty
        badge.text = badgeText.uppercased()
        badge.backgroundColor = Palette.badge(badgeText)
        brand.text = p.brand.uppercased()
        titleLabel.text = p.title
        ratingLabel.attributedText = Money.rating(p, size: 12)
        price.text = Money.format(p.priceCents)
        addButton.isEnabled = p.inStock
    }
}
