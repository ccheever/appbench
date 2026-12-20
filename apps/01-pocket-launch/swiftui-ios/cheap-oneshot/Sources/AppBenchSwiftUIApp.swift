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

// MARK: - Models
struct StatusResponse: Codable {
    var generatedAt: String
    var seasonId: String
    var summary: Summary
    var items: [ServiceItem]
}
struct Summary: Codable {
    var operational: Int
    var degraded: Int
    var maintenance: Int
}
struct ServiceItem: Codable, Identifiable {
    var id: String
    var service: String
    var region: String
    var state: String
    var latencyMs: Int
    var uptimePct: Double
    var updatedAt: String
}
struct LogEntry: Identifiable {
    let id = UUID()
    let text: String
}

// MARK: - Store
@MainActor
final class PocketStore: ObservableObject {
    @Published var response: StatusResponse?
    @Published var isLoading = false
    @Published var errorText: String?
    @Published var selectedRegion: String = UserDefaults.standard.string(forKey: "pocket_region") ?? "All" {
        didSet { UserDefaults.standard.set(selectedRegion, forKey: "pocket_region"); addLog("Filter changed to \(selectedRegion)") }
    }
    @Published var pingCount = 0
    @Published var logs: [LogEntry] = [LogEntry(text: "Session started")]
    @Published var selectedTab = 0

    let regions = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"]

    func addLog(_ t: String) { logs.insert(LogEntry(text: t), at: 0) }

    func fetch() async {
        isLoading = true; errorText = nil
        let base = AppBenchEnv.fixtureBaseUrl
        guard let url = URL(string: base + "/api/v1/pocket/status") else { isLoading = false; return }
        var req = URLRequest(url: url, timeoutInterval: 15)
        req.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        do {
            let (data, _) = try await URLSession.shared.data(for: req)
            let decoded = try JSONDecoder().decode(StatusResponse.self, from: data)
            response = decoded
        } catch {
            errorText = "Load failed: \(error.localizedDescription)"
        }
        isLoading = false
    }

    var filteredItems: [ServiceItem] {
        guard let items = response?.items else { return [] }
        if selectedRegion == "All" { return items }
        return items.filter { $0.region == selectedRegion }
    }

    func ping() { pingCount += 1; addLog("Ping check #\(pingCount)") }
    func refreshed() { addLog("Manual refresh") }
    func tabSwitched(_ name: String) { addLog("Switched to \(name)") }
    func themeToggled(_ dark: Bool) { addLog("Theme toggled to \(dark ? "dark" : "light")") }
}

@main
struct AppBenchSwiftUIApp: App {
    @AppStorage("pocket_theme") private var theme: String = "light"
    var body: some Scene {
        WindowGroup {
            RootView()
                .preferredColorScheme(theme == "dark" ? .dark : .light)
        }
    }
}

struct RootView: View {
    @AppStorage("pocket_theme") private var theme: String = "light"
    @AppStorage("pocket_density") private var compact: Bool = false
    @StateObject private var store = PocketStore()
    var body: some View {
        VStack(spacing: 0) {
            Group {
                if store.selectedTab == 0 {
                    OverviewView(store: store, compact: compact)
                } else if store.selectedTab == 1 {
                    ActivityView(store: store)
                } else {
                    SettingsView(store: store)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            Divider()
            HStack {
                TabButton(title: "Overview", icon: "square.grid.2x2", id: "tab-overview", selected: store.selectedTab == 0) {
                    store.selectedTab = 0; store.tabSwitched("Overview")
                }
                TabButton(title: "Activity", icon: "list.bullet", id: "tab-activity", selected: store.selectedTab == 1) {
                    store.selectedTab = 1; store.tabSwitched("Activity")
                }
                TabButton(title: "Settings", icon: "gear", id: "tab-settings", selected: store.selectedTab == 2) {
                    store.selectedTab = 2; store.tabSwitched("Settings")
                }
            }
            .padding(.vertical, 8)
            .padding(.horizontal)
            .background(.bar)
        }
        .accessibilityIdentifier("app-root")
        .frame(minWidth: 700, minHeight: 560)
        .task { await store.fetch() }
        .onAppear {
            let saved = UserDefaults.standard.string(forKey: "pocket_region") ?? "All"
            store.selectedRegion = saved
        }
    }
}

struct TabButton: View {
    let title: String; let icon: String; let id: String; let selected: Bool; let action: () -> Void
    var body: some View {
        Button(action: action) {
            VStack(spacing: 2) {
                Image(systemName: icon).font(.system(size: 18))
                Text(title).font(.caption)
            }
            .foregroundColor(selected ? .accentColor : .secondary)
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .accessibilityIdentifier(id)
        .buttonStyle(.plain)
    }
}

// MARK: - Overview
struct OverviewView: View {
    @ObservedObject var store: PocketStore
    var compact: Bool
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text("PocketLaunch").font(.largeTitle.bold())
                    Spacer()
                    Button("Refresh") {
                        store.refreshed()
                        Task { await store.fetch() }
                    }
                    .accessibilityIdentifier("btn-refresh")
                    .buttonStyle(.borderedProminent)
                    .frame(minHeight: 44)
                }
                if store.isLoading { ProgressView("Loading…").accessibilityIdentifier("loading") }
                if let e = store.errorText { Text(e).foregroundColor(.red).font(.footnote) }
                HStack(spacing: 12) {
                    KpiCard(title: "Operational", value: store.response?.summary.operational, color: .green, id: "kpi-operational")
                    KpiCard(title: "Degraded", value: store.response?.summary.degraded, color: .orange, id: "kpi-degraded")
                    KpiCard(title: "Maintenance", value: store.response?.summary.maintenance, color: .gray, id: "kpi-maintenance")
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(store.regions, id: \.self) { r in
                            let sel = store.selectedRegion == r
                            Button(r) { store.selectedRegion = r }
                                .accessibilityIdentifier(r == "All" ? "filter-region-all" : "filter-region-\(r)")
                                .buttonStyle(.borderedProminent)
                                .tint(sel ? .accentColor : .gray.opacity(0.25))
                                .foregroundColor(sel ? .white : .primary)
                                .frame(minHeight: 44)
                        }
                    }
                }
                if let gen = store.response?.generatedAt {
                    Text("Updated: \(gen)").font(.footnote).foregroundColor(.secondary).accessibilityIdentifier("generated-at")
                }
                LazyVStack(spacing: compact ? 4 : 10) {
                    ForEach(store.filteredItems) { item in
                        ServiceRow(item: item, compact: compact)
                    }
                }
                .accessibilityIdentifier("service-list")
            }
            .padding()
        }
    }
}

struct KpiCard: View {
    let title: String; let value: Int?; let color: Color; let id: String
    var body: some View {
        VStack(spacing: 4) {
            Text(title).font(.caption).foregroundColor(.secondary)
            Text("\(value ?? 0)").font(.title.bold()).accessibilityIdentifier(id)
        }
        .frame(maxWidth: .infinity)
        .padding()
        .background(color.opacity(0.12))
        .cornerRadius(12)
    }
}

struct ServiceRow: View {
    let item: ServiceItem; let compact: Bool
    var pillColor: Color {
        switch item.state { case "operational": return .green; case "degraded": return .orange; default: return .gray }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(item.service).font(.headline)
                Spacer()
                Text(item.state)
                    .font(.caption.bold())
                    .padding(.horizontal, 10).padding(.vertical, 4)
                    .background(pillColor.opacity(0.2))
                    .foregroundColor(pillColor == .green ? .green : (pillColor == .orange ? .orange : .secondary))
                    .cornerRadius(20)
            }
            HStack {
                Text(item.region).font(.caption).padding(.horizontal, 8).padding(.vertical, 3)
                    .background(Color.accentColor.opacity(0.15)).cornerRadius(8)
                Spacer()
                Text("\(item.latencyMs) ms").font(.subheadline.monospacedDigit())
                Text(String(format: "%.2f%%", item.uptimePct)).font(.subheadline.monospacedDigit()).foregroundColor(.secondary)
            }
            Text(item.updatedAt).font(.caption2).foregroundColor(.secondary)
        }
        .padding(compact ? 8 : 14)
        .background(Color.primary.opacity(0.04))
        .cornerRadius(12)
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.primary.opacity(0.08)))
        .accessibilityIdentifier("service-row-\(item.id)")
    }
}

// MARK: - Activity
struct ActivityView: View {
    @ObservedObject var store: PocketStore
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Activity").font(.largeTitle.bold())
            HStack {
                Button("Ping Check") { store.ping() }
                    .accessibilityIdentifier("btn-ping-check")
                    .buttonStyle(.borderedProminent)
                    .frame(minHeight: 44)
                Text("\(store.pingCount)")
                    .font(.title.bold())
                    .accessibilityIdentifier("ping-count")
            }
            Text("Interaction log").font(.headline)
            List {
                ForEach(store.logs) { l in
                    Text(l.text).font(.body).padding(.vertical, 2)
                }
            }
            .listStyle(.plain)
            .accessibilityIdentifier("activity-log")
            Spacer()
        }
        .padding()
    }
}

// MARK: - Settings
struct SettingsView: View {
    @ObservedObject var store: PocketStore
    @AppStorage("pocket_theme") private var theme: String = "light"
    @AppStorage("pocket_density") private var compact: Bool = false
    @AppStorage("pocket_region") private var defaultRegion: String = "All"
    var isDark: Bool { theme == "dark" }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Settings").font(.largeTitle.bold())
                VStack(alignment: .leading, spacing: 8) {
                    Text("Appearance").font(.headline)
                    Toggle(isOn: Binding(get: { isDark }, set: { v in
                        theme = v ? "dark" : "light"; store.themeToggled(v)
                    })) { Text(isDark ? "Dark mode" : "Light mode") }
                    .accessibilityIdentifier("toggle-theme")
                    .frame(minHeight: 44)
                }
                .padding().background(Color.primary.opacity(0.04)).cornerRadius(12)
                VStack(alignment: .leading, spacing: 8) {
                    Text("Default region").font(.headline)
                    Picker("Default region", selection: $defaultRegion) {
                        ForEach(["All","us-west-2","us-east-1","eu-central-1","ap-northeast-1"], id: \.self) { r in
                            Text(r).tag(r)
                        }
                    }
                    .accessibilityIdentifier("select-default-region")
                    .pickerStyle(.menu)
                    .frame(minHeight: 44)
                    .onChange(of: defaultRegion) { _, v in store.selectedRegion = v }
                }
                .padding().background(Color.primary.opacity(0.04)).cornerRadius(12)
                VStack(alignment: .leading, spacing: 8) {
                    Text("Density").font(.headline)
                    Toggle(isOn: $compact) { Text(compact ? "Compact" : "Comfortable") }
                        .accessibilityIdentifier("toggle-density")
                        .frame(minHeight: 44)
                }
                .padding().background(Color.primary.opacity(0.04)).cornerRadius(12)
                VStack(alignment: .leading, spacing: 6) {
                    Text("About / Build Info").font(.headline)
                    Text("AppBench Season: \(store.response?.seasonId ?? "—")")
                        .accessibilityIdentifier("about-season")
                    Text("Fixture: \(AppBenchEnv.fixtureBaseUrl)")
                        .font(.footnote).foregroundColor(.secondary)
                        .accessibilityIdentifier("about-fixture")
                    if let g = store.response?.generatedAt {
                        Text("Generated: \(g)").font(.footnote).foregroundColor(.secondary)
                    }
                }
                .padding().background(Color.primary.opacity(0.04)).cornerRadius(12)
            }
            .padding()
        }
    }
}
