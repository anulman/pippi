import Foundation

enum PiEndpoint {
    enum Failure: Error { case invalidDistribution, runtimeUnavailable, serverUnavailable, wrongOrigin }

    static func directory(_ parentID: String) throws -> URL {
        guard parentID.wholeMatch(of: #/[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+/#) != nil else {
            throw Failure.invalidDistribution
        }
        let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                 appropriateFor: nil, create: true)
        return support.appendingPathComponent(parentID, isDirectory: true)
    }

    static func current(parentID: String) async throws -> URL {
        let status = try await command(parentID, ["status"])
        let lines = status.split(separator: "\n")
        guard lines.first == "running", let row = lines.first(where: { $0.split(separator: " ").first == "port" }),
              let value = row.split(separator: " ").last, let port = UInt16(value), port != 0,
              let origin = URL(string: "http://127.0.0.1:\(port)/") else { throw Failure.serverUnavailable }
        return origin
    }

    static func signIn(parentID: String) async throws -> URL {
        let output = try await command(parentID, ["start"])
        guard let address = output.components(separatedBy: ". Open ").last,
              let url = URL(string: address.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.scheme == "http", url.host == "127.0.0.1", url.port != nil, url.user == nil, url.password == nil
        else { throw Failure.wrongOrigin }
        return url
    }

    static func command(_ id: String, _ arguments: [String]) async throws -> String {
        let root = try directory(id)
        return try await Task.detached {
            let cli = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".local/bin/pi-roam")
            let runtime = URL(fileURLWithPath: "/Applications/Pi Roam.app/Contents/Resources/runtime")
            let node = runtime.appendingPathComponent("node/bin/node")
            let process = Process()
            var args = arguments + ["--dir", root.appendingPathComponent("Server").path]
            if FileManager.default.isExecutableFile(atPath: node.path) {
                process.executableURL = node
                args.insert(runtime.appendingPathComponent("pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js").path, at: 0)
            } else if FileManager.default.isExecutableFile(atPath: cli.path) {
                process.executableURL = cli
            } else { throw Failure.runtimeUnavailable }
            process.arguments = args
            process.standardInput = FileHandle.nullDevice
            process.standardError = FileHandle.nullDevice
            let pipe = Pipe()
            process.standardOutput = pipe
            try process.run()
            let timeout = DispatchWorkItem { if process.isRunning { process.terminate() } }
            DispatchQueue.global().asyncAfter(deadline: .now() + 20, execute: timeout)
            defer { timeout.cancel() }
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()
            guard process.terminationStatus == 0 else { throw Failure.serverUnavailable }
            return String(decoding: data, as: UTF8.self)
        }.value
    }
}
