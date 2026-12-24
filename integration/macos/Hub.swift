import SwiftUI
import AppKit

extension Router {
    func open(_ id: String) async throws -> NSRunningApplication {
        try await open(id, verify: RuntimeTrust.verifyLeaf)
    }
}

@MainActor
final class Hub: ObservableObject {
    let router: Router
    let store: URL
    let name: String
    @Published private(set) var state: Federation
    @Published var status = "Choose an installed app to open its own window."

    init(router: Router) throws {
        self.router = router
        name = router.parent.infoDictionary?["CFBundleName"] as? String ?? router.parent.bundleURL.deletingPathExtension().lastPathComponent
        let url = Federation.location(in: router.parent.bundleURL.deletingLastPathComponent())
        store = url
        if FileManager.default.fileExists(atPath: url.path) {
            state = try Federation.read(url)
        } else {
            state = Federation()
            try state.publish(url)
        }
    }

    func change(_ update: (inout Federation) -> Void) {
        var next = state
        update(&next)
        do {
            try next.publish(store)
            state = next
            status = "Saved · Running apps follow their session settings."
        } catch { status = "Could not save: \(error.localizedDescription)" }
    }

    func route(_ app: AppSpec) {
        Task {
            do {
                let instance = try await router.open(app.id)
                status = "\(app.name) · PID \(instance.processIdentifier)"
            } catch { status = "Cannot open \(app.name): \(error)" }
        }
    }
}

struct Dashboard: View {
    @ObservedObject var hub: Hub
    @State private var settings = false

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Text(hub.name).font(.largeTitle.bold())
                Spacer()
                Picker("View", selection: $settings) {
                    Text("Launcher").tag(false)
                    Text("Settings").tag(true)
                }.labelsHidden().pickerStyle(.segmented).frame(width: 210)
            }
            Picker("Active session", selection: Binding(get: { hub.state.active }, set: { value in
                hub.change { $0.active = value }
            })) {
                ForEach(Context.allCases, id: \.self) { Text($0.rawValue).tag($0) }
            }
            Text(settings ? "Follow the active session or pin an app to one session." : "Installed apps")
                .foregroundStyle(.secondary)
            ForEach(hub.router.apps, id: \.id) { spec in
                HStack(spacing: 14) {
                    Image(systemName: spec.symbol).font(.title2).frame(width: 32)
                    VStack(alignment: .leading) {
                        Text(spec.name).font(.headline)
                        Text(hub.state.context(for: spec.id).rawValue).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if settings {
                        Picker("Binding", selection: Binding(get: { hub.state.pins[spec.id] }, set: { value in
                            hub.change { $0.pins[spec.id] = value }
                        })) {
                            Text("Follow \(hub.name)").tag(Context?.none)
                            ForEach(Context.allCases, id: \.self) { Text($0.rawValue).tag(Optional($0)) }
                        }.labelsHidden().frame(width: 190)
                    } else {
                        Button("Open ↗") { hub.route(spec) }.buttonStyle(.borderedProminent)
                    }
                }.padding(14).background(.quaternary, in: RoundedRectangle(cornerRadius: 12))
            }
            Text(hub.status).font(.callout)
            Text("LOCAL DEMO  /  Session fixtures only · No Pi connection").font(.caption).foregroundStyle(.secondary)
        }.padding(26).frame(width: 520)
    }
}

@MainActor
final class PipDelegate: NSObject, NSApplicationDelegate {
    let hub: Hub
    var window: NSWindow?
    init(_ hub: Hub) { self.hub = hub }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let bar = NSMenu()
        let menu = NSMenu()
        bar.addItem(withTitle: hub.name, action: nil, keyEquivalent: "").submenu = menu
        menu.addItem(withTitle: "Quit \(hub.name)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        NSApp.mainMenu = bar
        let panel = NSWindow(contentViewController: NSHostingController(rootView: Dashboard(hub: hub)))
        panel.title = "\(hub.name) · 003"
        panel.isReleasedWhenClosed = false
        panel.center()
        panel.makeKeyAndOrderFront(nil)
        window = panel
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window?.makeKeyAndOrderFront(nil)
        return true
    }
}

@MainActor
func runLauncher(_ hub: Hub) {
    let delegate = PipDelegate(hub)
    let app = NSApplication.shared
    app.setActivationPolicy(.regular)
    app.delegate = delegate
    withExtendedLifetime(delegate) { app.run() }
}
