import WebKit

@MainActor
final class LauncherProbe: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    enum Failure: Error { case timeout(String), invalidResponse, unexpectedDownload }
    private let manifest: PippiManifest
    private let view: WKWebView
    private let destination: URL
    private var popup: WKWebView?
    private var loadedURL: URL?
    private var downloadFinished = false
    private var failure: Error?

    init(destination: URL, manifest: PippiManifest) {
        self.manifest = manifest
        self.destination = destination
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
        view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1024, height: 768), configuration: configuration)
        super.init()
        view.navigationDelegate = self
        view.uiDelegate = self
    }

    private func wait(_ step: String, until ready: () async throws -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(8)
        while ContinuousClock.now < deadline {
            if let failure { throw failure }
            if try await ready() { return }
            try await Task.sleep(for: .milliseconds(80))
        }
        throw Failure.timeout(step)
    }

    func open(_ start: URL, launcher: URL) async throws -> [String] {
        view.load(URLRequest(url: start))
        try await wait("Pi sign-in") {
            guard !self.view.isLoading else { return false }
            return try await self.view.evaluateJavaScript("document.querySelector('main') !== null") as? Bool == true
        }
        view.load(URLRequest(url: launcher))
        try await wait("launcher") {
            try await self.view.evaluateJavaScript("document.querySelector('article a[download]') !== null") as? Bool == true
        }
        let script = "Array.from(document.querySelectorAll('article a[download]'), a => a.download).sort()"
        guard let files = try await view.evaluateJavaScript(script) as? [String] else { throw Failure.invalidResponse }
        return files
    }

    func openDestination(base: URL, id: String, session: String? = nil, person: String? = nil) async throws {
        let destination = try Destination(base: base, manifest: manifest, appID: id, session: session, person: person)
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = view.configuration.websiteDataStore
        let leaf = WKWebView(frame: view.frame, configuration: configuration)
        try await destination.open(in: leaf)
        try await wait("Coding app rendered") {
            try await leaf.evaluateJavaScript("document.querySelector('[data-coding-app]') !== null") as? Bool == true
        }
    }

    func checkScope(base: URL) async throws {
        let destination = try Destination(base: base, manifest: manifest, appID: "pi.coding.app", session: nil)
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = view.configuration.websiteDataStore
        let leaf = WKWebView(frame: view.frame, configuration: configuration)
        try await destination.open(in: leaf)
        try await wait("Coding before switch") {
            try await leaf.evaluateJavaScript("!!document.querySelector('[data-coding-app]')") as? Bool == true
        }
        leaf.configuration.userContentController.addUserScript(WKUserScript(source: """
            if (document.querySelector('[data-test-widget]')) {
                parent.postMessage(window.webkit?.messageHandlers?.pippiDevice ? 'privileged' : 'loaded', '*');
            }
            """, injectionTime: .atDocumentEnd, forMainFrameOnly: false))
        try await leaf.evaluateJavaScript("""
            (() => {
                const frame = document.createElement('iframe');
                frame.sandbox = 'allow-scripts allow-modals';
                window.addEventListener('message', event => {
                    if (event.source === frame.contentWindow) document.body.dataset.widget = event.data;
                });
                frame.srcdoc = '<main data-test-widget>Widget</main>';
                document.body.append(frame);
            })()
            """)
        try await wait("sandboxed widget loaded without device capability") {
            try await leaf.evaluateJavaScript("document.body.dataset.widget === 'loaded'") as? Bool == true
        }
        print("TRACE: widget frame rendered without device capability")
        var forwarded: [URL] = []
        destination.handoff = { forwarded.append($0) }
        for attempt in [
            "location.assign('/?app=pi.home.app')",
            "navigation.navigate('/?app=pi.home.app'); void 0",
            "history.pushState(null, '', '/?app=pi.home.app')",
            "history.replaceState(null, '', '/?app=pi.home.app')",
            "location.assign('/?app=pi.coding.app&app=pi.home.app')",
            "location.assign('/')",
            "const a = document.createElement('a'); a.href='/?app=pi.home.app'; document.body.append(a); a.click()",
        ] {
            _ = try await leaf.evaluateJavaScript("(() => { try { \(attempt) } catch {} })()")
            try await Task.sleep(for: .milliseconds(350))
            guard try await leaf.evaluateJavaScript("""
                !!document.querySelector('[data-coding-app]') && !document.querySelector('[data-home-view]') &&
                new URL(location.href).searchParams.getAll('app').join(',') === 'pi.coding.app'
                """) as? Bool == true else { throw Failure.timeout("Coding scope lost after \(attempt)") }
        }
        try await leaf.evaluateJavaScript("navigation.navigate('/?app=pi.home.app#review'); void 0")
        try await wait("cross-app handoff") { forwarded.contains { $0.query == "app=pi.home.app" && $0.fragment == "review" } }
        print("TRACE: Coding remains scoped after cross-app document and SPA navigation")
        withExtendedLifetime(destination) {}
    }

    func sessions() async throws -> [String] {
        try await wait("owner registry") {
            try await self.view.evaluateJavaScript("window.pippi?.catalog.version === 1") as? Bool == true
        }
        _ = try await view.evaluateJavaScript("window.pippi.listSessions()")
        try await wait("sessions") {
            try await self.view.evaluateJavaScript("Array.isArray(window.pippi?.catalog.sessions)") as? Bool == true
        }
        guard let ids = try await view.evaluateJavaScript("window.pippi.catalog.sessions.map(s => s.id)") as? [String]
        else { throw Failure.invalidResponse }
        return ids
    }

    private let coding = #"document.querySelector('article a[download="pi.coding.app.pippi.json"]')"#

    func exportCoding() async throws -> [String: Any] {
        try await view.evaluateJavaScript("\(coding).click()")
        try await wait("reference download") { self.downloadFinished }
        guard let object = try JSONSerialization.jsonObject(with: Data(contentsOf: destination)) as? [String: Any]
        else { throw Failure.invalidResponse }
        return object
    }

    func blockPopup() async throws -> (URL, URL) {
        let result = try await view.evaluateJavaScript("""
            (() => {
              const link = \(coding).closest('article').querySelector('a[target="_blank"]');
              window.open = () => null;
              link.click();
              return link.href;
            })()
            """)
        try await wait("fallback navigation") { self.loadedURL != nil }
        guard let href = result as? String, let target = URL(string: href), let loadedURL else { throw Failure.invalidResponse }
        return (target, loadedURL)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url, url.scheme == "http", url.host == "127.0.0.1",
              url.port == view.url?.port else { return nil }
        let child = WKWebView(frame: view.frame, configuration: configuration)
        child.navigationDelegate = self
        popup = child
        return child
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === popup { loadedURL = webView.url }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.shouldPerformDownload ? .download : .allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard suggestedFilename == "pi.coding.app.pippi.json" else {
            failure = Failure.unexpectedDownload
            return completionHandler(nil)
        }
        completionHandler(destination)
    }

    func downloadDidFinish(_ download: WKDownload) { downloadFinished = true }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) { failure = error }
}
