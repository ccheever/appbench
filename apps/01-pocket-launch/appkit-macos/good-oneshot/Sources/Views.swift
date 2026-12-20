import AppKit

enum Palette {
    static func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> NSColor {
        NSColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
                blue: CGFloat(hex & 0xFF) / 255, alpha: a)
    }
    static func dyn(_ light: NSColor, _ dark: NSColor) -> NSColor {
        NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? dark : light }
    }
    static let background = dyn(rgb(0xF3F4F7), rgb(0x15171C))
    static let card = dyn(rgb(0xFFFFFF), rgb(0x22252D))
    static let border = dyn(rgb(0xDFE2E8), rgb(0x363A46))
    static let text = dyn(rgb(0x14161A), rgb(0xF2F4F8))
    static let secondary = dyn(rgb(0x535965), rgb(0xA9B0BC))
    static let badge = dyn(rgb(0xECEEF3), rgb(0x313541))

    private static func pair(_ state: String) -> (UInt32, UInt32) {
        switch state {
        case "operational": return (0x1A7F37, 0x4ADE80)
        case "degraded": return (0x9A5B00, 0xFBBF24)
        case "maintenance": return (0x0B5CAD, 0x7DB8FF)
        default: return (0x535965, 0xA9B0BC)
        }
    }
    static func status(_ s: String) -> NSColor { let p = pair(s); return dyn(rgb(p.0), rgb(p.1)) }
    static func statusFill(_ s: String) -> NSColor { let p = pair(s); return dyn(rgb(p.0, 0.12), rgb(p.1, 0.18)) }
}

func makeLabel(_ s: String, _ size: CGFloat, _ weight: NSFont.Weight = .regular,
               _ color: NSColor = Palette.text, mono: Bool = false) -> NSTextField {
    let l = NSTextField(labelWithString: s)
    l.font = mono ? .monospacedDigitSystemFont(ofSize: size, weight: weight) : .systemFont(ofSize: size, weight: weight)
    l.textColor = color
    l.lineBreakMode = .byTruncatingTail
    l.translatesAutoresizingMaskIntoConstraints = false
    return l
}

func stack(_ views: [NSView], _ o: NSUserInterfaceLayoutOrientation, spacing: CGFloat = 8,
           align: NSLayoutConstraint.Attribute? = nil) -> NSStackView {
    let s = NSStackView(views: views)
    s.orientation = o
    s.spacing = spacing
    s.alignment = align ?? (o == .vertical ? .leading : .centerY)
    s.translatesAutoresizingMaskIntoConstraints = false
    return s
}

func spacer() -> NSView {
    let v = NSView()
    v.translatesAutoresizingMaskIntoConstraints = false
    v.setContentHuggingPriority(.init(1), for: .horizontal)
    v.setContentCompressionResistancePriority(.init(1), for: .horizontal)
    return v
}

func pin(_ v: NSView, to p: NSView, _ i: NSEdgeInsets = NSEdgeInsetsZero) {
    v.translatesAutoresizingMaskIntoConstraints = false
    NSLayoutConstraint.activate([
        v.topAnchor.constraint(equalTo: p.topAnchor, constant: i.top),
        v.leadingAnchor.constraint(equalTo: p.leadingAnchor, constant: i.left),
        p.trailingAnchor.constraint(equalTo: v.trailingAnchor, constant: i.right),
        p.bottomAnchor.constraint(equalTo: v.bottomAnchor, constant: i.bottom),
    ])
}

func fillWidth(_ views: [NSView], of s: NSStackView) {
    views.forEach { $0.widthAnchor.constraint(equalTo: s.widthAnchor).isActive = true }
}

/// Rounded, appearance-aware layer-backed surface.
class CardView: NSView {
    var fill: NSColor { didSet { needsDisplay = true } }
    var stroke: NSColor?

    init(fill: NSColor = Palette.card, stroke: NSColor? = Palette.border, radius: CGFloat = 12) {
        self.fill = fill
        self.stroke = stroke
        super.init(frame: .zero)
        wantsLayer = true
        layer?.cornerRadius = radius
        translatesAutoresizingMaskIntoConstraints = false
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) unsupported") }

    override var wantsUpdateLayer: Bool { true }
    override func viewDidChangeEffectiveAppearance() { super.viewDidChangeEffectiveAppearance(); needsDisplay = true }
    override func updateLayer() {
        layer?.backgroundColor = fill.cgColor
        layer?.borderColor = stroke?.cgColor
        layer?.borderWidth = stroke == nil ? 0 : 1
    }
}

func card(_ content: NSView, padding: CGFloat = 16) -> CardView {
    let c = CardView()
    c.addSubview(content)
    pin(content, to: c, NSEdgeInsets(top: padding, left: padding, bottom: padding, right: padding))
    return c
}

final class BadgeView: CardView {
    let label = makeLabel("", 11, .semibold)

    init(radius: CGFloat) {
        super.init(fill: Palette.badge, stroke: nil, radius: radius)
        label.alignment = .center
        label.setContentCompressionResistancePriority(.required, for: .horizontal)
        addSubview(label)
        pin(label, to: self, NSEdgeInsets(top: 3, left: 8, bottom: 3, right: 8))
        setContentHuggingPriority(.required, for: .horizontal)
        setContentCompressionResistancePriority(.required, for: .horizontal)
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) unsupported") }

    func set(_ s: String, fg: NSColor, bg: NSColor) { label.stringValue = s; label.textColor = fg; fill = bg }
}

/// Borderless chip/tab button with selected state.
final class PillButton: NSButton {
    var selectedState = false { didSet { refreshLook() } }

    convenience init(title: String, id: String, symbol: String? = nil, target: AnyObject, action: Selector) {
        self.init(frame: .zero)
        self.title = title
        self.target = target
        self.action = action
        isBordered = false
        wantsLayer = true
        layer?.cornerRadius = 15
        font = .systemFont(ofSize: 13, weight: .medium)
        if let symbol { image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil); imagePosition = .imageLeading }
        setAccessibilityIdentifier(id)
        translatesAutoresizingMaskIntoConstraints = false
        heightAnchor.constraint(equalToConstant: 30).isActive = true
        refreshLook()
    }

    override var intrinsicContentSize: NSSize {
        NSSize(width: super.intrinsicContentSize.width + 28, height: 30)
    }

    override func viewDidChangeEffectiveAppearance() { super.viewDidChangeEffectiveAppearance(); refreshLook() }

    func refreshLook() {
        let fg: NSColor = selectedState ? .white : Palette.text
        effectiveAppearance.performAsCurrentDrawingAppearance {
            layer?.backgroundColor = (selectedState ? NSColor.controlAccentColor : Palette.card).cgColor
            layer?.borderColor = (selectedState ? NSColor.controlAccentColor : Palette.border).cgColor
            layer?.borderWidth = 1
        }
        let para = NSMutableParagraphStyle()
        para.alignment = .center
        attributedTitle = NSAttributedString(string: title, attributes: [
            .foregroundColor: fg, .font: font ?? .systemFont(ofSize: 13), .paragraphStyle: para,
        ])
        contentTintColor = fg
        setAccessibilityValue(selectedState ? "selected" : "")
    }
}

final class ServiceCell: NSTableCellView {
    init(item: StatusItem, compact: Bool) {
        super.init(frame: .zero)
        let surface = CardView()
        let name = makeLabel(item.service, compact ? 13 : 15, .semibold)
        name.setContentCompressionResistancePriority(.init(200), for: .horizontal)
        let region = BadgeView(radius: 6)
        region.set(item.region, fg: Palette.secondary, bg: Palette.badge)
        let updated = makeLabel("Updated \(item.updatedAt)", 11, .regular, Palette.secondary)
        updated.setContentCompressionResistancePriority(.init(150), for: .horizontal)
        updated.isHidden = compact
        let meta = stack([region, updated], .horizontal, spacing: 8)
        let left = stack([name, meta], compact ? .horizontal : .vertical, spacing: compact ? 10 : 6,
                         align: compact ? .centerY : .leading)

        let latency = makeLabel("\(item.latencyMs) ms", 13, .semibold, mono: true)
        let uptime = makeLabel(String(format: "%.2f%%", item.uptimePct), 12, .regular, Palette.secondary, mono: true)
        [latency, uptime].forEach { $0.alignment = .right; $0.widthAnchor.constraint(equalToConstant: 72).isActive = true }
        let metrics = stack([latency, uptime], compact ? .horizontal : .vertical, spacing: compact ? 8 : 2,
                            align: compact ? .centerY : .trailing)

        let pill = BadgeView(radius: 10)
        pill.set(item.state, fg: Palette.status(item.state), bg: Palette.statusFill(item.state))
        pill.widthAnchor.constraint(equalToConstant: 104).isActive = true

        let row = stack([left, spacer(), metrics, pill], .horizontal, spacing: 14)
        addSubview(surface)
        surface.addSubview(row)
        let v: CGFloat = compact ? 3 : 5, pad: CGFloat = compact ? 12 : 18
        NSLayoutConstraint.activate([
            surface.topAnchor.constraint(equalTo: topAnchor, constant: v),
            bottomAnchor.constraint(equalTo: surface.bottomAnchor, constant: v),
            surface.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 2),
            trailingAnchor.constraint(equalTo: surface.trailingAnchor, constant: 2),
            row.leadingAnchor.constraint(equalTo: surface.leadingAnchor, constant: pad),
            surface.trailingAnchor.constraint(equalTo: row.trailingAnchor, constant: pad),
            row.centerYAnchor.constraint(equalTo: surface.centerYAnchor),
        ])
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) unsupported") }
}

final class LogCell: NSTableCellView {
    init(text: String) {
        super.init(frame: .zero)
        let l = makeLabel(text, 13, .regular, Palette.text, mono: true)
        addSubview(l)
        NSLayoutConstraint.activate([
            l.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            trailingAnchor.constraint(equalTo: l.trailingAnchor, constant: 12),
            l.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) unsupported") }
}
