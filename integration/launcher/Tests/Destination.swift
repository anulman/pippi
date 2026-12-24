import WebKit

@MainActor
final class Destination: NSObject, WKNavigationDelegate {
    enum Failure: Error { case invalid, unavailable, notConnected }

    private let person: String?
    private let appID: String
    let session: String?
    private let hub: URL
    private var scoped = false
    var handoff: ((URL) -> Void)?
    let origin: URL

    init(base: URL, manifest: PippiManifest, appID: String, session: String?, person: String? = nil) throws {
        let local = base.scheme == "http" && base.host == "127.0.0.1" && (1...65535).contains(base.port ?? 0)
        guard local || base.scheme == "https" && base.host != nil && person != nil,
              base.user == nil, base.password == nil, base.query == nil, base.fragment == nil,
              base.path.isEmpty || base.path == "/",
              manifest.isFederated(appID),
              session.map({ UUID(uuidString: $0) != nil }) ?? true else { throw Failure.invalid }
        origin = base
        self.person = person
        self.appID = appID
        self.session = session
        hub = base.appending(queryItems: [URLQueryItem(name: "app", value: manifest.hub)])
    }

    func permits(_ url: URL) -> Bool {
        url.scheme == hub.scheme && url.host == hub.host && url.port == hub.port && url.user == nil && url.password == nil
    }

    func permitsApp(_ url: URL) -> Bool {
        guard permits(url), let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems else { return false }
        let apps = items.filter { $0.name == "app" }
        return apps.count == 1 && apps[0].value == appID && !items.contains { $0.name == "view" }
    }

    // Pi's in-document router runs without a WKNavigationAction. Intercept before Pi registers it.
    private func restrictNavigation(in web: WKWebView) throws {
        let id = String(decoding: try JSONEncoder().encode(appID), as: UTF8.self)
        let script = WKUserScript(source: """
            (() => {
                const permits = href => {
                    const target = new URL(href, location.href);
                    const apps = target.searchParams.getAll('app');
                    return target.origin === location.origin && !target.username && !target.password &&
                        apps.length === 1 && apps[0] === \(id) && !target.searchParams.has('view');
                };
                const forward = href => webkit.messageHandlers.pippiLink.postMessage(href);
                window.navigation.addEventListener('navigate', event => {
                    if (permits(event.destination.url)) return;
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    if (event.cancelable && event.destination.sameDocument) forward(event.destination.url);
                }, true);
                window.addEventListener('click', event => {
                    const link = event.composedPath().find(node => node instanceof HTMLAnchorElement);
                    if (!link || permits(link.href)) return;
                    if (event.isTrusted) forward(link.href);
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }, true);
            })();
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .defaultClient)
        web.configuration.userContentController.add(self, contentWorld: .defaultClient, name: "pippiLink")
        web.configuration.userContentController.addUserScript(script)
        scoped = true
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }
        guard let url = action.request.url, permits(url) else { return decisionHandler(.cancel) }
        if scoped && !permitsApp(url) {
            handoff?(url)
            return decisionHandler(.cancel)
        }
        guard action.targetFrame != nil else { return decisionHandler(.cancel) }
        decisionHandler(.allow)
    }

    func signIn(_ link: URL, in web: WKWebView) async throws {
        guard permits(link) else { throw Failure.invalid }
        web.navigationDelegate = self
        web.load(URLRequest(url: link))
        let deadline = ContinuousClock.now + .seconds(8)
        while ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(120))
            if !web.isLoading, try await web.evaluateJavaScript("document.querySelector('main') !== null") as? Bool == true {
                return
            }
        }
        throw Failure.notConnected
    }

    func open(in web: WKWebView) async throws {
        web.navigationDelegate = self
        web.load(URLRequest(url: hub, cachePolicy: .reloadIgnoringLocalCacheData))
        let deadline = ContinuousClock.now + .seconds(8)
        var connected = false
        while ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(120))
            guard !web.isLoading, web.url == hub else { continue }
            let result = try await web.callAsyncJavaScript("""
                const api = window.pippi;
                if (!api) return 'waiting';
                if (location.href !== hub || api.catalog.version !== 1 || !api.catalog.person) return 'denied';
                if (person && api.catalog.person !== person) return 'denied';
                if (session) {
                    if (api.session?.id !== session) { api.focus(session); return 'locating'; }
                    if (api.session.access === 'loading') return 'locating';
                    if (api.session.access !== 'ready') return 'denied';
                } else if (api.session) return 'denied';
                const href = api.resolve ? api.resolve(id) : api.catalog.apps.find(a => a.id === id)?.href ?? null;
                if (href === undefined) return 'locating';
                if (!href) return 'denied';
                const url = new URL(href);
                if (url.origin !== location.origin || url.username || url.password ||
                    url.searchParams.get('app') !== id) return 'denied';
                return url.href;
                """, arguments: ["id": appID, "person": person ?? "", "session": session ?? "", "hub": hub.absoluteString],
                in: nil, contentWorld: .page)
            switch result as? String {
            case "waiting": continue
            case "locating": connected = true
            default:
                guard let href = result as? String, let url = URL(string: href), permits(url) else {
                    throw Failure.unavailable
                }
                guard permitsApp(url) else { throw Failure.unavailable }
                try restrictNavigation(in: web)
                web.load(URLRequest(url: url))
                return
            }
        }
        throw connected ? Failure.unavailable : Failure.notConnected
    }
}

extension Destination: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let href = message.body as? String, let url = URL(string: href),
              permits(url), !permitsApp(url) else { return }
        handoff?(url)
    }
}
