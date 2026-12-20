import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool { true }
    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: "Default", sessionRole: connectingSceneSession.role)
        c.delegateClass = SceneDelegate.self
        return c
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let ws = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: ws)
        let tabs = MainTabs()
        w.rootViewController = tabs
        w.overrideUserInterfaceStyle = PocketStore.shared.isDark ? .dark : .light
        self.window = w
        w.makeKeyAndVisible()
    }
}

enum AppBenchEnv {
    static var fixtureBaseUrl: String { ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747" }
    static var runNonce: String { ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local" }
}

// MARK: Models
struct Summary: Codable { var operational: Int = 0; var degraded: Int = 0; var maintenance: Int = 0 }
struct ServiceItem: Codable {
    var id: String; var service: String; var region: String; var state: String
    var latencyMs: Int; var uptimePct: Double; var updatedAt: String
}
struct StatusResponse: Codable {
    var generatedAt: String; var seasonId: String; var summary: Summary; var items: [ServiceItem]
}

// MARK: Store
final class PocketStore {
    static let shared = PocketStore()
    static let regions = ["All","us-west-2","us-east-1","eu-central-1","ap-northeast-1"]
    var items: [ServiceItem] = []
    var summary = Summary()
    var seasonId = "—"
    var generatedAt = ""
    var regionFilter: String
    var isDark: Bool
    var compact: Bool
    var pingCount = 0
    var logs: [String] = ["Session started"]
    var onUpdate: (() -> Void)?
    init() {
        let d = UserDefaults.standard
        isDark = (d.string(forKey: "pl_theme") ?? "light") == "dark"
        compact = d.bool(forKey: "pl_density")
        let def = d.string(forKey: "pl_region") ?? "All"
        regionFilter = def
    }
    var filtered: [ServiceItem] {
        regionFilter == "All" ? items : items.filter { $0.region == regionFilter }
    }
    func log(_ s: String) { logs.append(s); onUpdate?() }
    func fetch(done: (() -> Void)? = nil) {
        guard let url = URL(string: AppBenchEnv.fixtureBaseUrl + "/api/v1/pocket/status") else { done?(); return }
        var req = URLRequest(url: url, timeoutInterval: 15)
        req.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        URLSession.shared.dataTask(with: req) { data, _, _ in
            defer { DispatchQueue.main.async { self.onUpdate?(); done?() } }
            guard let data = data, let r = try? JSONDecoder().decode(StatusResponse.self, from: data) else { return }
            self.items = r.items; self.summary = r.summary; self.seasonId = r.seasonId; self.generatedAt = r.generatedAt
        }.resume()
    }
    func applyTheme() {
        UserDefaults.standard.set(isDark ? "dark" : "light", forKey: "pl_theme")
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.windows.first }.forEach { $0.overrideUserInterfaceStyle = isDark ? .dark : .light }
    }
}

// MARK: Tabs
final class MainTabs: UITabBarController, UITabBarControllerDelegate {
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.accessibilityIdentifier = "app-root"
        let o = OverviewVC(); o.tabBarItem = UITabBarItem(title: "Overview", image: nil, tag: 0)
        o.tabBarItem.accessibilityIdentifier = "tab-overview"
        let a = ActivityVC(); a.tabBarItem = UITabBarItem(title: "Activity", image: nil, tag: 1)
        a.tabBarItem.accessibilityIdentifier = "tab-activity"
        let s = SettingsVC(); s.tabBarItem = UITabBarItem(title: "Settings", image: nil, tag: 2)
        s.tabBarItem.accessibilityIdentifier = "tab-settings"
        viewControllers = [UINavigationController(rootViewController: o), UINavigationController(rootViewController: a), UINavigationController(rootViewController: s)]
        delegate = self
    }
    func tabBarController(_ t: UITabBarController, didSelect vc: UIViewController) {
        let names = ["Overview","Activity","Settings"]
        PocketStore.shared.log("Tab switch → \(names[max(0,min(2,t.selectedIndex))])")
    }
}

// MARK: Overview
final class OverviewVC: UIViewController {
    let kpiOp = UILabel(), kpiDeg = UILabel(), kpiMain = UILabel()
    let genLabel = UILabel()
    let spinner = UIActivityIndicatorView(style: .medium)
    let chipStack = UIStackView(), listStack = UIStackView()
    let scroll = UIScrollView()
    override func viewDidLoad() {
        super.viewDidLoad()
        title = "PocketLaunch"; view.backgroundColor = .systemBackground
        PocketStore.shared.onUpdate = { [weak self] in self?.render() }
        build(); refresh()
        PocketStore.shared.log("Overview opened")
    }
    func build() {
        let title = UILabel(); title.text = "PocketLaunch"; title.font = .boldSystemFont(ofSize: 28)
        kpiOp.accessibilityIdentifier = "kpi-operational"; kpiDeg.accessibilityIdentifier = "kpi-degraded"; kpiMain.accessibilityIdentifier = "kpi-maintenance"
        for l in [kpiOp,kpiDeg,kpiMain] { l.font = .boldSystemFont(ofSize: 22); l.textAlignment = .center }
        let kpiRow = UIStackView(); kpiRow.axis = .horizontal; kpiRow.distribution = .fillEqually; kpiRow.spacing = 8
        kpiRow.addArrangedSubview(kpiCard(t: "Operational", v: kpiOp)); kpiRow.addArrangedSubview(kpiCard(t: "Degraded", v: kpiDeg)); kpiRow.addArrangedSubview(kpiCard(t: "Maintenance", v: kpiMain))
        chipStack.axis = .horizontal; chipStack.spacing = 8
        let chipScroll = UIScrollView(); chipScroll.showsHorizontalScrollIndicator = false; chipScroll.addSubview(chipStack)
        chipStack.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([chipStack.topAnchor.constraint(equalTo: chipScroll.topAnchor),chipStack.bottomAnchor.constraint(equalTo: chipScroll.bottomAnchor),chipStack.leadingAnchor.constraint(equalTo: chipScroll.leadingAnchor),chipStack.trailingAnchor.constraint(equalTo: chipScroll.trailingAnchor),chipScroll.heightAnchor.constraint(equalToConstant: 48)])
        for r in PocketStore.regions {
            let b = UIButton(type: .system); b.setTitle(r, for: .normal)
            b.layer.cornerRadius = 16; b.layer.borderWidth = 1; b.layer.borderColor = UIColor.systemBlue.cgColor
            b.contentEdgeInsets = UIEdgeInsets(top: 8, left: 14, bottom: 8, right: 14)
            b.accessibilityIdentifier = r == "All" ? "filter-region-all" : "filter-region-\(r)"
            b.addAction(UIAction { [weak self] _ in self?.setFilter(r) }, for: .touchUpInside)
            chipStack.addArrangedSubview(b)
        }
        let ref = UIButton(type: .system); ref.setTitle("Refresh", for: .normal); ref.accessibilityIdentifier = "btn-refresh"
        ref.addAction(UIAction { [weak self] _ in self?.refresh() }, for: .touchUpInside)
        let refRow = UIStackView(arrangedSubviews: [ref, spinner]); refRow.spacing = 8
        genLabel.font = .systemFont(ofSize: 12); genLabel.textColor = .secondaryLabel; genLabel.numberOfLines = 0
        listStack.axis = .vertical; listStack.spacing = 8; listStack.accessibilityIdentifier = "service-list"
        scroll.translatesAutoresizingMaskIntoConstraints = false
        let content = UIStackView(arrangedSubviews: [title, kpiRow, chipScroll, refRow, genLabel, listStack])
        content.axis = .vertical; content.spacing = 12; content.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(scroll); scroll.addSubview(content)
        NSLayoutConstraint.activate([scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 12),scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -12),scroll.bottomAnchor.constraint(equalTo: view.bottomAnchor),content.topAnchor.constraint(equalTo: scroll.topAnchor, constant: 8),content.leadingAnchor.constraint(equalTo: scroll.leadingAnchor),content.trailingAnchor.constraint(equalTo: scroll.trailingAnchor),content.bottomAnchor.constraint(equalTo: scroll.bottomAnchor),content.widthAnchor.constraint(equalTo: scroll.widthAnchor)])
    }
    func kpiCard(t: String, v: UILabel) -> UIView {
        let c = UIView(); c.backgroundColor = .secondarySystemBackground; c.layer.cornerRadius = 12
        let l = UILabel(); l.text = t; l.font = .systemFont(ofSize: 12); l.textColor = .secondaryLabel; l.textAlignment = .center
        let s = UIStackView(arrangedSubviews: [v, l]); s.axis = .vertical; s.spacing = 2
        s.translatesAutoresizingMaskIntoConstraints = false; c.addSubview(s)
        NSLayoutConstraint.activate([s.topAnchor.constraint(equalTo: c.topAnchor, constant: 10),s.bottomAnchor.constraint(equalTo: c.bottomAnchor, constant: -10),s.leadingAnchor.constraint(equalTo: c.leadingAnchor, constant: 6),s.trailingAnchor.constraint(equalTo: c.trailingAnchor, constant: -6)])
        return c
    }
    func setFilter(_ r: String) {
        PocketStore.shared.regionFilter = r
        PocketStore.shared.log("Filter → \(r)")
        render()
    }
    func refresh() {
        spinner.startAnimating()
        PocketStore.shared.log("Manual refresh")
        PocketStore.shared.fetch { [weak self] in self?.spinner.stopAnimating(); self?.render() }
    }
    func render() {
        let s = PocketStore.shared
        kpiOp.text = "\(s.summary.operational)"; kpiDeg.text = "\(s.summary.degraded)"; kpiMain.text = "\(s.summary.maintenance)"
        genLabel.text = s.generatedAt.isEmpty ? "Loading…" : "Updated: \(s.generatedAt) • Season \(s.seasonId)"
        for v in chipStack.arrangedSubviews { if let b = v as? UIButton { let on = b.title(for: .normal) == s.regionFilter; b.backgroundColor = on ? .systemBlue : .clear; b.setTitleColor(on ? .white : .systemBlue, for: .normal) } }
        for v in listStack.arrangedSubviews { v.removeFromSuperview() }
        let pad: CGFloat = s.compact ? 6 : 14
        for it in s.filtered {
            let card = UIView(); card.backgroundColor = .secondarySystemBackground; card.layer.cornerRadius = 10
            card.accessibilityIdentifier = "service-row-\(it.id)"
            let name = UILabel(); name.text = it.service; name.font = .boldSystemFont(ofSize: 16); name.numberOfLines = 0
            let region = UILabel(); region.text = it.region; region.font = .systemFont(ofSize: 12); region.textColor = .secondaryLabel
            let pill = UILabel(); pill.text = " \(it.state) "; pill.font = .boldSystemFont(ofSize: 12); pill.layer.cornerRadius = 8; pill.clipsToBounds = true; pill.textColor = .white
            pill.backgroundColor = it.state == "operational" ? .systemGreen : (it.state == "degraded" ? .systemOrange : .systemRed)
            let meta = UILabel(); meta.text = "\(it.latencyMs) ms • \(it.uptimePct)% • \(it.updatedAt)"; meta.font = .systemFont(ofSize: 12); meta.textColor = .secondaryLabel; meta.numberOfLines = 0
            let top = UIStackView(arrangedSubviews: [name, pill]); top.axis = .horizontal; top.spacing = 8; top.alignment = .center
            let col = UIStackView(arrangedSubviews: [top, region, meta]); col.axis = .vertical; col.spacing = 4
            col.translatesAutoresizingMaskIntoConstraints = false; card.addSubview(col)
            NSLayoutConstraint.activate([col.topAnchor.constraint(equalTo: card.topAnchor, constant: pad),col.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -pad),col.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 12),col.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -12)])
            listStack.addArrangedSubview(card)
        }
    }
}

// MARK: Activity
final class ActivityVC: UIViewController {
    let countLabel = UILabel(), logStack = UIStackView()
    override func viewDidLoad() {
        super.viewDidLoad(); title = "Activity"; view.backgroundColor = .systemBackground
        PocketStore.shared.onUpdate = nil
        let scroll = UIScrollView(); scroll.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(scroll)
        NSLayoutConstraint.activate([scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),scroll.bottomAnchor.constraint(equalTo: view.bottomAnchor)])
        let content = UIStackView(); content.axis = .vertical; content.spacing = 12; content.translatesAutoresizingMaskIntoConstraints = false
        scroll.addSubview(content)
        NSLayoutConstraint.activate([content.topAnchor.constraint(equalTo: scroll.topAnchor, constant: 12),content.leadingAnchor.constraint(equalTo: scroll.leadingAnchor),content.trailingAnchor.constraint(equalTo: scroll.trailingAnchor),content.bottomAnchor.constraint(equalTo: scroll.bottomAnchor),content.widthAnchor.constraint(equalTo: scroll.widthAnchor)])
        countLabel.accessibilityIdentifier = "ping-count"; countLabel.font = .boldSystemFont(ofSize: 24); countLabel.text = "0"
        let ping = UIButton(type: .system); ping.setTitle("Ping Check", for: .normal); ping.accessibilityIdentifier = "btn-ping-check"
        ping.backgroundColor = .systemBlue; ping.setTitleColor(.white, for: .normal); ping.layer.cornerRadius = 10
        ping.heightAnchor.constraint(equalToConstant: 48).isActive = true
        ping.addAction(UIAction { [weak self] _ in
            PocketStore.shared.pingCount += 1
            PocketStore.shared.log("Ping check #\(PocketStore.shared.pingCount)")
            self?.render()
        }, for: .touchUpInside)
        logStack.axis = .vertical; logStack.spacing = 6
        content.addArrangedSubview(countLabel); content.addArrangedSubview(ping); content.addArrangedSubview(logStack)
    }
    override func viewWillAppear(_ animated: Bool) { super.viewWillAppear(animated); render(); PocketStore.shared.log("Activity opened") }
    func render() {
        countLabel.text = "\(PocketStore.shared.pingCount)"
        for v in logStack.arrangedSubviews { v.removeFromSuperview() }
        for e in PocketStore.shared.logs.suffix(50) {
            let l = UILabel(); l.text = "• \(e)"; l.font = .systemFont(ofSize: 14); l.numberOfLines = 0
            logStack.addArrangedSubview(l)
        }
    }
}

// MARK: Settings
final class SettingsVC: UIViewController {
    let themeSwitch = UISwitch(), densitySwitch = UISwitch(), seasonLabel = UILabel(), seg = UISegmentedControl()
    override func viewDidLoad() {
        super.viewDidLoad(); title = "Settings"; view.backgroundColor = .systemBackground
        let s = PocketStore.shared
        themeSwitch.accessibilityIdentifier = "toggle-theme"; themeSwitch.isOn = s.isDark
        densitySwitch.accessibilityIdentifier = "toggle-density"; densitySwitch.isOn = s.compact
        themeSwitch.addAction(UIAction { _ in
            s.isDark.toggle(); s.applyTheme(); s.log("Theme → \(s.isDark ? "dark" : "light")")
        }, for: .valueChanged)
        densitySwitch.addAction(UIAction { [weak self] _ in
            s.compact = (self?.densitySwitch.isOn ?? false)
            UserDefaults.standard.set(s.compact, forKey: "pl_density")
            s.log("Density → \(s.compact ? "compact" : "comfortable")")
        }, for: .valueChanged)
        for (i, r) in PocketStore.regions.enumerated() { seg.insertSegment(withTitle: r, at: i, animated: false) }
        seg.accessibilityIdentifier = "select-default-region"
        seg.selectedSegmentIndex = max(0, PocketStore.regions.firstIndex(of: UserDefaults.standard.string(forKey: "pl_region") ?? "All") ?? 0)
        seg.addAction(UIAction { [weak self] _ in
            guard let self = self else { return }
            let r = PocketStore.regions[self.seg.selectedSegmentIndex]
            UserDefaults.standard.set(r, forKey: "pl_region")
            PocketStore.shared.regionFilter = r; PocketStore.shared.log("Default region → \(r)")
        }, for: .valueChanged)
        seasonLabel.accessibilityIdentifier = "about-season"
        let urlLabel = UILabel(); urlLabel.text = AppBenchEnv.fixtureBaseUrl; urlLabel.font = .systemFont(ofSize: 12); urlLabel.textColor = .secondaryLabel; urlLabel.numberOfLines = 0
        func row(_ t: String, _ c: UIView) -> UIStackView {
            let l = UILabel(); l.text = t; l.font = .systemFont(ofSize: 16)
            let st = UIStackView(arrangedSubviews: [l, c]); st.axis = .horizontal; st.distribution = .equalSpacing; st.alignment = .center
            return st
        }
        let stack = UIStackView(arrangedSubviews: [row("Dark Theme", themeSwitch), row("Compact Density", densitySwitch), UILabel(), seg, seasonLabel, urlLabel])
        // replace placeholder label with section header
        (stack.arrangedSubviews[2] as? UILabel)?.text = "Default Region"
        stack.axis = .vertical; stack.spacing = 16; stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 20),stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16)])
    }
    override func viewWillAppear(_ animated: Bool) { super.viewWillAppear(animated); seasonLabel.text = "AppBench Season: \(PocketStore.shared.seasonId)"; PocketStore.shared.log("Settings opened") }
}
