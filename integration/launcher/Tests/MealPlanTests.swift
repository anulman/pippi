import WebKit
import XCTest

final class MealPlanTests: XCTestCase {
    struct Fixture: Decodable { let base: URL; let session, widget: String }

    @MainActor func testProposalAndLiveEdit() async throws {
        guard let path = ProcessInfo.processInfo.environment["PIP_JOURNEY_DIR"] else {
            throw XCTSkip("Requires the disposable Meal Plan fixture")
        }
        let root = URL(fileURLWithPath: path, isDirectory: true)
        let ready = try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: root.appendingPathComponent("ready.json")))
        let base = ready.base.appendingPathComponent("", isDirectory: true)
        let start = try XCTUnwrap(URL(string: String(contentsOf: root.appendingPathComponent("start.url"), encoding: .utf8)))
        guard base.scheme == "http", base.host == "127.0.0.1", base.port != nil,
              start.scheme == base.scheme, start.host == base.host, start.port == base.port else {
            return XCTFail("Expected a single loopback origin")
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let chat = WKWebView(frame: NSRect(x: 0, y: 0, width: 1080, height: 800), configuration: config)
        let second = WKWebViewConfiguration()
        second.websiteDataStore = config.websiteDataStore
        let app = WKWebView(frame: chat.frame, configuration: second)
        let plugin = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../plugins/pippi")
        let manifest = try PippiManifest.read(plugin)
        let coding = try Destination(base: base, manifest: manifest, appID: "pi.coding.app", session: ready.session)
        try await coding.signIn(start, in: chat)
        let main = try await launchRoot(base, store: config.websiteDataStore)
        XCTAssertNotEqual(main, ready.session)
        let resumed = try await launchRoot(base, store: config.websiteDataStore)
        XCTAssertEqual(resumed, main)
        try await coding.open(in: chat)
        try await wait(chat, "!!document.querySelector('[data-coding-app]')", "Coding")
        try await wait(chat, """
            (() => {
                const a = document.querySelector('[data-transcript-shown="pippi__host__tools__propose"] article a');
                return !!a && a.origin === location.origin && new URL(a.href).searchParams.get('app') === 'meal.plan.app';
            })()
            """, "proposal")
        try await wait(chat, "!!document.querySelector('[data-transcript-shown=\"pippi__host__tools__widget\"] article a')", "custom proposal")
        try await wait(chat, """
            document.querySelector('[data-transcript-shown="pippi__host__tools__widget"] article img')?.naturalWidth > 0
            """, "widget artwork")
        let third = WKWebViewConfiguration()
        third.websiteDataStore = config.websiteDataStore
        let custom = WKWebView(frame: chat.frame, configuration: third)
        let counter = try Destination(base: base, manifest: manifest, appID: manifest.name + ".widget-" + ready.widget, session: nil)
        try await counter.open(in: custom)
        try await wait(custom, "!!document.querySelector('[data-pippi-widget] [data-html-widgets-view] iframe[sandbox]')", "custom widget in isolated frame")
        let meal = try Destination(base: base, manifest: manifest, appID: "meal.plan.app", session: ready.session)
        try await meal.open(in: app)
        print("TRACE: loaded app")
        try await wait(app, "document.querySelector('.meal-plan')?.innerText.includes('Bean tacos') === true", "original dinner")
        let document = try await app.evaluateJavaScript("performance.timeOrigin") as? Double
        XCTAssertNotNil(document)
        try Data().write(to: root.appendingPathComponent("edit"))
        try await wait(app, """
            (() => {
                const text = document.querySelector('.meal-plan')?.innerText || '';
                return text.includes('Lentil curry') && text.includes('Lentils') && !text.includes('Bean tacos');
            })()
            """, "updated dinner and shopping")
        let updated = try await app.evaluateJavaScript("performance.timeOrigin") as? Double
        XCTAssertEqual(document, updated)
        withExtendedLifetime((coding, meal, counter)) {}
    }

    @MainActor private func launchRoot(_ base: URL, store: WKWebsiteDataStore) async throws -> String {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = store
        config.userContentController.addUserScript(WKUserScript(
            source: """
                window.pippiHost = {name:'Workshop', assistant:'Studio Guide'};
                window.pippiBroker = {hostProtocol: 1, bind() {}};
                """,
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addScriptMessageHandler(LaunchDevice(), contentWorld: .page, name: "pippiDevice")
        let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1080, height: 800), configuration: config)
        view.load(URLRequest(url: base))
        try await wait(view, "location.pathname.startsWith('/w/') && new URLSearchParams(location.search).get('app') === 'pi.coding.app'", "configured launch route")
        let id = try XCTUnwrap(view.url?.lastPathComponent)
        XCTAssertNotNil(UUID(uuidString: id))
        try await wait(view, "!!document.querySelector('[data-coding-session=\"\(id)\"] [data-composer]')", "main chat composer")
        return id
    }

    @MainActor private func wait(_ view: WKWebView, _ condition: String, _ label: String) async throws {
        for _ in 0..<120 {
            if !view.isLoading, try await view.evaluateJavaScript(condition) as? Bool == true {
                print("TRACE: rendered", label)
                return
            }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw LauncherProbe.Failure.timeout(label)
    }
}

@MainActor private final class LaunchDevice: NSObject, WKScriptMessageHandlerWithReply {
    private var initial = true

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let body = message.body as? [String: Any], body["op"] as? String == "sync",
              body["hostProtocol"] as? Int == 1 else {
            return replyHandler(nil, nil)
        }
        replyHandler(["version": 1, "initial": initial, "installed": [], "bindings": [:] as [String: String]], nil)
        initial = false
    }
}
