import Foundation

enum InstallError: Error { case invalidParent, invalidSpec, signingFailed }

// Device-local projection. A profile is an opaque local reference to a Pi + account,
// not a session, access grant, or path supplied by an app.
struct AppShimRegistry: Codable {
    typealias ProfileID = String
    struct Handlers: Codable, Equatable {
        var extensions: Set<String> = []
        var mimeTypes: Set<String> = []
        var schemes: Set<String> = []

        mutating func merge(_ other: Self) {
            extensions.formUnion(other.extensions)
            mimeTypes.formUnion(other.mimeTypes)
            schemes.formUnion(other.schemes)
        }
    }

    private struct Entry: Codable {
        let suffix: String
        var profiles: [ProfileID: Handlers] = [:]
        var lastActive: Set<ProfileID> = []
    }

    enum Failure: Error { case invalidIdentity, identityConflict, notInstalled, incompatibleStore }
    enum Removal { case absent, keepShim, removeShim }
    private let version: Int
    private let parentID: String
    private var entries: [String: Entry] = [:]

    init(parentID: String) {
        self.version = 1
        self.parentID = parentID
    }

    var installedIDs: Set<String> {
        Set(entries.compactMap { $0.value.profiles.isEmpty ? nil : $0.key })
    }

    func suffix(for id: String) -> String? { entries[id]?.suffix }

    func validate(parentID: String) throws {
        guard version == 1, self.parentID == parentID,
              Set(entries.values.map(\.suffix)).count == entries.count,
              entries.values.allSatisfy({ $0.suffix.wholeMatch(of: #/[a-z0-9][a-z0-9-]*/#) != nil }) else {
            throw Failure.incompatibleStore
        }
    }

    func installedProfiles(for id: String) -> Set<ProfileID> {
        guard let entry = entries[id] else { return [] }
        return Set(entry.profiles.keys)
    }

    func installedApps(for profile: ProfileID) -> Set<String> {
        Set(entries.compactMap { $0.value.profiles[profile] != nil ? $0.key : nil })
    }

    func lastActiveProfiles(for id: String) -> Set<ProfileID> {
        (entries[id]?.lastActive ?? []).intersection(installedProfiles(for: id))
    }

    func bundleID(for id: String, in profile: ProfileID) -> String? {
        guard let entry = entries[id], entry.profiles[profile] != nil else { return nil }
        return "\(parentID).app.\(entry.suffix)"
    }

    // True only for the first profile: exactly one shared bundle needs composing.
    @discardableResult
    mutating func install(_ id: String, suffix: String, in profile: ProfileID) throws -> Bool {
        guard !id.isEmpty, !profile.isEmpty, suffix.wholeMatch(of: #/[a-z0-9][a-z0-9-]*/#) != nil else {
            throw Failure.invalidIdentity
        }
        var entry = entries[id] ?? Entry(suffix: suffix)
        guard entry.suffix == suffix, !entries.contains(where: { $0.key != id && $0.value.suffix == suffix }) else {
            throw Failure.identityConflict
        }
        guard entry.profiles[profile] == nil else { return false }
        let first = entry.profiles.isEmpty
        entry.profiles[profile] = Handlers()
        entry.lastActive.insert(profile)
        entries[id] = entry
        return first
    }

    mutating func saveLastActive(_ profiles: Set<ProfileID>, for id: String) {
        let eligible = profiles.intersection(installedProfiles(for: id))
        entries[id]?.lastActive = eligible
    }

    mutating func setHandlers(_ handlers: Handlers, for id: String, in profile: ProfileID) throws {
        guard entries[id]?.profiles[profile] != nil else { throw Failure.notInstalled }
        entries[id]?.profiles[profile] = handlers
    }

    func combinedHandlers(for id: String) -> Handlers {
        guard let entry = entries[id] else { return Handlers() }
        return entry.profiles.values.reduce(into: Handlers()) { $0.merge($1) }
    }

    mutating func uninstall(_ id: String, from profile: ProfileID) -> Removal {
        guard var entry = entries[id], entry.profiles.removeValue(forKey: profile) != nil else { return .absent }
        entry.lastActive.remove(profile)
        // Retain the suffix reservation across reinstall, not handler or session state.
        entries[id] = entry
        return entry.profiles.isEmpty ? .removeShim : .keepShim
    }

    func save(to file: URL) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        try encoder.encode(self).write(to: file, options: .atomic)
    }

    static func load(from file: URL, parentID: String) throws -> Self {
        let store = try JSONDecoder().decode(Self.self, from: Data(contentsOf: file))
        try store.validate(parentID: parentID)
        return store
    }
}
