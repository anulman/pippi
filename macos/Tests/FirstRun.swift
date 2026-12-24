import WebKit

@main
struct FirstRun {
    enum Failure: Error { case invalid, timeout }

    @MainActor static func main() async throws {
        _ = NSApplication.shared
        let url = URL(fileURLWithPath: CommandLine.arguments[1])
        guard let bundle = Bundle(url: url) else { throw Failure.invalid }
        let parent = url.deletingLastPathComponent()
        let before = try FileManager.default.contentsOfDirectory(atPath: parent.path)
        let host = PipHost(parent: bundle)
        guard !before.contains("Apps"), host.connection == nil, host.page == nil else { throw Failure.invalid }
        let view = ConnectionPage.make(for: host)
        view.frame = NSRect(x: 0, y: 0, width: 740, height: 460)
        try await wait(view, "document.body?.dataset.ready === 'true' && !window.webkit.messageHandlers.pippiDevice")
        guard try await view.callAsyncJavaScript("""
            return document.querySelector('#address').value === origin &&
                document.querySelector('#product').textContent === name &&
                document.querySelector('#personal').hidden === remoteOnly &&
                document.querySelector('h1').textContent.includes(label);
            """, arguments: ["origin": host.remoteOrigin ?? "", "name": host.name, "label": host.label ?? "", "remoteOnly": host.remoteOnly],
            in: nil, contentWorld: .page) as? Bool == true else { throw Failure.invalid }
        let image = try await view.takeSnapshot(configuration: nil)
        guard let tiff = image.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:])
        else { throw Failure.invalid }
        try png.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
        try await view.evaluateJavaScript("document.getElementById('address').value='http://example.org';document.getElementById('remote').click()")
        try await wait(view, "document.getElementById('error').textContent.length > 0")
        let after = try FileManager.default.contentsOfDirectory(atPath: parent.path)
        guard host.page == nil, Set(before) == Set(after) else { throw Failure.invalid }
    }

    @MainActor static func wait(_ view: WKWebView, _ script: String) async throws {
        for _ in 0..<60 {
            if !view.isLoading, try await view.evaluateJavaScript(script) as? Bool == true { return }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw Failure.timeout
    }
}
