import AppKit

enum AppBenchEnv {
    static let fixtureBaseUrl: String = {
        var base = ProcessInfo.processInfo.environment["APPBENCH_FIXTURE_BASE_URL"] ?? "http://127.0.0.1:4747"
        while base.hasSuffix("/") { base.removeLast() }
        return base
    }()

    static let runNonce: String = ProcessInfo.processInfo.environment["APPBENCH_RUN_NONCE"] ?? "dev-local"
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuItemValidation {
    private var controllers: [ShellController] = []
    private let maxWindows = 3

    func applicationDidFinishLaunching(_ notification: Notification) {
        Store.shared.applyTheme()
        buildMenu()
        newWindow(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc func newWindow(_ sender: Any?) {
        guard controllers.count < maxWindows else { NSSound.beep(); return }
        let controller = ShellController()
        controller.onClose = { [weak self] closed in self?.controllers.removeAll { $0 === closed } }
        if let last = controllers.last?.window {
            controller.window.setFrameTopLeftPoint(NSPoint(x: last.frame.minX + 28, y: last.frame.maxY - 28))
        } else {
            controller.window.center()
        }
        controllers.append(controller)
        controller.window.makeKeyAndOrderFront(nil)
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        if menuItem.action == #selector(newWindow(_:)) { return controllers.count < maxWindows }
        return true
    }

    private func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem()
        main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About PocketLaunch",
                        action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit PocketLaunch", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu

        let fileItem = NSMenuItem()
        main.addItem(fileItem)
        let fileMenu = NSMenu(title: "File")
        let newItem = fileMenu.addItem(withTitle: "New Window", action: #selector(newWindow(_:)), keyEquivalent: "n")
        newItem.target = self
        fileMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        fileItem.submenu = fileMenu
        NSApp.mainMenu = main
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }
}

// Kick off the status request before the run loop starts to minimize time-to-first-API.
Store.shared.refresh(manual: false)

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
