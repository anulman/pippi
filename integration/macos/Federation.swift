import Foundation

// Local fixture IDs only. They carry no Pi user identity or authority.
enum Context: String, Codable, CaseIterable {
    case personal = "Personal · Today"
    case engineering = "VP Eng · Pippi"
    case review = "VP Eng · Review 003"
}

struct Federation: Codable, Equatable {
    var active: Context = .personal
    // An absent binding means follow Pip. Settings belong to the parent.
    var pins: [String: Context] = [:]

    func context(for appID: String) -> Context { pins[appID] ?? active }

    static func location(in directory: URL) -> URL {
        directory.appendingPathComponent("contexts.json")
    }

    static func read(_ url: URL) throws -> Federation {
        try JSONDecoder().decode(Self.self, from: Data(contentsOf: url))
    }

    func publish(_ url: URL) throws {
        try JSONEncoder().encode(self).write(to: url, options: .atomic)
    }
}
