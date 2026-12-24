import Foundation

struct InstallationIndex: Codable {
    struct Leaf: Codable {
        let name, parentPath: String
        let fileID: UInt64
        let sourceDigest, signedDigest: Data
        let iconDigest: Data?
    }

    struct Change: Codable {
        let id, filename: String
        let previous: UInt64?
    }

    static func applications(_ folder: String) throws -> URL {
        guard !folder.isEmpty, !folder.hasPrefix("."), !folder.contains("/"), !folder.contains(":"),
              folder.rangeOfCharacter(from: .controlCharacters) == nil, folder.utf8.count <= 255 else {
            throw CocoaError(.fileWriteInvalidFileName)
        }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications", isDirectory: true)
            .appendingPathComponent(folder, isDirectory: true)
    }

    var applicationsFolder: String?
    var registry: AppShimRegistry
    let stagingID: UUID
    var leaves: [String: Leaf] = [:]
    var pending: Change?
}
