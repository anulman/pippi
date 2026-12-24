import Foundation

// Corresponds to homePath([], appID) in Pi Roam's web API. No URL comes from the export.
struct RoamApp {
    let id: String
    let port: UInt16

    init(id: String, port: UInt16) throws {
        guard port > 0, id.count <= 256,
              id.wholeMatch(of: #/[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)*/#) != nil
        else { throw Failure.invalidReference }
        self.id = id
        self.port = port
    }

    enum Failure: Error { case invalidReference }

    var url: URL { URL(string: "http://127.0.0.1:\(port)/?app=\(id)")! }

    func permits(_ target: URL) -> Bool {
        target.scheme == "http" && target.host == "127.0.0.1" && target.port == Int(port)
            && target.user == nil && target.password == nil
    }
}
