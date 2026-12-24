import AppKit

@MainActor
final class Router {
    enum Failure: Error { case unknownApp, missingInstallation, wrongDestination }
    let apps: [AppSpec]
    let parent: Bundle
    private let registry: AppShimRegistry
    private let profile: String
    private let resolve: (AppSpec) throws -> URL
    private var pending: [String: Task<NSRunningApplication, Error>] = [:]

    init(parent: Bundle, apps: [AppSpec], registry: AppShimRegistry, profile: String,
         resolve: @escaping (AppSpec) throws -> URL) {
        self.resolve = resolve
        self.parent = parent
        self.profile = profile
        self.registry = registry
        let installed = registry.installedApps(for: profile)
        self.apps = apps.filter { installed.contains($0.id) }
    }

    func bundleID(for id: String) -> String? {
        registry.bundleID(for: id, in: profile)
    }

    func open(_ id: String, verify: (URL, String, String) throws -> Void) async throws -> NSRunningApplication {
        guard let spec = apps.first(where: { $0.id == id }), let parentID = parent.bundleIdentifier else {
            throw Failure.unknownApp
        }
        let url = try resolve(spec).resolvingSymlinksInPath()
        guard let bundleID = bundleID(for: id), let bundle = Bundle(url: url), bundle.bundleIdentifier == bundleID,
              bundle.infoDictionary?["PippiParentBundleIdentifier"] as? String == parentID,
              bundle.infoDictionary?["PippiAppIdentifier"] as? String == id else {
            throw Failure.missingInstallation
        }
        try verify(url, bundleID, id)
        if let task = pending[id] { return try await task.value }
        let task = Task { @MainActor in
            let workspace = NSWorkspace.shared
            let running = NSRunningApplication.runningApplications(withBundleIdentifier: bundleID)
            if let existing = running.first(where: { $0.bundleURL?.resolvingSymlinksInPath() == url && !$0.isTerminated }) {
                existing.unhide()
                existing.activate(options: [.activateAllWindows])
                return existing
            }
            let options = NSWorkspace.OpenConfiguration()
            let runningOnlyElsewhere = !running.isEmpty && running.allSatisfy { $0.bundleURL?.resolvingSymlinksInPath() != url }
            options.createsNewApplicationInstance = runningOnlyElsewhere
            let app = try await workspace.openApplication(at: url, configuration: options)
            guard app.bundleIdentifier == bundleID, app.bundleURL?.resolvingSymlinksInPath() == url else {
                throw Failure.wrongDestination
            }
            return app
        }
        pending[id] = task
        defer { pending[id] = nil }
        return try await task.value
    }
}

extension Router {
    static func installed(in parent: Bundle) throws -> Router {
        guard let id = parent.bundleIdentifier else { throw InstallError.invalidParent }
        let root = parent.bundleURL.deletingLastPathComponent().appendingPathComponent("Apps")
        let catalog: AppCatalog
        let registry: AppShimRegistry
        if FileManager.default.fileExists(atPath: root.path) {
            catalog = try AppCatalog(from: root.appendingPathComponent("catalog.json"))
            registry = try AppShimRegistry.load(from: root.appendingPathComponent("shims.json"), parentID: id)
        } else {
            catalog = try AppCatalog([])
            registry = AppShimRegistry(parentID: id)
        }
        return Router(parent: parent, apps: catalog.apps, registry: registry, profile: AppCatalog.localProfile) { spec in
            root.appendingPathComponent("\(spec.name).app")
        }
    }
}
