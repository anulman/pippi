import CryptoKit
import Foundation
import Security

struct Installation: Codable, Equatable {
    let host: String
    let profile: String
    let app: String
    let bundleID: String
    let generation: UUID
}

struct InstallationReceipt: Codable {
    enum Failure: Error { case untrusted, wrongProcess }

    private struct Claims: Codable {
        let installation: Installation
        let volume: dev_t
        let inode: ino_t
        let codeHash: Data
    }

    private static let domain = Data("Pippi installation v1\0".utf8)
    let payload: Data
    let signature: Data

    static func issue(for installation: Installation, at bundle: URL, key: any InstallationSigner) throws -> Self {
        try RuntimeTrust.verifyLeaf(at: bundle, bundleID: installation.bundleID, appID: installation.app,
                                    parentID: installation.host, team: nil)
        let file = try directory(bundle)
        var code: SecStaticCode?
        var info: CFDictionary?
        guard SecStaticCodeCreateWithPath(bundle as CFURL, [], &code) == errSecSuccess, let code,
              SecCodeCopySigningInformation(code, [], &info) == errSecSuccess,
              let hash = (info as NSDictionary?)?[kSecCodeInfoUnique] as? Data, !hash.isEmpty else { throw Failure.untrusted }
        let claims = Claims(installation: installation, volume: file.st_dev, inode: file.st_ino, codeHash: hash)
        let payload = try JSONEncoder().encode(claims)
        return try Self(payload: payload, signature: key.sign(domain + payload).rawRepresentation)
    }

    private static func directory(_ bundle: URL) throws -> stat {
        var file = stat()
        guard lstat(bundle.path, &file) == 0, file.st_mode & S_IFMT == S_IFDIR else { throw Failure.untrusted }
        return file
    }

    func verify(child: pid_t, at bundle: URL, expected: Installation, issuer: P256.Signing.PublicKey) throws {
        let proof = try P256.Signing.ECDSASignature(rawRepresentation: signature)
        guard issuer.isValidSignature(proof, for: Self.domain + payload) else { throw Failure.untrusted }
        let claims = try JSONDecoder().decode(Claims.self, from: payload)
        let file = try Self.directory(bundle)
        guard claims.installation == expected, claims.volume == file.st_dev, claims.inode == file.st_ino else {
            throw Failure.untrusted
        }
        let hash = claims.codeHash.map { String(format: "%02x", $0) }.joined()
        var rule: SecRequirement?
        var guest: SecCode?
        var code: SecStaticCode?
        var actual: CFURL?
        guard SecRequirementCreateWithString("cdhash H\"\(hash)\"" as CFString, [], &rule) == errSecSuccess, let rule,
              SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: child] as CFDictionary, [], &guest) == errSecSuccess,
              let guest, SecCodeCheckValidity(guest, [], rule) == errSecSuccess,
              SecCodeCopyStaticCode(guest, [], &code) == errSecSuccess, let code,
              SecCodeCopyPath(code, [], &actual) == errSecSuccess, let actual,
              (actual as URL).resolvingSymlinksInPath().path == bundle.resolvingSymlinksInPath().path else {
            throw Failure.wrongProcess
        }
    }
}
