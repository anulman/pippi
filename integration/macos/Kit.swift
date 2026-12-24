import AppKit
import WebKit

@_cdecl("pippi_start_v1")
public func start() -> Int32 {
    guard let info = Bundle.main.infoDictionary, info["PippiManifestVersion"] as? String == "1",
          let name = info["CFBundleName"] as? String, let appID = info["PippiAppIdentifier"] as? String,
          let color = info["PippiColor"] as? String, let bundle = Bundle.main.bundleIdentifier else { return 1 }
    let identity = "\(name) | \(appID) | \(bundle)"
    if CommandLine.arguments.contains("--inspect") { print(identity); return 0 }
    var target: RoamApp?
    if let raw = info["PippiRoamPort"] as? String {
        guard let port = UInt16(raw), let app = try? RoamApp(id: appID, port: port) else { return 1 }
        target = app
    }
    if let raw = ProcessInfo.processInfo.environment["PIP_TEST_OWNER"], let owner = Int32(raw) {
        let watch = DispatchSource.makeProcessSource(identifier: owner, eventMask: .exit, queue: .global())
        watch.setEventHandler { exit(2) }
        watch.resume()
        if kill(owner, 0) != 0 { return 2 }
        DispatchQueue.global().asyncAfter(deadline: .now() + 20) { watch.cancel(); exit(2) }
    }
    return run(LabWindows(name: name, appID: appID, color: color, target: target))
}

final class LabWindows: Windows {
    let appID, color: String
    let smoke = CommandLine.arguments.contains("--smoke")
    var loaded = 0
    private var binding: Context?
    private var monitor: DispatchSourceFileSystemObject?
    private var views = NSHashTable<WKWebView>.weakObjects()

    private func followPip() {
        // One observation per leaf process, including when the parent replaces the file atomically.
        let directory = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
        let url = Federation.location(in: directory)
        let fd = open(directory.path, O_EVTONLY)
        guard fd >= 0 else { return }
        let source = DispatchSource.makeFileSystemObjectSource(fileDescriptor: fd, eventMask: [.write, .rename], queue: .main)
        source.setCancelHandler { close(fd) }
        source.setEventHandler { [weak self] in self?.refresh(url) }
        monitor = source
        source.resume()
        refresh(url)
    }

    private func refresh(_ url: URL) {
        let next = (try? Federation.read(url))?.context(for: appID)
        guard next != binding else { return }
        binding = next
        for web in views.allObjects { showBinding(web) }
    }

    private func showBinding(_ web: WKWebView) {
        let value = binding?.rawValue ?? "No session · Open Pip"
        web.window?.title = "\(name) · \(value)"
        web.callAsyncJavaScript("document.querySelector('header').textContent = label",
            arguments: ["label": value], in: nil, in: .page, completionHandler: nil)
    }

    init(name: String, appID: String, color: String, target: RoamApp?) {
        self.appID = appID
        self.color = color
        super.init(name: name, target: target)
    }

    override func openInitialWindows() {
        if target == nil { followPip() }
        newWindow()
        if smoke {
            newWindow()
            DispatchQueue.main.asyncAfter(deadline: .now() + 15) { exit(2) }
        } else {
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    override func load(_ web: WKWebView, in window: NSWindow) {
        if target != nil { return super.load(web, in: window) }
        views.add(web)
        let config = ["name": name, "app": appID, "bundle": Bundle.main.bundleIdentifier ?? "",
                      "pid": String(getpid()), "window": String(count), "color": color]
        // The demo renders only local fixture data. No Pi session or network access.
        let json = try! JSONEncoder().encode(config).base64EncodedString()
        web.loadHTMLString("""
        <!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
        <style>
        body{background:#14151a;color:#fafafa;margin:0;padding:36px;font:15px system-ui;border-top:6px solid var(--accent)}
        header{font:600 12px system-ui;letter-spacing:2px;color:#b7bdcb}h1{font-size:44px;letter-spacing:-2px;margin:18px 0}
        dl{display:grid;grid-template-columns:100px 1fr;gap:10px}dt,footer{color:#acafbb}dd{margin:0;font:14px ui-monospace;overflow-wrap:anywhere}
        button{border:none;background:var(--accent);color:white;border-radius:8px;font:600 14px system-ui;padding:10px 16px}footer{font-size:12px;margin-top:18px}
        </style><header>PIPPI &nbsp; / &nbsp; LOCAL DEMO</header><h1></h1><dl></dl>
        <button>Test this view · 0</button><footer>⌘N New window &nbsp; · &nbsp; ⌘W Close &nbsp; · &nbsp; ⌘Q Quit app</footer>
        <script>
        const {name:label,color,...rows}=JSON.parse(atob('\(json)'));
        document.body.style.setProperty('--accent','#'+color);
        document.title=document.querySelector('h1').textContent=label;
        for(const [key,value] of Object.entries(rows)){
          const dt=document.createElement('dt'),dd=document.createElement('dd');
          dt.textContent=key;dd.textContent=value;document.querySelector('dl').append(dt,dd);
        }
        let n=0;document.querySelector('button').onclick=e=>e.target.textContent='Test this view · '+(++n);
        </script>
        """, baseURL: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if target == nil { showBinding(webView) }
        guard smoke else { return }
        webView.evaluateJavaScript("document.title") { result, _ in
            guard result as? String == self.name else { exit(3) }
            self.loaded += 1
            if self.loaded == 2 {
                webView.window?.performClose(nil)
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                    guard self.views.allObjects.filter({ $0.window?.isVisible == true }).count == 1 else { exit(4) }
                    print("\(self.name) pid=\(getpid()): two WebKit pages loaded; one closed independently")
                    NSApp.terminate(nil)
                }
            }
        }
    }
}
