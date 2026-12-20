import UIKit

// MARK: - Product Detail

final class ProductDetailViewController: UIViewController {
    private static let angles = ["main", "angle-2", "angle-3"]
    private var product: Product
    private var qty = 1
    private var selected = 0
    private var tokens: [ImageLoader.Token] = []
    private var images: [UIImage?] = [nil, nil, nil]
    private let mainImage = UIImageView()
    private var thumbs: [UIButton] = []
    private var thumbViews: [UIImageView] = []
    private let titleL = label(.systemFont(ofSize: 22, weight: .bold), lines: 0)
    private let skuL = label(.systemFont(ofSize: 13), .secondaryLabel)
    private let priceL = label(.monospacedDigitSystemFont(ofSize: 24, weight: .heavy))
    private let stockL = label(.systemFont(ofSize: 14, weight: .semibold))
    private let descL = label(.systemFont(ofSize: 15), .secondaryLabel, lines: 0)
    private let specsStack = UIStackView()
    private let qtyL = label(.monospacedDigitSystemFont(ofSize: 18, weight: .bold))
    private let addBtn = UIButton(type: .system)

    init(product: Product) { self.product = product; super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { fatalError() }
    deinit { tokens.forEach { ImageLoader.shared.cancel($0) } }

    private func url(_ i: Int) -> URL {
        API.asset("/assets/product/\(product.id)/\(Self.angles[i]).bmp", size: 512)
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.accessibilityIdentifier = "screen-pdp"
        buildUI()
        fill()
        loadGallery()
        API.get("/api/v1/evercart/products/\(product.id)", [], Product.self) { [weak self] p in
            guard let self, let p else { return }
            self.product = p
            self.fill()
        }
    }

    private func buildUI() {
        var bc = UIButton.Configuration.plain()
        bc.image = UIImage(systemName: "chevron.left"); bc.title = "Back"; bc.imagePadding = 4
        let back = UIButton(configuration: bc, primaryAction: UIAction { [weak self] _ in
            self?.navigationController?.popViewController(animated: true)
        })
        back.accessibilityIdentifier = "btn-pdp-back"

        mainImage.contentMode = .scaleAspectFill
        mainImage.clipsToBounds = true
        mainImage.backgroundColor = .tertiarySystemFill
        mainImage.layer.cornerRadius = 16
        mainImage.isUserInteractionEnabled = true
        mainImage.heightAnchor.constraint(equalTo: mainImage.widthAnchor).isActive = true
        for d in [UISwipeGestureRecognizer.Direction.left, .right] {
            let s = UISwipeGestureRecognizer(target: self, action: #selector(swiped(_:)))
            s.direction = d
            mainImage.addGestureRecognizer(s)
        }

        let thumbRow = UIStackView()
        thumbRow.spacing = 10
        for i in 0..<3 {
            let b = UIButton(type: .custom, primaryAction: UIAction { [weak self] _ in self?.select(i) })
            b.accessibilityIdentifier = "pdp-thumb-\(i)"
            b.accessibilityLabel = "Image \(i + 1)"
            b.layer.cornerRadius = 10; b.clipsToBounds = true
            b.backgroundColor = .tertiarySystemFill
            let iv = UIImageView()
            iv.contentMode = .scaleAspectFill; iv.clipsToBounds = true; iv.isUserInteractionEnabled = false
            b.addAll(iv); iv.pin(b)
            NSLayoutConstraint.activate([b.widthAnchor.constraint(equalToConstant: 68), b.heightAnchor.constraint(equalToConstant: 68)])
            thumbs.append(b); thumbViews.append(iv)
            thumbRow.addArrangedSubview(b)
        }
        thumbRow.addArrangedSubview(UIView())

        specsStack.axis = .vertical; specsStack.spacing = 6

        let dec = stepButton("minus", "pdp-qty-dec") { [weak self] in self?.changeQty(-1) }
        let inc = stepButton("plus", "pdp-qty-inc") { [weak self] in self?.changeQty(1) }
        qtyL.accessibilityIdentifier = "pdp-qty-value"
        qtyL.textAlignment = .center
        qtyL.widthAnchor.constraint(equalToConstant: 40).isActive = true
        let qtyRow = UIStackView(arrangedSubviews: [label(.systemFont(ofSize: 15, weight: .semibold)), dec, qtyL, inc, UIView()])
        (qtyRow.arrangedSubviews[0] as? UILabel)?.text = "Quantity"
        qtyRow.spacing = 10; qtyRow.alignment = .center

        var ac = UIButton.Configuration.filled()
        ac.title = "Add to Cart"; ac.cornerStyle = .large; ac.buttonSize = .large
        ac.image = UIImage(systemName: "cart.badge.plus"); ac.imagePadding = 8
        addBtn.configuration = ac
        addBtn.accessibilityIdentifier = "btn-pdp-add-cart"
        addBtn.addAction(UIAction { [weak self] _ in self?.addToCart() }, for: .touchUpInside)

        let specsTitle = label(.systemFont(ofSize: 17, weight: .bold)); specsTitle.text = "Specifications"
        let stack = UIStackView(arrangedSubviews: [mainImage, thumbRow, titleL, skuL, priceL, stockL, descL,
                                                   specsTitle, specsStack, qtyRow, addBtn])
        stack.axis = .vertical; stack.spacing = 12
        stack.setCustomSpacing(20, after: descL)

        let scroll = UIScrollView()
        scroll.alwaysBounceVertical = true
        scroll.addAll(stack)
        view.addAll(back, scroll)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            back.topAnchor.constraint(equalTo: g.topAnchor, constant: 4),
            back.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 4),
            scroll.topAnchor.constraint(equalTo: back.bottomAnchor, constant: 4),
            scroll.leadingAnchor.constraint(equalTo: g.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: g.trailingAnchor),
            scroll.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            stack.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 8),
            stack.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -32),
            stack.leadingAnchor.constraint(equalTo: scroll.frameLayoutGuide.leadingAnchor, constant: 16),
            stack.trailingAnchor.constraint(equalTo: scroll.frameLayoutGuide.trailingAnchor, constant: -16),
        ])
    }

    private func stepButton(_ icon: String, _ id: String, _ action: @escaping () -> Void) -> UIButton {
        var c = UIButton.Configuration.gray()
        c.image = UIImage(systemName: icon); c.cornerStyle = .capsule
        let b = UIButton(configuration: c, primaryAction: UIAction { _ in action() })
        b.accessibilityIdentifier = id
        NSLayoutConstraint.activate([b.widthAnchor.constraint(equalToConstant: 40), b.heightAnchor.constraint(equalToConstant: 36)])
        return b
    }

    private func fill() {
        titleL.text = product.title
        skuL.text = "\(product.brand) · SKU \(product.sku)"
        priceL.text = money(product.priceCents)
        stockL.text = product.inStock ? "● In Stock" : "● Out of Stock"
        stockL.textColor = product.inStock ? .systemGreen : .systemRed
        descL.text = product.description ?? product.summary
        specsStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        for s in product.specs ?? [] {
            let k = label(.systemFont(ofSize: 14), .secondaryLabel); k.text = s.label
            let v = label(.systemFont(ofSize: 14, weight: .medium), lines: 0); v.text = s.value; v.textAlignment = .right
            let row = UIStackView(arrangedSubviews: [k, v]); row.spacing = 12
            k.setContentHuggingPriority(.required, for: .horizontal)
            specsStack.addArrangedSubview(row)
        }
        qtyL.text = "\(qty)"
        addBtn.isEnabled = product.inStock
    }

    private func loadGallery() {
        for i in 0..<3 {
            let pr = i == 0 ? URLSessionTask.highPriority : URLSessionTask.defaultPriority
            let t = ImageLoader.shared.load(url(i), priority: pr) { [weak self] img in
                guard let self else { return }
                self.images[i] = img
                self.thumbViews[i].image = img
                if i == self.selected { self.mainImage.image = img }
            }
            if let t { tokens.append(t) }
        }
        select(0)
    }

    private func select(_ i: Int) {
        selected = i
        mainImage.image = images[i]
        for (j, b) in thumbs.enumerated() {
            b.layer.borderWidth = j == i ? 3 : 0
            b.layer.borderColor = UIColor.systemBlue.cgColor
            b.accessibilityTraits = j == i ? [.button, .selected] : .button
        }
    }

    @objc private func swiped(_ g: UISwipeGestureRecognizer) {
        let n = g.direction == .left ? min(selected + 1, 2) : max(selected - 1, 0)
        if n != selected { select(n) }
    }

    private func changeQty(_ d: Int) {
        qty = max(1, min(99, qty + d))
        qtyL.text = "\(qty)"
    }

    private func addToCart() {
        Cart.shared.add(product, qty: qty)
        let inCart = Cart.shared.lines.first { $0.product.id == product.id }?.qty ?? 0
        addBtn.configuration?.subtitle = "\(inCart) in cart"
    }
}

// MARK: - Cart Drawer

private struct CheckoutItem: Encodable { let productId: String; let quantity: Int }
private struct CheckoutBody: Encodable { let items: [CheckoutItem]; let promoCode: String? }

final class CartViewController: UIViewController, UITextFieldDelegate {
    private let linesStack = UIStackView()
    private let emptyL = label(.systemFont(ofSize: 15), .secondaryLabel)
    private let promo = UITextField()
    private let promoStatus = label(.systemFont(ofSize: 13, weight: .medium))
    private let subtotalL = label(.monospacedDigitSystemFont(ofSize: 15, weight: .medium))
    private let discountL = label(.monospacedDigitSystemFont(ofSize: 15, weight: .medium), .systemGreen)
    private let taxL = label(.monospacedDigitSystemFont(ofSize: 15, weight: .medium))
    private let totalL = label(.monospacedDigitSystemFont(ofSize: 20, weight: .heavy))
    private var discountRow = UIStackView()
    private let checkoutBtn = UIButton(type: .system)
    private let confirmBox = UIStackView()
    private let confirmId = label(.monospacedSystemFont(ofSize: 16, weight: .bold))
    private var tokens: [ImageLoader.Token] = []

    deinit { tokens.forEach { ImageLoader.shared.cancel($0) } }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.accessibilityIdentifier = "drawer-cart"
        buildUI()
        reload()
        NotificationCenter.default.addObserver(self, selector: #selector(reload), name: Cart.changed, object: nil)
    }

    private func buildUI() {
        let header = label(.systemFont(ofSize: 22, weight: .bold)); header.text = "Your Cart"
        let close = UIButton(type: .close, primaryAction: UIAction { [weak self] _ in self?.dismiss(animated: true) })
        let top = UIStackView(arrangedSubviews: [header, UIView(), close]); top.alignment = .center

        linesStack.axis = .vertical; linesStack.spacing = 12
        emptyL.text = "Your cart is empty"; emptyL.textAlignment = .center

        promo.placeholder = "Promo code"
        promo.borderStyle = .roundedRect
        promo.autocapitalizationType = .allCharacters
        promo.autocorrectionType = .no
        promo.returnKeyType = .done
        promo.delegate = self
        promo.accessibilityIdentifier = "input-promo"
        var pc = UIButton.Configuration.tinted(); pc.title = "Apply"; pc.cornerStyle = .medium
        let apply = UIButton(configuration: pc, primaryAction: UIAction { [weak self] _ in self?.applyPromo() })
        apply.accessibilityIdentifier = "btn-apply-promo"
        apply.setContentHuggingPriority(.required, for: .horizontal)
        let promoRow = UIStackView(arrangedSubviews: [promo, apply]); promoRow.spacing = 8

        discountRow = row("Discount", discountL)
        totalL.accessibilityIdentifier = "cart-total"
        let totalRow = row("Total", totalL, bold: true)

        var cc = UIButton.Configuration.filled()
        cc.title = "Checkout"; cc.cornerStyle = .large; cc.buttonSize = .large
        checkoutBtn.configuration = cc
        checkoutBtn.accessibilityIdentifier = "btn-checkout"
        checkoutBtn.addAction(UIAction { [weak self] _ in self?.checkout() }, for: .touchUpInside)

        let ct = label(.systemFont(ofSize: 15, weight: .semibold), .systemGreen); ct.text = "✓ Order confirmed"
        confirmId.accessibilityIdentifier = "order-confirmation-id"
        confirmBox.addArrangedSubview(ct); confirmBox.addArrangedSubview(confirmId)
        confirmBox.axis = .vertical; confirmBox.spacing = 4
        confirmBox.isLayoutMarginsRelativeArrangement = true
        confirmBox.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 12, leading: 12, bottom: 12, trailing: 12)
        confirmBox.backgroundColor = UIColor.systemGreen.withAlphaComponent(0.12)
        confirmBox.layer.cornerRadius = 12
        confirmBox.isHidden = true

        let stack = UIStackView(arrangedSubviews: [top, linesStack, emptyL, promoRow, promoStatus,
                                                   row("Subtotal", subtotalL), discountRow, row("Tax", taxL),
                                                   totalRow, checkoutBtn, confirmBox])
        stack.axis = .vertical; stack.spacing = 12
        stack.setCustomSpacing(20, after: emptyL)
        let scroll = UIScrollView()
        scroll.keyboardDismissMode = .interactive
        scroll.addAll(stack)
        view.addAll(scroll)
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: view.topAnchor),
            scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            scroll.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
            stack.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 24),
            stack.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -24),
            stack.leadingAnchor.constraint(equalTo: scroll.frameLayoutGuide.leadingAnchor, constant: 20),
            stack.trailingAnchor.constraint(equalTo: scroll.frameLayoutGuide.trailingAnchor, constant: -20),
        ])
    }

    private func row(_ name: String, _ value: UILabel, bold: Bool = false) -> UIStackView {
        let n = label(bold ? .systemFont(ofSize: 20, weight: .heavy) : .systemFont(ofSize: 15), bold ? .label : .secondaryLabel)
        n.text = name
        value.textAlignment = .right
        return UIStackView(arrangedSubviews: [n, value])
    }

    @objc private func reload() {
        tokens.forEach { ImageLoader.shared.cancel($0) }; tokens = []
        linesStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        let cart = Cart.shared
        for line in cart.lines { linesStack.addArrangedSubview(lineRow(line)) }
        emptyL.isHidden = !cart.lines.isEmpty
        subtotalL.text = money(cart.subtotal)
        discountRow.isHidden = !cart.promoApplied
        discountL.text = "−" + money(cart.discount)
        taxL.text = money(cart.tax)
        totalL.text = money(cart.total)
        checkoutBtn.isEnabled = !cart.lines.isEmpty
    }

    private func lineRow(_ line: Cart.Line) -> UIView {
        let p = line.product
        let iv = UIImageView()
        iv.contentMode = .scaleAspectFill; iv.clipsToBounds = true
        iv.layer.cornerRadius = 8; iv.backgroundColor = .tertiarySystemFill
        NSLayoutConstraint.activate([iv.widthAnchor.constraint(equalToConstant: 56), iv.heightAnchor.constraint(equalToConstant: 56)])
        if let t = ImageLoader.shared.load(ProductCell.imageURL(p.id), { [weak iv] in iv?.image = $0 }) { tokens.append(t) }
        let t = label(.systemFont(ofSize: 14, weight: .semibold), lines: 2); t.text = p.title
        let u = label(.monospacedDigitSystemFont(ofSize: 13, weight: .regular), .secondaryLabel); u.text = money(p.priceCents)
        let info = UIStackView(arrangedSubviews: [t, u]); info.axis = .vertical; info.spacing = 2
        let q = label(.monospacedDigitSystemFont(ofSize: 15, weight: .bold)); q.text = "\(line.qty)"
        q.textAlignment = .center; q.widthAnchor.constraint(equalToConstant: 26).isActive = true
        let dec = small("minus", "cart-dec-\(p.id)") { Cart.shared.setQty(p.id, line.qty - 1) }
        let inc = small("plus", "cart-inc-\(p.id)") { Cart.shared.setQty(p.id, line.qty + 1) }
        let rm = small("trash", "cart-remove-\(p.id)") { Cart.shared.setQty(p.id, 0) }
        rm.tintColor = .systemRed
        let r = UIStackView(arrangedSubviews: [iv, info, dec, q, inc, rm])
        r.spacing = 8; r.alignment = .center
        info.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return r
    }

    private func small(_ icon: String, _ id: String, _ action: @escaping () -> Void) -> UIButton {
        let b = UIButton(type: .system, primaryAction: UIAction { _ in action() })
        b.setImage(UIImage(systemName: icon), for: .normal)
        b.accessibilityIdentifier = id
        NSLayoutConstraint.activate([b.widthAnchor.constraint(equalToConstant: 30), b.heightAnchor.constraint(equalToConstant: 30)])
        return b
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool { applyPromo(); return true }

    private func applyPromo() {
        promo.resignFirstResponder()
        let code = (promo.text ?? "").trimmingCharacters(in: .whitespaces).uppercased()
        let valid = Store.config.map { code == $0.discountCode.uppercased() } ?? false
        Cart.shared.promoApplied = valid
        if valid, let c = Store.config {
            promoStatus.text = "\(c.discountCode) applied — \(Int(c.discountPct))% off"
            promoStatus.textColor = .systemGreen
        } else {
            promoStatus.text = "Invalid promo code"
            promoStatus.textColor = .systemRed
        }
    }

    private func checkout() {
        let cart = Cart.shared
        guard !cart.lines.isEmpty else { return }
        checkoutBtn.isEnabled = false
        checkoutBtn.configuration?.showsActivityIndicator = true
        let body = CheckoutBody(items: cart.lines.map { CheckoutItem(productId: $0.product.id, quantity: $0.qty) },
                                promoCode: cart.promoApplied ? Store.config?.discountCode : nil)
        var req = API.request(API.url("/api/v1/evercart/checkout"), fresh: true)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONEncoder().encode(body)
        API.send(req, CheckoutResponse.self) { [weak self] r in
            guard let self else { return }
            self.checkoutBtn.configuration?.showsActivityIndicator = false
            guard let r else {
                self.checkoutBtn.isEnabled = true
                self.promoStatus.text = "Checkout failed. Please try again."
                self.promoStatus.textColor = .systemRed
                return
            }
            self.confirmId.text = r.orderId
            self.confirmBox.isHidden = false
            self.promoStatus.text = "Charged \(money(r.totalCents))"
            self.promoStatus.textColor = .secondaryLabel
            Cart.shared.clear()
        }
    }
}
