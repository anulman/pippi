import WebKit

struct Registration: Decodable, Identifiable {
    let id, title: String
}

struct LiveCatalog: Decodable {
    let person: String
    let version: Int
    let apps: [Registration]
    let sessions: [Registration]

    func app(_ id: String) -> Registration? {
        apps.first { $0.id == id }
    }
}

struct DeviceRequest: Decodable {
    enum Operation: String, Decodable { case sync, incompatible, offline, list, inspect, install, repair, remove, open, select }
    struct HostProtocol: Decodable {
        static let supported = 1
        let compatible: Bool

        init(from decoder: Decoder) throws {
            let value = try decoder.singleValueContainer()
            compatible = (try? value.decode(Int.self)) == Self.supported
        }
    }
    let version: Int
    let op: Operation
    let hostProtocol: HostProtocol?
    let catalog: LiveCatalog?
    let id, session, href: String?
    private let mask, artwork: String?
    var updatesIcon: Bool { op == .repair && artwork != nil }

    func icon(for id: String) throws -> AppIcon? {
        guard let encoded = artwork ?? mask else { return nil }
        let byteCount = 256 * 256 * (artwork == nil ? 1 : 4)
        guard encoded.utf8.count == 4 * ((byteCount + 2) / 3), let pixels = Data(base64Encoded: encoded) else {
            throw DeviceBridge.Failure.denied
        }
        return try artwork == nil ? AppIcon.registered(id: id, mask: pixels) : AppIcon.artwork(pixels)
    }

    static func decode(_ body: Any) throws -> Self {
        guard let object = body as? [String: Any], JSONSerialization.isValidJSONObject(object) else { throw DeviceBridge.Failure.denied }
        let data = try JSONSerialization.data(withJSONObject: object)
        guard data.count <= 2_000_000 else { throw DeviceBridge.Failure.denied }
        let request = try JSONDecoder().decode(Self.self, from: data)
        let keys: Set<String>
        switch request.op {
        case .sync: keys = ["catalog", "hostProtocol"]
        case .incompatible, .offline, .list: keys = []
        case .inspect, .remove: keys = ["id"]
        case .open: keys = ["id", "href"]
        case .install, .repair:
            keys = request.artwork != nil ? ["id", "artwork"] : ["id", "mask"]
        case .select: keys = ["session"]
        }
        guard request.version == 1, Set(object.keys).isSubset(of: keys.union(["version", "op"])) else {
            throw DeviceBridge.Failure.denied
        }
        return request
    }
}

@MainActor
final class DeviceBridge: NSObject, WKNavigationDelegate {
    enum Failure: Error { case unavailable, denied, cancelled }
    let chat = WKWebView()
    let installed = InstalledApps()
    let origin: URL
    weak var host: PipHost?
    init(origin: URL, host: PipHost) throws {
        self.origin = origin
        self.host = host
        super.init()
        installed.install(on: self)
        let broker = try String(contentsOf: host.brokerFile, encoding: .utf8)
        chat.configuration.userContentController.addUserScript(WKUserScript(source: broker, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let launch = ["name": host.name, "assistant": host.assistant, "featuredApp": host.featuredApp].compactMapValues { $0 }
        let json = String(decoding: try JSONEncoder().encode(launch), as: UTF8.self)
        chat.configuration.userContentController.addUserScript(WKUserScript(
            source: """
                window.pippiHost = Object.freeze({...\(json), registerWidgetFrame: (app, url) =>
                  window.webkit.messageHandlers.pippiPipe.postMessage({app, url})});
                """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        chat.navigationDelegate = self
    }

    func accepts(_ message: WKScriptMessage) -> Bool {
        let sender = message.frameInfo.securityOrigin
        guard message.webView === chat, message.frameInfo.isMainFrame, let url = chat.url, permits(url),
              sender.protocol == origin.scheme, sender.host == origin.host else { return false }
        return sender.port == (origin.port ?? 0) || (origin.port == nil && sender.port == 443)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { host?.invalidate(self) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { host?.connectionFailed(self) }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as? URLError)?.code != .cancelled { host?.connectionFailed(self) }
    }

    private func permits(_ url: URL) -> Bool {
        url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port &&
            url.user == nil && url.password == nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if permits(url) { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        if action.targetFrame == nil, action.sourceFrame.isMainFrame, action.navigationType == .linkActivated,
           let source = action.sourceFrame.request.url, permits(source),
           url.scheme == "https", let host = url.host, url.user == nil, url.password == nil {
            let alert = NSAlert()
            alert.messageText = "Open \(host) in your browser?"
            alert.addButton(withTitle: "Cancel")
            alert.addButton(withTitle: "Open")
            if alert.runModal() == .alertSecondButtonReturn { NSWorkspace.shared.open(url) }
        }
    }
}
