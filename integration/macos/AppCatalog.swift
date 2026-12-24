import Foundation

struct AppSpec: Codable {
    let name, id, bundleSuffix, symbol, color: String

    var roamPort: UInt16?

    static func validate(_ apps: [Self]) throws {
        var ids = Set<String>(), suffixes = Set<String>(), names = Set<String>()
        for app in apps {
            guard app.name.wholeMatch(of: #/[A-Za-z][A-Za-z0-9 -]{0,79}/#) != nil,
                  app.bundleSuffix.wholeMatch(of: #/[a-z0-9][a-z0-9-]*/#) != nil,
                  app.id.wholeMatch(of: #/[A-Za-z0-9][A-Za-z0-9.-]{0,255}/#) != nil,
                  app.color.wholeMatch(of: #/[A-Fa-f0-9]{6}/#) != nil, ids.insert(app.id).inserted,
                  names.insert(app.name.lowercased()).inserted,
                  suffixes.insert(app.bundleSuffix).inserted else { throw InstallError.invalidSpec }
        }
    }
}

struct AppCatalog {
    static let localProfile = "local:owner"
    let apps: [AppSpec]

    init(from file: URL) throws {
        try self.init(JSONDecoder().decode([AppSpec].self, from: Data(contentsOf: file)))
    }

    init(_ specs: [AppSpec]) throws {
        try AppSpec.validate(specs)
        apps = specs
    }

    func save(to file: URL) throws {
        try JSONEncoder().encode(apps).write(to: file, options: .atomic)
    }
}
