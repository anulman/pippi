import WebKit

@MainActor
final class HostedPage {
    let view: WKWebView
    private var bridge: SharedPageBridge!
    private var writer: PageWriter?
    private var reader: Task<Void, Never>?

    init(url: URL, channel: FileHandle, closed: @escaping () -> Void) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1100, height: 800), configuration: config)
        bridge = SharedPageBridge(webView: view, pageURL: url, send: { [weak self] data in
            self?.writer?.send(data)
        }, close: { [weak self] in
            self?.reader?.cancel()
            self?.writer?.stop()
            try? channel.close()
            self?.view.isHidden = true
            self?.view.removeFromSuperview()
            closed()
        })
        writer = PageWriter(channel) { [weak self] in self?.close() }
        guard writer != nil, let input = PageReader(channel) else { bridge.close(); return }
        view.load(URLRequest(url: url))
        reader = Task { [weak self] in
            defer { self?.close() }
            while let line = await input.next() {
                if line.hasPrefix("!chat "), let data = Data(base64Encoded: String(line.dropFirst(6))) {
                    self?.onChat?(data)
                } else if let data = Data(base64Encoded: line) {
                    self?.bridge.receive(data)
                } else { return }
            }
        }
    }

    var onChat: ((Data) -> Void)?
    func chat(_ data: Data) { writer?.enqueue("!chat " + data.base64EncodedString()) }
    enum Command: String { case newWindow = "!new" }
    func command(_ command: Command) { writer?.enqueue(command.rawValue) }
    func close() { bridge.close() }
}

@MainActor
final class PageWriter {
    private let queue = DispatchQueue(label: "pippi.page.write")
    private let output: FileHandle
    private let failed: () -> Void
    private var frames = 0
    private var bytes = 0
    private var stopped = false

    init?(_ channel: FileHandle, failed: @escaping () -> Void) {
        let fd = fcntl(channel.fileDescriptor, F_DUPFD_CLOEXEC, 0)
        guard fd >= 0 else { return nil }
        output = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        self.failed = failed
        var enabled: Int32 = 1
        guard setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &enabled, socklen_t(MemoryLayout.size(ofValue: enabled))) == 0 else { return nil }
    }

    func send(_ data: Data) {
        enqueue(data.base64EncodedString())
    }

    func enqueue(_ line: String) {
        guard !stopped else { return }
        let size = line.utf8.count + 1
        guard frames < 1024, size <= 8 * 1024 * 1024 - bytes else { return fail() }
        frames += 1
        bytes += size
        queue.async { [weak self, output] in
            var frame = Data(line.utf8)
            frame.append(10)
            do {
                try output.write(contentsOf: frame)
                DispatchQueue.main.async { [weak self] in
                    self?.frames -= 1
                    self?.bytes -= size
                }
            } catch {
                DispatchQueue.main.async { [weak self] in self?.fail() }
            }
        }
    }

    func stop() {
        guard !stopped else { return }
        stopped = true
        // Interrupt a blocked write before either side releases its descriptor.
        shutdown(output.fileDescriptor, SHUT_RDWR)
        queue.async { [output] in try? output.close() }
    }

    private func fail() {
        guard !stopped else { return }
        stop()
        failed()
    }
}
