import Foundation

enum PiEndpoint {
    enum Failure: Error { case invalidDistribution }
    static let profile = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    static func directory(_ id: String) throws -> URL { profile }
    static func signIn(parentID: String) async throws -> URL { profile }
    static func command(_ id: String, _ arguments: [String]) async throws -> String {
        precondition(arguments == ["apply"])
        try Data().write(to: profile.appendingPathComponent("applied"), options: .withoutOverwriting)
        return ""
    }
}

@main
struct ManagedPlugins {
    static func main() async throws {
        let fm = FileManager.default
        let profile = PiEndpoint.profile
        try fm.createDirectory(at: profile, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: profile) }
        let bundle = profile.appendingPathComponent("Pippi")
        let root = profile.appendingPathComponent("Root")
        let plugins = profile.appendingPathComponent("Server/plugins")
        let installed = plugins.appendingPathComponent("example.pippi")
        let custom = plugins.appendingPathComponent("example.root")
        let user = plugins.appendingPathComponent("other")
        func write(_ dir: URL, _ text: String) throws {
            try Data(text.utf8).write(to: dir.appendingPathComponent("plugin.ts"))
        }
        func expect(_ dir: URL, _ text: String) throws {
            let data = try Data(contentsOf: dir.appendingPathComponent("plugin.ts"))
            precondition(data == Data(text.utf8))
        }
        for (dir, name) in [(bundle, "example.pippi"), (root, "example.root"), (user, "other")] {
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            try Data(#"{"name":"\#(name)"}"#.utf8).write(to: dir.appendingPathComponent("plugin.json"))
            try write(dir, "original")
        }
        let host = LocalPi(id: "local.example", plugin: bundle)
        func reconnect(apply: Bool) async throws {
            _ = try await host.connect()
            let applied = profile.appendingPathComponent("applied")
            precondition(fm.fileExists(atPath: applied.path) == apply)
            if apply { try fm.removeItem(at: applied) }
        }
        let fixtures = URL(fileURLWithPath: CommandLine.arguments[0]).deletingLastPathComponent()
        let upgrades = profile.appendingPathComponent("Upgrades")
        try fm.copyItem(at: fixtures.appendingPathComponent("Upgrades"), to: upgrades)
        try await reconnect(apply: true)
        for name in ["meal-plan", "engineering"] {
            let installed = plugins.appendingPathComponent(name)
            let stock = fixtures.appendingPathComponent("examples/" + name)
            let release = upgrades.appendingPathComponent(name)
            precondition(!fm.fileExists(atPath: installed.path))
            try fm.copyItem(at: stock, to: installed)
            let extra = installed.appendingPathComponent(".custom")
            try Data().write(to: extra)
            try await reconnect(apply: false)
            try fm.removeItem(at: extra)
            try write(installed, "edited")
            try await reconnect(apply: false)
            try expect(installed, "edited")
            try fm.removeItem(at: installed)
            try fm.copyItem(at: stock, to: installed)
            try await reconnect(apply: true)
            precondition(fm.contentsEqual(atPath: installed.path, andPath: release.path))
            try await reconnect(apply: false)
            print("PASS: optional stock-only upgrade for \(name)")
        }
        try write(custom, "local edit")
        try write(user, "unrelated")
        try await reconnect(apply: false)
        try write(root, "vendor update")
        for version in ["second", "third"] {
            try write(bundle, version)
            try await reconnect(apply: true)
            try expect(installed, version)
            try expect(custom, "local edit")
            try expect(user, "unrelated")
        }
        try write(custom, "original")
        try await reconnect(apply: true)
        try expect(custom, "vendor update")

        for dir in [installed, custom] { try fm.removeItem(at: dir) }
        try fm.copyItem(at: bundle, to: installed)
        try fm.copyItem(at: root, to: custom)
        try write(custom, "untracked edit")
        try await reconnect(apply: false)
        try write(bundle, "new release")
        try await reconnect(apply: true)
        try expect(installed, "new release")
        try expect(custom, "untracked edit")

        try fm.removeItem(at: custom)
        try fm.createSymbolicLink(at: custom, withDestinationURL: user)
        do {
            try await reconnect(apply: false)
            fatalError("Accepted a linked plugin")
        } catch PiEndpoint.Failure.invalidDistribution {}
        try expect(user, "unrelated")
        print("PASS: local plugin edits, updates, adoption and symlink refusal")
        let retired = URL(fileURLWithPath: CommandLine.arguments[1])
        let oldPlugin = plugins.appendingPathComponent(try PippiManifest.read(retired).name)
        try fm.copyItem(at: retired, to: oldPlugin)
        try fm.removeItem(at: custom)
        try await reconnect(apply: true)
        precondition(fm.contentsEqual(atPath: oldPlugin.path, andPath: retired.path))
        for path in CommandLine.arguments.dropFirst(2) {
            let stock = URL(fileURLWithPath: path)
            let name = try PippiManifest.read(stock).name
            let destination = plugins.appendingPathComponent(name)
            let release = profile.appendingPathComponent(name).appendingPathComponent("Pippi")
            try fm.createDirectory(at: release.deletingLastPathComponent(), withIntermediateDirectories: false)
            try fm.copyItem(at: stock, to: release)
            try write(release, "upgrade")
            let next = LocalPi(id: "local.example", plugin: release)
            try fm.copyItem(at: stock, to: destination)
            let extra = destination.appendingPathComponent(".custom")
            try Data().write(to: extra)
            _ = try await next.connect()
            precondition(fm.fileExists(atPath: extra.path))
            try fm.removeItem(at: extra)
            _ = try await next.connect()
            try expect(destination, "upgrade")
            try fm.removeItem(at: profile.appendingPathComponent("applied"))
            print("PASS: e36f8151 stock migration and customization protection for \(name)")
        }
    }
}
