import Foundation

struct PippiManifest: Decodable {
    let name: String
    var hub: String { name + ".app" }
    var chat: String { name + ".chat" }

    static func read(_ plugin: URL) throws -> Self {
        let data = try Data(contentsOf: plugin.appendingPathComponent("plugin.json"))
        let manifest = try JSONDecoder().decode(Self.self, from: data)
        guard manifest.name.wholeMatch(of: #/[A-Za-z0-9][A-Za-z0-9.-]{0,249}/#) != nil else {
            throw CocoaError(.fileReadCorruptFile)
        }
        return manifest
    }

    func isFederated(_ id: String) -> Bool {
        id != "root" && id != hub && id != chat && id.wholeMatch(of: #/[A-Za-z0-9][A-Za-z0-9.-]{0,255}/#) != nil
    }
}
