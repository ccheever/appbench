import AppKit

final class ShellController: NSObject, NSWindowDelegate, NSTableViewDataSource, NSTableViewDelegate {
    let window: NSWindow
    var onClose: ((ShellController) -> Void)?
    private let store = Store.shared
    private var region: String
    private var rows: [StatusItem] = []
    private var tabs: [NSButton] = [], panes: [NSView] = [], chips: [NSButton] = []
    private let kpiOp = label("–"), kpiDeg = label("–"), kpiMaint = label("–")
    private let generated = label("", 12, .regular, Palette.secondary)
    private let errorLabel = label("", 12, .medium, Palette.error)
    private let countLabel = label("", 12, .regular, Palette.secondary)
    private let table = NSTableView()
    private let spinner = NSProgressIndicator()
    private var refreshBtn: NSButton!
    private let pingLabel = label("0", 24, .semibold)
    private var logView: NSTextView!
    private let themeSwitch = NSSwitch(), densitySwitch = NSSwitch()
    private let regionPopup = NSPopUpButton(frame: .zero, pullsDown: false)
    private let season = label("–", 13, .semibold)
    private let aboutGenerated = label("–")
    private static let tabNames = ["Overview", "Activity", "Settings"]
    private static let rowID = NSUserInterfaceItemIdentifier("svcRow")

    override init() {
        region = Store.shared.defaultRegion
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 900, height: 740),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        super.init()
        window.title = "PocketLaunch"
        window.minSize = NSSize(width: 760, height: 580)
        window.isReleasedWhenClosed = false
        window.backgroundColor = Palette.windowBg
        window.delegate = self
        window.contentView = buildRoot()
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(dataChanged), name: .storeData, object: nil)
        nc.addObserver(self, selector: #selector(activityChanged), name: .storeActivity, object: nil)
        nc.addObserver(self, selector: #selector(settingsChanged), name: .storeSettings, object: nil)
        settingsChanged()
        dataChanged()
        activityChanged()
    }

    func windowWillClose(_ notification: Notification) {
        NotificationCenter.default.removeObserver(self)
        onClose?(self)
    }

    // MARK: Build

    private func buildRoot() -> NSView {
        let root = NSView()
        root.setAccessibilityElement(true)
        root.setAccessibilityRole(.group)
        root.setAccessibilityIdentifier("app-root")
        var t: [NSButton] = []
        for (i, n) in Self.tabNames.enumerated() {
            let b = NSButton(title: n, target: self, action: #selector(tabClicked(_:)))
            b.setButtonType(.pushOnPushOff); b.bezelStyle = .recessed; b.controlSize = .large; b.tag = i
            b.setAccessibilityIdentifier("tab-\(n.lowercased())")
            t.append(b)
        }
        tabs = t
        let bar = hstack(tabs, 8)
        let container = NSView()
        panes = [overviewPane(), activityPane(), settingsPane()]
        for p in panes { pin(p, container) }
        for v in [bar, container] { v.translatesAutoresizingMaskIntoConstraints = false; root.addSubview(v) }
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: root.topAnchor, constant: 14),
            bar.centerXAnchor.constraint(equalTo: root.centerXAnchor),
            container.topAnchor.constraint(equalTo: bar.bottomAnchor, constant: 6),
            container.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            container.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            container.bottomAnchor.constraint(equalTo: root.bottomAnchor),
        ])
        select(0, log: false)
        return root
    }

    private func wrap(_ s: NSStackView, fill: Bool) -> NSView {
        let v = NSView(); pin(s, v, 22, bottom: fill); return v
    }

    private func kpiCard(_ title: String, _ value: NSTextField, _ state: String, _ id: String) -> NSView {
        value.font = .monospacedDigitSystemFont(ofSize: 30, weight: .semibold)
        value.textColor = Palette.colors(state).0
        value.setAccessibilityIdentifier(id)
        return CardView(vstack([label(title, 12, .medium, Palette.secondary), value], 4), inset: 16)
    }

    private func overviewPane() -> NSView {
        let title = label("PocketLaunch", 26, .bold)
        spinner.style = .spinning; spinner.controlSize = .small; spinner.isDisplayedWhenStopped = false
        let rb = NSButton(title: "Refresh", target: self, action: #selector(refreshClicked))
        rb.controlSize = .large
        rb.setAccessibilityIdentifier("btn-refresh")
        refreshBtn = rb
        let spacer = NSView(); spacer.setContentHuggingPriority(NSLayoutConstraint.Priority(1), for: .horizontal)
        let header = hstack([vstack([title, generated], 2), spacer, spinner, rb], 10)

        let kpis = hstack([kpiCard("Operational", kpiOp, "operational", "kpi-operational"),
                           kpiCard("Degraded", kpiDeg, "degraded", "kpi-degraded"),
                           kpiCard("Maintenance", kpiMaint, "maintenance", "kpi-maintenance")], 12)
        kpis.distribution = .fillEqually

        var c: [NSButton] = []
        for (i, r) in Store.regions.enumerated() {
            let b = NSButton(title: r, target: self, action: #selector(chipClicked(_:)))
            b.setButtonType(.pushOnPushOff); b.bezelStyle = .recessed; b.tag = i
            b.setAccessibilityIdentifier("filter-region-" + (r == "All" ? "all" : r))
            c.append(b)
        }
        chips = c
        let spacer2 = NSView(); spacer2.setContentHuggingPriority(NSLayoutConstraint.Priority(1), for: .horizontal)
        let chipRow = hstack(chips + [spacer2, countLabel], 6)

        let col = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("main"))
        col.resizingMask = .autoresizingMask
        table.addTableColumn(col)
        table.headerView = nil
        table.style = .plain
        table.intercellSpacing = .zero
        table.gridStyleMask = .solidHorizontalGridLineMask
        table.selectionHighlightStyle = .none
        table.backgroundColor = .clear
        table.columnAutoresizingStyle = .lastColumnOnlyAutoresizingStyle
        table.dataSource = self; table.delegate = self
        table.setAccessibilityIdentifier("service-list")
        let scroll = NSScrollView()
        scroll.documentView = table
        scroll.hasVerticalScroller = true
        scroll.drawsBackground = false
        scroll.autohidesScrollers = true
        let listCard = CardView(scroll, inset: 2)
        listCard.setContentHuggingPriority(NSLayoutConstraint.Priority(1), for: .vertical)

        errorLabel.isHidden = true
        let s = vstack([header, kpis, chipRow, errorLabel, listCard], 16)
        fullWidth(s, [header, kpis, chipRow, listCard])
        return wrap(s, fill: true)
    }

    private func activityPane() -> NSView {
        let ping = NSButton(title: "Ping Check", target: self, action: #selector(pingClicked))
        ping.controlSize = .large
        ping.keyEquivalent = "\r"
        ping.setAccessibilityIdentifier("btn-ping-check")
        pingLabel.font = .monospacedDigitSystemFont(ofSize: 24, weight: .semibold)
        pingLabel.setAccessibilityIdentifier("ping-count")
        let pingRow = hstack([ping, label("Checks:", 13, .medium, Palette.secondary), pingLabel], 12)
        let sv = NSTextView.scrollableTextView()
        sv.drawsBackground = false
        let tv = sv.documentView as! NSTextView
        tv.isEditable = false
        tv.drawsBackground = false
        tv.font = .monospacedSystemFont(ofSize: 12, weight: .regular)
        tv.textColor = .labelColor
        tv.textContainerInset = NSSize(width: 8, height: 8)
        tv.setAccessibilityIdentifier("activity-log")
        logView = tv
        let logCard = CardView(sv, inset: 4)
        logCard.setContentHuggingPriority(NSLayoutConstraint.Priority(1), for: .vertical)
        let s = vstack([label("Activity", 26, .bold),
                        label("Session interaction log (tab switches, filters, theme, refreshes, pings).", 12, .regular, Palette.secondary),
                        pingRow, label("Log", 15, .semibold), logCard], 14)
        fullWidth(s, [logCard])
        return wrap(s, fill: true)
    }

    private func grid(_ rows: [[NSView]]) -> NSGridView {
        let g = NSGridView(views: rows)
        g.rowSpacing = 14; g.columnSpacing = 28; g.yPlacement = .center
        g.column(at: 0).xPlacement = .leading
        return g
    }

    private func settingsPane() -> NSView {
        themeSwitch.target = self; themeSwitch.action = #selector(themeToggled)
        themeSwitch.setAccessibilityIdentifier("toggle-theme")
        densitySwitch.target = self; densitySwitch.action = #selector(densityToggled)
        densitySwitch.setAccessibilityIdentifier("toggle-density")
        regionPopup.addItems(withTitles: Store.regions)
        regionPopup.target = self; regionPopup.action = #selector(regionPicked)
        regionPopup.setAccessibilityIdentifier("select-default-region")
        season.setAccessibilityIdentifier("about-season")
        let url = label(AppBenchEnv.fixtureBaseUrl); url.isSelectable = true
        let prefs = CardView(vstack([label("Preferences", 15, .semibold), grid([
            [label("Dark Mode"), themeSwitch],
            [label("Compact Density"), densitySwitch],
            [label("Default Region"), regionPopup],
        ])], 12), inset: 18)
        let about = CardView(vstack([label("About / Build Info", 15, .semibold), grid([
            [label("AppBench Season", 13, .regular, Palette.secondary), season],
            [label("Fixture URL", 13, .regular, Palette.secondary), url],
            [label("Data Generated", 13, .regular, Palette.secondary), aboutGenerated],
        ])], 12), inset: 18)
        let s = vstack([label("Settings", 26, .bold), prefs, about], 16)
        fullWidth(s, [prefs, about])
        return wrap(s, fill: false)
    }

    // MARK: Updates

    private func select(_ i: Int, log: Bool) {
        for (j, b) in tabs.enumerated() { b.state = j == i ? .on : .off }
        for (j, p) in panes.enumerated() { p.isHidden = j != i }
        if log { store.addLog("Switched to \(Self.tabNames[i]) tab") }
    }

    private func applyFilter() {
        let items = store.payload?.items ?? []
        rows = region == "All" ? items : items.filter { $0.region == region }
        for (i, c) in chips.enumerated() { c.state = Store.regions[i] == region ? .on : .off }
        let n = rows.count
        countLabel.stringValue = n == 1 ? "1 service" : "\(n) services"
        table.reloadData()
    }

    @objc private func dataChanged() {
        let p = store.payload
        kpiOp.stringValue = p.map { String($0.summary.operational) } ?? "–"
        kpiDeg.stringValue = p.map { String($0.summary.degraded) } ?? "–"
        kpiMaint.stringValue = p.map { String($0.summary.maintenance) } ?? "–"
        generated.stringValue = p.map { "Updated \(serverTime($0.generatedAt))" } ?? (store.loading ? "Loading status…" : "No data yet")
        season.stringValue = p?.seasonId ?? "–"
        aboutGenerated.stringValue = p.map { serverTime($0.generatedAt) } ?? "–"
        if store.loading { spinner.startAnimation(nil) } else { spinner.stopAnimation(nil) }
        refreshBtn.isEnabled = !store.loading
        refreshBtn.title = store.loading ? "Refreshing…" : "Refresh"
        errorLabel.stringValue = store.error.map { "Couldn't load status: \($0)" } ?? ""
        errorLabel.isHidden = store.error == nil
        applyFilter()
    }

    @objc private func activityChanged() {
        pingLabel.stringValue = String(store.pingCount)
        logView.string = store.log.joined(separator: "\n")
        logView.scrollToEndOfDocument(nil)
    }

    @objc private func settingsChanged() {
        themeSwitch.state = store.isDark ? .on : .off
        densitySwitch.state = store.compact ? .on : .off
        regionPopup.selectItem(withTitle: store.defaultRegion)
        let h: CGFloat = store.compact ? 44 : 66
        if table.rowHeight != h { table.rowHeight = h; table.reloadData() }
    }

    // MARK: Actions

    @objc private func tabClicked(_ sender: NSButton) { select(sender.tag, log: true) }

    @objc private func chipClicked(_ sender: NSButton) {
        let r = Store.regions[sender.tag]
        if r != region { region = r; store.addLog("Filter changed to \(r)") }
        applyFilter()
    }

    @objc private func refreshClicked() { store.refresh(manual: true) }
    @objc private func pingClicked() { store.ping() }

    @objc private func themeToggled() {
        store.isDark = themeSwitch.state == .on
        store.addLog("Theme set to \(store.isDark ? "Dark" : "Light")")
    }

    @objc private func densityToggled() {
        store.compact = densitySwitch.state == .on
        store.addLog("Density set to \(store.compact ? "Compact" : "Comfortable")")
    }

    @objc private func regionPicked() {
        guard let r = regionPopup.titleOfSelectedItem else { return }
        store.defaultRegion = r
        store.addLog("Default region set to \(r)")
        region = r
        applyFilter()
    }

    // MARK: Table

    func numberOfRows(in tableView: NSTableView) -> Int { rows.count }

    func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
        let c = (tableView.makeView(withIdentifier: ServiceCell.rid, owner: nil) as? ServiceCell) ?? ServiceCell()
        c.configure(rows[row])
        return c
    }

    func tableView(_ tableView: NSTableView, rowViewForRow row: Int) -> NSTableRowView? {
        let rv: NSTableRowView
        if let reused = tableView.makeView(withIdentifier: Self.rowID, owner: nil) as? NSTableRowView {
            rv = reused
        } else {
            rv = NSTableRowView()
            rv.identifier = Self.rowID
        }
        rv.setAccessibilityIdentifier("service-row-\(rows[row].id)")
        return rv
    }
}
