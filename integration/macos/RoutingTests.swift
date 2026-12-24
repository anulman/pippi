import AppKit

@MainActor
func testRouting(_ hub: Hub) async throws {
    let root = hub.router.parent.bundleURL.deletingLastPathComponent()
    guard let parentID = hub.router.parent.bundleIdentifier, parentID.hasPrefix("test.pippi."),
          UUID(uuidString: String(parentID.dropFirst("test.pippi.".count))) != nil
    else { throw Router.Failure.wrongDestination }
    try Data().write(to: root.appendingPathComponent(".routing-test"), options: .withoutOverwriting)
    let saved = hub.state
    defer { hub.change { $0 = saved } }
    guard let coding = hub.router.apps.first(where: { $0.name == "Coding" })?.id,
          let notes = hub.router.apps.first(where: { $0.name == "Notes" })?.id else { throw Router.Failure.unknownApp }
    hub.change { $0 = Federation(active: .engineering, pins: [notes: .personal]) }
    let first = try await Lifecycle.launch("Coding", id: parentID + ".app.coding", root: root)
    defer { if !first.isTerminated { first.terminate() } }
    let other = try await Lifecycle.launch("Notes", id: parentID + ".app.notes", root: root)
    defer { if !other.isTerminated { other.terminate() } }
    try await Lifecycle.waitFor { first.isFinishedLaunching && other.isFinishedLaunching }
    let second = try await hub.router.open(coding)
    guard first.processIdentifier == second.processIdentifier else { throw Router.Failure.wrongDestination }
    print("Coding reused PID \(first.processIdentifier); Notes PID \(other.processIdentifier)")
    try await verifyTitles(first, .engineering, other, .personal)
    hub.change { $0.active = .review }
    try await verifyTitles(first, .review, other, .personal)
    hub.change { $0.pins[notes] = nil }
    try await verifyTitles(first, .review, other, .review)
    try await Lifecycle.verify(first, other)
    do {
        _ = try await hub.router.open("uninstalled")
        throw Router.Failure.wrongDestination
    } catch Router.Failure.unknownApp { print("Unknown ID rejected") }
}

@MainActor
private func verifyTitles(_ a: NSRunningApplication, _ expectedA: Context,
                          _ b: NSRunningApplication, _ expectedB: Context) async throws {
    for _ in 0..<50 {
        let windows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, 0) as? [[String: Any]] ?? []
        func matches(_ app: NSRunningApplication, _ context: Context) -> Bool {
            windows.contains { ($0["kCGWindowOwnerPID"] as? Int32) == app.processIdentifier &&
                ($0["kCGWindowName"] as? String)?.hasSuffix(context.rawValue) == true }
        }
        if matches(a, expectedA), matches(b, expectedB) {
            print("Coding: \(expectedA.rawValue) | Notes: \(expectedB.rawValue)")
            return
        }
        try await Task.sleep(for: .milliseconds(100))
    }
    throw Router.Failure.wrongDestination
}
