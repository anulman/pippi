import AppKit
import WebKit

@_cdecl("pippi_start_v1")
@MainActor public func start() -> Int32 {
    let args = CommandLine.arguments
    guard args.count == 2, let url = URL(string: args[1]), url.scheme == "http", url.host == "127.0.0.1",
          let info = Bundle.main.infoDictionary, info["PippiManifestVersion"] as? String == "1",
          let name = info["CFBundleName"] as? String, let id = info["PippiAppIdentifier"] as? String,
          URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.filter({ $0.name == "app" }) == [.init(name: "app", value: id)]
    else { return 1 }
    let delegate = InstalledWindow(name: name, url: url)
    let application = NSApplication.shared
    application.delegate = delegate
    application.setActivationPolicy(.regular)
    withExtendedLifetime(delegate) { application.run() }
    return 0
}

@MainActor
private final class InstalledWindow: NSObject, NSApplicationDelegate {
    let name: String
    let url: URL
    let channel = FileHandle(fileDescriptor: 3, closeOnDealloc: true)
    private var page: HostedPage?
    private var chatWindow: ChatWindow?
    private var window: NSWindow?

    init(name: String, url: URL) {
        self.name = name
        self.url = url
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let bar = NSMenu()
        let app = NSMenu(title: name)
        app.addItem(withTitle: "New Window", action: #selector(newWindow), keyEquivalent: "n").target = self
        app.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        app.addItem(withTitle: "Quit \(name)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        bar.addItem(withTitle: name, action: nil, keyEquivalent: "").submenu = app
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        bar.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit
        let help = NSMenu(title: "Help")
        help.addItem(withTitle: "Chat", action: #selector(chat), keyEquivalent: "").target = self
        bar.addItem(withTitle: "Help", action: nil, keyEquivalent: "").submenu = help
        NSApp.mainMenu = bar
        NSApp.helpMenu = help
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 960, height: 640),
            styleMask: [.titled, .resizable, .closable, .miniaturizable], backing: .buffered, defer: false)
        self.window = window
        window.isReleasedWhenClosed = false
        window.isRestorable = false
        window.title = name
        window.center()
        let page = HostedPage(url: url, channel: channel) { NSApp.terminate(nil) }
        self.page = page
        window.contentView = page.view
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc private func chat() {
        guard let page else { return }
        if chatWindow == nil {
            let chat = ChatWindow(name: name, url: url) { [weak page] in page?.chat($0) }
            page.onChat = { [weak chat] in chat?.receive($0) }
            chatWindow = chat
        }
        chatWindow?.show()
    }

    @objc private func newWindow() { page?.command(.newWindow) }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}
