struct Router {
    struct App {
        let id, name, bundleID: String
    }
    let apps: [App]

    func bundleID(for id: String) -> String? {
        apps.first { $0.id == id }?.bundleID
    }
}
