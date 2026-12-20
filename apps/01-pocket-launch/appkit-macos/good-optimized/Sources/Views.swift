import AppKit

func dyn(_ l: NSColor, _ d: NSColor) -> NSColor {
    NSColor(name: nil, dynamicProvider: { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? d : l })
}
func rgb(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: r, green: g, blue: b, alpha: a)
}

enum Palette {
    static let windowBg = dyn(rgb(0.95, 0.95, 0.97), rgb(0.10, 0.10, 0.12))
    static let card = dyn(.white, rgb(0.17, 0.17, 0.20))
    static let border = dyn(rgb(0, 0, 0, 0.10), rgb(1, 1, 1, 0.12))
    static let secondary = dyn(rgb(0.32, 0.34, 0.39), rgb(0.73, 0.75, 0.79))
    static let error = dyn(rgb(0.70, 0.10, 0.10), rgb(1.0, 0.55, 0.55))
    static let neutral: (NSColor, NSColor) = (dyn(rgb(0.22, 0.24, 0.29), rgb(0.86, 0.88, 0.91)), dyn(rgb(0, 0, 0, 0.07), rgb(1, 1, 1, 0.12)))
    static let op: (NSColor, NSColor) = (dyn(rgb(0.04, 0.42, 0.18), rgb(0.50, 0.90, 0.60)), dyn(rgb(0.10, 0.65, 0.30, 0.14), rgb(0.30, 0.80, 0.45, 0.20)))
    static let deg: (NSColor, NSColor) = (dyn(rgb(0.58, 0.32, 0.0), rgb(1.0, 0.76, 0.32)), dyn(rgb(0.95, 0.60, 0.10, 0.16), rgb(1.0, 0.70, 0.20, 0.20)))
    static let maint: (NSColor, NSColor) = (dyn(rgb(0.08, 0.32, 0.72), rgb(0.58, 0.76, 1.0)), dyn(rgb(0.20, 0.45, 0.95, 0.13), rgb(0.35, 0.55, 1.0, 0.22)))
    static func colors(_ s: String) -> (NSColor, NSColor) {
        switch s {
        case "operational": return op
        case "degraded": return deg
        case "maintenance": return maint
        default: return neutral
        }
    }
}

func label(_ s: String, _ size: CGFloat = 13, _ w: NSFont.Weight = .regular, _ c: NSColor = .labelColor) -> NSTextField {
    let l = NSTextField(labelWithString: s)
    l.font = .systemFont(ofSize: size, weight: w)
    l.textColor = c
    return l
}
func vstack(_ v: [NSView], _ sp: CGFloat) -> NSStackView {
    let s = NSStackView(views: v); s.orientation = .vertical; s.alignment = .leading; s.spacing = sp; return s
}
func hstack(_ v: [NSView], _ sp: CGFloat) -> NSStackView {
    let s = NSStackView(views: v); s.orientation = .horizontal; s.alignment = .centerY; s.spacing = sp; return s
}
func pin(_ v: NSView, _ p: NSView, _ i: CGFloat = 0, bottom: Bool = true) {
    v.translatesAutoresizingMaskIntoConstraints = false
    p.addSubview(v)
    var c = [v.leadingAnchor.constraint(equalTo: p.leadingAnchor, constant: i),
             v.trailingAnchor.constraint(equalTo: p.trailingAnchor, constant: -i),
             v.topAnchor.constraint(equalTo: p.topAnchor, constant: i)]
    c.append(bottom ? v.bottomAnchor.constraint(equalTo: p.bottomAnchor, constant: -i)
                    : v.bottomAnchor.constraint(lessThanOrEqualTo: p.bottomAnchor, constant: -i))
    NSLayoutConstraint.activate(c)
}
func fullWidth(_ s: NSStackView, _ views: [NSView]) {
    for v in views { v.widthAnchor.constraint(equalTo: s.widthAnchor).isActive = true }
}

final class CardView: NSView {
    init(_ content: NSView, inset: CGFloat = 14) {
        super.init(frame: .zero)
        pin(content, self, inset)
    }
    required init?(coder: NSCoder) { fatalError() }
    override func draw(_ dirtyRect: NSRect) {
        let p = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 10, yRadius: 10)
        Palette.card.setFill(); p.fill()
        Palette.border.setStroke(); p.lineWidth = 1; p.stroke()
    }
}

final class Pill: NSView {
    private static let font = NSFont.systemFont(ofSize: 11, weight: .semibold)
    var fg: NSColor = .labelColor
    var bg: NSColor = .clear
    var text = "" { didSet { invalidateIntrinsicContentSize(); needsDisplay = true } }
    private var attrs: [NSAttributedString.Key: Any] { [.font: Pill.font, .foregroundColor: fg] }

    init() {
        super.init(frame: .zero)
        setContentHuggingPriority(.required, for: .horizontal)
        setContentCompressionResistancePriority(.required, for: .horizontal)
    }
    required init?(coder: NSCoder) { fatalError() }

    func set(_ t: String, _ c: (NSColor, NSColor)) { fg = c.0; bg = c.1; text = t; needsDisplay = true }
    override var intrinsicContentSize: NSSize {
        let s = (text as NSString).size(withAttributes: attrs)
        return NSSize(width: ceil(s.width) + 18, height: ceil(s.height) + 6)
    }
    override func draw(_ dirtyRect: NSRect) {
        bg.setFill()
        NSBezierPath(roundedRect: bounds, xRadius: bounds.height / 2, yRadius: bounds.height / 2).fill()
        let s = (text as NSString).size(withAttributes: attrs)
        (text as NSString).draw(at: NSPoint(x: (bounds.width - s.width) / 2, y: (bounds.height - s.height) / 2), withAttributes: attrs)
    }
    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .staticText }
    override func accessibilityValue() -> Any? { text }
}

final class ServiceCell: NSTableCellView {
    static let rid = NSUserInterfaceItemIdentifier("svc")
    private let name = label("", 13, .semibold)
    private let updated = label("", 11, .regular, Palette.secondary)
    private let region = Pill(), state = Pill()
    private let latency = label("", 12, .medium), uptime = label("", 12, .medium)

    init() {
        super.init(frame: .zero)
        identifier = ServiceCell.rid
        for l in [latency, uptime] {
            l.font = .monospacedDigitSystemFont(ofSize: 12, weight: .medium)
            l.alignment = .right
        }
        name.lineBreakMode = .byTruncatingTail
        updated.lineBreakMode = .byTruncatingTail
        name.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        updated.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let left = vstack([name, updated], 2)
        let right = hstack([region, state, latency, uptime], 10)
        for v in [left, right] { v.translatesAutoresizingMaskIntoConstraints = false; addSubview(v) }
        NSLayoutConstraint.activate([
            left.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            left.centerYAnchor.constraint(equalTo: centerYAnchor),
            right.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            right.centerYAnchor.constraint(equalTo: centerYAnchor),
            left.trailingAnchor.constraint(lessThanOrEqualTo: right.leadingAnchor, constant: -12),
            latency.widthAnchor.constraint(greaterThanOrEqualToConstant: 58),
            uptime.widthAnchor.constraint(greaterThanOrEqualToConstant: 66),
        ])
    }
    required init?(coder: NSCoder) { fatalError() }

    func configure(_ i: StatusItem) {
        name.stringValue = i.service
        updated.stringValue = "Updated \(serverTime(i.updatedAt))"
        region.set(i.region, Palette.neutral)
        state.set(i.state, Palette.colors(i.state))
        latency.stringValue = "\(i.latencyMs) ms"
        uptime.stringValue = "\(i.uptimePct)%"
    }
}
