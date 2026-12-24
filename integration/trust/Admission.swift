import CryptoKit
import Foundation

extension InstallationKey: InstallationSigner {}
@main
struct Admission {
    struct Registration: Codable {
        let installation: Installation
        let issuer: Data
        let bundle: String?
    }

    static func run(_ args: [String]) throws -> Int32 {
        let key = InstallationKey(id: fixtureID)
        switch args.first {
        case "absent": return try key.isAbsent() ? 0 : 1
        case "create":
            try key.create()
            print(SecureEnclave.isAvailable ? "SecureEnclave" : "Keychain-software")
        case "remove":
            try key.remove()
        case "issue" where args.count == 5:
            let app = args[1]
            let host = "test.pippi.\(fixtureID)"
            let directory = URL(fileURLWithPath: args[3])
            guard let parent = Bundle(url: directory.appendingPathComponent("Host.app")), parent.bundleIdentifier == host else { return 1 }
            let store = try DeviceStore(parent: parent, root: directory.appendingPathComponent("Profile"), profile: args[2])
            try store.install(id: app, name: app)
            let bundle = try store.bundleURL(for: app)
            guard let bundleID = Bundle(url: bundle)?.bundleIdentifier else { return 1 }
            let installation = Installation(host: host, profile: args[2], app: app, bundleID: bundleID, generation: UUID())
            let receipt = try InstallationReceipt.issue(for: installation, at: bundle, key: key)
            try JSONEncoder().encode(receipt).write(to: URL(fileURLWithPath: args[4]), options: .atomic)
            let pin = try Registration(installation: installation, issuer: key.publicKey().x963Representation, bundle: bundle.path)
            FileHandle.standardOutput.write(try JSONEncoder().encode(pin))
        case "launch" where args.count == 5:
            let decoder = JSONDecoder()
            let pin = try decoder.decode(Registration.self, from: Data(args[1].utf8))
            let receipt = try decoder.decode(InstallationReceipt.self, from: Data(contentsOf: URL(fileURLWithPath: args[3])))
            guard let page = URL(string: args[4]), page.host == "127.0.0.1", page.scheme == "http",
                  URLComponents(url: page, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "app" })?.value == pin.installation.app else { return 1 }
            let launch = try InstalledLaunch(installation: pin.installation, bundle: URL(fileURLWithPath: args[2]),
                                             issuer: P256.Signing.PublicKey(x963Representation: pin.issuer))
            let pid = try launch.start(receipt: receipt, page: page, channel: 3)
            let gate = FileHandle(fileDescriptor: 4)
            try gate.write(contentsOf: Data([1]))
            try gate.close()
            close(3)
            var status: Int32 = 0
            while waitpid(pid, &status, 0) == -1 { if errno != EINTR { return 1 } }
            return status == 0 ? 0 : 1
        default: return 2
        }
        return 0
    }

    static func main() {
        do { exit(try run(Array(CommandLine.arguments.dropFirst()))) }
        catch { exit(1) }
    }
}
