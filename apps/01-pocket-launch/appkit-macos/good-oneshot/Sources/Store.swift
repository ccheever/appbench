import AppKit

struct StatusSummary: Codable { let operational: Int; let degraded: Int; let maintenance: Int }
struct StatusItem: Codable {
    let id: String; let service: String; let region: String; let state: String
    let latencyMs: Int; let uptimePct: Double; let updatedAt: String
}
struct StatusPayload: Codable {
    let generatedAt: String; let seasonId: String; let summary: StatusSummary; let items: [StatusItem]
}

extension Notification.Name { static let storeChanged = Notification.Name("PocketStoreChanged") }

/// Shared app state across all windows (one process/runtime).
final class Store {
    static let shared = Store()
    static let regions = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"]

    private let defaults = UserDefaults.standard
    private(set) var payload: StatusPayload?
    private(set) var loading = false
    private(set) var errorMessage: String?
    private(set) var log: [String] = []
    private(set) var pingCount = 0
    private(set) var filter: String = "All"

    var isDark: Bool {
        get { defaults.string(forKey: "theme") == "dark" }
        set { defaults.set(newValue ? "dark" : "light", forKey: "theme"); defaults.synchronize(); applyTheme() }
    }
    var isCompact: Bool {
        get { defaults.bool(forKey: "densityCompact") }
        set { defaults.set(newValue, forKey: "densityCompact"); defaults.synchronize() }
    }
    var defaultRegion: String {
        get { let r = defaults.string(forKey: "defaultRegion") ?? "All"; return Store.regions.contains(r) ? r : "All" }
        set { defaults.set(newValue, forKey: "defaultRegion"); defaults.synchronize() }
    }

    private init() {
        filter = defaultRegion
    }

    var visibleItems: [StatusItem] {
        let items = payload?.items ?? []
        return filter == "All" ? items : items.filter { $0.region == filter }
    }

    func applyTheme() { NSApp.appearance = NSAppearance(named: isDark ? .darkAqua : .aqua) }

    func record(_ text: String) { log.insert("\(log.count + 1).  \(text)", at: 0) }

    func notify() { NotificationCenter.default.post(name: .storeChanged, object: nil) }

    func setFilter(_ region: String) {
        guard region != filter, Store.regions.contains(region) else { return }
        filter = region
        record("Region filter → \(region)")
        notify()
    }

    func ping() {
        pingCount += 1
        record("Ping Check — count \(pingCount)")
        notify()
    }

    func refresh(manual: Bool) {
        guard !loading else { return }
        loading = true
        errorMessage = nil
        if manual { record("Manual refresh") }
        notify()
        guard let url = URL(string: AppBenchEnv.fixtureBaseUrl + "/api/v1/pocket/status") else {
            loading = false; errorMessage = "Invalid fixture URL"; notify(); return
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        URLSession.shared.dataTask(with: request) { data, response, error in
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            let decoded = data.flatMap { try? JSONDecoder().decode(StatusPayload.self, from: $0) }
            let message = error?.localizedDescription
            DispatchQueue.main.async {
                self.loading = false
                if let decoded, (200..<300).contains(code) {
                    self.payload = decoded
                } else {
                    self.errorMessage = message ?? (code == 0 ? "Invalid response" : "HTTP \(code)")
                }
                self.notify()
            }
        }.resume()
    }
}
