import AppKit

enum AppBenchEnv {
    static var fixtureBaseUrl: String {
        ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747"
    }

    static var runNonce: String {
        ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local"
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var windows: [NSWindow] = []

    func applicationDidFinishLaunching(_ notification: Notification) {
        openNewWindow()
    }

    func openNewWindow() {
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1080, height: 720),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "AppBench"
        let root = NSView(frame: window.contentRect(forFrameRect: window.frame))
        root.setAccessibilityIdentifier("app-root")
        window.contentView = root
        window.center()
        window.makeKeyAndOrderFront(nil)
        windows.append(window)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
