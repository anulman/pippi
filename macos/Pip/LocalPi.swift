import CryptoKit
import Foundation

struct LocalPi {
    let id: String
    let plugin: URL
    let manifest: PippiManifest?

    init(id: String, plugin: URL) {
        self.id = id
        self.plugin = plugin
        manifest = try? PippiManifest.read(plugin)
    }

    func connect() async throws -> URL {
        let profile = try PiEndpoint.directory(id)
        let server = profile.appendingPathComponent("Server")
        let plugins = server.appendingPathComponent("plugins")
        guard let manifest else { throw PiEndpoint.Failure.invalidDistribution }
        let fm = FileManager.default
        for directory in [profile, server, plugins] {
            try fm.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            try Self.requireDirectory(directory)
        }
        var sources: [(source: URL, name: String, stock: String?)] = [(plugin, manifest.name, nil)]
        let root = plugin.deletingLastPathComponent().appendingPathComponent("Root")
        if fm.fileExists(atPath: root.path) {
            let name = try PippiManifest.read(root).name
            guard name != manifest.name else { throw PiEndpoint.Failure.invalidDistribution }
            sources.append((root, name, nil))
        }
        let upgrades = plugin.deletingLastPathComponent().appendingPathComponent("Upgrades")
        if fm.fileExists(atPath: upgrades.path) {
            for marker in try fm.contentsOfDirectory(at: upgrades, includingPropertiesForKeys: nil) where marker.pathExtension == "stock" {
                let source = marker.deletingPathExtension()
                let name = source.lastPathComponent
                guard !sources.contains(where: { $0.name == name }) else { throw PiEndpoint.Failure.invalidDistribution }
                sources.append((source, name, try String(contentsOf: marker, encoding: .utf8)))
            }
        }
        var changed = false
        for (source, name, upgrade) in sources {
            let destination = plugins.appendingPathComponent(name)
            let installed = fm.fileExists(atPath: destination.path)
            if upgrade != nil && !installed { continue }
            let bundled = try Self.digest(source)
            if let upgrade {
                guard let current = try? Self.digest(destination), current != bundled,
                      Data(current).base64EncodedString() == upgrade,
                      try PippiManifest.read(destination).name == PippiManifest.read(source).name else { continue }
            } else if installed {
                let current = try Self.digest(destination)
                var previous = [UInt8](repeating: 0, count: current.count)
                let recorded = getxattr(destination.path, Self.baseline, &previous, previous.count, 0, XATTR_NOFOLLOW)
                let untracked = recorded == -1 && errno == ENOATTR
                let unedited = recorded == current.count && previous == current
                if current == bundled {
                    if !unedited { try Self.record(bundled, on: destination) }
                    continue
                }
                let stock = untracked && Self.stockE36f8151[name] == Data(current).base64EncodedString()
                guard unedited || stock else { continue }
            }
            let stage = server.appendingPathComponent(UUID().uuidString)
            defer { try? fm.removeItem(at: stage) }
            try fm.copyItem(at: source, to: stage)
            try Self.record(bundled, on: stage)
            if installed {
                _ = try fm.replaceItemAt(destination, withItemAt: stage, options: .usingNewMetadataOnly)
            } else { try fm.moveItem(at: stage, to: destination) }
            changed = true
        }
        let url = try await PiEndpoint.signIn(parentID: id)
        if changed { _ = try await PiEndpoint.command(id, ["apply"]) }
        return url
    }

    private static let stockE36f8151 = [
        "example.pip": "lMszg/hJH6WfUqQ8IVBE0ETWz4RxpHuPf3jc1cVtYzM=",
        "example.pop": "NmJZuqJZjWXZCgcOAhHvvUolyPt19MI76+oGcVJr01s=",
    ]
    private static let baseline = "local.pippi.bundled-source"

    private static func record(_ digest: [UInt8], on directory: URL) throws {
        guard setxattr(directory.path, baseline, digest, digest.count, 0, XATTR_NOFOLLOW) == 0
        else { throw CocoaError(.fileWriteUnknown) }
    }

    private static func requireDirectory(_ directory: URL) throws {
        var info = stat()
        guard lstat(directory.path, &info) == 0, info.st_uid == getuid(), info.st_mode & S_IFMT == S_IFDIR
        else { throw PiEndpoint.Failure.invalidDistribution }
    }

    private static func digest(_ directory: URL) throws -> [UInt8] {
        let fm = FileManager.default
        guard try fm.attributesOfItem(atPath: directory.path)[.type] as? FileAttributeType == .typeDirectory
        else { throw PiEndpoint.Failure.invalidDistribution }
        var hash = SHA256()
        for name in try fm.contentsOfDirectory(atPath: directory.path).sorted() {
            let item = directory.appendingPathComponent(name)
            hash.update(data: Data(name.utf8))
            hash.update(data: [0])
            switch try fm.attributesOfItem(atPath: item.path)[.type] as? FileAttributeType {
            case .typeDirectory:
                hash.update(data: [1])
                hash.update(data: try digest(item))
            case .typeRegular:
                hash.update(data: [2])
                hash.update(data: Array(SHA256.hash(data: try Data(contentsOf: item))))
            default: throw PiEndpoint.Failure.invalidDistribution
            }
        }
        return Array(hash.finalize())
    }

    func stop() async throws {
        _ = try await PiEndpoint.command(id, ["stop", "--wait", "3"])
    }

    func isDisposable(at root: URL) -> Bool {
        guard id.hasPrefix("local.pip."), UUID(uuidString: String(id.dropFirst("local.pip.".count))) != nil,
              root.lastPathComponent == id else { return false }
        let server = root.appendingPathComponent("Server")
        let marker = server.appendingPathComponent(".pip-disposable")
        for path in [root, server, marker] {
            var info = stat()
            guard lstat(path.path, &info) == 0, info.st_uid == getuid(),
                  info.st_mode & S_IFMT == (path == marker ? S_IFREG : S_IFDIR) else { return false }
        }
        return (try? String(contentsOf: marker, encoding: .utf8)) == id + "\n"
    }
}
