import AppKit

@main
struct Loader {
    typealias Start = @convention(c) () -> Int32

    static func main() {
        do {
            guard let info = Bundle.main.infoDictionary,
                  info["PippiParentBundleIdentifier"] as? String == expectedParent,
                  let appID = info["PippiAppIdentifier"] as? String,
                  let id = Bundle.main.bundleIdentifier else { throw RuntimeTrust.Failure.invalidIdentity }
            try RuntimeTrust.verifyLeaf(at: Bundle.main.bundleURL, bundleID: id, appID: appID,
                                        parentID: expectedParent, team: policy.team)
            let root = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
            let nearby = (try? localParents(in: root, matching: expectedParent)) ?? []
            let hint = (info["PippiParentPath"] as? String).flatMap { path in
                path.hasPrefix("/") ? URL(fileURLWithPath: path) : nil
            }
            let parent = try resolveParent(id: expectedParent, nearby: nearby, hint: hint,
                                           registered: NSWorkspace.shared.urlsForApplications(withBundleIdentifier: expectedParent),
                                           isolatedLab: isolatedLab)
            let library = try policy.kit(in: parent, parentID: expectedParent)
            if !isolatedLab && (CommandLine.arguments.count == 1 || CommandLine.arguments[1].hasPrefix("-psn_")) {
                var request = URLComponents()
                request.scheme = "pippi-launch"
                request.host = "open"
                request.queryItems = [.init(name: "app", value: appID), .init(name: "bundle", value: id)]
                guard let url = request.url else { throw RuntimeTrust.Failure.invalidIdentity }
                NSWorkspace.shared.open([url], withApplicationAt: parent, configuration: .init()) { _, error in
                    exit(error == nil ? 0 : 1)
                }
                RunLoop.main.run()
                exit(1)
            }
            guard let handle = dlopen(library.path, RTLD_NOW | RTLD_LOCAL | RTLD_FIRST),
                  let symbol = dlsym(handle, "pippi_start_v1") else { throw RuntimeTrust.Failure.incompatibleKit }
            exit(unsafeBitCast(symbol, to: Start.self)())
        } catch {
            fputs("Cannot start Pippi (\(error)). Restore one compatible \(expectedParent) app or repair the installation.\n", stderr)
            exit(1)
        }
    }
}
