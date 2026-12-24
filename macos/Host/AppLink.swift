import Foundation

// Launch Services targets a specific verified bundle. Never register this scheme globally.
struct AppLink {
    let app: String
    let url: URL
    let delivery: URL

    init?(_ url: URL, origin: URL, profile: String) {
        guard url.absoluteString.utf8.count < 8192, url.scheme == origin.scheme, url.host == origin.host,
              url.port == origin.port, url.user == nil, url.password == nil,
              url.path == "/" || ["/at/w/", "/w/", "/-/"].contains(where: url.path.hasPrefix),
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let query = parts.queryItems, !query.contains(where: { $0.name == "view" }),
              query.filter({ $0.name == "app" }).count == 1,
              let app = query.first(where: { $0.name == "app" })?.value,
              app.wholeMatch(of: #/[A-Za-z0-9][A-Za-z0-9.-]{0,255}/#) != nil else { return nil }
        parts.scheme = "pippi-route"
        parts.host = profile
        parts.port = nil
        guard let delivery = parts.url else { return nil }
        self.app = app
        self.url = url
        self.delivery = delivery
    }

    init?(delivery: URL, origin: URL, profile: String) {
        guard delivery.scheme == "pippi-route", delivery.host == profile, delivery.port == nil,
              var parts = URLComponents(url: delivery, resolvingAgainstBaseURL: false) else { return nil }
        parts.scheme = origin.scheme
        parts.host = origin.host
        parts.port = origin.port
        guard let url = parts.url else { return nil }
        self.init(url, origin: origin, profile: profile)
    }
}
