import XCTest
import WebKit

final class LauncherTests: XCTestCase {
    @MainActor func testListedAppsExportAndPopupFallback() async throws {
        let profile = try XCTUnwrap(ProcessInfo.processInfo.environment["PIP_TEST_DIR"])
        let root = URL(fileURLWithPath: profile, isDirectory: true)
        let link = try String(contentsOf: root.appendingPathComponent("start.url"), encoding: .utf8)
        let start = try XCTUnwrap(URL(string: link))
        guard start.scheme == "http", start.host == "127.0.0.1", let port = start.port else {
            return XCTFail("Expected an isolated loopback Pi")
        }
        let manifest = try PippiManifest.read(root.appendingPathComponent("plugin"))
        let launcher = try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)/?app=\(manifest.hub)"))
        let probe = LauncherProbe(destination: root.appendingPathComponent("reference.json"), manifest: manifest)
        let downloads = try await probe.open(start, launcher: launcher)
        XCTAssertEqual(downloads, ["pi.coding.app.pippi.json", "pi.home.app.pippi.json"])
        let base = try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)/"))
        try await probe.checkScope(base: base)
        let sessions = try await probe.sessions()
        try await probe.openDestination(base: base, id: "pi.coding.app")
        do {
            try await probe.openDestination(base: base, id: "pi.coding.app", person: "different-account")
            XCTFail("Opened another account’s installation")
        } catch Destination.Failure.unavailable {}
        if let session = sessions.first {
            try await probe.openDestination(base: base, id: "pi.coding.app", session: session)
        }
        for (id, session) in [("missing.app", nil), ("pi.onboarding.app", nil), ("pi.coding.app", UUID().uuidString)] {
            do {
                try await probe.openDestination(base: base, id: id, session: session)
                XCTFail("Opened an unavailable destination")
            } catch Destination.Failure.unavailable {}
        }
        let exported = try await probe.exportCoding()
        XCTAssertEqual(exported as NSDictionary, ["kind": "pi-roam.app", "version": 1,
                                                   "id": "pi.coding.app", "title": "Coding"])
        let (linkTarget, loaded) = try await probe.blockPopup()
        XCTAssertEqual(loaded, linkTarget)
        XCTAssertEqual(loaded.host, launcher.host)
        XCTAssertEqual(loaded.port, port)
        XCTAssertEqual(URLComponents(url: loaded, resolvingAgainstBaseURL: false)?.queryItems?
            .first(where: { $0.name == "app" })?.value, "pi.coding.app")
    }
}
