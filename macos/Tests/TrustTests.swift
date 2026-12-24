import Foundation

@main
struct TrustTests {
    typealias Failure = RuntimeTrust.Failure

    static func rejects<T>(_ failure: Failure, _ action: () throws -> T) throws {
        do {
            _ = try action()
            fatalError("Expected \(failure)")
        } catch let error as Failure where error == failure {}
    }

    static func main() throws {
        let root = URL(fileURLWithPath: CommandLine.arguments[1]).resolvingSymlinksInPath()
        let id = CommandLine.arguments[2]
        let a = root.appendingPathComponent("Pip.app")
        let b = root.appendingPathComponent("Moved.app")
        let leaf = root.appendingPathComponent("Apps/Coding.app")
        let moved = try resolveParent(id: id, nearby: [], hint: root.appendingPathComponent("Missing.app"),
                                      registered: [b, b], isolatedLab: false)
        precondition(moved.path == b.path)
        try rejects(.ambiguousParents) {
            try resolveParent(id: id, nearby: [], hint: a, registered: [b], isolatedLab: false)
        }
        try rejects(.missingParent) {
            try resolveParent(id: "another.id", nearby: [a], hint: b, registered: [], isolatedLab: false)
        }
        try rejects(.requiresDistributorSignedLeaf) { try RuntimeTrust.requireLocalComposition() }
        let team = "ABC1234567"
        let signed = RuntimeTrust.Policy.developerID(team: team)
        try rejects(.invalidSignature) { try signed.kit(in: a, parentID: id) }
        try rejects(.invalidSignature) {
            try RuntimeTrust.verifyLeaf(at: leaf, bundleID: id + ".app.coding", appID: "pi.coding.app", parentID: id, team: team)
        }
        try rejects(.invalidIdentity) {
            try RuntimeTrust.verifyLeaf(at: leaf, bundleID: id + ".app.coding", appID: "pi.notes.app", parentID: id, team: nil)
        }

        // Only the signer is simulated. The two bundles have different binaries and real ABI metadata.
        func upgrade(_ parent: URL, wrongSigner: String? = nil) throws -> Data {
            let library = try signed.kit(in: parent, parentID: id) { url, identifier, expected in
                let claimedID = url.pathExtension == "framework" ? id + ".kit" : id
                let signer = claimedID == wrongSigner ? "DEF7654321" : team
                guard claimedID == identifier, signer == expected else { throw Failure.invalidSignature }
                let file = url.pathExtension == "framework" ? "Resources/Info.plist" : "Contents/Info.plist"
                let data = try Data(contentsOf: url.appendingPathComponent(file))
                return try PropertyListSerialization.propertyList(from: data, format: nil) as! [String: Any]
            }
            return try Data(contentsOf: library)
        }
        let initial = try upgrade(a)
        let next = try upgrade(b)
        precondition(initial != next)
        try rejects(.invalidSignature) { try upgrade(b, wrongSigner: id) }
        try rejects(.invalidSignature) { try upgrade(b, wrongSigner: id + ".kit") }
        try rejects(.incompatibleKit) { try upgrade(root.appendingPathComponent("Incompatible.app")) }
        print("Parent resolution, signed-mode rejection and simulated compatible upgrade passed")
    }
}
