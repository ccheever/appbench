import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        true
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default", sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.overrideUserInterfaceStyle = Store.shared.isDark ? .dark : .light
        window.tintColor = .systemIndigo
        window.rootViewController = RootViewController()
        self.window = window
        window.makeKeyAndVisible()
    }
}

enum AppBenchEnv {
    static var fixtureBaseUrl: String {
        ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747"
    }

    static var runNonce: String {
        ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local"
    }
}

// MARK: - Root

final class RootViewController: UIViewController, UITabBarControllerDelegate {
    private let tabs = UITabBarController()
    private var lastIndex = 0

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.accessibilityIdentifier = "app-root"

        let overview = OverviewViewController()
        overview.tabBarItem = UITabBarItem(title: "Overview", image: UIImage(systemName: "square.grid.2x2"), tag: 0)
        overview.tabBarItem.accessibilityIdentifier = "tab-overview"

        let activity = UINavigationController(rootViewController: ActivityViewController())
        activity.navigationBar.prefersLargeTitles = true
        activity.tabBarItem = UITabBarItem(title: "Activity", image: UIImage(systemName: "waveform.path.ecg"), tag: 1)
        activity.tabBarItem.accessibilityIdentifier = "tab-activity"

        let settings = UINavigationController(rootViewController: SettingsViewController())
        settings.navigationBar.prefersLargeTitles = true
        settings.tabBarItem = UITabBarItem(title: "Settings", image: UIImage(systemName: "gearshape"), tag: 2)
        settings.tabBarItem.accessibilityIdentifier = "tab-settings"

        tabs.viewControllers = [overview, activity, settings]
        tabs.delegate = self
        addChild(tabs)
        tabs.view.frame = view.bounds
        tabs.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(tabs.view)
        tabs.didMove(toParent: self)

        Store.shared.refresh(manual: false)
    }

    func tabBarController(_ tabBarController: UITabBarController, didSelect viewController: UIViewController) {
        let index = tabBarController.selectedIndex
        guard index != lastIndex else { return }
        lastIndex = index
        Store.shared.record("Switched to \(viewController.tabBarItem.title ?? "tab") tab")
    }
}

// MARK: - Model & Store

struct StatusSummary: Decodable { let operational: Int; let degraded: Int; let maintenance: Int }
struct StatusItem: Decodable {
    let id: String, service: String, region: String, state: String
    let latencyMs: Int
    let uptimePct: Double
    let updatedAt: String
}
struct StatusPayload: Decodable {
    let generatedAt: String
    let seasonId: String
    let summary: StatusSummary
    let items: [StatusItem]
}

final class Store {
    static let shared = Store()
    static let didChange = Notification.Name("PocketStoreDidChange")
    static let regions = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"]
    private enum Key { static let theme = "pl.theme", region = "pl.region", density = "pl.density" }
    private let defaults = UserDefaults.standard

    private(set) var payload: StatusPayload?
    private(set) var isLoading = false
    private(set) var errorMessage: String?
    private(set) var log: [String] = []
    private(set) var pingCount = 0
    private(set) var region: String
    private(set) var isDark: Bool
    private(set) var isCompact: Bool

    private init() {
        let saved = defaults.string(forKey: Key.region) ?? "All"
        region = Store.regions.contains(saved) ? saved : "All"
        isDark = defaults.string(forKey: Key.theme) == "dark"
        isCompact = defaults.string(forKey: Key.density) == "compact"
    }

    var filteredItems: [StatusItem] {
        guard let items = payload?.items else { return [] }
        return region == "All" ? items : items.filter { $0.region == region }
    }

    private func notify() { NotificationCenter.default.post(name: Store.didChange, object: nil) }

    func record(_ text: String) {
        log.append("#\(log.count + 1)  \(text)")
        notify()
    }

    func ping() {
        pingCount += 1
        record("Ping check \(pingCount)")
    }

    func setRegion(_ value: String) {
        guard value != region else { return }
        region = value
        defaults.set(value, forKey: Key.region)
        record("Region filter set to \(value)")
    }

    func setDark(_ dark: Bool) {
        guard dark != isDark else { return }
        isDark = dark
        defaults.set(dark ? "dark" : "light", forKey: Key.theme)
        for scene in UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }) {
            scene.windows.forEach { $0.overrideUserInterfaceStyle = dark ? .dark : .light }
        }
        record("Theme set to \(dark ? "Dark" : "Light")")
    }

    func setCompact(_ compact: Bool) {
        guard compact != isCompact else { return }
        isCompact = compact
        defaults.set(compact ? "compact" : "comfortable", forKey: Key.density)
        record("Density set to \(compact ? "Compact" : "Comfortable")")
    }

    func refresh(manual: Bool) {
        if manual { record("Manual refresh") }
        guard !isLoading else { return }
        var base = AppBenchEnv.fixtureBaseUrl
        while base.hasSuffix("/") { base.removeLast() }
        guard let url = URL(string: base + "/api/v1/pocket/status") else {
            errorMessage = "Invalid fixture URL"; notify(); return
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        isLoading = true
        errorMessage = nil
        notify()
        URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
            var result: StatusPayload?
            var message: String?
            if let error = error {
                message = error.localizedDescription
            } else if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                message = "Server returned HTTP \(http.statusCode)"
            } else if let data = data {
                do { result = try JSONDecoder().decode(StatusPayload.self, from: data) }
                catch { message = "Could not read status payload" }
            }
            DispatchQueue.main.async {
                guard let self else { return }
                self.isLoading = false
                if let result { self.payload = result } else { self.errorMessage = message ?? "Unknown error" }
                self.notify()
            }
        }.resume()
    }
}

// MARK: - Styling helpers

enum Palette {
    static func status(_ state: String) -> UIColor {
        switch state {
        case "operational": return dyn(0x166534, 0x4ADE80)
        case "degraded": return dyn(0x92400E, 0xFBBF24)
        case "maintenance": return dyn(0x1E40AF, 0x93C5FD)
        default: return .secondaryLabel
        }
    }
    static func dyn(_ light: UInt32, _ dark: UInt32) -> UIColor {
        UIColor { $0.userInterfaceStyle == .dark ? hex(dark) : hex(light) }
    }
    static func hex(_ v: UInt32) -> UIColor {
        UIColor(red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255,
                blue: CGFloat(v & 0xFF) / 255, alpha: 1)
    }
    static func stamp(_ iso: String) -> String {
        iso.replacingOccurrences(of: "T", with: " ").replacingOccurrences(of: "Z", with: " UTC")
    }
    static let percent: NumberFormatter = {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.minimumFractionDigits = 0
        f.maximumFractionDigits = 3
        return f
    }()
}

func scaledFont(_ style: UIFont.TextStyle, _ size: CGFloat, _ weight: UIFont.Weight) -> UIFont {
    UIFontMetrics(forTextStyle: style).scaledFont(for: .systemFont(ofSize: size, weight: weight))
}

func makeLabel(_ font: UIFont, _ color: UIColor = .label, lines: Int = 0) -> UILabel {
    let l = UILabel()
    l.font = font
    l.textColor = color
    l.numberOfLines = lines
    l.adjustsFontForContentSizeCategory = true
    return l
}

final class PillLabel: UILabel {
    var insets = UIEdgeInsets(top: 4, left: 10, bottom: 4, right: 10)
    override func drawText(in rect: CGRect) { super.drawText(in: rect.inset(by: insets)) }
    override var intrinsicContentSize: CGSize {
        let s = super.intrinsicContentSize
        return CGSize(width: s.width + insets.left + insets.right, height: s.height + insets.top + insets.bottom)
    }
    func setup(font: UIFont) {
        self.font = font
        adjustsFontForContentSizeCategory = true
        layer.cornerRadius = 10
        layer.cornerCurve = .continuous
        layer.masksToBounds = true
        textAlignment = .center
        setContentHuggingPriority(.required, for: .horizontal)
        setContentCompressionResistancePriority(.required, for: .horizontal)
    }
}

func cardView() -> UIView {
    let v = UIView()
    v.backgroundColor = .secondarySystemGroupedBackground
    v.layer.cornerRadius = 14
    v.layer.cornerCurve = .continuous
    return v
}

extension UIView {
    func pin(to other: UIView, insets: UIEdgeInsets = .zero) {
        translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            topAnchor.constraint(equalTo: other.topAnchor, constant: insets.top),
            leadingAnchor.constraint(equalTo: other.leadingAnchor, constant: insets.left),
            trailingAnchor.constraint(equalTo: other.trailingAnchor, constant: -insets.right),
            bottomAnchor.constraint(equalTo: other.bottomAnchor, constant: -insets.bottom),
        ])
    }
}

// MARK: - Overview

final class ServiceCell: UITableViewCell {
    static let reuseId = "ServiceCell"
    private let card = cardView()
    private let stack = UIStackView()
    private let metrics = UIStackView()
    private let name = makeLabel(scaledFont(.headline, 17, .semibold))
    private let pill = PillLabel()
    private let regionBadge = PillLabel()
    private let latency = makeLabel(scaledFont(.subheadline, 15, .medium), .label, lines: 1)
    private let uptime = makeLabel(scaledFont(.subheadline, 15, .medium), .label, lines: 1)
    private let updated = makeLabel(scaledFont(.caption1, 12, .regular), .secondaryLabel)

    override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        backgroundColor = .clear
        selectionStyle = .none
        contentView.addSubview(card)
        card.pin(to: contentView, insets: UIEdgeInsets(top: 5, left: 16, bottom: 5, right: 16))

        pill.setup(font: scaledFont(.caption1, 12, .bold))
        regionBadge.setup(font: scaledFont(.caption1, 12, .semibold))
        regionBadge.textColor = .secondaryLabel
        regionBadge.backgroundColor = .tertiarySystemFill
        latency.font = latency.font.withMonospacedDigits()
        uptime.font = uptime.font.withMonospacedDigits()
        [latency, uptime].forEach { $0.setContentCompressionResistancePriority(.required, for: .horizontal) }

        let top = UIStackView(arrangedSubviews: [name, pill])
        top.alignment = .center
        top.spacing = 8
        metrics.addArrangedSubview(regionBadge)
        metrics.addArrangedSubview(UIView())
        metrics.addArrangedSubview(latency)
        metrics.addArrangedSubview(uptime)
        metrics.alignment = .center
        metrics.spacing = 12

        stack.axis = .vertical
        [top, metrics, updated].forEach { stack.addArrangedSubview($0) }
        stack.isLayoutMarginsRelativeArrangement = true
        card.addSubview(stack)
        stack.pin(to: card)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func configure(_ item: StatusItem, compact: Bool) {
        accessibilityIdentifier = "service-row-\(item.id)"
        name.text = item.service
        pill.text = item.state
        let color = Palette.status(item.state)
        pill.textColor = color
        pill.backgroundColor = color.withAlphaComponent(0.16)
        regionBadge.text = item.region
        latency.text = "\(item.latencyMs) ms"
        let pct = Palette.percent.string(from: NSNumber(value: item.uptimePct)) ?? "\(item.uptimePct)"
        uptime.text = "\(pct)%"
        updated.text = "Updated \(Palette.stamp(item.updatedAt))"
        stack.spacing = compact ? 4 : 10
        stack.directionalLayoutMargins = compact
            ? NSDirectionalEdgeInsets(top: 8, leading: 12, bottom: 8, trailing: 12)
            : NSDirectionalEdgeInsets(top: 18, leading: 16, bottom: 18, trailing: 16)
    }
}

private extension UIFont {
    func withMonospacedDigits() -> UIFont {
        let d = fontDescriptor.addingAttributes([.featureSettings: [[
            UIFontDescriptor.FeatureKey.type: kNumberSpacingType,
            UIFontDescriptor.FeatureKey.selector: kMonospacedNumbersSelector]]])
        return UIFont(descriptor: d, size: 0)
    }
}

final class OverviewViewController: UIViewController, UITableViewDataSource {
    private let table = UITableView(frame: .zero, style: .plain)
    private var kpis: [String: UILabel] = [:]
    private var chips: [String: UIButton] = [:]
    private let refreshButton = UIButton(type: .system)
    private let spinner = UIActivityIndicatorView(style: .medium)
    private let subtitle = makeLabel(scaledFont(.footnote, 13, .regular), .secondaryLabel)
    private let emptyLabel = makeLabel(scaledFont(.body, 16, .regular), .secondaryLabel)
    private var items: [StatusItem] = []

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemGroupedBackground

        let title = makeLabel(scaledFont(.largeTitle, 34, .bold), .label, lines: 1)
        title.text = "PocketLaunch"
        title.adjustsFontSizeToFitWidth = true
        title.minimumScaleFactor = 0.6
        title.accessibilityTraits = .header

        var cfg = UIButton.Configuration.tinted()
        cfg.image = UIImage(systemName: "arrow.clockwise")
        cfg.cornerStyle = .capsule
        refreshButton.configuration = cfg
        refreshButton.accessibilityIdentifier = "btn-refresh"
        refreshButton.accessibilityLabel = "Refresh"
        refreshButton.addAction(UIAction { _ in Store.shared.refresh(manual: true) }, for: .touchUpInside)
        NSLayoutConstraint.activate([
            refreshButton.widthAnchor.constraint(equalToConstant: 44),
            refreshButton.heightAnchor.constraint(equalToConstant: 44),
        ])
        spinner.hidesWhenStopped = true
        spinner.accessibilityIdentifier = "refresh-loading"

        let titles = UIStackView(arrangedSubviews: [title, subtitle])
        titles.axis = .vertical
        titles.spacing = 2
        let header = UIStackView(arrangedSubviews: [titles, spinner, refreshButton])
        header.alignment = .center
        header.spacing = 10

        let kpiRow = UIStackView(arrangedSubviews: [
            makeKPI("operational", "Operational"), makeKPI("degraded", "Degraded"), makeKPI("maintenance", "Maintenance"),
        ])
        kpiRow.distribution = .fillEqually
        kpiRow.spacing = 10

        let chipStack = UIStackView()
        chipStack.spacing = 8
        for region in Store.regions {
            let b = UIButton(type: .system)
            b.accessibilityIdentifier = region == "All" ? "filter-region-all" : "filter-region-\(region)"
            b.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
            b.addAction(UIAction { _ in Store.shared.setRegion(region) }, for: .touchUpInside)
            chips[region] = b
            chipStack.addArrangedSubview(b)
        }
        let chipScroll = UIScrollView()
        chipScroll.showsHorizontalScrollIndicator = false
        chipScroll.addSubview(chipStack)
        chipStack.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            chipStack.topAnchor.constraint(equalTo: chipScroll.contentLayoutGuide.topAnchor),
            chipStack.bottomAnchor.constraint(equalTo: chipScroll.contentLayoutGuide.bottomAnchor),
            chipStack.leadingAnchor.constraint(equalTo: chipScroll.contentLayoutGuide.leadingAnchor),
            chipStack.trailingAnchor.constraint(equalTo: chipScroll.contentLayoutGuide.trailingAnchor),
            chipStack.heightAnchor.constraint(equalTo: chipScroll.frameLayoutGuide.heightAnchor),
        ])

        let top = UIStackView(arrangedSubviews: [header, kpiRow, chipScroll])
        top.axis = .vertical
        top.spacing = 14
        view.addSubview(top)

        table.register(ServiceCell.self, forCellReuseIdentifier: ServiceCell.reuseId)
        table.dataSource = self
        table.separatorStyle = .none
        table.backgroundColor = .clear
        table.rowHeight = UITableView.automaticDimension
        table.estimatedRowHeight = 100
        table.accessibilityIdentifier = "service-list"
        emptyLabel.textAlignment = .center
        table.backgroundView = emptyLabel
        view.addSubview(table)

        top.translatesAutoresizingMaskIntoConstraints = false
        table.translatesAutoresizingMaskIntoConstraints = false
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            top.topAnchor.constraint(equalTo: g.topAnchor, constant: 8),
            top.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16),
            top.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
            table.topAnchor.constraint(equalTo: top.bottomAnchor, constant: 8),
            table.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            table.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            table.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        NotificationCenter.default.addObserver(self, selector: #selector(render), name: Store.didChange, object: nil)
        render()
    }

    private func makeKPI(_ key: String, _ caption: String) -> UIView {
        let card = cardView()
        let bar = UIView()
        bar.backgroundColor = Palette.status(key)
        bar.layer.cornerRadius = 2
        bar.heightAnchor.constraint(equalToConstant: 4).isActive = true
        bar.widthAnchor.constraint(equalToConstant: 24).isActive = true
        let value = makeLabel(scaledFont(.title1, 28, .bold), Palette.status(key), lines: 1)
        value.accessibilityIdentifier = "kpi-\(key)"
        value.accessibilityLabel = nil
        value.adjustsFontSizeToFitWidth = true
        value.minimumScaleFactor = 0.6
        let label = makeLabel(scaledFont(.footnote, 13, .medium), .secondaryLabel, lines: 1)
        label.text = caption
        label.adjustsFontSizeToFitWidth = true
        label.minimumScaleFactor = 0.7
        kpis[key] = value
        let s = UIStackView(arrangedSubviews: [bar, value, label])
        s.axis = .vertical
        s.alignment = .leading
        s.spacing = 4
        card.addSubview(s)
        s.pin(to: card, insets: UIEdgeInsets(top: 12, left: 12, bottom: 12, right: 12))
        return card
    }

    @objc private func render() {
        let s = Store.shared
        let summary = s.payload?.summary
        kpis["operational"]?.text = summary.map { "\($0.operational)" } ?? "—"
        kpis["degraded"]?.text = summary.map { "\($0.degraded)" } ?? "—"
        kpis["maintenance"]?.text = summary.map { "\($0.maintenance)" } ?? "—"

        if let err = s.errorMessage {
            subtitle.text = "⚠︎ \(err)"
            subtitle.textColor = .systemRed
        } else if let p = s.payload {
            subtitle.text = "Updated \(Palette.stamp(p.generatedAt))"
            subtitle.textColor = .secondaryLabel
        } else {
            subtitle.text = "Loading live status…"
            subtitle.textColor = .secondaryLabel
        }
        s.isLoading ? spinner.startAnimating() : spinner.stopAnimating()
        refreshButton.isEnabled = !s.isLoading

        for (region, button) in chips {
            let selected = region == s.region
            var c: UIButton.Configuration = selected ? .filled() : .gray()
            c.title = region
            c.cornerStyle = .capsule
            c.baseForegroundColor = selected ? .white : .label
            c.contentInsets = NSDirectionalEdgeInsets(top: 8, leading: 14, bottom: 8, trailing: 14)
            button.configuration = c
            button.accessibilityTraits = selected ? [.button, .selected] : .button
        }

        items = s.filteredItems
        if s.payload == nil {
            emptyLabel.text = s.errorMessage == nil ? "" : "Status unavailable. Tap refresh to retry."
        } else {
            emptyLabel.text = items.isEmpty ? "No services in \(s.region)" : ""
        }
        table.reloadData()
    }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { items.count }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: ServiceCell.reuseId, for: indexPath) as! ServiceCell
        cell.configure(items[indexPath.row], compact: Store.shared.isCompact)
        return cell
    }
}

// MARK: - Activity

final class ActivityViewController: UIViewController, UITableViewDataSource {
    private let table = UITableView(frame: .zero, style: .insetGrouped)
    private let countLabel = makeLabel(scaledFont(.largeTitle, 40, .bold), .label, lines: 1)
    private let emptyLabel = makeLabel(scaledFont(.body, 16, .regular), .secondaryLabel)

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Activity"
        view.backgroundColor = .systemGroupedBackground

        let caption = makeLabel(scaledFont(.subheadline, 15, .semibold), .secondaryLabel)
        caption.text = "Ping checks this session"
        countLabel.accessibilityIdentifier = "ping-count"
        countLabel.textColor = .tintColor

        var cfg = UIButton.Configuration.filled()
        cfg.title = "Ping Check"
        cfg.image = UIImage(systemName: "dot.radiowaves.left.and.right")
        cfg.imagePadding = 8
        cfg.cornerStyle = .large
        cfg.buttonSize = .large
        let ping = UIButton(configuration: cfg)
        ping.accessibilityIdentifier = "btn-ping-check"
        ping.heightAnchor.constraint(greaterThanOrEqualToConstant: 50).isActive = true
        ping.addAction(UIAction { _ in Store.shared.ping() }, for: .touchUpInside)

        let card = cardView()
        let stack = UIStackView(arrangedSubviews: [caption, countLabel, ping])
        stack.axis = .vertical
        stack.spacing = 10
        stack.setCustomSpacing(16, after: countLabel)
        card.addSubview(stack)
        stack.pin(to: card, insets: UIEdgeInsets(top: 16, left: 16, bottom: 16, right: 16))
        view.addSubview(card)

        table.dataSource = self
        table.register(UITableViewCell.self, forCellReuseIdentifier: "log")
        table.accessibilityIdentifier = "activity-log"
        table.backgroundColor = .clear
        emptyLabel.textAlignment = .center
        emptyLabel.text = "No activity yet"
        table.backgroundView = emptyLabel
        view.addSubview(table)

        card.translatesAutoresizingMaskIntoConstraints = false
        table.translatesAutoresizingMaskIntoConstraints = false
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            card.topAnchor.constraint(equalTo: g.topAnchor, constant: 8),
            card.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16),
            card.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
            table.topAnchor.constraint(equalTo: card.bottomAnchor),
            table.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            table.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            table.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        NotificationCenter.default.addObserver(self, selector: #selector(render), name: Store.didChange, object: nil)
        render()
    }

    @objc private func render() {
        countLabel.text = "\(Store.shared.pingCount)"
        emptyLabel.isHidden = !Store.shared.log.isEmpty
        table.reloadData()
    }

    func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? { "Session Log" }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { Store.shared.log.count }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "log", for: indexPath)
        let log = Store.shared.log
        var c = cell.defaultContentConfiguration()
        c.text = log[log.count - 1 - indexPath.row]
        c.textProperties.font = scaledFont(.subheadline, 15, .regular)
        c.textProperties.adjustsFontForContentSizeCategory = true
        c.textProperties.numberOfLines = 0
        cell.contentConfiguration = c
        cell.selectionStyle = .none
        cell.accessibilityIdentifier = "activity-entry-\(log.count - indexPath.row)"
        return cell
    }
}

// MARK: - Settings

final class SettingsViewController: UITableViewController {
    init() { super.init(style: .insetGrouped) }
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    private let sections = ["Appearance", "Filters", "About / Build Info"]

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Settings"
        tableView.accessibilityIdentifier = "settings-list"
        NotificationCenter.default.addObserver(self, selector: #selector(reload), name: Store.didChange, object: nil)
    }

    @objc private func reload() { tableView.reloadData() }

    override func numberOfSections(in tableView: UITableView) -> Int { sections.count }
    override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? { sections[section] }
    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        [2, 1, 3][section]
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let s = Store.shared
        let cell = UITableViewCell(style: .default, reuseIdentifier: nil)
        cell.selectionStyle = .none
        var c = UIListContentConfiguration.subtitleCell()
        c.textProperties.font = scaledFont(.body, 17, .regular)
        c.secondaryTextProperties.font = scaledFont(.footnote, 13, .regular)
        c.secondaryTextProperties.color = .secondaryLabel
        c.textProperties.adjustsFontForContentSizeCategory = true
        c.secondaryTextProperties.adjustsFontForContentSizeCategory = true

        switch (indexPath.section, indexPath.row) {
        case (0, 0):
            c.text = "Dark Mode"
            c.secondaryText = s.isDark ? "Dark theme active" : "Light theme active"
            c.image = UIImage(systemName: s.isDark ? "moon.fill" : "sun.max.fill")
            cell.accessoryView = makeSwitch("toggle-theme", "Dark Mode", s.isDark) { Store.shared.setDark($0) }
        case (0, 1):
            c.text = "Compact Density"
            c.secondaryText = s.isCompact ? "Compact rows" : "Comfortable rows"
            c.image = UIImage(systemName: "rectangle.compress.vertical")
            cell.accessoryView = makeSwitch("toggle-density", "Compact Density", s.isCompact) { Store.shared.setCompact($0) }
        case (1, 0):
            c.text = "Default Region"
            c.secondaryText = "Applied on launch"
            c.image = UIImage(systemName: "globe")
            cell.accessoryView = makeRegionPicker(current: s.region)
        case (2, 0):
            c.text = "AppBench Season"
            c.image = UIImage(systemName: "flag.checkered")
            let label = makeLabel(scaledFont(.body, 17, .semibold), .secondaryLabel, lines: 1)
            label.text = s.payload?.seasonId ?? (s.errorMessage == nil ? "Loading…" : "Unavailable")
            label.accessibilityIdentifier = "about-season"
            label.sizeToFit()
            cell.accessoryView = label
        case (2, 1):
            c.text = "Fixture URL"
            c.secondaryText = AppBenchEnv.fixtureBaseUrl
            c.secondaryTextProperties.numberOfLines = 0
            c.image = UIImage(systemName: "network")
            cell.accessibilityIdentifier = "about-fixture-url"
        default:
            c.text = "Build"
            c.secondaryText = "01-pocket-launch · spec 1.0.0 · UIKit"
            c.image = UIImage(systemName: "hammer")
        }
        cell.contentConfiguration = c
        return cell
    }

    private func makeSwitch(_ id: String, _ label: String, _ on: Bool, _ handler: @escaping (Bool) -> Void) -> UISwitch {
        let sw = UISwitch()
        sw.isOn = on
        sw.accessibilityIdentifier = id
        sw.accessibilityLabel = label
        sw.addAction(UIAction { action in
            if let sw = action.sender as? UISwitch { handler(sw.isOn) }
        }, for: .valueChanged)
        return sw
    }

    private func makeRegionPicker(current: String) -> UIButton {
        var cfg = UIButton.Configuration.gray()
        cfg.title = current
        cfg.image = UIImage(systemName: "chevron.up.chevron.down")
        cfg.imagePlacement = .trailing
        cfg.imagePadding = 6
        cfg.cornerStyle = .capsule
        let b = UIButton(configuration: cfg)
        b.accessibilityIdentifier = "select-default-region"
        b.accessibilityLabel = "Default Region"
        b.accessibilityValue = current
        b.menu = UIMenu(children: Store.regions.map { region in
            UIAction(title: region, state: region == current ? .on : .off) { _ in Store.shared.setRegion(region) }
        })
        b.showsMenuAsPrimaryAction = true
        b.sizeToFit()
        b.frame.size.height = max(44, b.frame.height)
        return b
    }
}
