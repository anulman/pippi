import AppKit

@main
struct Pip {
    @MainActor static func main() async {
        do { try await run() }
        catch {
            fputs("Pip: \(error)\n", stderr)
            exit(1)
        }
    }

    @MainActor private static func run() async throws {
        let parent = Bundle.main
        guard let parentID = parent.bundleIdentifier,
              let config = parent.url(forResource: "apps", withExtension: "json") else {
            throw InstallError.invalidParent
        }
        let root = parent.bundleURL.deletingLastPathComponent()
        let installed = root.appendingPathComponent("Apps")
        let profile = AppCatalog.localProfile
        let args = CommandLine.arguments.dropFirst()
        let promote = args.first == "--install-roam"
        if !promote && args.first != "--compose" {
            let hub = try Hub(router: Router.installed(in: parent))
            if CommandLine.arguments.contains("--test-routing") {
                try await testRouting(hub)
                return
            }
            runLauncher(hub)
            return
        }
        let fm = FileManager.default
        let lock = open(root.path, O_RDONLY)
        guard lock >= 0 else { throw InstallError.invalidParent }
        defer { close(lock) }
        guard flock(lock, LOCK_EX | LOCK_NB) == 0 else { throw InstallError.invalidParent }
        let staging = root.appendingPathComponent(UUID().uuidString)
        defer { try? fm.removeItem(at: staging) }
        let catalog: AppCatalog
        let newApps: [AppSpec]
        var registry: AppShimRegistry
        if promote {
            guard args.count == 3, let rawPort = args.last, let port = UInt16(rawPort),
                  try installed.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink == false
            else { throw InstallError.invalidSpec }
            let file = URL(fileURLWithPath: args[args.startIndex + 1])
            let reference = try JSONDecoder().decode(AppReference.self, from: Data(contentsOf: file))
            let prior = try AppCatalog(from: installed.appendingPathComponent("catalog.json"))
            let spec = try reference.resolve(port: port, defaults: prior.apps)
            catalog = try AppCatalog(prior.apps.filter { $0.id != spec.id } + [spec])
            registry = try AppShimRegistry.load(from: installed.appendingPathComponent("shims.json"), parentID: parentID)
            // Only for this controlled lab tree. Swap the complete snapshot after verification.
            try fm.copyItem(at: installed, to: staging)
            if prior.apps.contains(where: { $0.id == spec.id }) {
                try fm.removeItem(at: staging.appendingPathComponent(spec.name + ".app"))
            }
            newApps = [spec]
        } else {
            let source = args.dropFirst().first.map { URL(fileURLWithPath: $0) } ?? config
            catalog = try AppCatalog(from: source)
            guard catalog.apps.allSatisfy({ $0.roamPort == nil }) else { throw InstallError.invalidSpec }
            registry = AppShimRegistry(parentID: parentID)
            try fm.createDirectory(at: staging, withIntermediateDirectories: false)
            newApps = catalog.apps
        }
        for spec in newApps {
            try registry.install(spec.id, suffix: spec.bundleSuffix, in: profile)
            guard let bundleID = registry.bundleID(for: spec.id, in: profile) else { throw InstallError.invalidSpec }
            let leaf = staging.appendingPathComponent(spec.name + ".app")
            let contents = leaf.appendingPathComponent("Contents")
            for folder in ["MacOS", "Resources"] {
                try fm.createDirectory(at: contents.appendingPathComponent(folder), withIntermediateDirectories: true)
            }
            let loader = parent.bundleURL.appendingPathComponent("Contents/Helpers/PippiLoader")
            let copy = contents.appendingPathComponent("MacOS/PippiLoader")
            try fm.copyItem(at: loader, to: copy)
            guard fm.contentsEqual(atPath: loader.path, andPath: copy.path) else { throw InstallError.invalidParent }
            var info = [
                "CFBundleIdentifier": bundleID, "CFBundleName": spec.name,
                "CFBundleExecutable": "PippiLoader", "CFBundleIconFile": "App.icns",
                "CFBundlePackageType": "APPL", "CFBundleVersion": "1",
                "PippiParentBundleIdentifier": parentID, "PippiAppIdentifier": spec.id,
                "PippiColor": spec.color, "PippiManifestVersion": "1"
            ]
            if let port = spec.roamPort { info["PippiRoamPort"] = String(port) }
            try PropertyListEncoder().encode(info).write(to: contents.appendingPathComponent("Info.plist"))
            try icon(spec).write(to: contents.appendingPathComponent("Resources/App.icns"))
            try codesign(["--sign", "-", "--force", leaf.path])
            try codesign(["--verify", "--strict", leaf.path])
        }
        // Publish both indexes and all verified bundles together.
        try catalog.save(to: staging.appendingPathComponent("catalog.json"))
        try registry.save(to: staging.appendingPathComponent("shims.json"))
        if promote {
            guard renamex_np(staging.path, installed.path, UInt32(RENAME_SWAP)) == 0 else {
                throw InstallError.invalidParent
            }
        } else {
            try fm.moveItem(at: staging, to: installed)
        }
    }

    static func codesign(_ arguments: [String]) throws {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/codesign")
        task.arguments = arguments
        try task.run()
        task.waitUntilExit()
        guard task.terminationStatus == 0 else { throw InstallError.signingFailed }
    }
}
