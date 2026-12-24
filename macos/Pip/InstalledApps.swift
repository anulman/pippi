import WebKit

@MainActor
final class InstalledApps: NSObject, WKScriptMessageHandlerWithReply {
    private final class Channel {
        let app: String
        let file: FileHandle
        let writer: PageWriter
        var pid: pid_t?
        var task: Task<Void, Never>?
        var sent = false
        var received = false

        init(app: String, file: FileHandle, writer: PageWriter) {
            self.app = app
            self.file = file
            self.writer = writer
        }
    }

    private weak var page: DeviceBridge?
    private let assets = AppAssets()
    private(set) var rootChat: ChatWindow?
    private var issuer: SessionIssuer?
    private var channels = [String: Channel]()
    private var registrations = [String: (Installation, InstallationReceipt)]()
    private var generation = UUID()

    func showChat() {
        guard let page, let host = page.host, host.catalog != nil else { return }
        if let rootChat { return rootChat.show() }
        let current = generation
        Task {
            let url = try? await assets.url(for: "pippi.chat", origin: page.origin, parent: host.parent)
            guard current == generation, self.page === page, host.catalog != nil else { return }
            guard let url else {
                host.message = "Couldn’t load Chat. Choose Help → Chat to retry."
                return
            }
            if rootChat == nil {
                rootChat = ChatWindow(name: host.name, url: url, origins: { [weak host] in
                    Dictionary((host?.catalog?.apps ?? []).map { ($0.id, $0.title) }, uniquingKeysWith: { first, _ in first })
                }) { [weak self] data in self?.chat("root", data) }
            }
            rootChat?.show()
        }
    }

    private func chat(_ key: String, _ data: Data) {
        let action: [String: String]
        if let frame = ChatFrame(data) {
            action = ["op": "frame", "stream": frame.stream, "data": frame.bytes.base64EncodedString()]
        } else if let command = try? JSONSerialization.jsonObject(with: data) as? [String: String] {
            action = command
        } else { return }
        page?.chat.callAsyncJavaScript("return window.pippiBroker.chat(key, action)",
            arguments: ["key": key, "action": action], in: nil, in: .page, completionHandler: nil)
    }

    func install(on page: DeviceBridge) {
        self.page = page
        let controller = page.chat.configuration.userContentController
        controller.addScriptMessageHandler(self, contentWorld: .page, name: "pippiPipe")
        controller.addScriptMessageHandler(self, contentWorld: .page, name: "pippiDevice")
    }

    func hasTraffic(_ app: String) -> Bool {
        channels.values.contains { $0.app == app && $0.sent && $0.received }
    }

    func close(_ app: String? = nil) {
        for (key, channel) in channels where app == nil || app == channel.app { end(key) }
        if let app { registrations.removeValue(forKey: app) }
        else {
            rootChat?.close()
            rootChat = nil
            generation = UUID()
            registrations.removeAll()
            issuer = nil
            assets.close()
        }
    }

    private func end(_ key: String) {
        guard let channel = channels.removeValue(forKey: key) else { return }
        channel.task?.cancel()
        channel.writer.stop()
        try? channel.file.close()
        page?.chat.callAsyncJavaScript("window.pippiBroker?.close(key)", arguments: ["key": key], in: nil, in: .page, completionHandler: nil)
    }

    func open(_ app: String, bundleID: String, parent: Bundle, store: DeviceStore, profile: String,
              newWindow: Bool) async throws {
        guard let page, let host = page.host, let parentID = parent.bundleIdentifier else { throw DeviceBridge.Failure.denied }
        let directory = try store.bundleURL(for: app)
        if !newWindow {
            for channel in channels.values where channel.app == app {
                guard let pid = channel.pid, let instance = NSRunningApplication(processIdentifier: pid),
                      !instance.isTerminated, instance.bundleIdentifier == bundleID else { continue }
                instance.unhide()
                instance.activate(options: [.activateAllWindows])
                return
            }
        }
        let current = generation
        let url = try await assets.url(for: app, origin: page.origin, parent: parent)
        guard current == generation, host.page === page, host.router?.bundleID(for: app) == bundleID,
              host.catalog?.app(app) != nil, host.connection?.account.profile == profile else {
            throw DeviceBridge.Failure.denied
        }
        if issuer == nil { issuer = try SessionIssuer() }
        guard let issuer else { throw DeviceBridge.Failure.unavailable }
        if registrations[app] == nil {
            let identity = Installation(host: parentID, profile: profile, app: app, bundleID: bundleID, generation: current)
            registrations[app] = (identity, try InstallationReceipt.issue(for: identity, at: directory, key: issuer))
        }
        guard let (identity, receipt) = registrations[app], identity.bundleID == bundleID else { throw DeviceBridge.Failure.denied }
        let launcher = InstalledLaunch(installation: identity, bundle: directory, issuer: issuer.publicKey)
        var pair: [Int32] = [-1, -1]
        guard socketpair(AF_UNIX, SOCK_STREAM, 0, &pair) == 0 else { throw DeviceBridge.Failure.unavailable }
        let file = FileHandle(fileDescriptor: pair[0], closeOnDealloc: true)
        defer { Darwin.close(pair[1]) }
        let key = UUID().uuidString
        guard let input = PageReader(file), let writer = PageWriter(file, failed: { [weak self] in self?.end(key) }) else { throw DeviceBridge.Failure.unavailable }
        let channel = Channel(app: app, file: file, writer: writer)
        channels[key] = channel
        do {
            _ = try await page.chat.callAsyncJavaScript("await window.pippiBroker.open(key, app)",
                arguments: ["key": key, "app": app], in: nil, contentWorld: .page)
            guard channels[key] === channel, host.catalog != nil, host.page === page,
                  try store.bundleURL(for: app) == directory else { throw DeviceBridge.Failure.denied }
            let pid = try launcher.start(receipt: receipt, page: url, channel: pair[1])
            channel.pid = pid
            DispatchQueue.global().async {
                while waitpid(pid, nil, 0) < 0 && errno == EINTR {}
            }
            channel.task = Task { [weak self, weak page] in
                defer { self?.end(key) }
                do {
                    while let line = await input.next() {
                        guard let page, let channel = self?.channels[key], !Task.isCancelled else { return }
                        if line == HostedPage.Command.newWindow.rawValue {
                            try? await page.host?.newWindow(app)
                        } else if line.hasPrefix("!chat "), let data = Data(base64Encoded: String(line.dropFirst(6))) {
                            self?.chat(key, data)
                        } else {
                            _ = try await page.chat.callAsyncJavaScript("window.pippiBroker.receive(key, data)",
                                arguments: ["key": key, "data": line], in: nil, contentWorld: .page)
                            if !channel.received {
                                channel.received = true
                                guard let instance = NSRunningApplication(processIdentifier: pid) else { continue }
                                if #available(macOS 14.0, *) { NSApp.yieldActivation(to: instance) }
                                instance.activate(options: [.activateAllWindows])
                            }
                        }
                    }
                } catch { return }
            }
        } catch {
            end(key)
            throw error
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?, String?) -> Void) {
        if message.name == "pippiDevice" {
            Task {
                guard let page, page.accepts(message), let host = page.host else {
                    return reply(nil, "Untrusted page")
                }
                do {
                    let request = try DeviceRequest.decode(message.body)
                    let result = try await host.receive(request, from: page)
                    reply(result, nil)
                } catch DeviceBridge.Failure.cancelled { reply(nil, "Cancelled") }
                catch { reply(nil, "Device request rejected") }
            }
            return
        }
        guard let page, page.accepts(message), let body = message.body as? [String: String] else { return reply(nil, "Inactive channel") }
        if let key = body["key"], let chat = body["chat"], chat.utf8.count <= 1_400_000,
           let data = Data(base64Encoded: chat) {
            if key == "root" { rootChat?.receive(data) }
            else { channels[key]?.writer.enqueue("!chat " + chat) }
            return reply(true, nil)
        }
        if let app = body["app"], let url = body["url"], channels.values.contains(where: { $0.app == app && $0.pid != nil }) {
            Task {
                do { reply(try await assets.registerWidgetFrame(app: app, url: url), nil) }
                catch { reply(nil, "Frame unavailable") }
            }
            return
        }
        guard let key = body["key"], let channel = channels[key] else { return reply(nil, "Inactive channel") }
        guard let data = body["data"], data.utf8.count <= 1_400_000, !data.contains("\n") else {
            end(key)
            return reply(true, nil)
        }
        channel.writer.enqueue(data)
        channel.sent = true
        reply(true, nil)
    }
}
