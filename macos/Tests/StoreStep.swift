import Foundation

@main
struct StoreStep {
    @MainActor static func main() throws {
        let args = CommandLine.arguments
        guard args.count == 5, let parent = Bundle(url: URL(fileURLWithPath: args[1])),
              let selected = Int(args[3]), (0...1).contains(selected) else { throw InstallError.invalidSpec }
        let root = URL(fileURLWithPath: args[2])
        let origin = try PiAccount.remoteOrigin("https://pi.example.org")
        let stores = try ["alice", "bob"].map { person in
            let account = PiAccount(remote: origin, person: person)
            return try DeviceStore(parent: parent, root: root.appendingPathComponent(account.profile), profile: account.profile)
        }
        let app = "test.editor"
        switch args[4] {
        case "install": try stores[selected].install(id: app, name: "Coding")
        case "remove": try stores[selected].remove(app)
        case "read": break
        default: throw InstallError.invalidSpec
        }
        let memberships = try stores.map { store -> Bool in
            let installed = try store.router().bundleID(for: app) != nil
            let files = try FileManager.default.contentsOfDirectory(atPath: store.root.appendingPathComponent("Apps").path)
            guard files.count == (installed ? 1 : 0) else { throw InstallError.invalidSpec }
            if installed { _ = try store.bundleURL(for: app) }
            return installed
        }
        print(String(decoding: try JSONEncoder().encode(memberships), as: UTF8.self))
    }
}
