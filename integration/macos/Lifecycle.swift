// Exercise Launch Services, not just direct invocation. Touch only our own launches.
import AppKit

struct Lifecycle {
    enum Failure: Error { case wrongIdentity, timeout, otherAppExited }

    @MainActor
    static func launch(_ name: String, id: String, root: URL) async throws -> NSRunningApplication {
        let path = root
            .appendingPathComponent("Apps/\(name).app")
        let options = NSWorkspace.OpenConfiguration()
        options.activates = false
        options.environment = ["PIP_TEST_OWNER": String(getpid())]
        options.createsNewApplicationInstance = true
        let app = try await NSWorkspace.shared.openApplication(at: path, configuration: options)
        guard app.bundleIdentifier == id, app.bundleURL?.resolvingSymlinksInPath() == path.resolvingSymlinksInPath() else { throw Failure.wrongIdentity }
        print("\(name): \(id) pid=\(app.processIdentifier)")
        return app
    }

    @MainActor
    static func verify(_ coding: NSRunningApplication, _ notes: NSRunningApplication) async throws {
        try await waitFor { coding.isFinishedLaunching && notes.isFinishedLaunching }
        guard !coding.isTerminated, !notes.isTerminated else { throw Failure.otherAppExited }
        coding.terminate()
        try await waitFor { coding.isTerminated }
        try await Task.sleep(for: .seconds(1))
        guard !notes.isTerminated else { throw Failure.otherAppExited }
        print("Coding quit; Notes survived")
        notes.terminate()
        try await waitFor { notes.isTerminated }
    }

    @MainActor
    static func waitFor(_ condition: () -> Bool) async throws {
        for _ in 0..<100 {
            if condition() { return }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw Failure.timeout
    }
}
