import CryptoKit
import Foundation
import Security

enum RuntimeTrust {
    enum Failure: Error {
        case requiresDistributorSignedLeaf
        case invalidIdentity, invalidSignature, incompatibleKit, missingParent, ambiguousParents
    }

    enum Policy {
        case pinned(sha256: String)
        case developerID(team: String)

        var team: String? {
            if case .developerID(let id) = self { return id }
            return nil
        }

        func kit(in parent: URL, parentID: String,
                 check: (URL, String, String?) throws -> [String: Any] = RuntimeTrust.verify) throws -> URL {
            let framework = parent.appendingPathComponent("Contents/Frameworks/PippiKit.framework")
            let version = framework.appendingPathComponent("Versions/A")
            let library = version.appendingPathComponent("PippiKit")
            let parentInfo = try check(parent, parentID, team)
            guard parentInfo["CFBundleIdentifier"] as? String == parentID,
                  framework.appendingPathComponent("Versions/Current").resolvingSymlinksInPath().path == version.path,
                  library.resolvingSymlinksInPath().path == library.path
            else { throw Failure.invalidIdentity }
            if case .pinned(let digest) = self {
                let hash = SHA256.hash(data: try Data(contentsOf: library))
                guard hash.map({ String(format: "%02x", $0) }).joined() == digest else { throw Failure.invalidSignature }
            }
            let metadata = try check(framework, parentID + ".kit", team)
            guard metadata["CFBundleIdentifier"] as? String == parentID + ".kit",
                  metadata["CFBundleExecutable"] as? String == "PippiKit",
                  metadata["PippiKitABI"] as? String == "1" else { throw Failure.incompatibleKit }
            return library
        }
    }

    static func requireLocalComposition() throws {
        #if PIP_DISTRIBUTION
        throw Failure.requiresDistributorSignedLeaf
        #endif
    }

    static func verifyLeaf(at url: URL, bundleID: String, appID: String) throws {
        guard let parentID = Bundle.main.bundleIdentifier else { throw Failure.invalidIdentity }
        #if PIP_DISTRIBUTION
        guard let team = Bundle.main.infoDictionary?["PippiTeamID"] as? String else { throw Failure.invalidIdentity }
        #else
        let team: String? = nil
        #endif
        try verifyLeaf(at: url, bundleID: bundleID, appID: appID, parentID: parentID, team: team)
    }

    static func verifyLeaf(at url: URL, bundleID: String, appID: String, parentID: String, team: String?) throws {
        let metadata = try verify(url, identifier: bundleID, team: team)
        guard bundleID.hasPrefix(parentID + ".app."),
              metadata["CFBundleIdentifier"] as? String == bundleID,
              metadata["CFBundleExecutable"] as? String == "PippiLoader",
              metadata["PippiAppIdentifier"] as? String == appID,
              metadata["PippiParentBundleIdentifier"] as? String == parentID else { throw Failure.invalidIdentity }
    }

    private static func verify(_ url: URL, identifier: String, team: String?) throws -> [String: Any] {
        guard identifier.wholeMatch(of: #/[A-Za-z0-9.-]+/#) != nil else { throw Failure.invalidIdentity }
        var rule = "identifier \"\(identifier)\""
        if let team {
            guard team.wholeMatch(of: #/[A-Z0-9]{10}/#) != nil else { throw Failure.invalidIdentity }
            rule += " and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists"
            rule += " and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"\(team)\""
        }
        var code: SecStaticCode?
        var requirement: SecRequirement?
        var signing: CFDictionary?
        let flags = SecCSFlags(rawValue: kSecCSCheckAllArchitectures | kSecCSCheckNestedCode | kSecCSStrictValidate).union(.noNetworkAccess)
        guard SecRequirementCreateWithString(rule as CFString, [], &requirement) == errSecSuccess, let requirement
        else { throw Failure.invalidIdentity }
        guard SecStaticCodeCreateWithPath(url as CFURL, [], &code) == errSecSuccess, let code,
              SecStaticCodeCheckValidity(code, flags, requirement) == errSecSuccess,
              SecCodeCopySigningInformation(code, [], &signing) == errSecSuccess,
              let info = (signing as NSDictionary?)?[kSecCodeInfoPList] as? [String: Any]
        else { throw Failure.invalidSignature }
        return info
    }
}
