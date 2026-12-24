import Foundation

@main
struct RegistryTests {
    static func main() throws {
        let personal = "local:me", work = "team:me", id = "test.editor"
        let parent = "dev.pippi.pip"
        var store = AppShimRegistry(parentID: parent)
        let initial = try store.install(id, suffix: "coding", in: personal)
        let shared = try store.install(id, suffix: "coding", in: work)
        precondition(initial && !shared)
        precondition(store.bundleID(for: id, in: work) == "dev.pippi.pip.app.coding")
        precondition(store.lastActiveProfiles(for: id) == [personal, work])
        try store.setHandlers(.init(extensions: ["swift"], schemes: ["project"]), for: id, in: work)
        try store.setHandlers(.init(extensions: ["md"]), for: id, in: personal)
        store.saveLastActive([work, "unknown"], for: id)
        try store.install(id, suffix: "coding", in: personal)
        let path = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: path) }
        try store.save(to: path)
        store = try AppShimRegistry.load(from: path, parentID: parent)
        precondition(store.lastActiveProfiles(for: id) == [work])
        precondition(store.installedApps(for: personal) == [id])
        precondition(store.combinedHandlers(for: id) == .init(extensions: ["swift", "md"], schemes: ["project"]))
        do {
            _ = try AppShimRegistry.load(from: path, parentID: "other.pip")
            fatalError("foreign registry accepted")
        } catch AppShimRegistry.Failure.incompatibleStore {}
        precondition(store.uninstall(id, from: work) == .keepShim)
        precondition(store.bundleID(for: id, in: work) == nil)
        precondition(store.lastActiveProfiles(for: id).isEmpty)
        precondition(store.combinedHandlers(for: id) == .init(extensions: ["md"]))
        precondition(store.uninstall(id, from: personal) == .removeShim)
        precondition(store.uninstall(id, from: personal) == .absent)
        do {
            try store.install("other", suffix: "coding", in: work)
            fatalError("reused another app's identity")
        } catch AppShimRegistry.Failure.identityConflict {}
        let recreated = try store.install(id, suffix: "coding", in: work)
        precondition(recreated && store.combinedHandlers(for: id) == .init())
        print("PASS: shared install, cold restore, handler union, last uninstall, identity isolation and reinstall")
    }
}
