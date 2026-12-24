import Foundation

struct AppReference: Decodable {
    let kind: String
    let version: Int
    let id, title: String

    private var suffix: String {
        id.replacingOccurrences(of: "-", with: "--").replacingOccurrences(of: ".", with: "-")
    }

    func resolve(port: UInt16, defaults: [AppSpec]) throws -> AppSpec {
        guard kind == "pi-roam.app", version == 1 else { throw RoamApp.Failure.invalidReference }
        let target = try RoamApp(id: id, port: port)
        if let existing = defaults.first(where: { $0.id == id }) {
            return AppSpec(name: existing.name, id: id, bundleSuffix: existing.bundleSuffix,
                           symbol: existing.symbol, color: existing.color, roamPort: target.port)
        }
        let safeTitle = title.wholeMatch(of: #/[A-Za-z][A-Za-z0-9 -]{0,79}/#) != nil
        return AppSpec(name: safeTitle ? title : String(suffix.prefix(80)), id: id, bundleSuffix: suffix,
                       symbol: "app", color: "5154CC", roamPort: target.port)
    }
}
