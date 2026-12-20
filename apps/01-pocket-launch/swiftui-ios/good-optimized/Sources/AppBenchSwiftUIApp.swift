import SwiftUI
import Foundation
import Observation

// MARK: - Environment

enum AppBenchEnv {
    static let fixtureBaseUrl: String = ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747"
    static let runNonce: String = ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local"
}

let allRegions = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"]

// MARK: - Models

struct StatusSummary: Decodable, Sendable { let operational: Int; let degraded: Int; let maintenance: Int }

struct ServiceItem: Decodable, Identifiable, Equatable, Sendable {
    let id: String
    let service: String
    let region: String
    let state: String
    let latencyMs: Int
    let uptimePct: Double
    let updatedAt: String
}

struct StatusPayload: Decodable, Sendable {
    let generatedAt: String
    let seasonId: String
    let summary: StatusSummary
    let items: [ServiceItem]
}

struct LogEntry: Identifiable, Equatable {
    let id: Int
    let icon: String
    let text: String
}

enum AppTab: String, CaseIterable {
    case overview, activity, settings
    var title: String { rawValue.capitalized }
    var icon: String {
        switch self {
        case .overview: return "square.grid.2x2"
        case .activity: return "waveform.path.ecg"
        case .settings: return "gearshape"
        }
    }
}

// MARK: - Networking (lean session, no disk/memory cache, starts before first frame)

enum StatusAPI {
    static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.urlCache = nil
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.httpMaximumConnectionsPerHost = 2
        return URLSession(configuration: c)
    }()

    static func fetch() async throws -> StatusPayload {
        guard let url = URL(string: AppBenchEnv.fixtureBaseUrl + "/api/v1/pocket/status") else {
            throw URLError(.badURL)
        }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        req.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        let (data, resp) = try await session.data(for: req)
        if let http = resp as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            throw NSError(domain: "AppBench", code: http.statusCode,
                          userInfo: [NSLocalizedDescriptionKey: "Server returned HTTP \(http.statusCode)"])
        }
        return try JSONDecoder().decode(StatusPayload.self, from: data)
    }

    /// Kicked off from App.init so the request is in flight before the first frame renders.
    static let prefetch = Task.detached(priority: .userInitiated) { try await fetch() }
}

// MARK: - Store

@MainActor
@Observable
final class AppModel {
    var payload: StatusPayload?
    var isLoading = false
    var errorMessage: String?
    var pingCount = 0
    var log: [LogEntry] = []
    @ObservationIgnored private var seq = 0
    @ObservationIgnored private var usedPrefetch = false

    func record(_ icon: String, _ text: String) {
        seq += 1
        log.insert(LogEntry(id: seq, icon: icon, text: text), at: 0)
    }

    func load() async {
        guard !isLoading else { return }
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }
        do {
            if !usedPrefetch {
                usedPrefetch = true
                payload = try await StatusAPI.prefetch.value
            } else {
                payload = try await StatusAPI.fetch()
            }
        } catch {
            errorMessage = "Unable to load status: \(error.localizedDescription)"
        }
    }
}

// MARK: - Palette

struct Palette {
    let background: Color, card: Color, stroke: Color, accent: Color, chipBg: Color

    static let light = Palette(background: Color(red: 0.95, green: 0.96, blue: 0.98), card: .white,
                               stroke: Color.black.opacity(0.06), accent: Color(red: 0.12, green: 0.33, blue: 0.82),
                               chipBg: Color.black.opacity(0.05))
    static let dark = Palette(background: Color(red: 0.06, green: 0.07, blue: 0.09), card: Color(red: 0.13, green: 0.14, blue: 0.17),
                              stroke: Color.white.opacity(0.08), accent: Color(red: 0.45, green: 0.65, blue: 1.0),
                              chipBg: Color.white.opacity(0.08))
}

private let opColor = Color(red: 0.05, green: 0.47, blue: 0.22)
private let degColor = Color(red: 0.68, green: 0.33, blue: 0.0)
private let mntColor = Color(red: 0.16, green: 0.34, blue: 0.80)

func stateColor(_ state: String) -> Color {
    switch state {
    case "operational": return opColor
    case "degraded": return degColor
    default: return mntColor
    }
}

private let uptimeStyle = FloatingPointFormatStyle<Double>.number
    .precision(.fractionLength(0...2)).grouping(.never).locale(Locale(identifier: "en_US_POSIX"))

func formatUptime(_ v: Double) -> String { v.formatted(uptimeStyle) + "%" }

// MARK: - App

@main
struct AppBenchSwiftUIApp: App {
    init() { _ = StatusAPI.prefetch }
    var body: some Scene {
        WindowGroup {
            RootView()
            #if os(macOS)
                .frame(minWidth: 900, minHeight: 640)
            #endif
        }
    }
}

struct RootView: View {
    @AppStorage("theme") private var theme = "light"
    @State private var model = AppModel()
    @State private var tab: AppTab = .overview

    var body: some View {
        let dark = theme == "dark"
        let p = dark ? Palette.dark : Palette.light
        VStack(spacing: 0) {
            Group {
                switch tab {
                case .overview: OverviewView(model: model)
                case .activity: ActivityView(model: model)
                case .settings: SettingsView(model: model)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            TabBar(selection: $tab, palette: p) { new in
                model.record("rectangle.stack", "Switched to \(new.title) tab")
            }
        }
        .background(p.background.ignoresSafeArea())
        .environment(\.palette, p)
        .preferredColorScheme(dark ? .dark : .light)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("app-root")
        .task { await model.load() }
    }
}

private struct PaletteKey: EnvironmentKey { static let defaultValue = Palette.light }
extension EnvironmentValues {
    var palette: Palette {
        get { self[PaletteKey.self] }
        set { self[PaletteKey.self] = newValue }
    }
}

struct TabBar: View {
    @Binding var selection: AppTab
    let palette: Palette
    let onChange: (AppTab) -> Void

    var body: some View {
        HStack(spacing: 0) {
            ForEach(AppTab.allCases, id: \.self) { t in
                Button {
                    guard selection != t else { return }
                    selection = t
                    onChange(t)
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: t.icon).font(.system(size: 18, weight: .semibold))
                        Text(t.title).font(.caption.weight(.medium)).lineLimit(1).minimumScaleFactor(0.8)
                    }
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .foregroundStyle(selection == t ? palette.accent : Color.secondary)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t.title)
                .accessibilityAddTraits(selection == t ? [.isSelected] : [])
                .accessibilityIdentifier("tab-\(t.rawValue)")
            }
        }
        .padding(.horizontal, 8)
        .padding(.top, 6)
        .background(palette.card.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(palette.stroke).frame(height: 1) }
    }
}

// MARK: - Shared components

struct Card<Content: View>: View {
    @Environment(\.palette) private var p
    @ViewBuilder let content: Content
    var body: some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(p.card, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(p.stroke))
    }
}

struct ScreenHeader: View {
    let title: String
    let subtitle: String
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
            Text(subtitle).font(.subheadline).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Overview

struct OverviewView: View {
    let model: AppModel
    @AppStorage("preferredRegion") private var region = "All"
    @AppStorage("density") private var density = "comfortable"
    @Environment(\.palette) private var p

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack(alignment: .top) {
                    ScreenHeader(title: "PocketLaunch",
                                 subtitle: model.payload.map { "Generated \($0.generatedAt)" } ?? "Fetching live status…")
                    refreshButton
                }
                kpis
                if let err = model.errorMessage {
                    Label(err, systemImage: "exclamationmark.triangle.fill")
                        .font(.subheadline)
                        .foregroundStyle(degColor)
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(degColor.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
                }
                chips
                serviceList
            }
            .padding(20)
        }
    }

    private var refreshButton: some View {
        Button {
            model.record("arrow.clockwise", "Manual refresh requested")
            Task { await model.load() }
        } label: {
            ZStack {
                if model.isLoading { ProgressView().controlSize(.small) }
                else { Image(systemName: "arrow.clockwise").font(.system(size: 17, weight: .semibold)) }
            }
            .frame(width: 44, height: 44)
            .foregroundStyle(p.accent)
            .background(p.chipBg, in: Circle())
        }
        .buttonStyle(.plain)
        .disabled(model.isLoading)
        .accessibilityLabel(model.isLoading ? "Refreshing" : "Refresh")
        .accessibilityIdentifier("btn-refresh")
    }

    private var kpis: some View {
        let s = model.payload?.summary
        return LazyVGrid(columns: [GridItem(.adaptive(minimum: 100), spacing: 12)], spacing: 12) {
            kpi("Operational", s?.operational, opColor, "kpi-operational")
            kpi("Degraded", s?.degraded, degColor, "kpi-degraded")
            kpi("Maintenance", s?.maintenance, mntColor, "kpi-maintenance")
        }
    }

    private func kpi(_ title: String, _ value: Int?, _ color: Color, _ id: String) -> some View {
        Card {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    Circle().fill(color).frame(width: 8, height: 8)
                    Text(title).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                        .lineLimit(1).minimumScaleFactor(0.7)
                }
                Text(value.map(String.init) ?? "–")
                    .font(.system(.title, design: .rounded).weight(.bold))
                    .accessibilityLabel("\(title) \(value.map(String.init) ?? "loading")")
                    .accessibilityIdentifier(id)
            }
        }
    }

    private var chips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(allRegions, id: \.self) { r in
                    let selected = region == r
                    Button {
                        guard region != r else { return }
                        region = r
                        model.record("line.3.horizontal.decrease.circle", "Filter set to \(r)")
                    } label: {
                        Text(r).font(.subheadline.weight(.semibold))
                            .padding(.horizontal, 14)
                            .frame(minHeight: 44)
                            .foregroundStyle(selected ? Color.white : Color.primary)
                            .background(selected ? mntColor : p.chipBg, in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selected ? [.isSelected] : [])
                    .accessibilityIdentifier("filter-region-\(r == "All" ? "all" : r)")
                }
            }
        }
    }

    private var serviceList: some View {
        let compact = density == "compact"
        let items = model.payload?.items ?? []
        let filtered = region == "All" ? items : items.filter { $0.region == region }
        return LazyVStack(spacing: compact ? 8 : 12) {
            if model.payload == nil && model.isLoading {
                ProgressView("Loading services…").padding(30)
            } else if filtered.isEmpty {
                Text(model.payload == nil ? "No data loaded yet." : "No services in \(region).")
                    .foregroundStyle(.secondary).padding(30)
            }
            ForEach(filtered) { item in
                ServiceRow(item: item, compact: compact, p: p).equatable()
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("service-list")
    }
}

struct ServiceRow: View, Equatable {
    let item: ServiceItem
    let compact: Bool
    let p: Palette

    static func == (a: ServiceRow, b: ServiceRow) -> Bool {
        a.item == b.item && a.compact == b.compact && a.p.card == b.p.card
    }

    var body: some View {
        VStack(alignment: .leading, spacing: compact ? 6 : 12) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(item.service).font(.headline).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 8)
                Text(item.state.capitalized)
                    .font(.caption.weight(.bold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 10).padding(.vertical, 4)
                    .background(stateColor(item.state), in: Capsule())
            }
            HStack(spacing: 10) {
                Text(item.region)
                    .font(.caption.monospaced().weight(.medium))
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(p.chipBg, in: RoundedRectangle(cornerRadius: 6))
                Spacer(minLength: 4)
                Label("\(item.latencyMs) ms", systemImage: "bolt.fill")
                Label(formatUptime(item.uptimePct), systemImage: "chart.line.uptrend.xyaxis")
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.75)
            if !compact {
                Text("Updated \(item.updatedAt)").font(.caption2).foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, compact ? 8 : 18)
        .background(p.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(p.stroke))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("service-row-\(item.id)")
    }
}

// MARK: - Activity

struct ActivityView: View {
    let model: AppModel
    @Environment(\.palette) private var p

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                ScreenHeader(title: "Activity", subtitle: "Session interaction log")
                Card {
                    HStack(spacing: 16) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Ping checks").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                            Text("\(model.pingCount)")
                                .font(.system(.largeTitle, design: .rounded).weight(.bold))
                                .accessibilityIdentifier("ping-count")
                        }
                        Spacer()
                        Button {
                            model.pingCount += 1
                            model.record("dot.radiowaves.left.and.right", "Ping check #\(model.pingCount)")
                        } label: {
                            Label("Ping Check", systemImage: "dot.radiowaves.left.and.right")
                                .font(.headline)
                                .padding(.horizontal, 18)
                                .frame(minHeight: 48)
                                .foregroundStyle(.white)
                                .background(mntColor, in: Capsule())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("btn-ping-check")
                    }
                }
                Text("Log").font(.title3.bold())
                LazyVStack(spacing: 8) {
                    if model.log.isEmpty {
                        Text("No interactions yet.").foregroundStyle(.secondary).padding(24)
                    }
                    ForEach(model.log) { e in
                        LogRow(entry: e, p: p).equatable()
                    }
                }
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("activity-log")
            }
            .padding(20)
        }
    }
}

struct LogRow: View, Equatable {
    let entry: LogEntry
    let p: Palette
    static func == (a: LogRow, b: LogRow) -> Bool { a.entry == b.entry && a.p.card == b.p.card }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: entry.icon).foregroundStyle(p.accent).frame(width: 24)
            Text(entry.text).font(.subheadline)
            Spacer(minLength: 8)
            Text("#\(entry.id)").font(.caption.monospaced()).foregroundStyle(.secondary)
        }
        .padding(12)
        .background(p.card, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(p.stroke))
    }
}

// MARK: - Settings

struct SettingsView: View {
    let model: AppModel
    @AppStorage("theme") private var theme = "light"
    @AppStorage("preferredRegion") private var region = "All"
    @AppStorage("density") private var density = "comfortable"

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                ScreenHeader(title: "Settings", subtitle: "Preferences persist across launches")
                Card {
                    VStack(alignment: .leading, spacing: 14) {
                        Toggle(isOn: Binding(get: { theme == "dark" }, set: { on in
                            theme = on ? "dark" : "light"
                            model.record("circle.lefthalf.filled", "Theme set to \(theme)")
                        })) {
                            settingLabel("Dark Mode", theme == "dark" ? "Dark theme active" : "Light theme active")
                        }
                        .toggleStyle(.switch)
                        .frame(minHeight: 44)
                        .accessibilityIdentifier("toggle-theme")
                        Divider()
                        Toggle(isOn: Binding(get: { density == "compact" }, set: { on in
                            density = on ? "compact" : "comfortable"
                            model.record("rectangle.compress.vertical", "Density set to \(density)")
                        })) {
                            settingLabel("Compact Rows", density == "compact" ? "Compact density" : "Comfortable density")
                        }
                        .toggleStyle(.switch)
                        .frame(minHeight: 44)
                        .accessibilityIdentifier("toggle-density")
                        Divider()
                        HStack {
                            settingLabel("Default Region", "Applied to Overview filter")
                            Spacer()
                            Picker("Default Region", selection: Binding(get: { region }, set: { r in
                                region = r
                                model.record("globe", "Default region set to \(r)")
                            })) {
                                ForEach(allRegions, id: \.self) { Text($0).tag($0) }
                            }
                            .pickerStyle(.menu)
                            .labelsHidden()
                            .accessibilityIdentifier("select-default-region")
                        }
                        .frame(minHeight: 44)
                    }
                }
                Text("About / Build Info").font(.title3.bold())
                Card {
                    VStack(alignment: .leading, spacing: 12) {
                        infoRow("AppBench Season", model.payload?.seasonId ?? (model.isLoading ? "Loading…" : "Unavailable"), "about-season")
                        Divider()
                        infoRow("Fixture URL", AppBenchEnv.fixtureBaseUrl, "about-fixture-url")
                        Divider()
                        infoRow("Data Generated", model.payload?.generatedAt ?? "—", "about-generated-at")
                    }
                }
            }
            .padding(20)
        }
    }

    private func settingLabel(_ title: String, _ sub: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.body.weight(.semibold))
            Text(sub).font(.caption).foregroundStyle(.secondary)
        }
    }

    private func infoRow(_ label: String, _ value: String, _ id: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            Text(value).font(.body.monospaced()).textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier(id)
        }
    }
}
