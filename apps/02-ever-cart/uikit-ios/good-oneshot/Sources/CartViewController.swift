import UIKit

final class CartViewController: UIViewController, UITextFieldDelegate {
    private let cart = CartStore.shared
    private let linesStack = UIStackView()
    private let emptyLabel = makeLabel(.preferredFont(forTextStyle: .body), .secondaryLabel, lines: 0)
    private let promoField = UITextField()
    private let applyButton = UIButton(type: .system)
    private let promoStatus = makeLabel(.systemFont(ofSize: 13, weight: .medium), .secondaryLabel, lines: 0)
    private let subtotalValue = UILabel()
    private let discountValue = UILabel()
    private let taxValue = UILabel()
    private let totalValue = makeLabel(.monospacedDigitSystemFont(ofSize: 22, weight: .heavy))
    private var discountRow = UIStackView()
    private let checkoutButton = UIButton(type: .system)
    private let confirmBox = UIStackView()
    private let confirmId = makeLabel(.monospacedSystemFont(ofSize: 17, weight: .bold))

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemGroupedBackground
        view.accessibilityIdentifier = "drawer-cart"

        let header = makeLabel(.systemFont(ofSize: 26, weight: .heavy))
        header.text = "Your Cart"
        header.accessibilityTraits = .header

        let check = UIImageView(image: UIImage(systemName: "checkmark.seal.fill"))
        check.tintColor = .systemGreen
        let confirmTitle = makeLabel(.systemFont(ofSize: 15, weight: .bold))
        confirmTitle.text = "Order confirmed"
        confirmId.accessibilityIdentifier = "order-confirmation-id"
        let confirmText = UIStackView(arrangedSubviews: [confirmTitle, confirmId])
        confirmText.axis = .vertical
        confirmBox.addArrangedSubview(check)
        confirmBox.addArrangedSubview(confirmText)
        confirmBox.spacing = 12
        confirmBox.alignment = .center
        confirmBox.isHidden = true
        styleCard(confirmBox)
        confirmBox.backgroundColor = UIColor.systemGreen.withAlphaComponent(0.15)

        linesStack.axis = .vertical
        linesStack.spacing = 10
        emptyLabel.text = "Your cart is empty."
        emptyLabel.textAlignment = .center

        promoField.placeholder = "Promo code"
        promoField.borderStyle = .roundedRect
        promoField.autocapitalizationType = .allCharacters
        promoField.autocorrectionType = .no
        promoField.returnKeyType = .done
        promoField.delegate = self
        promoField.accessibilityIdentifier = "input-promo"
        var pc = UIButton.Configuration.tinted()
        pc.title = "Apply"
        pc.cornerStyle = .medium
        applyButton.configuration = pc
        applyButton.accessibilityIdentifier = "btn-apply-promo"
        applyButton.setContentHuggingPriority(.required, for: .horizontal)
        applyButton.addTarget(self, action: #selector(applyPromo), for: .touchUpInside)
        let promoRow = UIStackView(arrangedSubviews: [promoField, applyButton])
        promoRow.spacing = 8
        promoField.heightAnchor.constraint(equalToConstant: 40).isActive = true

        totalValue.accessibilityIdentifier = "cart-total"
        discountRow = summaryRow("Discount", discountValue)
        let totalTitle = makeLabel(.systemFont(ofSize: 18, weight: .bold))
        totalTitle.text = "Total"
        let totalRow = UIStackView(arrangedSubviews: [totalTitle, UIView(), totalValue])
        let summary = UIStackView(arrangedSubviews: [summaryRow("Subtotal", subtotalValue), discountRow,
                                                     summaryRow("Tax", taxValue), totalRow])
        summary.axis = .vertical
        summary.spacing = 8
        styleCard(summary)

        var cc = UIButton.Configuration.filled()
        cc.title = "Checkout"
        cc.cornerStyle = .large
        cc.buttonSize = .large
        checkoutButton.configuration = cc
        checkoutButton.accessibilityIdentifier = "btn-checkout"
        checkoutButton.addTarget(self, action: #selector(checkout), for: .touchUpInside)

        let content = UIStackView(arrangedSubviews: [header, confirmBox, linesStack, emptyLabel, promoRow,
                                                     promoStatus, summary, checkoutButton])
        content.axis = .vertical
        content.spacing = 14
        content.translatesAutoresizingMaskIntoConstraints = false
        let scroll = UIScrollView()
        scroll.keyboardDismissMode = .interactive
        scroll.translatesAutoresizingMaskIntoConstraints = false
        scroll.addSubview(content)
        view.addSubview(scroll)
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: view.topAnchor),
            scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            scroll.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
            content.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 28),
            content.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -24),
            content.leadingAnchor.constraint(equalTo: scroll.frameLayoutGuide.leadingAnchor, constant: 16),
            content.trailingAnchor.constraint(equalTo: scroll.frameLayoutGuide.trailingAnchor, constant: -16),
        ])

        NotificationCenter.default.addObserver(self, selector: #selector(render), name: CartStore.didChange, object: nil)
        if cart.promoApplied { promoField.text = cart.config?.discountCode }
        render()
    }

    private func styleCard(_ s: UIStackView) {
        s.isLayoutMarginsRelativeArrangement = true
        s.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 14, leading: 14, bottom: 14, trailing: 14)
        s.backgroundColor = .secondarySystemGroupedBackground
        s.layer.cornerRadius = 16
        s.layer.cornerCurve = .continuous
    }

    private func summaryRow(_ title: String, _ value: UILabel) -> UIStackView {
        let t = makeLabel(.systemFont(ofSize: 15), .secondaryLabel)
        t.text = title
        value.font = .monospacedDigitSystemFont(ofSize: 15, weight: .semibold)
        return UIStackView(arrangedSubviews: [t, UIView(), value])
    }

    @objc private func render() {
        linesStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        for line in cart.lines { linesStack.addArrangedSubview(lineView(line)) }
        emptyLabel.isHidden = !cart.lines.isEmpty
        subtotalValue.text = Money.format(cart.subtotalCents)
        discountValue.text = "−" + Money.format(cart.discountCents)
        discountValue.textColor = .systemGreen
        discountRow.isHidden = !cart.promoApplied
        taxValue.text = Money.format(cart.taxCents)
        totalValue.text = Money.format(cart.totalCents)
        checkoutButton.isEnabled = !cart.lines.isEmpty
    }

    private func lineView(_ line: CartStore.Line) -> UIView {
        let p = line.product
        let thumb = RemoteImageView()
        thumb.layer.cornerRadius = 10
        thumb.load(p.imageURL("main", size: 256))
        NSLayoutConstraint.activate([
            thumb.widthAnchor.constraint(equalToConstant: 64),
            thumb.heightAnchor.constraint(equalToConstant: 64),
        ])
        let name = makeLabel(.systemFont(ofSize: 15, weight: .semibold), lines: 2)
        name.text = p.title
        let unit = makeLabel(.monospacedDigitSystemFont(ofSize: 13, weight: .medium), .secondaryLabel)
        unit.text = Money.format(p.priceCents) + " each"
        let qtyLabel = makeLabel(.monospacedDigitSystemFont(ofSize: 15, weight: .bold))
        qtyLabel.text = "\(line.qty)"
        qtyLabel.textAlignment = .center
        qtyLabel.accessibilityIdentifier = "cart-line-qty-\(p.id)"
        qtyLabel.widthAnchor.constraint(equalToConstant: 28).isActive = true
        let id = p.id
        let current = line.qty
        let dec = smallButton("minus", id: "cart-line-dec-\(id)") { CartStore.shared.setQty(id, current - 1) }
        let inc = smallButton("plus", id: "cart-line-inc-\(id)") { CartStore.shared.setQty(id, current + 1) }
        let remove = smallButton("trash", id: "cart-line-remove-\(id)") { CartStore.shared.setQty(id, 0) }
        remove.tintColor = .systemRed
        let controls = UIStackView(arrangedSubviews: [dec, qtyLabel, inc, UIView(), remove])
        controls.alignment = .center
        controls.spacing = 6
        let info = UIStackView(arrangedSubviews: [name, unit, controls])
        info.axis = .vertical
        info.spacing = 4
        let rowView = UIStackView(arrangedSubviews: [thumb, info])
        rowView.spacing = 12
        rowView.alignment = .top
        rowView.accessibilityIdentifier = "cart-line-\(id)"
        styleCard(rowView)
        return rowView
    }

    private func smallButton(_ icon: String, id: String, action: @escaping () -> Void) -> UIButton {
        var c = UIButton.Configuration.gray()
        c.image = UIImage(systemName: icon, withConfiguration: UIImage.SymbolConfiguration(pointSize: 12, weight: .bold))
        c.cornerStyle = .capsule
        c.buttonSize = .small
        let b = UIButton(configuration: c)
        b.accessibilityIdentifier = id
        b.addAction(UIAction { _ in action() }, for: .touchUpInside)
        return b
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        applyPromo()
        return true
    }

    @objc private func applyPromo() {
        promoField.resignFirstResponder()
        let code = (promoField.text ?? "").trimmingCharacters(in: .whitespaces).uppercased()
        guard let cfg = cart.config else {
            promoStatus.text = "Store config not loaded yet."
            promoStatus.textColor = .systemOrange
            return
        }
        if !code.isEmpty, code == cfg.discountCode.uppercased() {
            cart.promoApplied = true
            promoStatus.text = "\(cfg.discountCode) applied — \(Int(cfg.discountPct))% off"
            promoStatus.textColor = .systemGreen
        } else {
            cart.promoApplied = false
            promoStatus.text = "Invalid promo code."
            promoStatus.textColor = .systemRed
        }
    }

    @objc private func checkout() {
        guard !cart.lines.isEmpty else { return }
        let body = CheckoutRequest(items: cart.lines.map { CheckoutItem(productId: $0.product.id, quantity: $0.qty) },
                                   promoCode: cart.promoApplied ? cart.config?.discountCode : nil)
        checkoutButton.isEnabled = false
        checkoutButton.configuration?.showsActivityIndicator = true
        Task { @MainActor [weak self] in
            let resp: CheckoutResponse? = try? await API.post("/api/v1/evercart/checkout", body: body)
            guard let self else { return }
            self.checkoutButton.configuration?.showsActivityIndicator = false
            if let resp {
                self.confirmId.text = resp.orderId
                self.confirmBox.isHidden = false
                self.promoField.text = nil
                if let total = resp.totalCents {
                    self.promoStatus.text = "Charged " + Money.format(total)
                } else {
                    self.promoStatus.text = nil
                }
                self.promoStatus.textColor = .secondaryLabel
                self.cart.clear()
            } else {
                self.promoStatus.text = "Checkout failed. Please try again."
                self.promoStatus.textColor = .systemRed
            }
            self.render()
        }
    }
}
