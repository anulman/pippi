import CryptoKit
import Foundation

struct PiAccount: Codable, Equatable {
    let remote: URL?
    let person: String

    static func remoteOrigin(_ address: String) throws -> URL {
        guard var parts = URLComponents(string: address), parts.scheme?.lowercased() == "https",
              let name = parts.host, !name.isEmpty, parts.user == nil, parts.password == nil,
              parts.path == "" || parts.path == "/", parts.query == nil, parts.fragment == nil,
              (1...65535).contains(parts.port ?? 443) else { throw PiEndpoint.Failure.wrongOrigin }
        parts.scheme = "https"
        parts.host = name.lowercased()
        if parts.port == 443 { parts.port = nil }
        parts.path = "/"
        guard let origin = parts.url else { throw PiEndpoint.Failure.wrongOrigin }
        return origin
    }

    var profile: String {
        let key = (remote?.absoluteString ?? "local") + "\n" + person
        return SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    func directory(_ parentID: String) throws -> URL {
        try PiEndpoint.directory(parentID).appendingPathComponent("Accounts/\(profile)", isDirectory: true)
    }
}

// Only remember a successfully attached account. The server remains the authority.
struct PiConnection: Codable, Equatable {
    let account: PiAccount
    var stopped = false

    private static func file(_ parentID: String) throws -> URL {
        try PiEndpoint.directory(parentID).appendingPathComponent("Connection.json")
    }

    static func read(_ parentID: String) throws -> Self? {
        let url = try file(parentID)
        let data: Data
        do { data = try Data(contentsOf: url) }
        catch CocoaError.fileReadNoSuchFile { return nil }
        let connection = try JSONDecoder().decode(Self.self, from: data)
        guard !connection.account.person.isEmpty else { throw PiEndpoint.Failure.invalidDistribution }
        if let remote = connection.account.remote {
            guard !connection.stopped, try PiAccount.remoteOrigin(remote.absoluteString) == remote else {
                throw PiEndpoint.Failure.wrongOrigin
            }
        }
        return connection
    }

    func save(_ parentID: String) throws {
        try JSONEncoder().encode(self).write(to: Self.file(parentID), options: .atomic)
    }

    static func forget(_ parentID: String) throws {
        do { try FileManager.default.removeItem(at: file(parentID)) }
        catch CocoaError.fileNoSuchFile {}
    }
}
