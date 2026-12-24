import WebKit

@main
@MainActor
struct Check {
    static let page = URL(string: "http://127.0.0.1:50505/?app=meal.plan.app")!

    static func main() async throws {
        _ = NSApplication.shared
        try await checkReaders()
        try await checkWriter()
        let link = URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent("dist/link")
        let base = try Data(contentsOf: link.appendingPathComponent("link.js")).base64EncodedString()
        let socket = try String(contentsOf: link.appendingPathComponent("websocket.js"), encoding: .utf8)
            .replacingOccurrences(of: "./link.js", with: "data:text/javascript;base64," + base)
        let fixture = """
            <script>window.events = [typeof window.pippiRuntime.connect]</script>
            <script type="module">
            import {webSocketLink} from 'data:text/javascript;base64,\(Data(socket.utf8).base64EncodedString())';
            const socket = window.pippiRuntime.connect();
            events.push(socket.readyState);
            socket.addEventListener('open', () => events.push(socket.readyState));
            socket.addEventListener('error', () => events.push('error'));
            const link = window.link = webSocketLink(socket);
            link.onMessage(bytes => events.push(bytes.join('.')));
            link.onClose(() => events.push('closed'));
            link.send(new Uint8Array([44,0,128,255,11]).subarray(1,4));
            </script>
            """
        try await check(fixture, end: .host)
        try await check(fixture, end: .page)
        try await check(fixture, end: .wrongApp)
        print("PASS Chord webSocketLink in nonpersistent WebKit")
    }

    static func checkReaders() async throws {
        func pair() -> (PageReader, FileHandle) {
            var sockets: [Int32] = [-1, -1]
            precondition(socketpair(AF_UNIX, SOCK_STREAM, 0, &sockets) == 0)
            let input = FileHandle(fileDescriptor: sockets[0], closeOnDealloc: true)
            return (PageReader(input)!, FileHandle(fileDescriptor: sockets[1], closeOnDealloc: true))
        }
        let (first, a) = pair(), (second, b) = pair()
        try a.write(contentsOf: Data("one\npart".utf8))
        let one = await first.next()
        precondition(one == "one")
        let waiting = Task { await first.next() }
        try await Task.sleep(for: .milliseconds(50))
        try b.write(contentsOf: Data("two\nthree\n".utf8))
        alarm(5)
        let two = await second.next(), three = await second.next()
        precondition(two == "two" && three == "three")
        try a.write(contentsOf: Data("ial\n".utf8))
        let partial = await waiting.value
        precondition(partial == "partial")
        alarm(0)
        print("PASS an idle reader does not block a sibling, including split and batched frames")
    }

    static func checkWriter() async throws {
        var sockets: [Int32] = [-1, -1]
        precondition(socketpair(AF_UNIX, SOCK_STREAM, 0, &sockets) == 0)
        let channel = FileHandle(fileDescriptor: sockets[0], closeOnDealloc: true)
        let peer = FileHandle(fileDescriptor: sockets[1], closeOnDealloc: true)
        var failures = 0
        let writer = PageWriter(channel) { failures += 1 }!
        writer.send(Data([1]))
        writer.send(Data([2]))
        var lines = peer.bytes.lines.makeAsyncIterator()
        let first = try await lines.next()
        let second = try await lines.next()
        precondition(first == "AQ==" && second == "Ag==")
        let frame = Data(repeating: 42, count: 1024 * 1024)
        writer.send(frame)
        try await Task.sleep(for: .milliseconds(50))
        precondition(failures == 0)
        for _ in 0..<10 { writer.send(frame) }
        precondition(failures == 1)
        writer.stop()
        try await Task.sleep(for: .milliseconds(50))
        precondition(failures == 1)
        print("PASS ordered writes and bounded overflow with a stalled socket")
    }

    enum End { case host, page, wrongApp }

    static func check(_ fixture: String, end: End) async throws {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: .zero, configuration: config)
        var closed = 0
        var sent: [Data] = []
        let bridge = SharedPageBridge(webView: web, pageURL: page,
                                      send: { sent.append($0) }, close: { closed += 1 })
        bridge.receive(Data([1, 255]))
        bridge.receive(Data([0, 128]))
        web.loadHTMLString(fixture, baseURL: page)
        for _ in 0..<100 {
            if try await web.evaluateJavaScript("window.events?.length") as? Int == 5 && !sent.isEmpty { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        precondition(sent == [Data([0, 128, 255])])
        switch end {
        case .host:
            bridge.close()
            bridge.close()
        case .page:
            _ = try await web.evaluateJavaScript("link.close()")
        case .wrongApp:
            _ = try await web.evaluateJavaScript("history.pushState(null, '', '?app=other'); link.send(new Uint8Array([9]))")
        }
        let expected = "function,0,1,1.255,0.128," + (end == .page ? "closed" : "error,closed")
        for _ in 0..<100 {
            if try await web.evaluateJavaScript("events.join(',')") as? String == expected && closed == 1 {
                precondition(sent.count == 1)
                return
            }
            try await Task.sleep(for: .milliseconds(50))
        }
        print(end, try await web.evaluateJavaScript("events") as Any, closed)
        exit(1)
    }
}
