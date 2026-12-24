// Lab fixture only. The test builds all code in a private temporary directory.
import Darwin
import Foundation

struct Manifest: Decodable {
    struct Parent: Decodable { let bundleIdentifier: String }
    let parent: Parent
    let appID: String
}

enum Failure: Error { case wrongParent, missingEntry }

typealias Start = @convention(c) (UnsafePointer<CChar>) -> Int32

func run() throws -> Int32 {
    let installation = Bundle.main.bundleURL.deletingLastPathComponent()
    let data = try Data(contentsOf: installation.appendingPathComponent("manifest.json"))
    let manifest = try JSONDecoder().decode(Manifest.self, from: data)

    // Stand in for Launch Services with exactly one test parent. An ID match
    // is NOT a production trust check. Never use this resolver for installed apps.
    let candidates = try localParents(in: installation.deletingLastPathComponent(),
                                      matching: manifest.parent.bundleIdentifier)
    guard candidates.count == 1, let parent = Bundle(url: candidates[0]),
          let frameworks = parent.privateFrameworksURL else { throw Failure.wrongParent }

    let library = frameworks.appendingPathComponent("libPippiProbe.dylib")
    guard let handle = dlopen(library.path, RTLD_NOW | RTLD_LOCAL) else {
        fputs(dlerror(), stderr)
        throw Failure.missingEntry
    }
    defer { dlclose(handle) }
    guard let symbol = dlsym(handle, "pippi_probe_v1") else { throw Failure.missingEntry }
    return manifest.appID.withCString(unsafeBitCast(symbol, to: Start.self))
}

@main
struct Probe {
    static func main() {
        do {
            exit(try run())
        } catch {
            fputs("probe: \(error)\n", stderr)
            exit(1)
        }
    }
}
