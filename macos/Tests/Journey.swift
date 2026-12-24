import WebKit

@MainActor
private final class FinderDelivery: NSObject, NSApplicationDelegate {
    weak var host: PipHost?
    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls { host?.receiveLink(url) }
    }
}

@main
@MainActor
struct Journey {
    enum Failure: Error { case notIsolated, unavailable, duplicate, timedOut(Int) }
    static var locked: Bool {
        (CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool == true
    }
    private static let delivery = FinderDelivery()
    static let relay = "demo.engineering.app"
    static let meal = "meal.plan.app"

    static func main() {
        let app = NSApplication.shared
        app.delegate = delivery
        app.setActivationPolicy(.regular)
        Task { @MainActor in
            do { try await run() }
            catch {
                print("Journey failed", type(of: error))
                if let failure = error as? Failure { print(failure) }
                exit(1)
            }
            app.terminate(nil)
        }
        app.run()
    }

    static func run() async throws {
        guard let parent = Bundle.main.bundleIdentifier, parent.hasPrefix("test.pippi."),
              UUID(uuidString: String(parent.dropFirst("test.pippi.".count))) != nil,
              Bundle.main.infoDictionary?["CFBundleName"] as? String == parent else { throw Failure.notIsolated }
        let root = try PiEndpoint.directory(parent)
        let apps = try InstallationIndex.applications("\(parent) Apps")
        let fm = FileManager.default
        guard !fm.fileExists(atPath: root.path), !fm.fileExists(atPath: apps.path) else { throw Failure.notIsolated }
        try fm.createDirectory(at: root, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        defer {
            try? fm.removeItem(at: apps)
            try? fm.removeItem(at: root)
        }
        let plugins = root.appendingPathComponent("Server/plugins")
        try fm.createDirectory(at: plugins, withIntermediateDirectories: true)
        let example = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent("meal-plan")
        try fm.copyItem(at: example, to: plugins.appendingPathComponent("meal-plan"))
        try fm.copyItem(at: example.deletingLastPathComponent().appendingPathComponent("engineering"), to: plugins.appendingPathComponent("engineering"))
        try checkIconRequests()
        let host = PipHost(parent: .main) { action, title, _, preview in
            if action == "Install" && title == "Meal Plan" { return preview?.isValid == true }
            return title == "Meal Plan" || title == "Relay" || title == "Counter"
        }
        delivery.host = host
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 720),
                              styleMask: [.titled], backing: .buffered, defer: false)
        defer { window.orderOut(nil) }
        do {
            try await check(host, parent: parent, apps: apps, window: window)
            try await host.run(.stop)
        } catch {
            try? await host.run(.stop)
            throw error
        }
    }

    static func checkIconRequests() throws {
        let pixels = Data(repeating: 255, count: 256 * 256 * 4).base64EncodedString()
        var request: [String: Any] = ["version": 1, "op": "install", "id": meal, "artwork": pixels]
        for op in ["install", "repair"] {
            request["op"] = op
            guard try DeviceRequest.decode(request).icon(for: meal) != nil else { throw Failure.unavailable }
        }
        request["mask"] = Data(repeating: 255, count: 256 * 256).base64EncodedString()
        do {
            _ = try DeviceRequest.decode(request)
            throw Failure.unavailable
        } catch DeviceBridge.Failure.denied {}
        request["mask"] = nil
        request["artwork"] = String(repeating: "!", count: pixels.count)
        do {
            _ = try DeviceRequest.decode(request).icon(for: meal)
            throw Failure.unavailable
        } catch DeviceBridge.Failure.denied {}
        request["artwork"] = pixels
        request["op"] = "open"
        do {
            _ = try DeviceRequest.decode(request)
            throw Failure.unavailable
        } catch DeviceBridge.Failure.denied {}
    }

    static func connect(_ host: PipHost, window: NSWindow) async throws -> WKWebView {
        let offline = ConnectionPage.make(for: host)
        window.contentView = offline
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        try await expect(offline, """
            document.body?.dataset.ready === 'true' && document.querySelector('#local:enabled')?.offsetHeight > 0 &&
            document.querySelector('#remote:enabled')?.offsetHeight > 0 && !window.webkit.messageHandlers.pippiDevice
            """)
        guard host.connection == nil, host.page == nil, host.catalog == nil, offline.url?.isFileURL == true,
              !offline.configuration.websiteDataStore.isPersistent else { throw Failure.notIsolated }
        print("PASS: offline connection screen")
        try await offline.evaluateJavaScript("document.getElementById('local').click()")
        try await wait { host.page != nil && !host.busy }
        guard let page = host.page, page.origin.host == "127.0.0.1" else { throw Failure.notIsolated }
        window.contentView = page.chat
        try await wait { host.catalog?.apps.contains(where: { $0.id == meal && $0.title == "Meal Plan" }) == true }
        try await expect(page.chat, """
            !!document.querySelector('[data-home-view], [data-home-app]') && !window.webkit.messageHandlers.pipConnection
            """)
        print("PASS: local Pi renders Home without offline controls and registers Meal Plan")
        return page.chat
    }

    static func check(_ host: PipHost, parent: String, apps: URL, window: NSWindow) async throws {
        let chat = try await connect(host, window: window)
        guard host.router?.apps.isEmpty == true, let page = host.page, let account = host.connection?.account,
              let url = URL(string: "/?app=\(meal)", relativeTo: page.origin)?.absoluteURL,
              let link = AppLink(url, origin: page.origin, profile: account.profile) else { throw Failure.notIsolated }
        host.receiveLink(link.delivery)
        try await expect(chat, "!!document.querySelector('.meal-plan .mp-page .mp-start button:enabled')")
        try await expect(chat, "!!document.querySelector('.mp-mac [data-pippi-action=install]')")
        print("PASS: uninstalled Meal Plan renders the editable week and Install in Root")
        try await library(chat, name: host.name)
        #if COLD_SEED
        if CommandLine.arguments.contains("--cold-widget") {
            try await checkWidget(host, web: chat, parent: parent, apps: apps)
            throw Failure.unavailable
        }
        #endif
        try await click(chat, "install")
        try await wait { !host.busy && host.router?.bundleID(for: meal) != nil }
        guard let id = host.router?.bundleID(for: meal), id.hasPrefix(parent + ".app.") else { throw Failure.notIsolated }
        let bundle = apps.appendingPathComponent("Meal Plan.app")
        try RuntimeTrust.verifyLeaf(at: bundle, bundleID: id, appID: meal)
        let mask = try await chat.evaluateJavaScript("window.pippi.iconMask('\(meal)')")
        guard let encoded = mask as? String, let pixels = Data(base64Encoded: encoded),
              Bundle(url: bundle)?.infoDictionary?["CFBundleIconFile"] as? String == "App.icns",
              try Data(contentsOf: bundle.appendingPathComponent("Contents/Resources/App.icns")) == AppIcon.registered(id: meal, mask: pixels).data
        else { throw Failure.unavailable }
        print("PASS: signed Meal Plan installation has its registered icon")
        let leaf = try await liveLeaf(host, id: id, bundle: bundle)
        print("PASS: install opened Meal Plan through Host and exchanged live data")
        #if COLD_SEED
        if CommandLine.arguments.contains("--cold-meal") { exit(0) }
        #endif
        for _ in 0..<5 {
            try await host.run(.open(meal))
            guard try await liveLeaf(host, id: id, bundle: bundle).processIdentifier == leaf.processIdentifier else {
                throw Failure.duplicate
            }
        }
        print("PASS: five warm opens reused the same process")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        try await wait { !leaf.isActive }
        try await Task.sleep(for: .seconds(6))
        guard !leaf.isTerminated, host.hasTraffic(app: meal) else { throw Failure.unavailable }
        let libraryURL = chat.url
        page.installed.showChat()
        try await wait { page.installed.rootChat?.selected != nil }
        guard let help = page.installed.rootChat, help.window.isVisible, help.rowCount == 1 else { throw Failure.unavailable }
        func mounted(_ view: NSView) -> WKWebView? {
            if let web = view as? WKWebView { return web }
            for child in view.subviews { if let web = mounted(child) { return web } }
            return nil
        }
        try await wait { mounted(help.window.contentView!) != nil }
        guard let composer = mounted(help.window.contentView!) else { throw Failure.unavailable }
        try await expect(composer, "!!document.querySelector('[data-attach-drop] [data-composer]')")
        print("PASS: Pi SessionComposer mounted in the separate Chat window")
        try await expect(composer, """
            (() => {
                const input = document.querySelector('[data-composer] :is([contenteditable=true],textarea)');
                if (!input) return false;
                input.focus();
                return document.execCommand('insertText', false, 'unsent draft');
            })()
            """)
        let first = help.selected
        help.close()
        page.installed.showChat()
        try await wait { help.window.isVisible && help.selected == first && mounted(help.window.contentView!) != nil }
        guard let restored = mounted(help.window.contentView!) else { throw Failure.unavailable }
        try await expect(restored, """
            (() => {
                const input = document.querySelector('[data-composer] :is([contenteditable=true],textarea)');
                return (input?.value ?? input?.textContent)?.includes('unsent draft') === true;
            })()
            """)
        help.close()
        print("PASS: Root Help opens a separate window and resumes its chat and draft")
        host.receiveLink(link.delivery)
        if locked {
            try await Task.sleep(for: .milliseconds(500))
            print("Session locked: foreground activation not checked")
        } else { try await wait { !host.busy && leaf.isActive } }
        guard chat.url == libraryURL, !leaf.isTerminated,
              NSRunningApplication.runningApplications(withBundleIdentifier: id).count == 1 else { throw Failure.duplicate }
        print("PASS: installed link reuses Meal Plan without navigating Root")
        guard let first, let destination = URL(string: "/w/\(first)?app=\(meal)", relativeTo: page.origin)?.absoluteURL,
              let focused = AppLink(destination, origin: page.origin, profile: account.profile) else { throw Failure.unavailable }
        host.receiveLink(focused.delivery)
        try await expect(chat, "location.pathname === '/w/\(first)' && new URLSearchParams(location.search).get('app') === '\(meal)'")
        guard !leaf.isTerminated, host.hasTraffic(app: meal) else { throw Failure.unavailable }
        print("PASS: workspace link kept its destination in Root without terminating the installed app")
        guard let menu = URL(string: "#menu", relativeTo: url)?.absoluteURL,
              let board = AppLink(menu, origin: page.origin, profile: account.profile) else { throw Failure.unavailable }
        host.receiveLink(board.delivery)
        try await expect(chat, "!!document.querySelector('.mp-mac [data-pippi-action=open]') && !!document.querySelector('.mp-installed')")
        try await library(chat, name: host.name)
        try await chat.evaluateJavaScript("document.querySelector('[data-pippi-action=chat]').click()")
        try await expect(chat, "!!document.querySelector('[data-pippi-group] [data-pippi-new]')")
        try await expect(chat, "!!document.querySelector('[data-pippi-more=\"\(meal)\"]')")
        try await chat.evaluateJavaScript("document.querySelector('[data-pippi-more=\"\(meal)\"]').click()")
        try await expect(chat, "!!document.querySelector('[role=menu] [data-pippi-action=remove]')")
        try await chat.evaluateJavaScript("document.querySelector('[data-pippi-more=\"\(meal)\"]').click()")
        print("PASS: installed app actions open in Pi’s menu")
        try await chat.evaluateJavaScript("document.querySelector('[data-coding-new]').click()")
        try await expect(chat, "!!document.querySelector('[data-coding-start] [data-composer]')")
        print("PASS: Pippi groups coexist with Coding's own New composer")
        try await host.newWindow(meal)
        try await wait {
            let running = NSRunningApplication.runningApplications(withBundleIdentifier: id)
            return running.count == 2 && running.allSatisfy(\.isFinishedLaunching) && !leaf.isTerminated
        }
        try await host.run(.disconnect)
        try await wait { leaf.isTerminated && NSRunningApplication.runningApplications(withBundleIdentifier: id).isEmpty }
        guard try PiConnection.read(parent) == nil, host.page == nil, !host.hasTraffic(app: meal),
              try await PiEndpoint.current(parentID: parent) == page.origin else { throw Failure.unavailable }
        print("PASS: disconnect closed both leaves and left local Pi running")
        let second = try await connect(host, window: window)
        guard host.connection?.account == account, host.router?.bundleID(for: meal) == id else { throw Failure.unavailable }
        let shim = try await NSWorkspace.shared.openApplication(at: bundle, configuration: .init())
        try await wait { shim.isTerminated }
        let reopened = try await liveLeaf(host, id: id, bundle: bundle)
        guard reopened.processIdentifier != leaf.processIdentifier, reopened.processIdentifier != shim.processIdentifier else { throw Failure.duplicate }
        print("PASS: Finder launch after reconnect handed off to a fresh Host-verified process")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        try await library(second, name: host.name)
        try await click(second, "install", app: relay)
        do {
            try await wait { !host.busy && host.hasTraffic(app: relay) && host.hasTraffic(app: meal) }
        } catch {
            print("FAIL: two-app check, busy=\(host.busy), installed=\(host.router?.bundleID(for: relay) != nil), Relay=\(host.hasTraffic(app: relay)), Meal=\(host.hasTraffic(app: meal)), exited=\(reopened.isTerminated)")
            throw error
        }
        guard host.page?.chat === second else { throw Failure.duplicate }
        print("PASS: installed Relay and Meal Plan exchanged data with the same Root")
        try await click(second, "remove")
        try await wait { !host.busy && reopened.isTerminated && !host.hasTraffic(app: meal) }
        guard host.hasTraffic(app: relay) else { throw Failure.unavailable }
        print("PASS: removing Meal Plan ended its process without dropping Relay")
        try await click(second, "remove", app: relay)
        try await wait { !host.busy && host.router?.apps.isEmpty == true }
        guard !FileManager.default.fileExists(atPath: bundle.path),
              host.catalog?.apps.contains(where: { $0.id == meal }) == true else { throw Failure.unavailable }
        print("PASS: local removal preserved registration on Pi")
        try await checkWidget(host, web: second, parent: parent, apps: apps)
    }

    static func liveLeaf(_ host: PipHost, id: String, bundle: URL) async throws -> NSRunningApplication {
        try await wait {
            let running = NSRunningApplication.runningApplications(withBundleIdentifier: id)
            return !host.busy && running.first?.isFinishedLaunching == true && (locked || running.first?.isActive == true) && host.hasTraffic(app: meal)
        }
        let running = NSRunningApplication.runningApplications(withBundleIdentifier: id)
        guard running.count == 1, let leaf = running.first else { throw Failure.duplicate }
        guard leaf.bundleURL?.resolvingSymlinksInPath().path == bundle.resolvingSymlinksInPath().path else { throw Failure.notIsolated }
        return leaf
    }

    static func library(_ web: WKWebView, name: String) async throws {
        try await web.evaluateJavaScript("""
            document.dispatchEvent(new KeyboardEvent('keydown', {
                key:'k', code:'KeyK', metaKey:true, bubbles:true, cancelable:true
            }));
            void 0;
            """)
        for title in ["Switch app", name] {
            try await expect(web, """
                (() => {
                    const row = Array.from(document.querySelectorAll('[data-command-row]'))
                        .find(node => node.dataset.commandRow.startsWith('\(title)'));
                    row?.click();
                    return !!row;
                })()
                """)
        }
        print("PASS: opened library from Pi's Switch app command")
    }

    static func click(_ web: WKWebView, _ op: String, app: String = meal) async throws {
        try await expect(web, """
            (() => {
                const button = document.querySelector('[data-app-id="\(app)"][data-pippi-action="\(op)"]:enabled');
                button?.click();
                return !!button;
            })()
            """)
    }

    static func expect(_ web: WKWebView, _ condition: String, line: Int = #line) async throws {
        try await wait(line: line) {
            guard !web.isLoading else { return false }
            return try await web.evaluateJavaScript(condition) as? Bool == true
        }
    }

    static func wait(line: Int = #line, _ predicate: () async throws -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(20)
        while try await !predicate() {
            guard ContinuousClock.now < deadline else { throw Failure.timedOut(line) }
            try await Task.sleep(for: .milliseconds(100))
        }
    }
}
