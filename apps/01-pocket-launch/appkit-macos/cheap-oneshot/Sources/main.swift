import AppKit
import Foundation

enum AppBenchEnv {
    static var fixtureBaseUrl: String {
        ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747"
    }
    static var runNonce: String {
        ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local"
    }
}

// MARK: - Models
struct Summary: Decodable { var operational: Int; var degraded: Int; var maintenance: Int }
struct ServiceItem: Decodable {
    var id: String; var service: String; var region: String
    var state: String; var latencyMs: Int; var uptimePct: Double; var updatedAt: String
}
struct StatusResponse: Decodable {
    var generatedAt: String; var seasonId: String; var summary: Summary; var items: [ServiceItem]
}

// MARK: - Store
final class Store {
    static let shared = Store()
    var response: StatusResponse?
    var isLoading = false
    var error: String?
    var listeners: [() -> Void] = []
    func fetch() {
        if isLoading { return }
        isLoading = true; error = nil; notify()
        let urlStr = AppBenchEnv.fixtureBaseUrl + "/api/v1/pocket/status"
        guard let url = URL(string: urlStr) else { isLoading = false; error = "bad url"; notify(); return }
        var req = URLRequest(url: url, timeoutInterval: 10)
        req.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        URLSession.shared.dataTask(with: req) { data, _, err in
            DispatchQueue.main.async {
                self.isLoading = false
                if let e = err { self.error = e.localizedDescription }
                else if let d = data {
                    do { self.response = try JSONDecoder().decode(StatusResponse.self, from: d) }
                    catch { self.error = "decode error" }
                }
                self.notify()
            }
        }.resume()
    }
    func notify() { listeners.forEach { $0() } }
}

final class ActivityLog {
    static let shared = ActivityLog()
    var pingCount = 0
    var entries: [String] = ["Session started"]
    var listeners: [() -> Void] = []
    func add(_ s: String) { entries.append(s); listeners.forEach { $0() } }
    func ping() { pingCount += 1; add("Ping check #\(pingCount)"); listeners.forEach { $0() } }
}

// MARK: - Prefs
enum Prefs {
    static var theme: String {
        get { UserDefaults.standard.string(forKey: "PocketLaunchTheme") ?? "light" }
        set { UserDefaults.standard.set(newValue, forKey: "PocketLaunchTheme") }
    }
    static var region: String {
        get { UserDefaults.standard.string(forKey: "PocketLaunchRegion") ?? "All" }
        set { UserDefaults.standard.set(newValue, forKey: "PocketLaunchRegion") }
    }
    static var compact: Bool {
        get { UserDefaults.standard.bool(forKey: "PocketLaunchCompact") }
        set { UserDefaults.standard.set(newValue, forKey: "PocketLaunchCompact") }
    }
    static var isDark: Bool { theme == "dark" }
}

// MARK: - View Controller
final class PocketVC: NSViewController {
    var windowRef: NSWindow?
    var currentTab = "overview"
    var currentFilter: String = Prefs.region

    // overview
    var kpiOp = NSTextField(labelWithString: "0")
    var kpiDeg = NSTextField(labelWithString: "0")
    var kpiMain = NSTextField(labelWithString: "0")
    var genLabel = NSTextField(labelWithString: "—")
    var spinner = NSProgressIndicator()
    var serviceStack = NSStackView()
    var filterButtons: [String: NSButton] = [:]
    // activity
    var pingLabel = NSTextField(labelWithString: "0")
    var logText = NSTextView()
    // settings
    var themeBtn = NSButton()
    var densityBtn = NSButton()
    var regionPop = NSPopUpButton()
    var seasonLabel = NSTextField(labelWithString: "—")
    var fixtureLabel = NSTextField(labelWithString: "")
    var tabBtns: [String: NSButton] = [:]
    var overviewView = NSView()
    var activityView = NSView()
    var settingsView = NSView()

    override func loadView() {
        let root = NSView(frame: NSRect(x: 0, y: 0, width: 1080, height: 720))
        root.setAccessibilityIdentifier("app-root")
        self.view = root
        buildUI()
        Store.shared.listeners.append { [weak self] in self?.refreshFromStore() }
        ActivityLog.shared.listeners.append { [weak self] in self?.refreshActivity() }
    }

    func buildUI() {
        let v = view
        // Tab bar
        let tabBar = NSStackView()
        tabBar.orientation = .horizontal; tabBar.spacing = 8; tabBar.translatesAutoresizingMaskIntoConstraints = false
        v.addSubview(tabBar)
        func mkTab(_ id: String, _ title: String) -> NSButton {
            let b = NSButton(title: title, target: self, action: #selector(tabClicked(_:)))
            b.setAccessibilityIdentifier(id); b.bezelStyle = .rounded; b.translatesAutoresizingMaskIntoConstraints = false
            b.widthAnchor.constraint(equalToConstant: 140).isActive = true
            b.heightAnchor.constraint(equalToConstant: 32).isActive = true
            tabBar.addArrangedSubview(b); tabBtns[id] = b; return b
        }
        mkTab("tab-overview", "Overview"); mkTab("tab-activity", "Activity"); mkTab("tab-settings", "Settings")
        NSLayoutConstraint.activate([
            tabBar.topAnchor.constraint(equalTo: v.topAnchor, constant: 12),
            tabBar.leadingAnchor.constraint(equalTo: v.leadingAnchor, constant: 16),
            tabBar.trailingAnchor.constraint(lessThanOrEqualTo: v.trailingAnchor, constant: -16),
            tabBar.heightAnchor.constraint(equalToConstant: 40)
        ])
        // Container
        let container = NSView(); container.translatesAutoresizingMaskIntoConstraints = false
        v.addSubview(container)
        NSLayoutConstraint.activate([
            container.topAnchor.constraint(equalTo: tabBar.bottomAnchor, constant: 8),
            container.leadingAnchor.constraint(equalTo: v.leadingAnchor),
            container.trailingAnchor.constraint(equalTo: v.trailingAnchor),
            container.bottomAnchor.constraint(equalTo: v.bottomAnchor)
        ])
        for sv in [overviewView, activityView, settingsView] {
            sv.translatesAutoresizingMaskIntoConstraints = false
            container.addSubview(sv)
            NSLayoutConstraint.activate([
                sv.topAnchor.constraint(equalTo: container.topAnchor),
                sv.leadingAnchor.constraint(equalTo: container.leadingAnchor),
                sv.trailingAnchor.constraint(equalTo: container.trailingAnchor),
                sv.bottomAnchor.constraint(equalTo: container.bottomAnchor)
            ])
        }
        buildOverview(); buildActivity(); buildSettings()
        showTab("overview")
    }

    @objc func tabClicked(_ s: NSButton) {
        let id = s.accessibilityIdentifier()
        if id == "tab-overview" { showTab("overview") }
        else if id == "tab-activity" { showTab("activity") }
        else { showTab("settings") }
        ActivityLog.shared.add("Tab switch: \(id)")
    }
    func showTab(_ t: String) {
        currentTab = t
        overviewView.isHidden = t != "overview"
        activityView.isHidden = t != "activity"
        settingsView.isHidden = t != "settings"
    }

    // MARK: Overview
    func buildOverview() {
        let o = overviewView
        let title = NSTextField(labelWithString: "PocketLaunch")
        title.font = .boldSystemFont(ofSize: 24); title.translatesAutoresizingMaskIntoConstraints = false
        o.addSubview(title)
        NSLayoutConstraint.activate([title.topAnchor.constraint(equalTo: o.topAnchor, constant: 8), title.leadingAnchor.constraint(equalTo: o.leadingAnchor, constant: 20)])
        // KPI row
        let kpiStack = NSStackView(); kpiStack.orientation = .horizontal; kpiStack.spacing = 12; kpiStack.translatesAutoresizingMaskIntoConstraints = false
        o.addSubview(kpiStack)
        NSLayoutConstraint.activate([kpiStack.topAnchor.constraint(equalTo: title.bottomAnchor, constant: 10), kpiStack.leadingAnchor.constraint(equalTo: o.leadingAnchor, constant: 20), kpiStack.trailingAnchor.constraint(lessThanOrEqualTo: o.trailingAnchor, constant: -20)])
        func kpi(_ cap: String, _ field: NSTextField, _ id: String) -> NSBox {
            let box = NSBox(); box.title = ""; box.translatesAutoresizingMaskIntoConstraints = false
            box.widthAnchor.constraint(equalToConstant: 180).isActive = true
            box.heightAnchor.constraint(equalToConstant: 64).isActive = true
            let c = NSTextField(labelWithString: cap); c.font = .systemFont(ofSize: 12); c.translatesAutoresizingMaskIntoConstraints = false
            field.font = .boldSystemFont(ofSize: 22); field.translatesAutoresizingMaskIntoConstraints = false
            field.setAccessibilityIdentifier(id)
            let inner = NSView(); inner.translatesAutoresizingMaskIntoConstraints = false
            inner.addSubview(c); inner.addSubview(field)
            box.contentView = inner
            NSLayoutConstraint.activate([c.topAnchor.constraint(equalTo: inner.topAnchor, constant: 6), c.leadingAnchor.constraint(equalTo: inner.leadingAnchor, constant: 10), field.topAnchor.constraint(equalTo: c.bottomAnchor, constant: 2), field.leadingAnchor.constraint(equalTo: inner.leadingAnchor, constant: 10)])
            return box
        }
        kpiOp.setAccessibilityIdentifier("kpi-operational"); kpiDeg.setAccessibilityIdentifier("kpi-degraded"); kpiMain.setAccessibilityIdentifier("kpi-maintenance")
        kpiStack.addArrangedSubview(kpi("Operational", kpiOp, "kpi-operational"))
        kpiStack.addArrangedSubview(kpi("Degraded", kpiDeg, "kpi-degraded"))
        kpiStack.addArrangedSubview(kpi("Maintenance", kpiMain, "kpi-maintenance"))
        // Filters
        let fstack = NSStackView(); fstack.orientation = .horizontal; fstack.spacing = 8; fstack.translatesAutoresizingMaskIntoConstraints = false
        o.addSubview(fstack)
        NSLayoutConstraint.activate([fstack.topAnchor.constraint(equalTo: kpiStack.bottomAnchor, constant: 12), fstack.leadingAnchor.constraint(equalTo: o.leadingAnchor, constant: 20)])
        let regions = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"]
        for r in regions {
            let b = NSButton(title: r, target: self, action: #selector(filterClicked(_:)))
            b.bezelStyle = .rounded; b.translatesAutoresizingMaskIntoConstraints = false
            b.heightAnchor.constraint(equalToConstant: 30).isActive = true
            let aid = r == "All" ? "filter-region-all" : "filter-region-\(r)"
            b.setAccessibilityIdentifier(aid)
            fstack.addArrangedSubview(b); filterButtons[r] = b
        }
        // Refresh row
        let rb = NSButton(title: "Refresh", target: self, action: #selector(doRefresh))
        rb.setAccessibilityIdentifier("btn-refresh"); rb.bezelStyle = .rounded; rb.translatesAutoresizingMaskIntoConstraints = false
        o.addSubview(rb)
        spinner.style = .spinning; spinner.controlSize = .small; spinner.translatesAutoresizingMaskIntoConstraints = false
        o.addSubview(spinner)
        genLabel.font = .systemFont(ofSize: 11); genLabel.translatesAutoresizingMaskIntoConstraints = false
        o.addSubview(genLabel)
        NSLayoutConstraint.activate([
            rb.topAnchor.constraint(equalTo: fstack.bottomAnchor, constant: 10), rb.leadingAnchor.constraint(equalTo: o.leadingAnchor, constant: 20),
            rb.widthAnchor.constraint(equalToConstant: 110), rb.heightAnchor.constraint(equalToConstant: 30),
            spinner.centerYAnchor.constraint(equalTo: rb.centerYAnchor), spinner.leadingAnchor.constraint(equalTo: rb.trailingAnchor, constant: 8),
            genLabel.centerYAnchor.constraint(equalTo: rb.centerYAnchor), genLabel.leadingAnchor.constraint(equalTo: spinner.trailingAnchor, constant: 8)
        ])
        // Service list
        let scroll = NSScrollView(); scroll.setAccessibilityIdentifier("service-list")
        scroll.hasVerticalScroller = true; scroll.translatesAutoresizingMaskIntoConstraints = false
        o.addSubview(scroll)
        serviceStack.orientation = .vertical; serviceStack.spacing = 8; serviceStack.translatesAutoresizingMaskIntoConstraints = false
        scroll.documentView = serviceStack
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: rb.bottomAnchor, constant: 10),
            scroll.leadingAnchor.constraint(equalTo: o.leadingAnchor, constant: 20),
            scroll.trailingAnchor.constraint(equalTo: o.trailingAnchor, constant: -20),
            scroll.bottomAnchor.constraint(equalTo: o.bottomAnchor, constant: -16),
            serviceStack.leadingAnchor.constraint(equalTo: scroll.contentView.leadingAnchor, constant: 4),
            serviceStack.trailingAnchor.constraint(equalTo: scroll.contentView.trailingAnchor, constant: -4),
            serviceStack.topAnchor.constraint(equalTo: scroll.contentView.topAnchor, constant: 4)
        ])
        updateFilterHighlight()
    }

    @objc func filterClicked(_ s: NSButton) {
        let id = s.accessibilityIdentifier()
        var r = "All"
        if id == "filter-region-all" { r = "All" }
        else { r = id.replacingOccurrences(of: "filter-region-", with: "") }
        currentFilter = r; Prefs.region = r
        updateFilterHighlight(); refreshFromStore()
        ActivityLog.shared.add("Filter change: \(r)")
    }
    func updateFilterHighlight() {
        for (r, b) in filterButtons { b.state = (r == currentFilter) ? .on : .off }
        regionPop.selectItem(withTitle: currentFilter)
    }
    @objc func doRefresh() {
        ActivityLog.shared.add("Manual refresh")
        Store.shared.fetch()
    }

    func refreshFromStore() {
        DispatchQueue.main.async {
            let s = Store.shared
            if s.isLoading { self.spinner.startAnimation(nil) } else { self.spinner.stopAnimation(nil) }
            if let r = s.response {
                self.kpiOp.stringValue = "\(r.summary.operational)"
                self.kpiDeg.stringValue = "\(r.summary.degraded)"
                self.kpiMain.stringValue = "\(r.summary.maintenance)"
                self.genLabel.stringValue = "Generated: \(r.generatedAt)"
                self.seasonLabel.stringValue = r.seasonId
                self.rebuildRows(items: r.items)
            } else if let e = s.error {
                self.genLabel.stringValue = "Error: \(e)"
            }
        }
    }

    func rebuildRows(items: [ServiceItem]) {
        for v in serviceStack.arrangedSubviews { serviceStack.removeArrangedSubview(v); v.removeFromSuperview() }
        let filtered = currentFilter == "All" ? items : items.filter { $0.region == currentFilter }
        let compact = Prefs.compact
        for it in filtered {
            let row = NSBox(); row.setAccessibilityIdentifier("service-row-\(it.id)")
            row.translatesAutoresizingMaskIntoConstraints = false
            row.heightAnchor.constraint(equalToConstant: compact ? 56 : 78).isActive = true
            let name = NSTextField(labelWithString: it.service); name.font = .boldSystemFont(ofSize: 13); name.translatesAutoresizingMaskIntoConstraints = false
            let region = NSTextField(labelWithString: it.region); region.font = .systemFont(ofSize: 11); region.translatesAutoresizingMaskIntoConstraints = false
            let pill = NSTextField(labelWithString: it.state); pill.font = .boldSystemFont(ofSize: 11)
            pill.isBezeled = true; pill.isEditable = false; pill.drawsBackground = true; pill.translatesAutoresizingMaskIntoConstraints = false
            pill.textColor = .white
            if it.state == "operational" { pill.backgroundColor = NSColor(red: 0.13, green: 0.55, blue: 0.25, alpha: 1) }
            else if it.state == "degraded" { pill.backgroundColor = NSColor(red: 0.75, green: 0.5, blue: 0.05, alpha: 1) }
            else { pill.backgroundColor = NSColor(red: 0.55, green: 0.2, blue: 0.2, alpha: 1) }
            let lat = NSTextField(labelWithString: "\(it.latencyMs) ms"); lat.font = .systemFont(ofSize: 12); lat.translatesAutoresizingMaskIntoConstraints = false
            let up = NSTextField(labelWithString: String(format: "%.2f%%", it.uptimePct)); up.font = .systemFont(ofSize: 12); up.translatesAutoresizingMaskIntoConstraints = false
            let upd = NSTextField(labelWithString: it.updatedAt); upd.font = .systemFont(ofSize: 10); upd.textColor = .secondaryLabelColor; upd.translatesAutoresizingMaskIntoConstraints = false
            let inner = NSView(); inner.translatesAutoresizingMaskIntoConstraints = false
            for vv in [name, region, pill, lat, up, upd] { inner.addSubview(vv) }
            row.contentView = inner
            NSLayoutConstraint.activate([
                name.leadingAnchor.constraint(equalTo: inner.leadingAnchor, constant: 10), name.topAnchor.constraint(equalTo: inner.topAnchor, constant: 6), name.widthAnchor.constraint(equalToConstant: 200),
                region.leadingAnchor.constraint(equalTo: name.trailingAnchor, constant: 8), region.centerYAnchor.constraint(equalTo: name.centerYAnchor), region.widthAnchor.constraint(equalToConstant: 110),
                pill.leadingAnchor.constraint(equalTo: region.trailingAnchor, constant: 8), pill.centerYAnchor.constraint(equalTo: name.centerYAnchor), pill.widthAnchor.constraint(equalToConstant: 100),
                lat.leadingAnchor.constraint(equalTo: inner.leadingAnchor, constant: 10), lat.topAnchor.constraint(equalTo: name.bottomAnchor, constant: 2),
                up.leadingAnchor.constraint(equalTo: lat.trailingAnchor, constant: 12), up.centerYAnchor.constraint(equalTo: lat.centerYAnchor),
                upd.leadingAnchor.constraint(equalTo: up.trailingAnchor, constant: 12), upd.centerYAnchor.constraint(equalTo: lat.centerYAnchor)
            ])
            serviceStack.addArrangedSubview(row)
        }
        serviceStack.layoutSubtreeIfNeeded()
    }

    // MARK: Activity
    func buildActivity() {
        let a = activityView
        let t = NSTextField(labelWithString: "Activity"); t.font = .boldSystemFont(ofSize: 20); t.translatesAutoresizingMaskIntoConstraints = false
        a.addSubview(t)
        NSLayoutConstraint.activate([t.topAnchor.constraint(equalTo: a.topAnchor, constant: 8), t.leadingAnchor.constraint(equalTo: a.leadingAnchor, constant: 20)])
        let pb = NSButton(title: "Ping Check", target: self, action: #selector(doPing))
        pb.setAccessibilityIdentifier("btn-ping-check"); pb.bezelStyle = .rounded; pb.translatesAutoresizingMaskIntoConstraints = false
        a.addSubview(pb)
        pingLabel.setAccessibilityIdentifier("ping-count"); pingLabel.font = .boldSystemFont(ofSize: 18); pingLabel.translatesAutoresizingMaskIntoConstraints = false
        a.addSubview(pingLabel)
        NSLayoutConstraint.activate([
            pb.topAnchor.constraint(equalTo: t.bottomAnchor, constant: 12), pb.leadingAnchor.constraint(equalTo: a.leadingAnchor, constant: 20),
            pb.widthAnchor.constraint(equalToConstant: 130), pb.heightAnchor.constraint(equalToConstant: 32),
            pingLabel.centerYAnchor.constraint(equalTo: pb.centerYAnchor), pingLabel.leadingAnchor.constraint(equalTo: pb.trailingAnchor, constant: 12)
        ])
        let scroll = NSScrollView(); scroll.hasVerticalScroller = true; scroll.translatesAutoresizingMaskIntoConstraints = false
        a.addSubview(scroll)
        logText.isEditable = false; logText.font = .systemFont(ofSize: 12)
        scroll.documentView = logText
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: pb.bottomAnchor, constant: 12),
            scroll.leadingAnchor.constraint(equalTo: a.leadingAnchor, constant: 20),
            scroll.trailingAnchor.constraint(equalTo: a.trailingAnchor, constant: -20),
            scroll.bottomAnchor.constraint(equalTo: a.bottomAnchor, constant: -16),
            scroll.heightAnchor.constraint(equalToConstant: 400)
        ])
        refreshActivity()
    }
    @objc func doPing() { ActivityLog.shared.ping() }
    func refreshActivity() {
        DispatchQueue.main.async {
            self.pingLabel.stringValue = "\(ActivityLog.shared.pingCount)"
            self.logText.string = ActivityLog.shared.entries.joined(separator: "\n")
            self.logText.scrollToEndOfDocument(nil)
        }
    }

    // MARK: Settings
    func buildSettings() {
        let s = settingsView
        let t = NSTextField(labelWithString: "Settings"); t.font = .boldSystemFont(ofSize: 20); t.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(t)
        NSLayoutConstraint.activate([t.topAnchor.constraint(equalTo: s.topAnchor, constant: 8), t.leadingAnchor.constraint(equalTo: s.leadingAnchor, constant: 20)])
        // Theme
        let tl = NSTextField(labelWithString: "Appearance (Light / Dark)"); tl.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(tl)
        themeBtn = NSButton(title: Prefs.isDark ? "Dark ✓ — Switch to Light" : "Light — Switch to Dark", target: self, action: #selector(toggleTheme))
        themeBtn.setAccessibilityIdentifier("toggle-theme"); themeBtn.setButtonType(.switch); themeBtn.state = Prefs.isDark ? .on : .off
        themeBtn.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(themeBtn)
        NSLayoutConstraint.activate([
            tl.topAnchor.constraint(equalTo: t.bottomAnchor, constant: 16), tl.leadingAnchor.constraint(equalTo: s.leadingAnchor, constant: 20),
            themeBtn.topAnchor.constraint(equalTo: tl.bottomAnchor, constant: 4), themeBtn.leadingAnchor.constraint(equalTo: s.leadingAnchor, constant: 20),
            themeBtn.heightAnchor.constraint(equalToConstant: 30)
        ])
        // Region picker
        let rl = NSTextField(labelWithString: "Default Region"); rl.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(rl)
        regionPop = NSPopUpButton(); regionPop.setAccessibilityIdentifier("select-default-region")
        regionPop.addItems(withTitles: ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"])
        regionPop.selectItem(withTitle: currentFilter); regionPop.target = self; regionPop.action = #selector(regionPicked)
        regionPop.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(regionPop)
        NSLayoutConstraint.activate([
            rl.topAnchor.constraint(equalTo: themeBtn.bottomAnchor, constant: 16), rl.leadingAnchor.constraint(equalTo: s.leadingAnchor, constant: 20),
            regionPop.topAnchor.constraint(equalTo: rl.bottomAnchor, constant: 4), regionPop.leadingAnchor.constraint(equalTo: s.leadingAnchor, constant: 20),
            regionPop.widthAnchor.constraint(equalToConstant: 220), regionPop.heightAnchor.constraint(equalToConstant: 30)
        ])
        // Density
        let dl = NSTextField(labelWithString: "Density (Compact / Comfortable)"); dl.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(dl)
        densityBtn = NSButton(title: Prefs.compact ? "Compact ✓" : "Comfortable", target: self, action: #selector(toggleDensity))
        densityBtn.setAccessibilityIdentifier("toggle-density"); densityBtn.setButtonType(.switch); densityBtn.state = Prefs.compact ? .on : .off
        densityBtn.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(densityBtn)
        NSLayoutConstraint.activate([
            dl.topAnchor.constraint(equalTo: regionPop.bottomAnchor, constant: 16), dl.leadingAnchor.constraint(equalTo: s.leadingAnchor, constant: 20),
            densityBtn.topAnchor.constraint(equalTo: dl.bottomAnchor, constant: 4), densityBtn.leadingAnchor.constraint(equalTo: s.leadingAnchor, constant: 20)
        ])
        // About
        let al = NSTextField(labelWithString: "About / Build Info"); al.font = .boldSystemFont(ofSize: 14); al.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(al)
        seasonLabel.setAccessibilityIdentifier("about-season"); seasonLabel.font = .systemFont(ofSize: 13); seasonLabel.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(seasonLabel)
        fixtureLabel.stringValue = AppBenchEnv.fixtureBaseUrl; fixtureLabel.font = .systemFont(ofSize: 12); fixtureLabel.textColor = .secondaryLabelColor; fixtureLabel.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(fixtureLabel)
        NSLayoutConstraint.activate([
            al.topAnchor.constraint(equalTo: densityBtn.bottomAnchor, constant: 20), al.leadingAnchor.constraint(equalTo: s.leadingAnchor, constant: 20),
            seasonLabel.topAnchor.constraint(equalTo: al.bottomAnchor, constant: 4), seasonLabel.leadingAnchor.constraint(equalTo: s.leadingAnchor, constant: 20),
            fixtureLabel.topAnchor.constraint(equalTo: seasonLabel.bottomAnchor, constant: 4), fixtureLabel.leadingAnchor.constraint(equalTo: s.leadingAnchor, constant: 20)
        ])
        if let r = Store.shared.response { seasonLabel.stringValue = "AppBench Season: \(r.seasonId)" }
        else { seasonLabel.stringValue = "AppBench Season: loading…" }
    }
    @objc func toggleTheme() {
        Prefs.theme = Prefs.isDark ? "light" : "dark"
        themeBtn.state = Prefs.isDark ? .on : .off
        themeBtn.title = Prefs.isDark ? "Dark ✓ — Switch to Light" : "Light — Switch to Dark"
        windowRef?.appearance = Prefs.isDark ? NSAppearance(named: .darkAqua) : NSAppearance(named: .aqua)
        ActivityLog.shared.add("Theme toggle: \(Prefs.theme)")
    }
    @objc func toggleDensity() {
        Prefs.compact.toggle()
        densityBtn.state = Prefs.compact ? .on : .off
        densityBtn.title = Prefs.compact ? "Compact ✓" : "Comfortable"
        if let r = Store.shared.response { rebuildRows(items: r.items) }
        ActivityLog.shared.add("Density toggle: \(Prefs.compact ? "compact" : "comfortable")")
    }
    @objc func regionPicked() {
        let r = regionPop.titleOfSelectedItem ?? "All"
        currentFilter = r; Prefs.region = r
        updateFilterHighlight(); refreshFromStore()
        ActivityLog.shared.add("Default region: \(r)")
    }
    func applyThemeToWindow() {
        windowRef?.appearance = Prefs.isDark ? NSAppearance(named: .darkAqua) : NSAppearance(named: .aqua)
    }
}

// MARK: - App Delegate
final class AppDelegate: NSObject, NSApplicationDelegate {
    var windows: [NSWindow] = []
    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        Store.shared.fetch()
        openNewWindow()
    }
    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); main.addItem(appItem)
        let appMenu = NSMenu(); appItem.submenu = appMenu
        appMenu.addItem(NSMenuItem(title: "Quit", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        let fileItem = NSMenuItem(); fileItem.title = "File"; main.addItem(fileItem)
        let fileMenu = NSMenu(title: "File"); fileItem.submenu = fileMenu
        let nw = NSMenuItem(title: "New Window", action: #selector(newWindowAction), keyEquivalent: "n")
        nw.target = self; fileMenu.addItem(nw)
        NSApp.mainMenu = main
    }
    @objc func newWindowAction() { openNewWindow() }
    func openNewWindow() {
        if windows.filter({ $0.isVisible }).count >= 3 { return }
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1080, height: 720),
            styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        w.title = "PocketLaunch"
        let vc = PocketVC()
        vc.loadView()
        vc.windowRef = w
        vc.applyThemeToWindow()
        w.contentViewController = vc
        w.center(); w.makeKeyAndOrderFront(nil)
        windows.append(w)
        // cleanup closed
        windows = windows.filter { $0.isVisible || $0 == w }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
