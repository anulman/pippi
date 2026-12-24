import WebKit

// The connection handler exists only in a nonpersistent view of the signed local resource.
@MainActor
final class ConnectionPage: NSObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    private weak var host: PipHost?
    private let file: URL

    private init(_ host: PipHost) {
        self.host = host
        file = host.connectionFile
    }

    static func make(for host: PipHost) -> WKWebView {
        let bridge = ConnectionPage(host)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "pipConnection")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = bridge
        web.loadFileURL(bridge.file, allowingReadAccessTo: bridge.file)
        return web
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == true && action.request.url == file ? .allow : .cancel)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let host, host.page == nil, message.frameInfo.isMainFrame, message.webView?.url == file,
              let body = message.body as? [String: String] else { return replyHandler(nil, "Unavailable") }
        Task { @MainActor in
            switch body["op"] {
            case "state": await host.restore()
            case "local": await host.perform(.connect)
            case "remote": await host.perform(.remote(body["address"] ?? ""))
            case "resume": await host.perform(.resume)
            case "forget": await host.perform(.disconnect)
            default: return replyHandler(nil, "Unknown request")
            }
            var result: [String: Any] = ["name": host.name, "stopped": host.connection?.stopped == true]
            if let saved = host.connection { result["saved"] = saved.account.remote?.host ?? "Local Pi" }
            result["label"] = host.label
            result["remoteOrigin"] = host.remoteOrigin
            result["remoteOnly"] = host.remoteOnly
            result["error"] = host.message
            replyHandler(result, nil)
        }
    }
}
