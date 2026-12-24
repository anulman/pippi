import CryptoKit
import Foundation
import Security

struct InstallationKey {
    private let key: ProtectedSigningKey

    init(id: UUID) {
        key = ProtectedSigningKey(purpose: .installation, id: id)
    }

    func isAbsent() throws -> Bool { try key.isAbsent() }
    func create() throws { try key.create() }
    func publicKey() throws -> P256.Signing.PublicKey { try key.publicKey() }
    func sign(_ payload: Data) throws -> P256.Signing.ECDSASignature { try key.sign(payload) }
    func remove() throws { try key.remove() }
}

struct ProtectedSigningKey {
    enum Purpose: String { case installation, device }
    enum Failure: Error { case keychain(OSStatus), malformed, missing, unsupported }

    let purpose: Purpose
    let id: UUID

    private var item: [CFString: Any] {
        let label = "Pippi TEST \(purpose.rawValue) \(id.uuidString)"
        return [kSecClass: kSecClassGenericPassword, kSecAttrService: label,
                kSecAttrAccount: id.uuidString, kSecAttrSynchronizable: false]
    }

    func create() throws {
        var record = item
        record[kSecAttrLabel] = record[kSecAttrService]
        record[kSecAttrAccessible] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        if SecureEnclave.isAvailable {
            let key = try SecureEnclave.P256.Signing.PrivateKey()
            record[kSecValueData] = Data([1]) + key.dataRepresentation
        } else {
            record[kSecValueData] = Data([2]) + P256.Signing.PrivateKey().rawRepresentation
        }
        let status = SecItemAdd(record as CFDictionary, nil)
        guard status == errSecSuccess else { throw Failure.keychain(status) }
    }

    func isAbsent() throws -> Bool {
        var query = item
        query[kSecReturnAttributes] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return true }
        guard status == errSecSuccess else { throw Failure.keychain(status) }
        return false
    }

    private enum Key {
        case enclave(SecureEnclave.P256.Signing.PrivateKey)
        case software(P256.Signing.PrivateKey)
    }

    private func load() throws -> Key {
        var query = item
        query[kSecReturnData] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { throw Failure.missing }
        guard status == errSecSuccess else { throw Failure.keychain(status) }
        guard let stored = result as? Data else { throw Failure.malformed }
        switch stored.first {
        case 1:
            guard SecureEnclave.isAvailable else { throw Failure.unsupported }
            return .enclave(try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: stored.dropFirst()))
        case 2:
            return .software(try P256.Signing.PrivateKey(rawRepresentation: stored.dropFirst()))
        default: throw Failure.malformed
        }
    }

    func publicKey() throws -> P256.Signing.PublicKey {
        switch try load() {
        case .enclave(let key): key.publicKey
        case .software(let key): key.publicKey
        }
    }

    func sign(_ payload: Data) throws -> P256.Signing.ECDSASignature {
        switch try load() {
        case .enclave(let key): try key.signature(for: payload)
        case .software(let key): try key.signature(for: payload)
        }
    }

    func remove() throws {
        let status = SecItemDelete(item as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure.keychain(status) }
    }
}
