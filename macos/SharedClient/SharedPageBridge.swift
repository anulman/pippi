import WebKit

@MainActor
final class SharedPageBridge: NSObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    enum Ready { case connection, render }
    private typealias Reply = @MainActor @Sendable (Any?, String?) -> Void
    private enum State {
        case initial, loading, ready, open, reading(Reply), closed
    }

    private weak var webView: WKWebView?
    private let pageURL: URL
    private let ready: Ready
    private var startup: Task<Void, Never>?
    private let onSend: (Data) -> Void
    private let onClose: () -> Void
    private var state = State.initial
    private var buffered = ArraySlice<Data>()
    private var bufferedBytes = 0
    private static let maxFrame = 1024 * 1024

    init(webView: WKWebView, pageURL: URL, ready: Ready = .connection,
         send: @escaping (Data) -> Void, close: @escaping () -> Void) {
        self.webView = webView
        self.pageURL = pageURL
        self.ready = ready
        onSend = send
        onClose = close
        super.init()
        webView.navigationDelegate = self
        let config = webView.configuration
        let local = pageURL.scheme == "http" && pageURL.host == "127.0.0.1" && (1...65535).contains(pageURL.port ?? 0)
        guard !config.websiteDataStore.isPersistent, webView.url == nil,
              local || pageURL.scheme == "https" && pageURL.host != nil,
              pageURL.user == nil, pageURL.password == nil, pageURL.fragment == nil else {
            state = .closed
            return
        }
        let controller = config.userContentController
        controller.addScriptMessageHandler(self, contentWorld: .page, name: "pippiRuntime")
        controller.addUserScript(WKUserScript(source: Self.script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        startup = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(20)) } catch { return }
            self?.close()
        }
    }

    func receive(_ data: Data) {
        guard data.count <= Self.maxFrame else { return close() }
        switch state {
        case .reading(let reply):
            guard permits(webView?.url) else { return close() }
            state = .open
            reply(data.base64EncodedString(), nil)
        case .initial, .loading, .ready, .open:
            guard buffered.count < 1024, bufferedBytes + data.count <= 8 * Self.maxFrame else { return close() }
            buffered.append(data)
            bufferedBytes += data.count
        case .closed: break
        }
    }

    func close() {
        let previous = state
        if case .closed = previous { return }
        state = .closed
        startup?.cancel()
        buffered = []
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "pippiRuntime", contentWorld: .page)
        if case .reading(let reply) = previous { reply(nil, "Disconnected") }
        onClose()
    }

    private func permits(_ url: URL?) -> Bool {
        guard let url else { return false }
        if url == pageURL { return true }
        guard url.scheme == pageURL.scheme, url.host == pageURL.host, url.port == pageURL.port,
              url.user == nil, url.password == nil, url.path == pageURL.path,
              let initial = URLComponents(url: pageURL, resolvingAgainstBaseURL: false)?.queryItems,
              let current = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems else { return false }
        let apps = initial.filter { $0.name == "app" }
        return apps.count == 1 && apps == current.filter { $0.name == "app" } && !current.contains { $0.name == "view" }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard let webView, message.webView === webView, message.frameInfo.isMainFrame else {
            return reply(nil, "Denied")
        }
        guard permits(webView.url), origin.protocol == pageURL.scheme, origin.host == pageURL.host,
              origin.port == (pageURL.port ?? 0) || (pageURL.port == nil && origin.port == 443),
              let command = message.body as? String else {
            reply(nil, "Denied")
            return close()
        }
        switch (command, state) {
        case ("open", .ready):
            state = .open
            if ready == .connection { startup?.cancel() }
            reply(true, nil)
        case ("rendered", .open), ("rendered", .reading):
            startup?.cancel()
            reply(true, nil)
        case ("read", .open):
            if let data = buffered.popFirst() {
                bufferedBytes -= data.count
                reply(data.base64EncodedString(), nil)
            } else {
                state = .reading(reply)
            }
        case ("close", _):
            reply(true, nil)
            close()
        case (_, .open), (_, .reading):
            guard command.hasPrefix(":"), command.utf8.count <= 1 + (Self.maxFrame + 2) / 3 * 4,
                  let data = Data(base64Encoded: String(command.dropFirst())), data.count <= Self.maxFrame else {
                reply(nil, "Invalid frame")
                return close()
            }
            onSend(data)
            reply(true, nil)
        default:
            reply(nil, "Unavailable")
            close()
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        guard let target = action.targetFrame else { return decisionHandler(.cancel) }
        if !target.isMainFrame {
            return decisionHandler(permitsWidgetFrame(action) ? .allow : .cancel)
        }
        guard case .initial = state, action.request.url == pageURL else {
            decisionHandler(.cancel)
            return close()
        }
        state = .loading
        decisionHandler(.allow)
    }

    private func permitsWidgetFrame(_ action: WKNavigationAction) -> Bool {
        switch state {
        case .open, .reading: break
        default: return false
        }
        guard action.sourceFrame.isMainFrame, action.request.httpMethod == "GET", permits(webView?.url),
              let url = action.request.url, pageURL.scheme == "http", pageURL.host == "127.0.0.1",
              let port = pageURL.port,
              let plugin = Bundle(for: SharedPageBridge.self).object(forInfoDictionaryKey: "PippiPlugin") as? String,
              let frame = url.path.wholeMatch(of: #//widget-frame/([a-f0-9-]{36})/([a-f0-9-]{36})/#),
              UUID(uuidString: String(frame.1)) != nil, UUID(uuidString: String(frame.2)) != nil else { return false }
        let origin = "http://127.0.0.1:\(port)"
        return pageURL.absoluteString == "\(origin)/?app=\(plugin).widget-\(frame.1)" &&
            url.absoluteString == origin + url.path
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        guard case .loading = state, webView.url == pageURL else { return close() }
        state = .ready
    }

    func webView(_ webView: WKWebView, didReceiveServerRedirectForProvisionalNavigation navigation: WKNavigation!) {
        webView.stopLoading()
        close()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { close() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { close() }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { close() }

    private static let script = """
    (() => {
        const channel = window.webkit.messageHandlers.pippiRuntime;
        let connected = false;
        function connect() {
            if (connected) throw new Error('Already connected');
            connected = true;
            const socket = new EventTarget();
            let state = 0;
            function end(error) {
                if (state === 3) return;
                state = 3;
                if (!error) channel.postMessage('close').catch(() => {});
                if (error) socket.dispatchEvent(new Event('error'));
                socket.dispatchEvent(new CloseEvent('close'));
            }
            Object.defineProperty(socket, 'readyState', { get: () => state });
            socket.binaryType = 'arraybuffer';
            socket.close = () => end(false);
            window.addEventListener('pagehide', socket.close, { once: true });
            socket.send = bytes => {
                if (state !== 1 || !(bytes instanceof Uint8Array) || bytes.length > \(maxFrame)) {
                    throw new Error('Invalid send');
                }
                channel.postMessage(':' + bytes.toBase64()).catch(() => end(true));
            };
            async function run() {
                await channel.postMessage('open');
                if (state !== 0) return;
                state = 1;
                socket.dispatchEvent(new Event('open'));
                while (state === 1) {
                    const frame = await channel.postMessage('read');
                    if (state !== 1) return;
                    const data = Uint8Array.fromBase64(frame).buffer;
                    socket.dispatchEvent(new MessageEvent('message', { data }));
                }
            }
            run().catch(() => end(true));
            return socket;
        }
        Object.defineProperty(window, 'pippiRuntime', { value: Object.freeze({ connect }) });
    })();
    """
}
