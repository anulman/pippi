import Foundation

@main
struct Profiles {
    @MainActor static func main() throws {
        guard let parent = Bundle(url: URL(fileURLWithPath: CommandLine.arguments[1])),
              let id = parent.bundleIdentifier, id.hasPrefix("test.pippi."),
              UUID(uuidString: String(id.dropFirst("test.pippi.".count))) != nil else { throw InstallError.invalidParent }
        let root = try PiEndpoint.directory(id)
        guard !FileManager.default.fileExists(atPath: root.path) else { throw InstallError.invalidParent }
        defer { try? FileManager.default.removeItem(at: root) }
        for bad in ["http://pi.example.org", "https://x@y", "https://site.example/#signin", "https://pi.example.org/?token=x", "https://pi.example.org/path"] {
            precondition((try? PiAccount.remoteOrigin(bad)) == nil)
        }
        let site = try PiAccount.remoteOrigin("https://PI.example.org:443")
        precondition(site.absoluteString == "https://pi.example.org/")
        let alice = PiAccount(remote: site, person: "alice")
        let bob = PiAccount(remote: site, person: "bob")
        let other = PiAccount(remote: try PiAccount.remoteOrigin("https://other.example.org"), person: "alice")
        let folder = "\(id) Apps"
        let publicApps = try InstallationIndex.applications(folder)
        guard !FileManager.default.fileExists(atPath: publicApps.path) else { throw InstallError.invalidParent }
        defer { try? FileManager.default.removeItem(at: publicApps) }
        let legacy = try DeviceStore(parent: parent, root: alice.directory(id), profile: alice.profile)
        let app = "test.editor"
        try legacy.install(id: app, name: "Coding")
        let old = try legacy.bundleURL(for: app)
        let original = Bundle(url: old)?.bundleIdentifier
        func store(_ user: PiAccount) throws -> DeviceStore {
            return try DeviceStore(parent: parent, root: user.directory(id), profile: user.profile,
                                   applicationsFolder: folder, missingLauncherPolicy: .hide)
        }
        let first = try store(alice), second = try store(bob), third = try store(other)
        guard try PiConnection.read(id) == nil else { throw InstallError.invalidSpec }
        try PiConnection(account: alice).save(id)
        guard try PiConnection.read(id)?.account == alice else { throw InstallError.invalidSpec }
        try PiConnection.forget(id)
        guard try PiConnection.read(id) == nil else { throw InstallError.invalidSpec }
        let local = PiConnection(account: PiAccount(remote: nil, person: "owner"), stopped: true)
        try local.save(id)
        guard try PiConnection.read(id) == local else { throw InstallError.invalidSpec }
        print("PASS: restore the selected account, forget on switch, preserve an explicit stop")
        try first.install(id: app, name: "Coding")
        let target = try first.bundleURL(for: app)
        guard target.path == publicApps.appendingPathComponent("Coding.app").path,
              !FileManager.default.fileExists(atPath: old.path),
              let leaf = Bundle(url: target), leaf.bundleIdentifier == original, try first.router().bundleID(for: app) == original,
              try second.router().apps.isEmpty, try third.router().apps.isEmpty else { throw InstallError.invalidSpec }
        try second.install(id: app, name: "Coding")
        let neighbor = try second.bundleURL(for: app)
        guard neighbor.lastPathComponent == "Coding 2.app", let otherLeaf = Bundle(url: neighbor),
              try second.router().bundleID(for: app) == otherLeaf.bundleIdentifier, otherLeaf.bundleIdentifier != original else { throw InstallError.invalidSpec }
        print("PASS: migrated private launcher, shared Applications folder, numbered collisions, distinct accounts")
        let active = UUID().uuidString
        try SessionBindings(active: active).publish(in: first.root)
        let settings = try SessionBindings.read(first.root)
        guard settings.active == active,
              try SessionBindings.read(second.root) == SessionBindings() else { throw InstallError.invalidSpec }
        let outside = root.appendingPathComponent("Outside.app")
        try FileManager.default.moveItem(at: target, to: outside)
        guard try first.router().apps.isEmpty, try second.router().bundleID(for: app) == otherLeaf.bundleIdentifier,
              try SessionBindings.read(first.root) == settings else { throw InstallError.invalidSpec }
        try FileManager.default.moveItem(at: outside, to: target)
        guard try first.router().bundleID(for: app) == original else { throw InstallError.invalidSpec }
        print("PASS: missing launcher affects only its account, keeps the active session and returns on restore")
        try first.remove(app)
        guard try first.router().apps.isEmpty, try second.router().apps.count == 1, try second.bundleURL(for: app) == neighbor,
              (try? first.bundleURL(for: app)) == nil else { throw InstallError.invalidSpec }
        print("PASS: same server with two people, same person on another server, scoped membership, bindings and removal")
    }
}
