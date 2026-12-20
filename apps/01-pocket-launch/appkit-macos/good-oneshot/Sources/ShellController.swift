import AppKit

final class ShellController: NSObject, NSWindowDelegate, NSTableViewDataSource, NSTableViewDelegate {
    let window: NSWindow
    var onClose: ((ShellController) -> Void)?

    private let store = Store.shared
    private let tabNames = ["Overview", "Activity", "Settings"]
    private var tabButtons: [PillButton] = []
    private var pages: [NSView] = []
    private var chips: [PillButton] = []
    private var items: [StatusItem] = []
    private var currentTab = 0

    private let serviceTable = NSTableView()
    private let logTable = NSTableView()
    private let kpiOp = makeLabel("—", 30, .bold, Palette.status("operational"), mono: true)
    private let kpiDeg = makeLabel("—", 30, .bold, Palette.status("degraded"), mono: true)
    private let kpiMaint = makeLabel("—", 30, .bold, Palette.status("maintenance"), mono: true)
    private let generatedLabel = makeLabel("Loading status…", 12, .regular, Palette.secondary)
    private let statusLabel = NSTextField(wrappingLabelWithString: "")
    private let emptyLabel = makeLabel("No services match this region.", 13, .regular, Palette.secondary)
    private let spinner = NSProgressIndicator()
    private var refreshButton: NSButton!
    private let pingLabel = makeLabel("0", 34, .bold, Palette.text, mono: true)
    private let logEmpty = makeLabel("No activity yet — switch tabs, change filters, or run a Ping Check.", 13, .regular, Palette.secondary)
    private let themeSwitch = NSSwitch()
    private let densitySwitch = NSSwitch()
    private let regionPopup = NSPopUpButton()
    private let themeDetail = makeLabel("", 12, .regular, Palette.secondary)
    private let densityDetail = makeLabel("", 12, .regular, Palette.secondary)
    private let seasonLabel = makeLabel("Loading…", 13, .semibold, Palette.text, mono: true)
    private let generatedAbout = makeLabel("—", 13, .regular, Palette.text, mono: true)

    override init() {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1000, height: 720),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        super.init()
        window.title = "PocketLaunch"
        window.minSize = NSSize(width: 780, height: 580)
        window.backgroundColor = Palette.background
        window.isReleasedWhenClosed = false
        window.delegate = self

        let root = NSView()
        root.setAccessibilityElement(true)
        root.setAccessibilityRole(.group)
        root.setAccessibilityIdentifier("app-root")
        window.contentView = root
        build(root)

        NotificationCenter.default.addObserver(self, selector: #selector(render), name: .storeChanged, object: nil)
        render()
        select(tab: 0, log: false)
    }

    func windowWillClose(_ notification: Notification) {
        NotificationCenter.default.removeObserver(self)
        onClose?(self)
    }

    // MARK: Layout

    private func build(_ root: NSView) {
        let ids = ["tab-overview", "tab-activity", "tab-settings"]
        let symbols = ["square.grid.2x2", "waveform.path.ecg", "gearshape"]
        for i in 0..<3 {
            let b = PillButton(title: tabNames[i], id: ids[i], symbol: symbols[i], target: self, action: #selector(tabTapped(_:)))
            b.tag = i
            b.setAccessibilityRole(.radioButton)
            tabButtons.append(b)
        }
        let tabBar = stack(tabButtons, .horizontal, spacing: 8)
        let line = NSBox()
        line.boxType = .separator
        line.translatesAutoresizingMaskIntoConstraints = false
        let container = NSView()
        container.translatesAutoresizingMaskIntoConstraints = false
        [tabBar, line, container].forEach(root.addSubview)
        NSLayoutConstraint.activate([
            tabBar.topAnchor.constraint(equalTo: root.topAnchor, constant: 14),
            tabBar.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 24),
            line.topAnchor.constraint(equalTo: tabBar.bottomAnchor, constant: 14),
            line.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            line.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            container.topAnchor.constraint(equalTo: line.bottomAnchor),
            container.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            container.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            container.bottomAnchor.constraint(equalTo: root.bottomAnchor),
        ])
        pages = [buildOverview(), buildActivity(), buildSettings()]
        pages.forEach { container.addSubview($0); pin($0, to: container) }
    }

    private func makePage(_ top: NSStackView, fill: NSView? = nil) -> NSView {
        let page = NSView()
        page.addSubview(top)
        var cs = [
            top.topAnchor.constraint(equalTo: page.topAnchor, constant: 20),
            top.leadingAnchor.constraint(equalTo: page.leadingAnchor, constant: 24),
            page.trailingAnchor.constraint(equalTo: top.trailingAnchor, constant: 24),
        ]
        if let fill {
            page.addSubview(fill)
            fill.translatesAutoresizingMaskIntoConstraints = false
            cs += [
                fill.topAnchor.constraint(equalTo: top.bottomAnchor, constant: 14),
                fill.leadingAnchor.constraint(equalTo: page.leadingAnchor, constant: 22),
                page.trailingAnchor.constraint(equalTo: fill.trailingAnchor, constant: 22),
                page.bottomAnchor.constraint(equalTo: fill.bottomAnchor, constant: 18),
            ]
        } else {
            cs.append(top.bottomAnchor.constraint(lessThanOrEqualTo: page.bottomAnchor, constant: -20))
        }
        NSLayoutConstraint.activate(cs)
        return page
    }

    private func makeTable(_ t: NSTableView, id: String?) -> NSScrollView {
        let col = NSTableColumn(identifier: .init("main"))
        col.resizingMask = .autoresizingMask
        col.width = 600
        t.addTableColumn(col)
        t.headerView = nil
        t.style = .plain
        t.backgroundColor = .clear
        t.selectionHighlightStyle = .none
        t.intercellSpacing = .zero
        t.columnAutoresizingStyle = .firstColumnOnlyAutoresizingStyle
        t.dataSource = self
        t.delegate = self
        if let id { t.setAccessibilityIdentifier(id) }
        let s = NSScrollView()
        s.documentView = t
        s.hasVerticalScroller = true
        s.autohidesScrollers = true
        s.drawsBackground = false
        s.translatesAutoresizingMaskIntoConstraints = false
        return s
    }

    private func kpiCard(_ title: String, _ value: NSTextField, state: String, id: String) -> NSView {
        value.setAccessibilityIdentifier(id)
        let dot = CardView(fill: Palette.status(state), stroke: nil, radius: 4)
        dot.widthAnchor.constraint(equalToConstant: 8).isActive = true
        dot.heightAnchor.constraint(equalToConstant: 8).isActive = true
        let head = stack([dot, makeLabel(title, 13, .medium, Palette.secondary)], .horizontal, spacing: 6)
        return card(stack([head, value], .vertical, spacing: 6), padding: 16)
    }

    private func buildOverview() -> NSView {
        let titleStack = stack([makeLabel("PocketLaunch", 26, .bold), generatedLabel], .vertical, spacing: 2)
        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isDisplayedWhenStopped = false
        spinner.translatesAutoresizingMaskIntoConstraints = false
        refreshButton = NSButton(title: "Refresh", image: NSImage(systemSymbolName: "arrow.clockwise", accessibilityDescription: nil)!,
                                 target: self, action: #selector(refreshTapped))
        refreshButton.bezelStyle = .rounded
        refreshButton.controlSize = .large
        refreshButton.imagePosition = .imageLeading
        refreshButton.setAccessibilityIdentifier("btn-refresh")
        let header = stack([titleStack, spacer(), spinner, refreshButton], .horizontal, spacing: 10)

        let kpis = stack([kpiCard("Operational", kpiOp, state: "operational", id: "kpi-operational"),
                          kpiCard("Degraded", kpiDeg, state: "degraded", id: "kpi-degraded"),
                          kpiCard("Maintenance", kpiMaint, state: "maintenance", id: "kpi-maintenance")],
                         .horizontal, spacing: 12)
        kpis.distribution = .fillEqually

        for (i, r) in Store.regions.enumerated() {
            let id = r == "All" ? "filter-region-all" : "filter-region-\(r)"
            let chip = PillButton(title: r, id: id, target: self, action: #selector(chipTapped(_:)))
            chip.tag = i
            chips.append(chip)
        }
        let chipRow = stack([makeLabel("Region", 13, .medium, Palette.secondary)] + chips, .horizontal, spacing: 8)

        statusLabel.font = .systemFont(ofSize: 12, weight: .medium)
        statusLabel.textColor = Palette.status("degraded")
        statusLabel.translatesAutoresizingMaskIntoConstraints = false

        let top = stack([header, kpis, chipRow, statusLabel], .vertical, spacing: 16)
        fillWidth([header, kpis, statusLabel], of: top)

        let scroll = makeTable(serviceTable, id: "service-list")
        serviceTable.setAccessibilityRole(.list)
        serviceTable.setAccessibilityLabel("Service status list")
        scroll.addSubview(emptyLabel)
        NSLayoutConstraint.activate([
            emptyLabel.centerXAnchor.constraint(equalTo: scroll.centerXAnchor),
            emptyLabel.topAnchor.constraint(equalTo: scroll.topAnchor, constant: 30),
        ])
        return makePage(top, fill: scroll)
    }

    private func buildActivity() -> NSView {
        let intro = NSTextField(wrappingLabelWithString: "Session interaction log — tab switches, filter changes, theme toggles and refreshes are recorded here.")
        intro.font = .systemFont(ofSize: 13)
        intro.textColor = Palette.secondary
        intro.translatesAutoresizingMaskIntoConstraints = false

        pingLabel.setAccessibilityIdentifier("ping-count")
        let countStack = stack([makeLabel("Ping checks", 13, .medium, Palette.secondary), pingLabel], .vertical, spacing: 4)
        let ping = NSButton(title: "Ping Check", image: NSImage(systemSymbolName: "dot.radiowaves.left.and.right", accessibilityDescription: nil)!,
                            target: self, action: #selector(pingTapped))
        ping.bezelStyle = .rounded
        ping.controlSize = .large
        ping.imagePosition = .imageLeading
        ping.bezelColor = .controlAccentColor
        ping.setAccessibilityIdentifier("btn-ping-check")
        let pingRow = stack([countStack, spacer(), ping], .horizontal, spacing: 12)
        let pingCard = card(pingRow, padding: 18)

        let top = stack([makeLabel("Activity", 26, .bold), intro, pingCard, makeLabel("Session log", 15, .semibold)],
                        .vertical, spacing: 14)
        fillWidth([intro, pingCard], of: top)

        let logCard = CardView()
        let scroll = makeTable(logTable, id: "activity-log")
        logCard.addSubview(scroll)
        pin(scroll, to: logCard, NSEdgeInsets(top: 6, left: 4, bottom: 6, right: 4))
        logCard.addSubview(logEmpty)
        NSLayoutConstraint.activate([
            logEmpty.centerXAnchor.constraint(equalTo: logCard.centerXAnchor),
            logEmpty.topAnchor.constraint(equalTo: logCard.topAnchor, constant: 24),
            logEmpty.leadingAnchor.constraint(greaterThanOrEqualTo: logCard.leadingAnchor, constant: 12),
        ])
        return makePage(top, fill: logCard)
    }

    private func settingRow(_ title: String, _ detail: NSTextField, _ control: NSView) -> NSStackView {
        let text = stack([makeLabel(title, 14, .medium), detail], .vertical, spacing: 2)
        return stack([text, spacer(), control], .horizontal, spacing: 12)
    }

    private func aboutRow(_ title: String, _ value: NSTextField) -> NSStackView {
        value.setContentCompressionResistancePriority(.init(200), for: .horizontal)
        return stack([makeLabel(title, 13, .medium, Palette.secondary), spacer(), value], .horizontal, spacing: 12)
    }

    private func buildSettings() -> NSView {
        themeSwitch.target = self
        themeSwitch.action = #selector(themeChanged)
        themeSwitch.setAccessibilityIdentifier("toggle-theme")
        themeSwitch.setAccessibilityLabel("Dark mode")
        densitySwitch.target = self
        densitySwitch.action = #selector(densityChanged)
        densitySwitch.setAccessibilityIdentifier("toggle-density")
        densitySwitch.setAccessibilityLabel("Compact density")
        regionPopup.addItems(withTitles: Store.regions)
        regionPopup.target = self
        regionPopup.action = #selector(regionChanged)
        regionPopup.setAccessibilityIdentifier("select-default-region")
        let regionDetail = makeLabel("Applied as the region filter on launch", 12, .regular, Palette.secondary)

        let prefs = stack([settingRow("Dark mode", themeDetail, themeSwitch),
                           settingRow("Compact density", densityDetail, densitySwitch),
                           settingRow("Default region", regionDetail, regionPopup)], .vertical, spacing: 16)
        fillWidth(prefs.arrangedSubviews, of: prefs)

        seasonLabel.setAccessibilityIdentifier("about-season")
        let fixture = makeLabel(AppBenchEnv.fixtureBaseUrl, 13, .regular, Palette.text, mono: true)
        fixture.setAccessibilityIdentifier("about-fixture-url")
        let about = stack([aboutRow("AppBench Season", seasonLabel), aboutRow("Fixture URL", fixture),
                           aboutRow("Data generated", generatedAbout), aboutRow("Spec version", makeLabel("1.0.0", 13, .regular, Palette.text, mono: true))],
                          .vertical, spacing: 12)
        fillWidth(about.arrangedSubviews, of: about)

        let prefsCard = card(prefs, padding: 18), aboutCard = card(about, padding: 18)
        let top = stack([makeLabel("Settings", 26, .bold), makeLabel("Preferences", 15, .semibold), prefsCard,
                         makeLabel("About / Build Info", 15, .semibold), aboutCard], .vertical, spacing: 12)
        fillWidth([prefsCard, aboutCard], of: top)
        return makePage(top)
    }

    // MARK: State

    private func select(tab: Int, log: Bool) {
        currentTab = tab
        for (i, p) in pages.enumerated() { p.isHidden = i != tab }
        for (i, b) in tabButtons.enumerated() { b.selectedState = i == tab }
        if log { store.record("Switched to \(tabNames[tab]) tab"); store.notify() }
    }

    @objc private func render() {
        let p = store.payload
        kpiOp.stringValue = p.map { "\($0.summary.operational)" } ?? "—"
        kpiDeg.stringValue = p.map { "\($0.summary.degraded)" } ?? "—"
        kpiMaint.stringValue = p.map { "\($0.summary.maintenance)" } ?? "—"
        items = store.visibleItems
        if let p {
            generatedLabel.stringValue = "Generated \(p.generatedAt) · showing \(items.count) of \(p.items.count) services"
        } else {
            generatedLabel.stringValue = store.loading ? "Loading status…" : "No status data"
        }
        if store.loading { spinner.startAnimation(nil) } else { spinner.stopAnimation(nil) }
        refreshButton.isEnabled = !store.loading
        statusLabel.stringValue = store.errorMessage.map { "Couldn't load status: \($0)" } ?? ""
        statusLabel.isHidden = store.errorMessage == nil
        emptyLabel.isHidden = p == nil || !items.isEmpty
        for (i, c) in chips.enumerated() { c.selectedState = Store.regions[i] == store.filter }
        serviceTable.reloadData()

        pingLabel.stringValue = "\(store.pingCount)"
        logEmpty.isHidden = !store.log.isEmpty
        logTable.reloadData()

        themeSwitch.state = store.isDark ? .on : .off
        themeDetail.stringValue = store.isDark ? "Dark theme active" : "Light theme active"
        densitySwitch.state = store.isCompact ? .on : .off
        densityDetail.stringValue = store.isCompact ? "Compact rows" : "Comfortable rows"
        regionPopup.selectItem(withTitle: store.defaultRegion)
        seasonLabel.stringValue = p?.seasonId ?? (store.loading ? "Loading…" : "Unavailable")
        generatedAbout.stringValue = p?.generatedAt ?? "—"
    }

    // MARK: Actions

    @objc private func tabTapped(_ sender: NSButton) {
        guard sender.tag != currentTab else { return }
        select(tab: sender.tag, log: true)
    }
    @objc private func chipTapped(_ sender: NSButton) { store.setFilter(Store.regions[sender.tag]) }
    @objc private func refreshTapped() { store.refresh(manual: true) }
    @objc private func pingTapped() { store.ping() }
    @objc private func themeChanged() {
        store.isDark = themeSwitch.state == .on
        store.record("Theme → \(store.isDark ? "Dark" : "Light")")
        store.notify()
    }
    @objc private func densityChanged() {
        store.isCompact = densitySwitch.state == .on
        store.record("Density → \(store.isCompact ? "Compact" : "Comfortable")")
        store.notify()
    }
    @objc private func regionChanged() {
        let r = regionPopup.titleOfSelectedItem ?? "All"
        store.defaultRegion = r
        store.record("Default region → \(r)")
        store.setFilter(r)
        store.notify()
    }

    // MARK: Table

    func numberOfRows(in tableView: NSTableView) -> Int {
        tableView === serviceTable ? items.count : store.log.count
    }

    func tableView(_ tableView: NSTableView, heightOfRow row: Int) -> CGFloat {
        tableView === serviceTable ? (store.isCompact ? 46 : 80) : 30
    }

    func tableView(_ tableView: NSTableView, rowViewForRow row: Int) -> NSTableRowView? {
        let rv = NSTableRowView()
        if tableView === serviceTable, row < items.count {
            rv.setAccessibilityIdentifier("service-row-\(items[row].id)")
        }
        return rv
    }

    func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
        if tableView === serviceTable {
            return row < items.count ? ServiceCell(item: items[row], compact: store.isCompact) : nil
        }
        return row < store.log.count ? LogCell(text: store.log[row]) : nil
    }
}
