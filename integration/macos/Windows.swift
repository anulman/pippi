import AppKit
import WebKit

func run(_ delegate: Windows) -> Int32 {
    let app = NSApplication.shared
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    withExtendedLifetime(delegate) { app.run() }
    return 0
}

class Windows: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate {
    private var openWindows = Set<NSWindow>()
    let name: String
    let target: RoamApp?
    private(set) var count = 0

    init(name: String, target: RoamApp?) {
        self.name = name
        self.target = target
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let bar = NSMenu()
        let menu = NSMenu(title: name)
        bar.addItem(withTitle: name, action: nil, keyEquivalent: "").submenu = menu
        let new = menu.addItem(withTitle: "New Window", action: #selector(newWindow), keyEquivalent: "n")
        new.target = self
        menu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit \(name)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        NSApp.mainMenu = bar
        openInitialWindows()
    }

    func openInitialWindows() {
        newWindow()
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func windowWillClose(_ notification: Notification) {
        if let window = notification.object as? NSWindow { openWindows.remove(window) }
    }

    @objc func newWindow() {
        count += 1
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 640, height: 410),
                              styleMask: [.titled, .resizable, .closable, .miniaturizable],
                              backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.delegate = self
        openWindows.insert(window)
        window.title = "\(name) · \(count)"
        window.center()
        let shift = CGFloat((count - 1) % 6) * 26
        window.setFrameOrigin(NSPoint(x: window.frame.minX + shift, y: window.frame.minY - shift))
        let web = WKWebView()
        web.navigationDelegate = self
        window.contentView = web
        window.makeKeyAndOrderFront(nil)
        load(web, in: window)
    }

    func load(_ web: WKWebView, in window: NSWindow) {
        guard let target else { return }
        window.setContentSize(NSSize(width: 960, height: 640))
        window.center()
        web.load(URLRequest(url: target.url))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let target, action.targetFrame?.isMainFrame != false {
            guard let url = action.request.url, target.permits(url) else { return decisionHandler(.cancel) }
        }
        decisionHandler(.allow)
    }
}
