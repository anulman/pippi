import SwiftUI
import WebKit

@main
struct Launcher: App {
    @NSApplicationDelegateAdaptor(QuitDelegate.self) private var delegate
    @StateObject private var host = PipHost(parent: .main)

    var body: some Scene {
        Window(host.name, id: "launcher") {
            PiPage(host: host).id(host.page.map(ObjectIdentifier.init))
                .frame(minWidth: 680, minHeight: 440)
                .onAppear { delegate.host = host }
                .onOpenURL { host.receiveLink($0) }
        }
        .defaultSize(width: 960, height: 680)
        .commands {
            CommandGroup(after: .help) {
                Button("Chat") { host.page?.installed.showChat() }
                    .disabled(host.catalog == nil)
            }
            CommandGroup(after: .newItem) {
                Button("Reload") { host.page?.chat.reload() }
                    .keyboardShortcut("r").disabled(host.page == nil)
                Button("Switch Pi…") { Task { await host.perform(.disconnect) } }
                    .disabled(host.busy || host.page == nil)
                if !host.isRemote, host.page != nil {
                    Button("Stop Local Pi") { Task { await host.perform(.stop) } }.disabled(host.busy)
                }
            }
        }
    }
}

private struct PiPage: NSViewRepresentable {
    let host: PipHost
    func makeNSView(context: Context) -> WKWebView { host.page?.chat ?? ConnectionPage.make(for: host) }
    func updateNSView(_ nsView: WKWebView, context: Context) {}
}

@MainActor
private final class QuitDelegate: NSObject, NSApplicationDelegate {
    weak var host: PipHost?

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let host, host.disposableLocalPi else { return .terminateNow }
        let alert = NSAlert()
        alert.messageText = "Keep this build’s local Pi running?"
        alert.informativeText = """
            An unfinished sign-in can block another build. Stopping this Pi ends sign-ins, disconnects its apps and interrupts agent work. Your data stays on disk.

            After a crash, use Stop Local Pi.command beside this build’s \(host.name).app.
            """
        alert.addButton(withTitle: "Quit and Keep Running")
        alert.addButton(withTitle: "Stop Local Pi & Quit").isEnabled = !host.busy
        alert.addButton(withTitle: "Cancel")
        switch alert.runModal() {
        case .alertFirstButtonReturn: return .terminateNow
        case .alertSecondButtonReturn:
            Task {
                guard host.disposableLocalPi, await host.perform(.stop) else {
                    sender.reply(toApplicationShouldTerminate: false)
                    let error = NSAlert()
                    error.messageText = "Couldn’t stop this build’s local Pi."
                    error.informativeText = "\(host.name) is still open. Try Stop Local Pi again before quitting."
                    error.runModal()
                    return
                }
                sender.reply(toApplicationShouldTerminate: true)
            }
            return .terminateLater
        default: return .terminateCancel
        }
    }
}
