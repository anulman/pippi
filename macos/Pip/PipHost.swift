import WebKit
import SwiftUI

@MainActor
final class PipHost: ObservableObject {
    enum Action { case resume, connect, remote(String), disconnect, stop, open(String) }
    @Published private(set) var page: DeviceBridge?
    @Published private(set) var catalog: LiveCatalog?
    @Published private(set) var router: Router?
    @Published private(set) var bindings = SessionBindings()
    @Published private(set) var busy = false
    @Published var message: String?
    @Published private(set) var connection: PiConnection?
    var brokerFile: URL { parent.bundleURL.appendingPathComponent("Contents/Resources/Client/broker.js") }
    private let pi: LocalPi
    let parent: Bundle
    private var device: DeviceStore?

    private let approve: (String, String, String, NSImage?) -> Bool

    init(parent: Bundle, approve: ((String, String, String, NSImage?) -> Bool)? = nil) {
        let name = parent.infoDictionary?["CFBundleName"] as? String ?? "Pippi"
        self.name = name
        self.approve = approve ?? { action, title, source, preview in
            let alert = NSAlert()
            if let preview { alert.icon = preview }
            switch action {
            case "Install":
                alert.messageText = "Install \(title) on this Mac?"
                alert.informativeText = "The app will open in its own window. Its data stays on \(source). Private \(name) and app chats can edit participating apps according to your Pi settings."
            case "Update Icon":
                alert.messageText = "Update the icon for \(title)?"
                alert.informativeText = "Changing the icon replaces the launcher and disconnects its open windows. Your data stays on \(source)."
            case "Remove":
                alert.messageText = "Remove \(title) from this Mac?"
                alert.informativeText = "Only the launcher on this Mac will be removed. Data, chats and agent access on \(source) won’t change. To review chat access, open the \(name) apps page."
            default:
                alert.messageText = "Repair \(title) on this Mac?"
                alert.informativeText = "\(name) will replace the local app. Its data stays on \(source)."
            }
            alert.addButton(withTitle: "Cancel")
            alert.addButton(withTitle: action == "Install" ? "Install & Open" : action)
            return alert.runModal() == .alertSecondButtonReturn
        }
        self.parent = parent
        pi = LocalPi(id: parent.bundleIdentifier ?? "", plugin: parent.bundleURL.appendingPathComponent("Contents/Resources/Pippi"))
        do { connection = try PiConnection.read(pi.id) }
        catch { message = "Couldn’t read the saved Pi connection." }
    }

    let name: String
    var label: String? { parent.infoDictionary?["PippiLabel"] as? String }
    var remoteOnly: Bool { parent.infoDictionary?["PippiConnection"] as? String == "remote" }
    var assistant: String? { parent.infoDictionary?["PippiAssistant"] as? String }
    var remoteOrigin: String? { parent.infoDictionary?["PippiRemoteOrigin"] as? String }
    var featuredApp: String? { parent.infoDictionary?["PippiFeaturedApp"] as? String }
    var connectionFile: URL { parent.bundleURL.appendingPathComponent("Contents/Resources/connect.html") }
    private var restoring = true

    func restore() async {
        guard restoring else { return }
        restoring = false
        if connection?.stopped == false && page == nil { await perform(.resume) }
    }

    var isRemote: Bool { remoteOnly || page?.origin.scheme == "https" || connection?.account.remote != nil }

    var disposableLocalPi: Bool {
        guard !isRemote, page?.origin.scheme == "http", let root = try? PiEndpoint.directory(pi.id) else { return false }
        return pi.isDisposable(at: root)
    }

    private func attach(_ client: DeviceBridge, _ current: LiveCatalog) throws {
        let profile = PiAccount(remote: client.origin.scheme == "https" ? client.origin : nil, person: current.person)
        guard connection == nil || connection?.account == profile else { throw DeviceBridge.Failure.denied }
        let root = try profile.directory(pi.id)
        let policy = (parent.infoDictionary?["PippiMissingLauncherPolicy"] as? String)
            .flatMap(DeviceStore.MissingLauncherPolicy.init(rawValue:)) ?? .keep
        let store = try DeviceStore(parent: parent, root: root, profile: profile.profile,
                                    applicationsFolder: "\(name) Apps", missingLauncherPolicy: policy)
        let settings = try SessionBindings.read(root)
        let installed = try store.router()
        let saved = PiConnection(account: profile)
        try saved.save(pi.id)
        connection = saved
        router = installed
        bindings = settings
        device = store
    }

    private func disconnect() {
        pending = nil
        coldLaunches.removeAll()
        page?.installed.close()
        page = nil
        catalog = nil
        router = nil
        device = nil
        bindings = SessionBindings()
    }

    @discardableResult
    func perform(_ action: Action) async -> Bool {
        guard !busy else { return false }
        busy = true
        defer { busy = false; resumeLaunch() }
        message = nil
        do { try await run(action); return true }
        catch PiEndpoint.Failure.runtimeUnavailable { message = "Install Pi Roam or its command-line runtime on this Mac." }
        catch PiEndpoint.Failure.wrongOrigin { message = "Enter an HTTPS origin without a path or sign-in link." }
        catch { message = "Couldn’t complete that request. Check the connection and try again." }
        return false
    }

    func connectionFailed(_ client: DeviceBridge) {
        guard client === page else { return }
        disconnect()
        message = "Couldn’t reach Pi. Check the address or your connection and try again."
    }

    func run(_ action: Action) async throws {
        switch action {
        case .resume, .connect:
            if case .resume = action, let origin = connection?.account.remote {
                try connect(origin: origin, link: origin)
            } else {
                guard !isRemote else { throw DeviceBridge.Failure.denied }
                let link = try await pi.connect()
                try connect(origin: try await PiEndpoint.current(parentID: pi.id), link: link)
            }
        case .remote(let address):
            let origin = try PiAccount.remoteOrigin(address)
            try connect(origin: origin, link: origin)
        case .disconnect:
            try PiConnection.forget(pi.id)
            connection = nil
            disconnect()
        case .stop:
            guard !isRemote else { throw DeviceBridge.Failure.denied }
            var paused = connection
            paused?.stopped = true
            try paused?.save(pi.id)
            do { try await pi.stop() }
            catch {
                try connection?.save(pi.id)
                throw error
            }
            connection = paused
            disconnect()
            message = "Local Pi stopped."
        case .open(let id):
            try await open(id)
        }
    }

    private func connect(origin: URL, link: URL) throws {
        guard page == nil else { throw DeviceBridge.Failure.denied }
        let client = try DeviceBridge(origin: origin, host: self)
        page = client
        client.chat.load(URLRequest(url: link))
    }

    private var catalogGeneration = UUID()

    func invalidate(_ client: DeviceBridge) {
        guard page === client else { return }
        catalogGeneration = UUID()
        page?.installed.close()
        catalog = nil
    }

    private var coldLaunches = [String: String]()
    private var pending: URL?

    func receiveLink(_ delivery: URL) {
        if delivery.scheme == "pippi-launch", delivery.host == "open",
           let items = URLComponents(url: delivery, resolvingAgainstBaseURL: false)?.queryItems, items.count == 2,
           let app = items.first(where: { $0.name == "app" })?.value,
           let bundle = items.first(where: { $0.name == "bundle" })?.value {
            guard coldLaunches.count < 32 else { return }
            coldLaunches[app] = bundle
            resumeLaunch()
            return
        }
        guard let account = connection?.account, delivery.host == account.profile else { return }
        guard let page, let catalog else { pending = delivery; return }
        guard let link = AppLink(delivery: delivery, origin: page.origin, profile: account.profile),
              catalog.app(link.app) != nil else { return }
        page.chat.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('pippi-route', { detail: href }))",
            arguments: ["href": link.url.absoluteString], in: nil, in: .page, completionHandler: nil)
    }

    private func resumeLaunch() {
        guard let catalog, !busy else { return }
        for (app, bundle) in coldLaunches {
            guard router?.bundleID(for: app) == bundle else {
                coldLaunches.removeValue(forKey: app)
                continue
            }
            guard catalog.app(app) != nil else { continue }
            coldLaunches.removeValue(forKey: app)
            busy = true
            Task {
                defer { busy = false; resumeLaunch() }
                do { try await open(app) }
                catch { message = "Couldn’t open this app. Check your Pi connection or repair its installation." }
            }
            break
        }
    }

    func hasTraffic(app: String) -> Bool { page?.installed.hasTraffic(app) == true }

    func newWindow(_ app: String) async throws {
        guard !busy else { throw DeviceBridge.Failure.unavailable }
        busy = true
        defer { busy = false; resumeLaunch() }
        try await open(app, newWindow: true)
    }

    private func open(_ id: String, href: String? = nil, newWindow: Bool = false) async throws {
        guard let catalog, let device, let page, let account = connection?.account,
              catalog.app(id) != nil, let bundle = router?.bundleID(for: id) else { throw DeviceBridge.Failure.unavailable }
        if let href {
            guard let url = URL(string: href), let link = AppLink(url, origin: page.origin, profile: account.profile),
                  link.app == id else { throw DeviceBridge.Failure.denied }
            if url.path != "/" || url.fragment != nil || URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.count != 1 {
                receiveLink(link.delivery)
                return
            }
        }
        try await page.installed.open(id, bundleID: bundle, parent: parent, store: device,
                                      profile: account.profile, newWindow: newWindow)
    }

    private func incompatible(_ client: DeviceBridge) -> DeviceBridge.Failure {
        client.chat.evaluateJavaScript("window.pippiBroker?.bind(null)", completionHandler: nil)
        disconnect()
        message = "Pippi Host requires protocol \(DeviceRequest.HostProtocol.supported). Install \(name) and the Pippi plugin from the same release, then reconnect."
        return .unavailable
    }

    func receive(_ request: DeviceRequest, from client: DeviceBridge) async throws -> Any {
        guard page === client else { throw DeviceBridge.Failure.denied }
        let attached = device
        let initial = attached == nil && pending == nil && coldLaunches.isEmpty
        switch request.op {
        case .offline:
            invalidate(client)
            return true
        case .incompatible:
            throw incompatible(client)
        case .sync:
            guard request.hostProtocol?.compatible == true else { throw incompatible(client) }
            let generation = UUID()
            catalogGeneration = generation
            let hostProtocol = DeviceRequest.HostProtocol.supported
            let ready = try? await client.chat.evaluateJavaScript("""
                window.pippiBroker?.hostProtocol === \(hostProtocol) && window.pippiBroker.ready === true
                """) as? Bool
            guard page === client, catalogGeneration == generation else { throw DeviceBridge.Failure.denied }
            guard ready == true else { throw incompatible(client) }
            guard let manifest = pi.manifest, let current = request.catalog, current.version == 1, !current.person.isEmpty,
                  current.person.utf8.count <= 256, Set(current.apps.map(\.id)).count == current.apps.count,
                  current.apps.allSatisfy({ manifest.isFederated($0.id) }),
                  current.sessions.allSatisfy({ UUID(uuidString: $0.id) != nil }),
                  connection == nil || connection?.account.person == current.person else {
                invalidate(client)
                throw DeviceBridge.Failure.denied
            }
            if attached == nil { try attach(client, current) }
            for app in catalog?.apps ?? [] where current.app(app.id) == nil {
                client.installed.close(app.id)
            }
            catalog = current
            resumeLaunch()
        case .list: break
        default:
            guard !busy, let catalog, let device, let router else { throw DeviceBridge.Failure.unavailable }
            busy = true
            defer { busy = false; resumeLaunch() }
            let id = request.id
            if request.op == .select {
                guard request.session.map({ session in catalog.sessions.contains { $0.id == session } }) ?? true else {
                    throw DeviceBridge.Failure.denied
                }
                let next = SessionBindings(active: request.session)
                try next.publish(in: device.root)
                bindings = next
            } else {
                guard let id else { throw DeviceBridge.Failure.denied }
                if request.op == .inspect {
                    let bundle = router.bundleID(for: id)
                    let healthy = (try? device.bundleURL(for: id)) != nil
                    return ["installed": bundle != nil, "bundleID": bundle ?? "", "healthy": healthy] as [String: Any]
                }
                if request.op == .open { try await open(id, href: request.href) }
                else { try await change(request, id: id, store: device, catalog: catalog, client: client) }
            }
        }
        guard page === client, catalog != nil else { throw DeviceBridge.Failure.unavailable }
        if !busy, let attached, request.op == .sync || request.op == .list {
            router = try attached.router()
        }
        guard let router else { throw DeviceBridge.Failure.unavailable }
        let installed = router.apps.map { ["id": $0.id, "name": $0.name, "bundleID": $0.bundleID] }
        var result: [String: Any] = ["version": 1, "installed": installed,
            "bindings": try JSONSerialization.jsonObject(with: JSONEncoder().encode(bindings))]
        if initial { result["initial"] = true }
        if let pending, let account = connection?.account, request.op == .sync,
           let link = AppLink(delivery: pending, origin: client.origin, profile: account.profile) {
            self.pending = nil
            result["route"] = link.url.absoluteString
        }
        return result
    }

    private func change(_ request: DeviceRequest, id: String, store: DeviceStore,
                        catalog: LiveCatalog, client: DeviceBridge) async throws {
        let action: String
        switch request.op {
        case .install: action = "Install"
        case .repair: action = request.updatesIcon ? "Update Icon" : "Repair"
        case .remove: action = "Remove"
        default: throw DeviceBridge.Failure.denied
        }
        guard id.wholeMatch(of: #/[A-Za-z0-9][A-Za-z0-9.-]{0,255}/#) != nil else { throw DeviceBridge.Failure.denied }
        let title: String
        if request.op == .remove {
            guard let local = router?.apps.first(where: { $0.id == id }) else { throw DeviceBridge.Failure.denied }
            title = local.name
        } else {
            try RuntimeTrust.requireLocalComposition()
            guard let app = catalog.app(id) else { throw DeviceBridge.Failure.unavailable }
            title = app.title
        }
        guard !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, title.count <= 128,
              title.rangeOfCharacter(from: .controlCharacters) == nil else { throw DeviceBridge.Failure.denied }
        let preview = try request.icon(for: id) ?? (request.op == .repair ? store.installedIcon(for: id) : nil)
        let image = try preview.map { icon in
            guard let image = NSImage(data: icon.data) else { throw DeviceBridge.Failure.denied }
            return image
        }
        guard approve(action, title, isRemote ? client.origin.absoluteString : "your local Pi", image) else {
            throw DeviceBridge.Failure.cancelled
        }
        guard page === client, self.catalog?.person == catalog.person else { throw DeviceBridge.Failure.denied }
        if request.op == .remove {
            try store.remove(id)
        } else {
            guard self.catalog?.app(id)?.title == title else { throw DeviceBridge.Failure.denied }
            let outcome = try await Task.detached {
                try request.op == .install ? store.install(id: id, name: title, icon: preview) : store.repair(id, icon: preview)
            }.value
            if outcome == .unchanged { return }
        }
        client.installed.close(id)
        router = try store.router()
    }
}
