import AppKit
import SwiftUI
import WebKit

struct ChatFrame {
    let stream: String
    let bytes: Data

    init?(_ data: Data) {
        guard data.first == 64, data.count >= 37,
              let id = String(data: data.dropFirst().prefix(36), encoding: .ascii), UUID(uuidString: id) != nil else { return nil }
        stream = id
        bytes = data.dropFirst(37)
    }
}

@MainActor
final class ChatWindow: NSObject, NSWindowDelegate {
    let window: NSWindow
    private let content = ChatContent()
    private var subscribed = false
    private let send: (Data) -> Void
    private let url: URL
    private let root: String
    private let names: (() -> [String: String])?
    private let storage = WKWebsiteDataStore.nonPersistent()
    private var bridge: SharedPageBridge?
    var selected: String? { content.snapshot?.selected }
    var rowCount: Int { content.snapshot?.rows.count ?? 0 }

    init(name: String, url: URL, origins: (() -> [String: String])? = nil, send: @escaping (Data) -> Void) {
        self.url = url
        self.send = send
        root = name
        names = origins
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 860, height: 590),
            styleMask: [.titled, .resizable, .closable, .miniaturizable], backing: .buffered, defer: false)
        super.init()
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.isRestorable = false
        window.title = "\(name) Chat"
        window.contentView = NSHostingView(rootView: ChatView(content: content) { [weak self] in self?.command($0) })
        window.contentMinSize = NSSize(width: 580, height: 360)
        window.center()
    }

    func show() {
        window.makeKeyAndOrderFront(nil)
        guard !subscribed else { return }
        subscribed = true
        sendCommand(["op": "open"])
    }

    func receive(_ data: Data) {
        guard subscribed else { return }
        if let frame = ChatFrame(data) {
            if frame.stream == content.snapshot?.stream { bridge?.receive(frame.bytes) }
            return
        }
        let update = (try? JSONDecoder().decode(ChatSnapshot.self, from: data)) ?? ChatSnapshot(
            rows: [], selected: nil, error: "Couldn’t read chat. Close and reopen this window to retry.")
        apply(update)
    }

    func close() { window.close() }

    func windowWillClose(_ notification: Notification) {
        guard subscribed else { return }
        subscribed = false
        unsubscribe()
    }

    private func unsubscribe() {
        sendCommand(["op": "close"])
        apply(nil)
    }

    private func apply(_ chat: ChatSnapshot?) {
        let changed = chat?.stream != content.snapshot?.stream
        content.snapshot = chat
        content.origins = names?()
        content.origins?[""] = root
        guard changed else { return }
        bridge?.close()
        bridge = nil
        content.web = nil
        guard let chat, let stream = chat.stream else { return }
        guard let id = chat.selected, let conversation = chat.conversation,
              let data = try? JSONEncoder().encode(["session": id, "conversation": conversation]) else { return failed(stream) }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = storage
        let script = "window.pippiChat = Object.freeze(\(String(decoding: data, as: UTF8.self)));"
        config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let view = WKWebView(frame: .zero, configuration: config)
        content.web = view
        bridge = SharedPageBridge(webView: view, pageURL: url, ready: .render, send: { [weak self] bytes in
            self?.send(Data("@\(stream)".utf8) + bytes)
        }, close: { [weak self] in
            self?.failed(stream)
        })
        view.load(URLRequest(url: url))
    }

    private func failed(_ stream: String) {
        guard content.snapshot?.stream == stream else { return }
        sendCommand(["op": "failed", "stream": stream])
    }

    private func command(_ action: ChatView.Action) {
        switch action {
        case .retry:
            unsubscribe()
            sendCommand(["op": "open"])
        case .create(let project): sendCommand(["op": "create", "project": project ?? ""])
        case .select(let id): sendCommand(["op": "select", "id": id])
        }
    }

    private func sendCommand(_ payload: [String: String]) {
        if let data = try? JSONEncoder().encode(payload) { send(data) }
    }
}

private struct ChatSnapshot: Decodable {
    struct Row: Decodable, Identifiable {
        let id: String
        let title: String
        let archived: Bool
        let origin: String?
        var label: String { title.isEmpty ? "Untitled chat" : title }
    }
    struct Project: Decodable, Identifiable {
        let id: String
        let name: String
    }
    var projects: [Project]? = nil
    var stream: String? = nil
    var conversation: String? = nil
    let rows: [Row]
    let selected: String?
    let error: String?
}

@MainActor
private final class ChatContent: ObservableObject {
    @Published var snapshot: ChatSnapshot?
    var web: WKWebView?
    var origins: [String: String]?
}

private struct PiConversation: NSViewRepresentable {
    let web: WKWebView
    func makeNSView(context: Context) -> WKWebView { web }
    func updateNSView(_ nsView: WKWebView, context: Context) {}
}

private struct ChatView: View {
    @State private var search = ""
    @ObservedObject var content: ChatContent
    enum Action { case create(String?), select(String), retry }
    let command: (Action) -> Void

    var body: some View {
        Group {
            if let chat = content.snapshot {
                HStack(spacing: 0) {
                    sidebar(chat)
                    Divider()
                    VStack(spacing: 0) {
                        if let stream = chat.stream, let web = content.web {
                            PiConversation(web: web).id(stream)
                        } else if chat.error == nil {
                            ProgressView("Opening chat…").frame(maxWidth: .infinity, maxHeight: .infinity)
                        }
                        if let error = chat.error {
                            Label(error, systemImage: "exclamationmark.triangle")
                                .foregroundStyle(.red).textSelection(.enabled).padding()
                            if chat.stream == nil {
                                Button("Retry") { command(.retry) }.padding()
                            }
                        }
                    }.frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            } else {
                ProgressView("Opening chat…")
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func sidebar(_ chat: ChatSnapshot) -> some View {
        let rows = chat.rows.filter { search.isEmpty || $0.label.localizedCaseInsensitiveContains(search) }
        return VStack(spacing: 0) {
            HStack {
                Button { search = ""; command(.create(nil)) } label: {
                    Label("New chat", systemImage: "square.and.pencil").frame(maxWidth: .infinity)
                }
                .keyboardShortcut("n", modifiers: [.command, .shift])
                if let projects = chat.projects, !projects.isEmpty {
                    Menu {
                        ForEach(projects) { project in
                            Button(project.name) { search = ""; command(.create(project.id)) }
                        }
                    } label: { Image(systemName: "folder.badge.plus") }
                    .fixedSize().help("New chat in project").accessibilityLabel("New chat in project")
                }
            }
            .controlSize(.large).padding(12)
            TextField("Search chat titles", text: $search).textFieldStyle(.roundedBorder).padding(.horizontal, 12)
            List(rows, selection: Binding(get: { chat.selected }, set: { id in
                if let id, id != chat.selected { command(.select(id)) }
            })) { row in
                VStack(alignment: .leading) {
                    Label(row.label, systemImage: row.archived ? "archivebox" : "bubble.left")
                        .lineLimit(1).help(row.label).accessibilityValue(row.archived ? "Archived" : "")
                    if let names = content.origins {
                        let origin = row.origin.map { names[$0] ?? $0 } ?? "Other chats"
                        Text(verbatim: origin).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                            .help(row.origin ?? origin)
                    }
                }.padding(.vertical, 4).disabled(row.archived)
            }
            .listStyle(.sidebar)
        }
        .frame(width: 208)
    }
}
