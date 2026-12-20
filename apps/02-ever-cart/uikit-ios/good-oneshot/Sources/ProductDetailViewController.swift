import UIKit

final class ProductDetailViewController: UIViewController {
    private var product: Product
    private var qty = 1
    private var selected = 0
    private let angles = ["main", "angle-2", "angle-3"]

    private let mainImage = RemoteImageView()
    private var thumbs: [UIButton] = []
    private let titleLabel = makeLabel(.systemFont(ofSize: 24, weight: .bold), lines: 0)
    private let brandLabel = makeLabel(.systemFont(ofSize: 13, weight: .semibold), .secondaryLabel)
    private let skuLabel = makeLabel(.monospacedSystemFont(ofSize: 12, weight: .regular), .secondaryLabel)
    private let priceLabel = makeLabel(.monospacedDigitSystemFont(ofSize: 26, weight: .heavy))
    private let ratingLabel = UILabel()
    private let stockLabel = PillLabel()
    private let descLabel = makeLabel(.preferredFont(forTextStyle: .body), .secondaryLabel, lines: 0)
    private let specsStack = UIStackView()
    private let qtyLabel = makeLabel(.monospacedDigitSystemFont(ofSize: 18, weight: .bold))
    private let addButton = UIButton(type: .system)

    init(product: Product) {
        self.product = product
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.accessibilityIdentifier = "screen-pdp"
        buildUI()
        render()
        selectImage(0)
        let id = product.id
        Task { @MainActor [weak self] in
            let full: Product? = try? await API.get("/api/v1/evercart/products/\(id)")
            guard let self, let full else { return }
            self.product = full
            self.render()
        }
    }

    private func buildUI() {
        let back = UIButton(type: .system)
        var bc = UIButton.Configuration.gray()
        bc.image = UIImage(systemName: "chevron.left")
        bc.title = "Back"
        bc.imagePadding = 4
        bc.cornerStyle = .capsule
        back.configuration = bc
        back.accessibilityIdentifier = "btn-pdp-back"
        back.addTarget(self, action: #selector(goBack), for: .touchUpInside)
        let topBar = UIStackView(arrangedSubviews: [back, UIView()])
        topBar.isLayoutMarginsRelativeArrangement = true
        topBar.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16)

        mainImage.layer.cornerRadius = 20
        mainImage.layer.cornerCurve = .continuous
        mainImage.isUserInteractionEnabled = true
        mainImage.accessibilityIdentifier = "pdp-main-image"
        for dir in [UISwipeGestureRecognizer.Direction.left, UISwipeGestureRecognizer.Direction.right] {
            let g = UISwipeGestureRecognizer(target: self, action: #selector(swiped(_:)))
            g.direction = dir
            mainImage.addGestureRecognizer(g)
        }

        let thumbRow = UIStackView()
        thumbRow.spacing = 10
        for (i, a) in angles.enumerated() {
            let b = UIButton(type: .custom)
            b.accessibilityIdentifier = "pdp-thumb-\(i)"
            b.accessibilityLabel = "Image \(i + 1)"
            b.layer.cornerRadius = 12
            b.clipsToBounds = true
            b.tag = i
            let iv = RemoteImageView()
            iv.isUserInteractionEnabled = false
            iv.load(product.imageURL(a, size: 256))
            b.addSubview(iv)
            NSLayoutConstraint.activate([
                iv.topAnchor.constraint(equalTo: b.topAnchor),
                iv.bottomAnchor.constraint(equalTo: b.bottomAnchor),
                iv.leadingAnchor.constraint(equalTo: b.leadingAnchor),
                iv.trailingAnchor.constraint(equalTo: b.trailingAnchor),
                b.widthAnchor.constraint(equalToConstant: 68),
                b.heightAnchor.constraint(equalToConstant: 68),
            ])
            b.addTarget(self, action: #selector(thumbTapped(_:)), for: .touchUpInside)
            thumbs.append(b)
            thumbRow.addArrangedSubview(b)
        }
        thumbRow.addArrangedSubview(UIView())

        stockLabel.font = .systemFont(ofSize: 12, weight: .bold)
        stockLabel.layer.cornerRadius = 10
        stockLabel.layer.masksToBounds = true
        let priceRow = UIStackView(arrangedSubviews: [priceLabel, UIView(), stockLabel])
        priceRow.alignment = .center
        specsStack.axis = .vertical
        specsStack.layer.cornerRadius = 14
        specsStack.clipsToBounds = true
        let specsTitle = makeLabel(.systemFont(ofSize: 17, weight: .bold))
        specsTitle.text = "Specifications"

        let content = UIStackView(arrangedSubviews: [mainImage, thumbRow, brandLabel, titleLabel, skuLabel, ratingLabel,
                                                     priceRow, descLabel, specsTitle, specsStack])
        content.axis = .vertical
        content.spacing = 10
        content.setCustomSpacing(18, after: thumbRow)
        content.setCustomSpacing(16, after: descLabel)
        content.translatesAutoresizingMaskIntoConstraints = false
        let scroll = UIScrollView()
        scroll.addSubview(content)

        let dec = stepButton("minus", id: "pdp-qty-dec", tag: -1)
        let inc = stepButton("plus", id: "pdp-qty-inc", tag: 1)
        qtyLabel.accessibilityIdentifier = "pdp-qty-value"
        qtyLabel.textAlignment = .center
        qtyLabel.widthAnchor.constraint(equalToConstant: 34).isActive = true
        var ac = UIButton.Configuration.filled()
        ac.title = "Add to Cart"
        ac.image = UIImage(systemName: "cart.badge.plus")
        ac.imagePadding = 6
        ac.cornerStyle = .large
        ac.buttonSize = .large
        addButton.configuration = ac
        addButton.accessibilityIdentifier = "btn-pdp-add-cart"
        addButton.addTarget(self, action: #selector(addToCart), for: .touchUpInside)
        let bottomBar = UIStackView(arrangedSubviews: [dec, qtyLabel, inc, addButton])
        bottomBar.alignment = .center
        bottomBar.spacing = 8
        bottomBar.setCustomSpacing(16, after: inc)
        bottomBar.isLayoutMarginsRelativeArrangement = true
        bottomBar.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 12, leading: 16, bottom: 8, trailing: 16)
        bottomBar.backgroundColor = .secondarySystemBackground

        let bottomFill = UIView()
        bottomFill.backgroundColor = .secondarySystemBackground
        for v in [topBar, scroll, bottomBar, bottomFill] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(v)
        }
        NSLayoutConstraint.activate([
            topBar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            scroll.topAnchor.constraint(equalTo: topBar.bottomAnchor),
            scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            scroll.bottomAnchor.constraint(equalTo: bottomBar.topAnchor),
            bottomBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bottomBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottomBar.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            bottomFill.topAnchor.constraint(equalTo: bottomBar.bottomAnchor),
            bottomFill.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bottomFill.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottomFill.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            content.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 8),
            content.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -24),
            content.leadingAnchor.constraint(equalTo: scroll.frameLayoutGuide.leadingAnchor, constant: 16),
            content.trailingAnchor.constraint(equalTo: scroll.frameLayoutGuide.trailingAnchor, constant: -16),
            mainImage.heightAnchor.constraint(equalTo: mainImage.widthAnchor),
        ])
    }

    private func stepButton(_ icon: String, id: String, tag: Int) -> UIButton {
        var c = UIButton.Configuration.gray()
        c.image = UIImage(systemName: icon)
        c.cornerStyle = .capsule
        let b = UIButton(configuration: c)
        b.tag = tag
        b.accessibilityIdentifier = id
        b.accessibilityLabel = tag < 0 ? "Decrease quantity" : "Increase quantity"
        b.widthAnchor.constraint(equalToConstant: 44).isActive = true
        b.heightAnchor.constraint(equalToConstant: 44).isActive = true
        b.addTarget(self, action: #selector(stepQty(_:)), for: .touchUpInside)
        return b
    }

    @objc private func stepQty(_ sender: UIButton) {
        qty = max(1, min(99, qty + sender.tag))
        qtyLabel.text = "\(qty)"
    }

    @objc private func goBack() { navigationController?.popViewController(animated: true) }

    @objc private func thumbTapped(_ sender: UIButton) { selectImage(sender.tag) }

    private func render() {
        let p = product
        titleLabel.text = p.title
        brandLabel.text = "\(p.brand.uppercased()) · \(p.category)"
        skuLabel.text = "SKU \(p.sku)"
        priceLabel.text = Money.format(p.priceCents)
        ratingLabel.attributedText = Money.rating(p, size: 14)
        stockLabel.text = p.inStock ? "In Stock" : "Out of Stock"
        stockLabel.textColor = p.inStock ? .systemGreen : .systemRed
        stockLabel.backgroundColor = (p.inStock ? UIColor.systemGreen : UIColor.systemRed).withAlphaComponent(0.15)
        descLabel.text = p.description ?? p.summary
        qtyLabel.text = "\(qty)"
        addButton.isEnabled = p.inStock
        specsStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        for (i, s) in (p.specs ?? []).enumerated() {
            let k = makeLabel(.systemFont(ofSize: 14, weight: .medium), .secondaryLabel)
            k.text = s.label
            let v = makeLabel(.systemFont(ofSize: 14, weight: .semibold), lines: 0)
            v.text = s.value
            v.textAlignment = .right
            let row = UIStackView(arrangedSubviews: [k, v])
            row.spacing = 12
            row.isLayoutMarginsRelativeArrangement = true
            row.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 10, leading: 12, bottom: 10, trailing: 12)
            row.backgroundColor = i % 2 == 0 ? .secondarySystemBackground : .tertiarySystemBackground
            specsStack.addArrangedSubview(row)
        }
    }

    private func selectImage(_ i: Int) {
        selected = i
        mainImage.load(product.imageURL(angles[i], size: 512))
        let border = Palette.accent.resolvedColor(with: traitCollection).cgColor
        for (j, b) in thumbs.enumerated() {
            b.layer.borderWidth = j == i ? 3 : 0
            b.layer.borderColor = border
            b.accessibilityTraits = j == i ? [.button, .selected] : .button
        }
    }

    @objc private func swiped(_ g: UISwipeGestureRecognizer) {
        let next = selected + (g.direction == .left ? 1 : -1)
        if angles.indices.contains(next) { selectImage(next) }
    }

    @objc private func addToCart() {
        CartStore.shared.add(product, qty: qty)
        addButton.configuration?.title = "Added ✓"
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in
            self?.addButton.configuration?.title = "Add to Cart"
        }
    }
}
