import CryptoKit
import Foundation

@main
struct TestDevice {
    static func main() {
        let args = CommandLine.arguments
        guard args.count == 2 else { exit(2) }
        let device = ProtectedSigningKey(purpose: .device, id: fixtureID)
        do {
            switch args[1] {
            case "absent": guard try device.isAbsent() else { exit(1) }
            case "create":
                try device.create()
                print(SecureEnclave.isAvailable ? "SecureEnclave" : "Keychain-software")
            case "prove":
                guard let input = readLine(), let nonce = Data(base64Encoded: input), nonce.count == 32 else { exit(2) }
                let message = Data("Pippi TEST SignInFlow v1\0".utf8) + nonce
                let publicKey = try device.publicKey()
                let signature = try device.sign(message)
                print(publicKey.derRepresentation.base64EncodedString(), signature.derRepresentation.base64EncodedString())
            case "remove": try device.remove()
            default: exit(2)
            }
        } catch let error as ProtectedSigningKey.Failure {
            if case .missing = error { exit(3) }
            FileHandle.standardError.write(Data("TEST device: \(error)\n".utf8))
            exit(1)
        } catch {
            FileHandle.standardError.write(Data("TEST device: CryptoKit failed (\((error as NSError).code))\n".utf8))
            exit(1)
        }
    }
}
