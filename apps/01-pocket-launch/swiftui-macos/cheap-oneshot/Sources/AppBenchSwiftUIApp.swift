import SwiftUI
import Foundation

enum AppBenchEnv {
    static var fixtureBaseUrl: String {
        ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747"
    }
    static var runNonce: String {
        ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local"
    }
}

struct StatusItem: Decodable, Identifiable {
    var id: String
    var service: String
    var region: String
    var state: String
    var latencyMs: Int
    var uptimePct: Double
    var updatedAt: String
}
struct Summary: Decodable {
    var operational: Int
    var degraded: Int
    var maintenance: Int
}
struct StatusResponse: Decodable {
    var generatedAt: String
    var seasonId: String
    var summary: Summary
    var items: [StatusItem]
}

@MainActor
final class Store: ObservableObject {
    @Published var summary = Summary(operational: 0, degraded: 0, maintenance: 0)
    @Published var items: [StatusItem] = []
    @Published var seasonId = "—"
    @Published var generatedAt = ""
    @Published var loading = false
    @Published var error = ""
    @Published var pingCount = 0
    @Published var log: [String] = []
    @Published var selectedTab = 0
    @Published var filter = "All"

    func logEvent(_ s: String) { log.insert(s, at: 0) }

    func fetch() async {
        loading = true; error = ""
        defer { loading = false }
        let urlStr = AppBenchEnv.fixtureBaseUrl + "/api/v1/pocket/status"
        guard let url = URL(string: urlStr) else { error = "Bad URL"; return }
        var req = URLRequest(url: url, timeoutInterval: 10)
        req.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        do {
            let (data, _) = try await URLSession.shared.data(for: req)
            let decoded = try JSONDecoder().decode(StatusResponse.self, from: data)
            summary = decoded.summary; items = decoded.items
            seasonId = decoded.seasonId; generatedAt = decoded.generatedAt
        } catch {
            self.error = "Load failed: \(error.localizedDescription)"
        }
    }

    var filtered: [StatusItem] {
        filter == "All" ? items : items.filter { $0.region == filter }
    }
}

@main
struct AppBenchSwiftUIApp: App {
    @AppStorage("pocket_theme") var theme: String = "light"
    var body: some Scene {
        WindowGroup {
            ContentView()
                .preferredColorScheme(theme == "dark" ? .dark : .light)
                .frame(minWidth: 900, minHeight: 640)
        }
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("New Window") {
                    NSApp.sendAction(#selector(NSResponder.becomeFirstResponder), to: nil, from: nil)
                    if let url = URL(string: "appbench://new-window") { NSWorkspace.shared.open(url) }
                }.keyboardShortcut("n", modifiers: .command)
            }
        }
    }
}

struct ContentView: View {
    @StateObject var store = Store()
    @AppStorage("pocket_theme") var theme: String = "light"
    @AppStorage("pocket_region") var defaultRegion: String = "All"
    @AppStorage("pocket_density") var compact: Bool = false
    let regions = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"]

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Text("PocketLaunch").font(.title2).bold()
                Spacer()
                navButton(title: "Overview", index: 0, id: "tab-overview")
                navButton(title: "Activity", index: 1, id: "tab-activity")
                navButton(title: "Settings", index: 2, id: "tab-settings")
            }
            .padding()
            Divider()
            Group {
                if store.selectedTab == 0 { overviewView }
                else if store.selectedTab == 1 { activityView }
                else { settingsView }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .accessibilityIdentifier("app-root")
        .task {
            if store.filter == "All" && defaultRegion != "All" { store.filter = defaultRegion }
            store.logEvent("App launched")
            await store.fetch()
        }
    }

    func navButton(title: String, index: Int, id: String) -> some View {
        Button(title) {
            store.selectedTab = index
            store.logEvent("Switched to \(title) tab")
        }
        .accessibilityIdentifier(id)
        .buttonStyle(.borderedProminent)
        .opacity(store.selectedTab == index ? 1 : 0.6)
        .frame(minWidth: 44, minHeight: 44)
    }

    // MARK: Overview
    var overviewView: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                kpiCard(title: "Operational", value: "\(store.summary.operational)", id: "kpi-operational", color: .green)
                kpiCard(title: "Degraded", value: "\(store.summary.degraded)", id: "kpi-degraded", color: .orange)
                kpiCard(title: "Maintenance", value: "\(store.summary.maintenance)", id: "kpi-maintenance", color: .red)
                Spacer()
                Button(store.loading ? "Loading…" : "Refresh") {
                    Task { store.logEvent("Manual refresh"); await store.fetch() }
                }
                .accessibilityIdentifier("btn-refresh")
                .buttonStyle(.bordered)
                .frame(minWidth: 44, minHeight: 44)
                .disabled(store.loading)
            }
            if !store.error.isEmpty { Text(store.error).foregroundColor(.red).font(.caption) }
            if !store.generatedAt.isEmpty { Text("Updated: \(store.generatedAt)").font(.caption).foregroundColor(.secondary) }
            HStack(spacing: 8) {
                ForEach(regions, id: \.self) { r in
                    Button(r) {
                        store.filter = r
                        store.logEvent("Filter changed to \(r)")
                    }
                    .accessibilityIdentifier("filter-region-\(r == "All" ? "all" : r)")
                    .buttonStyle(.bordered)
                    .background(store.filter == r ? Color.accentColor.opacity(0.2) : Color.clear)
                    .cornerRadius(8)
                    .frame(minWidth: 44, minHeight: 44)
                }
            }
            ScrollView {
                LazyVStack(spacing: compact ? 4 : 12) {
                    ForEach(store.filtered) { item in
                        serviceRow(item)
                            .accessibilityIdentifier("service-row-\(item.id)")
                    }
                }
                .padding(.vertical, 4)
            }
            .accessibilityIdentifier("service-list")
        }
        .padding()
    }

    func kpiCard(title: String, value: String, id: String, color: Color) -> some View {
        VStack(alignment: .leading) {
            Text(title).font(.caption).foregroundColor(.secondary)
            Text(value).font(.title).bold().accessibilityIdentifier(id)
        }
        .padding(12).frame(minWidth: 120)
        .background(color.opacity(0.12)).cornerRadius(10)
    }

    func serviceRow(_ item: StatusItem) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text(item.service).font(.headline)
                HStack(spacing: 6) {
                    Text(item.region).font(.caption).padding(.horizontal, 8).padding(.vertical, 2)
                        .background(Color.secondary.opacity(0.2)).cornerRadius(6)
                    Text(item.state).font(.caption).bold().padding(.horizontal, 8).padding(.vertical, 2)
                        .background(pillColor(item.state).opacity(0.25)).foregroundColor(pillColor(item.state))
                        .cornerRadius(6)
                }
                Text("Updated: \(item.updatedAt)").font(.caption2).foregroundColor(.secondary)
            }
            Spacer()
            VStack(alignment: .trailing) {
                Text("\(item.latencyMs) ms").font(.subheadline)
                Text(String(format: "%.2f%%", item.uptimePct)).font(.subheadline).foregroundColor(.secondary)
            }
        }
        .padding(compact ? 6 : 14)
        .background(Color.secondary.opacity(0.08))
        .cornerRadius(10)
    }

    func pillColor(_ s: String) -> Color {
        s == "operational" ? .green : (s == "degraded" ? .orange : .red)
    }

    // MARK: Activity
    var activityView: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Button("Ping Check") {
                    store.pingCount += 1
                    store.logEvent("Ping check #\(store.pingCount)")
                }
                .accessibilityIdentifier("btn-ping-check")
                .buttonStyle(.borderedProminent)
                .frame(minWidth: 44, minHeight: 44)
                Text("\(store.pingCount)").font(.title).bold()
                    .accessibilityIdentifier("ping-count")
                Spacer()
            }
            Text("Interaction Log").font(.headline)
            List {
                ForEach(Array(store.log.enumerated()), id: \.offset) { _, entry in
                    Text(entry).font(.body)
                }
            }
            .frame(maxHeight: .infinity)
        }
        .padding()
    }

    // MARK: Settings
    var settingsView: some View {
        Form {
            Section("Appearance") {
                Toggle(theme == "dark" ? "Dark Mode" : "Light Mode", isOn: Binding(
                    get: { theme == "dark" },
                    set: { v in theme = v ? "dark" : "light"; store.logEvent("Theme toggled to \(theme)") }
                ))
                .accessibilityIdentifier("toggle-theme")
                Toggle(compact ? "Compact Density" : "Comfortable Density", isOn: $compact)
                    .accessibilityIdentifier("toggle-density")
            }
            Section("Default Region") {
                Picker("Region", selection: $defaultRegion) {
                    ForEach(regions, id: \.self) { r in Text(r).tag(r) }
                }
                .accessibilityIdentifier("select-default-region")
                .onChange(of: defaultRegion) { store.logEvent("Default region set to \($0)") }
            }
            Section("About / Build Info") {
                Text(store.seasonId).accessibilityIdentifier("about-season")
                Text("Season: \(store.seasonId)").font(.caption)
                Text(AppBenchEnv.fixtureBaseUrl).font(.caption).foregroundColor(.secondary)
            }
        }
        .padding()
        .formStyle(.grouped)
    }
}
