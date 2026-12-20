import SwiftUI

enum AppBenchEnv {
    static var fixtureBaseUrl: String {
        ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747"
    }
    static var runNonce: String {
        ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local"
    }
}

@main
struct AppBenchSwiftUIApp: App {
    var body: some Scene {
        WindowGroup {
            Text("AppBench SwiftUI Starter")
                .accessibilityIdentifier("app-root")
                .frame(minWidth: 900, minHeight: 640)
        }
    }
}
