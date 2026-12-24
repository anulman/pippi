import Foundation

@main
struct Server {
    static func main() async throws {
        let id = "test.pippi.\(UUID().uuidString)"
        let root = try PiEndpoint.directory(id)
        let server = LocalPi(id: id, plugin: URL(fileURLWithPath: CommandLine.arguments[1]))
        precondition(!FileManager.default.fileExists(atPath: root.path))
        do {
            let first = try await server.connect()
            let origin = try await PiEndpoint.current(parentID: id)
            let second = try await server.connect()
            precondition(first.port == origin.port && second.port == origin.port)
            let list = try await PiEndpoint.command(id, ["plugin", "list", "--json"])
            struct List: Decodable {
                struct Plugin: Decodable { let name: String; let state: String }
                let plugins: [Plugin]
            }
            let installed = try JSONDecoder().decode(List.self, from: Data(list.utf8))
            precondition(installed.plugins.contains { $0.name == server.manifest?.name && $0.state == "loaded" })
            try await server.stop()
            let stopped = try? await PiEndpoint.current(parentID: id)
            precondition(stopped == nil)
            let restarted = try await server.connect()
            let next = try await PiEndpoint.current(parentID: id)
            precondition(restarted.port == next.port)
            print("PASS: new local Pi, plugin loaded, repeated connect, stop and restart")
        } catch {
            try? await server.stop()
            throw error
        }
        try await server.stop()
        try FileManager.default.removeItem(at: root)
    }
}
