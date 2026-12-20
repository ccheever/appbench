import AppKit

struct StatusItem: Decodable {
    let id: String, service: String, region: String, state: String
    let latencyMs: Int
    let uptimePct: Double
    let updatedAt: String
}
struct StatusSummary: Decodable { let operational: Int, degraded: Int, maintenance: Int }
struct StatusPayload: Decodable {
    let generatedAt: String, seasonId: String
    let summary: StatusSummary
    let items: [StatusItem]
}

extension Notification.Name {
    static let storeData = Notification.Name("pl.data")
    static let storeActivity = Notification.Name("pl.activity")
    static let storeSettings = Notification.Name("pl.settings")
}

func serverTime(_ iso: String) -> String {
    iso.replacingOccurrences(of: "T", with: " ").replacingOccurrences(of: "Z", with: " UTC")
}

final class Store {
    static let shared = Store()
    static let regions = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"]

    private let defaults = UserDefaults.standard
    private(set) var payload: StatusPayload?
    private(set) var loading = false
    private(set) var error: String?
    private(set) var log: [String] = []
    private(set) var pingCount = 0
    private var seq = 0

    private let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.urlCache = nil
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 15
        return URLSession(configuration: c)
    }()

    var isDark: Bool {
        didSet { defaults.set(isDark ? "dark" : "light", forKey: "theme"); applyTheme(); post(.storeSettings) }
    }
    var compact: Bool {
        didSet { defaults.set(compact, forKey: "compact"); post(.storeSettings) }
    }
    var defaultRegion: String {
        didSet { defaults.set(defaultRegion, forKey: "defaultRegion"); post(.storeSettings) }
    }

    private init() {
        isDark = defaults.string(forKey: "theme") == "dark"
        compact = defaults.bool(forKey: "compact")
        let r = defaults.string(forKey: "defaultRegion") ?? "All"
        defaultRegion = Store.regions.contains(r) ? r : "All"
        addLog("Session started")
    }

    func applyTheme() {
        NSApp?.appearance = NSAppearance(named: isDark ? .darkAqua : .aqua)
    }

    private func post(_ n: Notification.Name) { NotificationCenter.default.post(name: n, object: nil) }

    func addLog(_ s: String) {
        seq += 1
        log.append("#\(seq)  \(s)")
        post(.storeActivity)
    }

    func ping() {
        pingCount += 1
        addLog("Ping Check (count \(pingCount))")
    }

    func refresh(manual: Bool) {
        if manual { addLog("Manual refresh") }
        guard !loading else { return }
        guard let url = URL(string: AppBenchEnv.fixtureBaseUrl + "/api/v1/pocket/status") else {
            error = "Invalid fixture URL"; post(.storeData); return
        }
        loading = true
        error = nil
        post(.storeData)
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        req.setValue(AppBenchEnv.runNonce, forHTTPHeaderField: "X-AppBench-Run-Nonce")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        session.dataTask(with: req) { data, resp, err in
            var result: StatusPayload?
            var msg: String?
            if let err = err {
                msg = err.localizedDescription
            } else if let h = resp as? HTTPURLResponse, !(200..<300).contains(h.statusCode) {
                msg = "HTTP \(h.statusCode)"
            } else if let data = data {
                result = try? JSONDecoder().decode(StatusPayload.self, from: data)
                if result == nil { msg = "Invalid response payload" }
            } else {
                msg = "Empty response"
            }
            DispatchQueue.main.async {
                self.loading = false
                if let result = result { self.payload = result }
                self.error = msg
                self.post(.storeData)
            }
        }.resume()
    }
}
