import AppKit
import CryptoKit

struct DeviceStore {
    enum MissingLauncherPolicy: String { case keep, hide }
    enum Outcome { case installed, updated, repaired, joined, left, removed, unchanged }
    enum Failure: Error { case busy, conflict, invalidStore, damagedLeaf }

    private typealias Index = InstallationIndex
    private typealias Leaf = InstallationIndex.Leaf
    private typealias Change = InstallationIndex.Change

    let root: URL
    private let parent: Bundle
    private let parentID, profile: String
    private let fm = FileManager.default
    private let apps: URL
    private let applicationsFolder: String?
    private let missingLauncherPolicy: MissingLauncherPolicy
    private var index: URL { root.appendingPathComponent("installations.json") }
    private var helper: URL { parent.bundleURL.appendingPathComponent("Contents/Helpers/PippiLoader") }

    init(parent: Bundle, root: URL? = nil, profile: String = "local:owner",
         applicationsFolder: String? = nil, missingLauncherPolicy: MissingLauncherPolicy = .keep) throws {
        guard let id = parent.bundleIdentifier,
              id.wholeMatch(of: #/[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/#) != nil,
              !profile.isEmpty else { throw InstallError.invalidParent }
        self.parent = parent
        self.parentID = id
        self.profile = profile
        self.root = try root ?? fm.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                      appropriateFor: nil, create: true).appendingPathComponent("\(id)/Pippi")
        self.applicationsFolder = applicationsFolder
        self.missingLauncherPolicy = missingLauncherPolicy
        self.apps = try applicationsFolder.map(InstallationIndex.applications) ?? self.root.appendingPathComponent("Apps")
        try fm.createDirectory(at: self.root, withIntermediateDirectories: true)
        try access { _ in }
    }

    private func stagingURL(_ state: Index) -> URL {
        root.appendingPathComponent(".\(state.stagingID).app")
    }

    @MainActor func router() throws -> Router {
        try access { state in
            let installed = state.registry.installedApps(for: profile)
            let present = missingLauncherPolicy == .hide && !installed.isEmpty ? try launcherFileIDs() : nil
            let apps = try installed.sorted().compactMap { id -> Router.App? in
                guard let leaf = state.leaves[id], let bundleID = state.registry.bundleID(for: id, in: profile) else {
                    throw Failure.invalidStore
                }
                if let present, !present.contains(leaf.fileID) { return nil }
                return Router.App(id: id, name: leaf.name, bundleID: bundleID)
            }
            return Router(apps: apps)
        }
    }

    private func launcherFileIDs() throws -> Set<UInt64> {
        let noFollow = applicationsFolder == nil ? O_NOFOLLOW : O_NOFOLLOW_ANY
        let fd = open(apps.path, O_RDONLY | O_DIRECTORY | noFollow | O_CLOEXEC)
        guard fd >= 0 else { throw Failure.conflict }
        guard let directory = fdopendir(fd) else {
            close(fd)
            throw Failure.conflict
        }
        defer { closedir(directory) }
        var ids = Set<UInt64>()
        while true {
            errno = 0
            guard let entry = readdir(directory) else {
                guard errno == 0 else { throw Failure.conflict }
                return ids
            }
            if entry.pointee.d_type == DT_DIR || entry.pointee.d_type == DT_UNKNOWN {
                ids.insert(entry.pointee.d_ino)
            }
        }
    }

    func bundleURL(for id: String) throws -> URL {
        try access { state in
            guard let bundleID = state.registry.bundleID(for: id, in: profile), let leaf = state.leaves[id] else {
                throw AppShimRegistry.Failure.notInstalled
            }
            guard let url = try locate(leaf), leaf.sourceDigest == (try digest(helper)),
                  try valid(url, leaf: leaf, id: id, bundleID: bundleID) else {
                throw Failure.damagedLeaf
            }
            // Older installs used the bundle ID suffix as their filename. A rename
            // preserves the file ID, so the index already follows it across restarts.
            if let suffix = state.registry.suffix(for: id), UUID(uuidString: suffix) != nil,
               url.lastPathComponent == "\(suffix).app",
               NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).isEmpty {
                let destination = apps.appendingPathComponent(try availableFilename(for: leaf.name))
                try fm.moveItem(at: url, to: destination)
                return destination
            }
            return url
        }
    }

    @discardableResult func install(id: String, name: String, icon: AppIcon? = nil) throws -> Outcome {
        guard id.count <= 256,
              id.wholeMatch(of: #/[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)*/#) != nil,
              !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, name.count <= 128,
              name.rangeOfCharacter(from: .controlCharacters) == nil else { throw InstallError.invalidSpec }
        return try access { try put(id, name: name, icon: icon, state: &$0) }
    }

    func installedIcon(for id: String) throws -> AppIcon? {
        try access { state in
            guard state.registry.bundleID(for: id, in: profile) != nil, let leaf = state.leaves[id] else {
                throw AppShimRegistry.Failure.notInstalled
            }
            return try installedIcon(leaf)
        }
    }

    private func installedIcon(_ leaf: Leaf) throws -> AppIcon? {
        guard let expected = leaf.iconDigest, let url = try locate(leaf) else { return nil }
        return verifiedIcon(at: url, digest: expected)
    }

    private func verifiedIcon(at url: URL, digest: Data) -> AppIcon? {
        let file = url.resolvingSymlinksInPath().appendingPathComponent("Contents/Resources/App.icns")
        let fd = open(file.path, O_RDONLY | O_NOFOLLOW_ANY | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else { return nil }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        var info = stat()
        guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG,
              info.st_size > 0, info.st_size <= 2_000_000,
              let data = try? handle.read(upToCount: Int(info.st_size)) else { return nil }
        return AppIcon.verified(data, digest: digest)
    }

    @discardableResult func repair(_ id: String, icon: AppIcon?) throws -> Outcome {
        try access { state in
            guard let leaf = state.leaves[id], state.registry.bundleID(for: id, in: profile) != nil else {
                throw AppShimRegistry.Failure.notInstalled
            }
            return try put(id, name: leaf.name, icon: icon, state: &state)
        }
    }

    @discardableResult func remove(_ id: String) throws -> Outcome {
        try access { state in
            switch state.registry.uninstall(id, from: profile) {
            case .absent: return .unchanged
            case .keepShim:
                try save(state)
                return .left
            case .removeShim:
                guard let leaf = state.leaves.removeValue(forKey: id) else { throw Failure.invalidStore }
                if let url = try locate(leaf) {
                    state.pending = Change(id: id, filename: url.lastPathComponent, previous: leaf.fileID)
                }
                try save(state)
                try finish(&state, in: apps)
                return .removed
            }
        }
    }

    private func put(_ id: String, name: String, icon: AppIcon?, state: inout Index) throws -> Outcome {
        let suffix = state.registry.suffix(for: id) ?? UUID().uuidString.lowercased()
        let member = state.registry.bundleID(for: id, in: profile) != nil
        let first = try state.registry.install(id, suffix: suffix, in: profile)
        guard let bundleID = state.registry.bundleID(for: id, in: profile),
              first == (state.leaves[id] == nil) else { throw Failure.invalidStore }
        let previous = state.leaves[id]
        let current = try previous.flatMap { try locate($0) }
        let source = try digest(helper)
        let outcome: Outcome
        if let previous {
            if previous.name != name || previous.iconDigest != icon?.digest ||
                previous.sourceDigest != source || previous.parentPath != parent.bundleURL.path {
                outcome = .updated
            } else if let current, try valid(current, leaf: previous, id: id, bundleID: bundleID) {
                if member { return .unchanged }
                try save(state)
                return .joined
            } else {
                outcome = .repaired
            }
        } else {
            outcome = .installed
        }
        let filename = try current?.lastPathComponent ?? availableFilename(for: name)
        state.leaves[id] = try compose(at: stagingURL(state), id: id, name: name, bundleID: bundleID,
                                       source: source, icon: icon)
        state.pending = Change(id: id, filename: filename, previous: current == nil ? nil : previous?.fileID)
        try save(state)
        try finish(&state, in: apps)
        return outcome
    }

    // The Dock and app switcher can use the .app filename even with CFBundleDisplayName set.
    private func availableFilename(for name: String) throws -> String {
        let title = name.replacingOccurrences(of: "/", with: "-")
            .replacingOccurrences(of: ":", with: "-")
            .trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: ".")))
        // Leave room for a numeric suffix and .app under the filesystem’s 255-byte limit.
        var stem = ""
        for character in title {
            guard stem.utf8.count + character.utf8.count <= 220 else { break }
            stem.append(character)
        }
        if stem.isEmpty { stem = "App" }
        // Ask the filesystem about case and normalization, including dangling symlinks.
        var info = stat()
        var filename = "\(stem).app"
        var number = 1
        while lstat(apps.appendingPathComponent(filename).path, &info) == 0 {
            number += 1
            filename = "\(stem) \(number).app"
        }
        guard errno == ENOENT else { throw Failure.conflict }
        return filename
    }

    private func compose(at stage: URL, id: String, name: String, bundleID: String,
                         source: Data, icon: AppIcon?) throws -> Leaf {
        let executable = stage.appendingPathComponent("Contents/MacOS/PippiLoader")
        try codesign(["--verify", "--strict", parent.bundleURL.path])
        try codesign(["--verify", "--strict", helper.path])
        try fm.createDirectory(at: executable.deletingLastPathComponent(), withIntermediateDirectories: true)
        try fm.copyItem(at: helper, to: executable)
        guard try digest(executable) == source else { throw InstallError.invalidParent }
        if let icon {
            let resources = stage.appendingPathComponent("Contents/Resources")
            try fm.createDirectory(at: resources, withIntermediateDirectories: true)
            try icon.data.write(to: resources.appendingPathComponent("App.icns"))
        }
        let info = manifest(id, name: name, bundleID: bundleID, parentPath: parent.bundleURL.path, hasIcon: icon != nil)
        try PropertyListEncoder().encode(info).write(to: stage.appendingPathComponent("Contents/Info.plist"))
        try codesign(["--force", "--sign", "-", stage.path])
        try codesign(["--verify", "--strict", stage.path])
        guard let number = try fileID(stage) else { throw Failure.damagedLeaf }
        return Leaf(name: name, parentPath: parent.bundleURL.path, fileID: number,
                    sourceDigest: source, signedDigest: try digest(executable), iconDigest: icon?.digest)
    }

    private func access<T>(_ body: (inout Index) throws -> T) throws -> T {
        let fd = open(root.path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
        guard fd >= 0 else { throw Failure.invalidStore }
        defer { close(fd) }
        guard flock(fd, LOCK_EX | LOCK_NB) == 0 else { throw Failure.busy }
        var state: Index
        if fm.fileExists(atPath: index.path) {
            state = try JSONDecoder().decode(Index.self, from: Data(contentsOf: index))
            try state.registry.validate(parentID: parentID)
            guard state.registry.installedIDs == Set(state.leaves.keys),
                  Set(state.leaves.values.map(\.fileID)).count == state.leaves.count else {
                throw Failure.invalidStore
            }
        } else {
            state = Index(applicationsFolder: applicationsFolder, registry: AppShimRegistry(parentID: parentID), stagingID: UUID())
            try save(state)
        }
        try fm.createDirectory(at: apps, withIntermediateDirectories: true)
        guard try apps.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink == false else {
            throw Failure.invalidStore
        }
        var storeInfo = stat(), appsInfo = stat()
        guard fstat(fd, &storeInfo) == 0, lstat(apps.path, &appsInfo) == 0,
              storeInfo.st_dev == appsInfo.st_dev else { throw Failure.invalidStore }
        if let change = state.pending, let leaf = state.leaves[change.id],
           try fileID(stagingURL(state)) == leaf.fileID {
            guard let suffix = state.registry.suffix(for: change.id),
                  try valid(stagingURL(state), leaf: leaf, id: change.id, bundleID: "\(parentID).app.\(suffix)") else {
                throw Failure.damagedLeaf
            }
        }
        if state.applicationsFolder != applicationsFolder {
            guard state.applicationsFolder == nil, let applicationsFolder else { throw Failure.invalidStore }
            let legacy = root.appendingPathComponent("Apps")
            if fm.fileExists(atPath: legacy.path) {
                guard try legacy.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink == false else {
                    throw Failure.invalidStore
                }
                try finish(&state, in: legacy)
                for (id, leaf) in state.leaves {
                    guard let url = try locate(leaf, in: legacy),
                          let bundleID = state.registry.bundleID(for: id, in: profile),
                          try valid(url, leaf: leaf, id: id, bundleID: bundleID) else { continue }
                    guard NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).isEmpty else {
                        throw Failure.busy
                    }
                    let name = try availableFilename(for: url.deletingPathExtension().lastPathComponent)
                    try fm.moveItem(at: url, to: apps.appendingPathComponent(name))
                }
            }
            state.applicationsFolder = applicationsFolder
            try save(state)
        }
        try finish(&state, in: apps)
        return try body(&state)
    }

    private func save(_ state: Index) throws {
        try JSONEncoder().encode(state).write(to: index, options: .atomic)
    }

    private func finish(_ state: inout Index, in apps: URL) throws {
        let stage = stagingURL(state)
        if let change = state.pending {
            let url = apps.appendingPathComponent(change.filename)
            guard url.lastPathComponent == change.filename, url.pathExtension == "app",
                  !change.filename.utf8.contains(0), state.registry.suffix(for: change.id) != nil else {
                throw Failure.invalidStore
            }
            let current = try fileID(url)
            let desired = state.leaves[change.id]?.fileID
            if current != desired {
                guard current == change.previous, try fileID(stage) == desired else { throw Failure.conflict }
                if desired == nil {
                    try fm.moveItem(at: url, to: stage)
                } else if current == nil {
                    try fm.moveItem(at: stage, to: url)
                } else if renamex_np(stage.path, url.path, UInt32(RENAME_SWAP)) != 0 {
                    throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
                }
            }
            state.pending = nil
            try save(state)
        }
        if try fileID(stage) != nil { try fm.removeItem(at: stage) }
    }

    private func fileID(_ url: URL) throws -> UInt64? {
        var info = stat()
        guard lstat(url.path, &info) == 0 else {
            if errno == ENOENT { return nil }
            throw Failure.conflict
        }
        guard info.st_mode & S_IFMT == S_IFDIR else { throw Failure.conflict }
        return info.st_ino
    }

    private func locate(_ leaf: Leaf, in directory: URL? = nil) throws -> URL? {
        let files = try fm.contentsOfDirectory(at: directory ?? apps, includingPropertiesForKeys: nil)
        return files.first { $0.pathExtension == "app" && (try? fileID($0)) == leaf.fileID }
    }

    private func manifest(_ id: String, name: String, bundleID: String, parentPath: String, hasIcon: Bool) -> [String: String] {
        var info = ["CFBundleIdentifier": bundleID, "CFBundleName": name, "CFBundleDisplayName": name,
         "CFBundleExecutable": "PippiLoader", "CFBundlePackageType": "APPL", "CFBundleVersion": "1",
         "PippiAppIdentifier": id, "PippiParentBundleIdentifier": parentID, "PippiParentPath": parentPath,
         "PippiManifestVersion": "1"]
        if hasIcon { info["CFBundleIconFile"] = "App.icns" }
        return info
    }

    private func valid(_ url: URL, leaf: Leaf, id: String, bundleID: String) throws -> Bool {
        guard let data = try? Data(contentsOf: url.appendingPathComponent("Contents/Info.plist")),
              let info = try? PropertyListDecoder().decode([String: String].self, from: data),
              info == manifest(id, name: leaf.name, bundleID: bundleID, parentPath: leaf.parentPath, hasIcon: leaf.iconDigest != nil),
              (try? digest(url.appendingPathComponent("Contents/MacOS/PippiLoader"))) == leaf.signedDigest else {
            return false
        }
        if let expected = leaf.iconDigest, verifiedIcon(at: url, digest: expected) == nil { return false }
        do { try codesign(["--verify", "--strict", url.path]); return true }
        catch InstallError.signingFailed { return false }
    }

    private func digest(_ url: URL) throws -> Data {
        Data(SHA256.hash(data: try Data(contentsOf: url)))
    }

    private func codesign(_ arguments: [String]) throws {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/codesign")
        task.arguments = arguments
        let finished = DispatchSemaphore(value: 0)
        task.terminationHandler = { _ in finished.signal() }
        try task.run()
        if finished.wait(timeout: .now() + 10) == .timedOut {
            if task.isRunning { task.terminate() }
            throw InstallError.signingFailed
        }
        guard task.terminationStatus == 0 else { throw InstallError.signingFailed }
    }
}
