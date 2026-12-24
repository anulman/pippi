import CryptoKit
import Foundation
import Security

protocol InstallationSigner {
    func sign(_ payload: Data) throws -> P256.Signing.ECDSASignature
}

struct SessionIssuer: InstallationSigner {
    private let key: SecKey
    let publicKey: P256.Signing.PublicKey

    init() throws {
        var attributes: [CFString: Any] = [kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeySizeInBits: 256, kSecPrivateKeyAttrs: [kSecAttrIsPermanent: false]]
        if SecureEnclave.isAvailable { attributes[kSecAttrTokenID] = kSecAttrTokenIDSecureEnclave }
        guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, nil),
              let verifier = SecKeyCopyPublicKey(key), let bytes = SecKeyCopyExternalRepresentation(verifier, nil) else {
            throw InstallationReceipt.Failure.untrusted
        }
        self.key = key
        publicKey = try P256.Signing.PublicKey(x963Representation: bytes as Data)
    }

    func sign(_ payload: Data) throws -> P256.Signing.ECDSASignature {
        guard let der = SecKeyCreateSignature(key, .ecdsaSignatureMessageX962SHA256, payload as CFData, nil) else {
            throw InstallationReceipt.Failure.untrusted
        }
        return try P256.Signing.ECDSASignature(derRepresentation: der as Data)
    }
}
