import AppKit

@main
@MainActor
struct Cold {
    enum Failure: Error { case notIsolated, timedOut(String), handoff }

    static func main() async {
        do { try await run() }
        catch {
            print("Cold launch failed", type(of: error))
            if let failure = error as? Failure { print(failure) }
            exit(1)
        }
    }

    static func run() async throws {
        guard CommandLine.arguments.count == 4 else { throw Failure.notIsolated }
        let parent = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
        guard let bundle = Bundle(url: parent), let id = bundle.bundleIdentifier,
              id.hasPrefix("test.pippi."), UUID(uuidString: String(id.dropFirst("test.pippi.".count))) != nil,
              parent.lastPathComponent == "\(id).app", bundle.infoDictionary?["CFBundleName"] as? String == id,
              bundle.infoDictionary?["PippiConnection"] as? String == "local" else { throw Failure.notIsolated }
        let fm = FileManager.default
        let profile = try PiEndpoint.directory(id)
        let apps = fm.homeDirectoryForCurrentUser.appendingPathComponent("Applications/\(id) Apps")
        let title = CommandLine.arguments[3] == "--cold-widget" ? "Counter" : "Meal Plan"
        let installed = apps.appendingPathComponent("\(title).app", isDirectory: true)
        let leafID = Bundle(url: installed)?.bundleIdentifier
        func hosts() -> [NSRunningApplication] { NSRunningApplication.runningApplications(withBundleIdentifier: id) }
        func leaves() -> [NSRunningApplication] {
            guard let leafID, leafID.hasPrefix(id + ".app.") else { return [] }
            return NSRunningApplication.runningApplications(withBundleIdentifier: leafID)
        }
        switch CommandLine.arguments[1] {
        case "preflight":
            guard hosts().isEmpty, !fm.fileExists(atPath: profile.path), !fm.fileExists(atPath: apps.path) else {
                throw Failure.notIsolated
            }
        case "cleanup":
            for process in hosts() + leaves() {
                let expected = process.bundleIdentifier == id ? parent : installed
                guard process.bundleURL?.resolvingSymlinksInPath().path == expected.resolvingSymlinksInPath().path else {
                    throw Failure.notIsolated
                }
                process.forceTerminate()
            }
            try await wait("cleanup") { hosts().isEmpty && leaves().isEmpty }
            if fm.fileExists(atPath: profile.path) {
                _ = try await PiEndpoint.command(id, ["stop", "--wait", "3"])
                try fm.removeItem(at: profile)
            }
            if fm.fileExists(atPath: apps.path) { try fm.removeItem(at: apps) }
        case "launch":
            guard let saved = try PiConnection.read(id), !saved.stopped, saved.account.remote == nil,
                  leafID?.hasPrefix(id + ".app.") == true else { throw Failure.notIsolated }
            try await wait("seed shutdown") { hosts().isEmpty && leaves().isEmpty }
            print("PASS: Host and \(title) are both stopped")
            let shim = try await NSWorkspace.shared.openApplication(at: installed, configuration: .init())
            try await wait("Finder handoff") { shim.isTerminated && hosts().first?.isFinishedLaunching == true }
            let locked = (CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool == true
            try await wait("\(title) window") {
                guard let app = leaves().first else { return false }
                return app.isFinishedLaunching && (locked || app.isActive)
            }
            guard hosts().count == 1, let host = hosts().first, leaves().count == 1, let leaf = leaves().first,
                  host.bundleURL?.resolvingSymlinksInPath().path == parent.resolvingSymlinksInPath().path,
                  leaf.bundleURL?.resolvingSymlinksInPath().path == installed.resolvingSymlinksInPath().path,
                  leaf.processIdentifier != shim.processIdentifier else { throw Failure.handoff }
            if locked { print("Session locked: foreground activation not checked") }
            try await Task.sleep(for: .seconds(3))
            guard !leaf.isTerminated, leaves().count == 1, hosts().count == 1, host.terminate() else {
                throw Failure.handoff
            }
            print("PASS: Finder launch started the production Host and a new \(title) process")
            try await wait("Host quit") { host.isTerminated && leaf.isTerminated }
            print("PASS: quitting Host closed \(title)")
        default: throw Failure.notIsolated
        }
    }

    static func wait(_ stage: String, until ready: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(25)
        while !ready() {
            guard ContinuousClock.now < deadline else { throw Failure.timedOut(stage) }
            try await Task.sleep(for: .milliseconds(100))
        }
    }
}
