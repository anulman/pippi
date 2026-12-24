import Foundation

struct SessionBindings: Codable, Equatable {
    var active: String?

    static func read(_ root: URL) throws -> Self {
        let file = root.appendingPathComponent("Bindings.json")
        do { return try JSONDecoder().decode(Self.self, from: Data(contentsOf: file)) }
        catch CocoaError.fileReadNoSuchFile { return Self() }
    }

    func publish(in root: URL) throws {
        let file = root.appendingPathComponent("Bindings.json")
        try JSONEncoder().encode(self).write(to: file, options: .atomic)
    }
}
