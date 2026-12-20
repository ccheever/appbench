import SwiftUI

enum AppBenchEnv {
    static let fixtureBaseUrl: String =
        ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747"
    static let runNonce: String =
        ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local"
}

// MARK: - Models

struct StatusSummary: Decodable, Sendable { let operational: Int; let degraded: Int; let maintenance: Int }

struct StatusItem: Decodable, Sendable {
    let id: String
    let service: String
    let region: String
    let state: String
    let latencyMs: Int
    let uptimePct: Double
    let updatedAt: String
}

struct StatusResponse: Decodable, Sendable {
    let generatedAt: String
    let seasonId: String
    let summary: StatusSummary
    let items: [StatusItem]
}

/// Pre-formatted row model so rows never format strings during scrolling.
struct ServiceVM: Identifiable, Equatable, Sendable {
    let id, service, region, state, stateTitle, updatedText, latencyText, uptimeText: String
}

struct Payload: Sendable {
    let generatedText: String
    let seasonId: String
    let summary: StatusSummary
    let rows: [ServiceVM]
}

struct LogEntry: Identifiable { let id: Int; let text: String }

enum AppTab: String, CaseIterable {
    case overview, activity, settings
    var title: String { rawValue.capitalized }
    var icon: String {
        switch self {
        case .overview: return "square.grid.2x2"
        case .activity: return "list.bullet.rectangle"
        case .settings: return "gearshape"
        }
    }
}

let allRegions = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"]

func serverTime(_ iso: String) -> String {
    iso.replacingOccurrences(of: "T", with: " ").replacingOccurrences(of: "Z", with: " UTC")
}

// MARK: - Loader (network + decode + formatting off the main thread)

struct HTTPStatusError: LocalizedError {
    let code: Int
    var errorDescription: String? { "Server returned HTTP \(code)" }
}

enum StatusLoader {
    nonisolated(unsafe) static var pending: Task<Payload, Error>?

    static func start() -> Task<Payload, Error> {
        Task.detached(priority: .userInitiated) { try await fetch() }
    }

    static func takePending() -> Task<Payload, Error>? {
        defer { pending = nil }
        return pending
    }

    static func fetch() async throws -> Payload {
        var base = AppBenchEnv.fixtureBaseUrl
        while base.hasSuffix("/") { base.removeLast() }
        guard let url = URL(string: base + "/api/v1/pocket/status") else { throw URLError(.badURL) }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        req.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, resp) = try await URLSession.shared.data(for: req)
        if let http = resp as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            throw HTTPStatusError(code: http.statusCode)
        }
        let s = try JSONDecoder().decode(StatusResponse.self, from: data)
        let fmt = FloatingPointFormatStyle<Double>.number.precision(.fractionLength(0...2)).grouping(.never)
        let rows = s.items.map { i in
            ServiceVM(id: i.id, service: i.service, region: i.region, state: i.state,
                      stateTitle: i.state.capitalized,
                      updatedText: "Updated \(serverTime(i.updatedAt))",
                      latencyText: "\(i.latencyMs) ms",
                      uptimeText: "\(i.uptimePct.formatted(fmt))%")
        }
        return Payload(generatedText: serverTime(s.generatedAt), seasonId: s.seasonId, summary: s.summary, rows: rows)
    }
}

// MARK: - Store

@MainActor
final class PocketModel: ObservableObject {
    @Published var status: Payload?
    @Published var isLoading = false
    @Published var errorMessage: String?
    @Published var log: [LogEntry] = []
    @Published var pingCount = 0
    private var seq = 0

    func record(_ text: String) {
        seq += 1
        log.insert(LogEntry(id: seq, text: text), at: 0)
    }

    func ping() {
        pingCount += 1
        record("Ping check #\(pingCount)")
    }

    func refresh(usePrefetch: Bool = false) async {
        guard !isLoading else { return }
        isLoading = true
        errorMessage = nil
        let task = (usePrefetch ? StatusLoader.takePending() : nil) ?? StatusLoader.start()
        do {
            status = try await task.value
        } catch let e as HTTPStatusError {
            errorMessage = e.errorDescription
        } catch {
            errorMessage = "Could not load status: \(error.localizedDescription)"
        }
        isLoading = false
    }
}

// MARK: - Theme

struct Palette {
    let bg, card, border, secondary: Color
    static let light = Palette(dark: false)
    static let darkP = Palette(dark: true)
    static func of(_ dark: Bool) -> Palette { dark ? darkP : light }
    private init(dark: Bool) {
        bg = dark ? Color(white: 0.09) : Color(white: 0.955)
        card = dark ? Color(white: 0.155) : .white
        border = dark ? Color(white: 0.26) : Color(white: 0.86)
        secondary = dark ? Color(white: 0.74) : Color(white: 0.34)
    }
}

func stateColors(_ state: String, dark: Bool) -> (fg: Color, bg: Color) {
    switch state {
    case "operational":
        return dark ? (Color(red: 0.55, green: 0.92, blue: 0.62), Color.green.opacity(0.2))
                    : (Color(red: 0.05, green: 0.42, blue: 0.18), Color.green.opacity(0.15))
    case "degraded":
        return dark ? (Color(red: 1.0, green: 0.8, blue: 0.4), Color.orange.opacity(0.22))
                    : (Color(red: 0.6, green: 0.3, blue: 0.0), Color.orange.opacity(0.16))
    default:
        return dark ? (Color(red: 0.7, green: 0.78, blue: 1.0), Color.blue.opacity(0.24))
                    : (Color(red: 0.12, green: 0.25, blue: 0.7), Color.blue.opacity(0.12))
    }
}

// MARK: - App

@main
struct AppBenchSwiftUIApp: App {
    init() {
        // Kick off the first request before any view is built.
        StatusLoader.pending = StatusLoader.start()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .frame(minWidth: 900, minHeight: 640)
        }
        .defaultSize(width: 1000, height: 720)
    }
}

struct RootView: View {
    @StateObject private var model = PocketModel()
    @AppStorage("theme") private var theme = "light"
    @AppStorage("density") private var density = "comfortable"
    @AppStorage("preferredRegion") private var region = "All"
    @State private var tab: AppTab = .overview

    private var dark: Bool { theme == "dark" }

    var body: some View {
        let palette = Palette.of(dark)
        VStack(spacing: 0) {
            header(palette)
            Divider()
            Group {
                switch tab {
                case .overview: OverviewView(model: model, region: $region, dark: dark, compact: density == "compact")
                case .activity: ActivityView(model: model, palette: palette)
                case .settings: SettingsView(model: model, theme: $theme, density: $density, region: $region, palette: palette)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(palette.bg)
        .preferredColorScheme(dark ? .dark : .light)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("app-root")
        .task { await model.refresh(usePrefetch: true) }
    }

    private func header(_ palette: Palette) -> some View {
        HStack(spacing: 12) {
            Image(systemName: "bolt.horizontal.circle.fill")
                .font(.title2).foregroundStyle(Color.accentColor)
            Text("PocketLaunch").font(.title2.weight(.bold))
            Spacer(minLength: 16)
            HStack(spacing: 4) {
                ForEach(AppTab.allCases, id: \.self) { t in
                    Button {
                        guard tab != t else { return }
                        tab = t
                        model.record("Switched to \(t.title) tab")
                    } label: {
                        Label(t.title, systemImage: t.icon)
                            .font(.body.weight(.medium))
                            .padding(.horizontal, 14).padding(.vertical, 7)
                            .foregroundStyle(tab == t ? Color.white : Color.primary)
                            .background(RoundedRectangle(cornerRadius: 8).fill(tab == t ? Color.accentColor : Color.clear))
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("tab-\(t.rawValue)")
                    .accessibilityAddTraits(tab == t ? .isSelected : [])
                }
            }
            .padding(4)
            .background(RoundedRectangle(cornerRadius: 11).fill(palette.card))
            .overlay(RoundedRectangle(cornerRadius: 11).stroke(palette.border))
        }
        .padding(.horizontal, 24).padding(.vertical, 14)
    }
}

// MARK: - Shared

struct Card<Content: View>: View {
    let palette: Palette
    @ViewBuilder let content: Content
    var body: some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(RoundedRectangle(cornerRadius: 12).fill(palette.card))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(palette.border))
    }
}

// MARK: - Overview

struct OverviewView: View {
    @ObservedObject var model: PocketModel
    @Binding var region: String
    let dark: Bool
    let compact: Bool

    var body: some View {
        let palette = Palette.of(dark)
        let all = model.status?.rows ?? []
        let items = region == "All" ? all : all.filter { $0.region == region }
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Service Status").font(.title3.weight(.semibold))
                    if let s = model.status {
                        Text("Generated \(s.generatedText)").font(.caption).foregroundStyle(palette.secondary)
                    }
                }
                Spacer()
                if model.isLoading { ProgressView().controlSize(.small).accessibilityIdentifier("loading-indicator") }
                Button {
                    model.record("Manual refresh")
                    Task { await model.refresh() }
                } label: { Label("Refresh", systemImage: "arrow.clockwise") }
                    .controlSize(.large)
                    .disabled(model.isLoading)
                    .accessibilityIdentifier("btn-refresh")
            }

            LazyVGrid(columns: [GridItem(.adaptive(minimum: 180), spacing: 12)], spacing: 12) {
                kpi("Operational", model.status?.summary.operational, "operational", "checkmark.circle.fill", palette)
                kpi("Degraded", model.status?.summary.degraded, "degraded", "exclamationmark.triangle.fill", palette)
                kpi("Maintenance", model.status?.summary.maintenance, "maintenance", "wrench.and.screwdriver.fill", palette)
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(allRegions, id: \.self) { r in
                        let selected = region == r
                        Button {
                            guard region != r else { return }
                            region = r
                            model.record("Filter changed to \(r)")
                        } label: {
                            Text(r).font(.callout.weight(.medium))
                                .padding(.horizontal, 14).padding(.vertical, 7)
                                .foregroundStyle(selected ? Color.white : Color.primary)
                                .background(Capsule().fill(selected ? Color.accentColor : palette.card))
                                .overlay(Capsule().stroke(selected ? Color.clear : palette.border))
                                .contentShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier(r == "All" ? "filter-region-all" : "filter-region-\(r)")
                        .accessibilityAddTraits(selected ? .isSelected : [])
                    }
                }
            }

            if let err = model.errorMessage {
                Label(err, systemImage: "wifi.exclamationmark")
                    .foregroundStyle(stateColors("degraded", dark: dark).fg)
                    .accessibilityIdentifier("error-banner")
            }

            ScrollView {
                LazyVStack(spacing: compact ? 6 : 12) {
                    if items.isEmpty {
                        Text(model.status == nil ? (model.isLoading ? "Loading services…" : "No data") : "No services in \(region)")
                            .foregroundStyle(palette.secondary).padding(.top, 30)
                    }
                    ForEach(items) { ServiceRow(item: $0, dark: dark, compact: compact).equatable() }
                }
                .padding(.bottom, 16)
            }
            .accessibilityIdentifier("service-list")
        }
        .padding(.horizontal, 24).padding(.top, 18)
    }

    private func kpi(_ title: String, _ value: Int?, _ state: String, _ icon: String, _ palette: Palette) -> some View {
        let c = stateColors(state, dark: dark)
        return Card(palette: palette) {
            HStack(spacing: 12) {
                Image(systemName: icon).font(.title2).foregroundStyle(c.fg)
                    .frame(width: 44, height: 44).background(Circle().fill(c.bg))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.subheadline).foregroundStyle(palette.secondary)
                    Text(value.map(String.init) ?? "–")
                        .font(.system(.title, design: .rounded).weight(.bold))
                        .accessibilityIdentifier("kpi-\(state)")
                }
            }
        }
    }
}

struct ServiceRow: View, Equatable {
    let item: ServiceVM
    let dark: Bool
    let compact: Bool

    var body: some View {
        let palette = Palette.of(dark)
        let c = stateColors(item.state, dark: dark)
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(item.service).font(.headline).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    Text(item.region).font(.caption.weight(.semibold).monospaced())
                        .padding(.horizontal, 8).padding(.vertical, 3)
                        .background(Capsule().fill(palette.bg))
                        .overlay(Capsule().stroke(palette.border))
                    Text(item.updatedText).font(.caption).foregroundStyle(palette.secondary)
                }
            }
            Spacer(minLength: 12)
            VStack(alignment: .trailing, spacing: 6) {
                HStack(spacing: 5) {
                    Circle().fill(c.fg).frame(width: 7, height: 7)
                    Text(item.stateTitle).font(.caption.weight(.bold))
                }
                .foregroundStyle(c.fg)
                .padding(.horizontal, 10).padding(.vertical, 4)
                .background(Capsule().fill(c.bg))
                HStack(spacing: 10) {
                    Label(item.latencyText, systemImage: "timer")
                    Label(item.uptimeText, systemImage: "arrow.up.circle")
                }
                .font(.callout.monospacedDigit()).foregroundStyle(palette.secondary)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, compact ? 8 : 18)
        .background(RoundedRectangle(cornerRadius: 12).fill(palette.card))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(palette.border))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("service-row-\(item.id)")
    }
}

// MARK: - Activity

struct ActivityView: View {
    @ObservedObject var model: PocketModel
    let palette: Palette

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Card(palette: palette) {
                HStack(spacing: 16) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Ping Check").font(.title3.weight(.semibold))
                        Text("Checks run this session").font(.subheadline).foregroundStyle(palette.secondary)
                    }
                    Spacer()
                    Text("\(model.pingCount)")
                        .font(.system(size: 34, weight: .bold, design: .rounded).monospacedDigit())
                        .accessibilityIdentifier("ping-count")
                    Button { model.ping() } label: {
                        Label("Ping Check", systemImage: "dot.radiowaves.left.and.right")
                    }
                    .buttonStyle(.borderedProminent).controlSize(.large)
                    .accessibilityIdentifier("btn-ping-check")
                }
            }
            Text("Activity Log").font(.title3.weight(.semibold))
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 6) {
                    if model.log.isEmpty {
                        Text("No interactions recorded yet.").foregroundStyle(palette.secondary).padding(.top, 8)
                    }
                    ForEach(model.log) { e in
                        HStack(spacing: 12) {
                            Text("#\(e.id)").font(.callout.monospacedDigit()).foregroundStyle(palette.secondary)
                                .frame(minWidth: 40, alignment: .leading)
                            Text(e.text)
                            Spacer()
                        }
                        .padding(.horizontal, 14).padding(.vertical, 9)
                        .background(RoundedRectangle(cornerRadius: 8).fill(palette.card))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(palette.border))
                    }
                }
                .padding(.bottom, 16)
            }
            .accessibilityIdentifier("activity-log")
        }
        .padding(.horizontal, 24).padding(.top, 18)
    }
}

// MARK: - Settings

struct SettingsView: View {
    @ObservedObject var model: PocketModel
    @Binding var theme: String
    @Binding var density: String
    @Binding var region: String
    let palette: Palette

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                section("Appearance") {
                    Toggle(isOn: Binding(get: { theme == "dark" }, set: {
                        theme = $0 ? "dark" : "light"
                        model.record("Theme set to \(theme == "dark" ? "Dark" : "Light")")
                    })) {
                        settingLabel("Dark Mode", "Currently \(theme == "dark" ? "Dark" : "Light") theme")
                    }
                    .toggleStyle(.switch)
                    .accessibilityIdentifier("toggle-theme")
                    Divider()
                    Toggle(isOn: Binding(get: { density == "compact" }, set: {
                        density = $0 ? "compact" : "comfortable"
                        model.record("Density set to \(density.capitalized)")
                    })) {
                        settingLabel("Compact Rows", "Currently \(density.capitalized) density")
                    }
                    .toggleStyle(.switch)
                    .accessibilityIdentifier("toggle-density")
                }
                section("Filtering") {
                    HStack {
                        settingLabel("Default Region", "Applied to the Overview list")
                        Spacer()
                        Picker("Default Region", selection: Binding(get: { region }, set: {
                            region = $0
                            model.record("Default region set to \($0)")
                        })) {
                            ForEach(allRegions, id: \.self) { Text($0).tag($0) }
                        }
                        .labelsHidden().pickerStyle(.menu).frame(width: 180)
                        .accessibilityIdentifier("select-default-region")
                    }
                }
                section("About / Build Info") {
                    infoRow("AppBench Season") {
                        Text(model.status?.seasonId ?? (model.isLoading ? "Loading…" : "Unavailable"))
                            .font(.body.monospaced().weight(.semibold))
                            .accessibilityIdentifier("about-season")
                    }
                    Divider()
                    infoRow("Fixture URL") {
                        Text(AppBenchEnv.fixtureBaseUrl).font(.body.monospaced()).textSelection(.enabled)
                            .accessibilityIdentifier("about-fixture-url")
                    }
                    if let g = model.status?.generatedText {
                        Divider()
                        infoRow("Data Generated") { Text(g).font(.body.monospaced()) }
                    }
                }
            }
            .frame(maxWidth: 720, alignment: .leading)
            .padding(.horizontal, 24).padding(.vertical, 18)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func section<C: View>(_ title: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title.uppercased()).font(.caption.weight(.semibold)).foregroundStyle(palette.secondary)
            Card(palette: palette) { VStack(alignment: .leading, spacing: 12) { content() } }
        }
    }

    private func settingLabel(_ title: String, _ subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.body.weight(.medium))
            Text(subtitle).font(.caption).foregroundStyle(palette.secondary)
        }
    }

    private func infoRow<V: View>(_ label: String, @ViewBuilder _ value: () -> V) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).foregroundStyle(palette.secondary)
            Spacer(minLength: 16)
            value().multilineTextAlignment(.trailing)
        }
    }
}
