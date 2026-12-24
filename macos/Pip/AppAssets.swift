import Foundation

@MainActor
final class AppAssets {
    private var service: Service?

    func url(for app: String, origin: URL, parent: Bundle) async throws -> URL {
        guard app.wholeMatch(of: #/[a-zA-Z0-9._-]+/#) != nil else { throw PiEndpoint.Failure.invalidDistribution }
        guard let parts = URLComponents(url: origin, resolvingAgainstBaseURL: false),
              parts.scheme == "https" || (parts.scheme == "http" && parts.host == "127.0.0.1"),
              parts.host?.isEmpty == false, parts.user == nil, parts.password == nil,
              parts.path.isEmpty || parts.path == "/", parts.query == nil, parts.fragment == nil,
              (1...65535).contains(parts.port ?? 443) else { throw PiEndpoint.Failure.wrongOrigin }
        if service?.origin != origin || service?.process.isRunning != true {
            close()
            service = try Service(origin: origin, parent: parent)
        }
        guard let service else { throw PiEndpoint.Failure.serverUnavailable }
        do {
            let reply = try await service.request(["app": app])
            guard let url = URL(string: reply), let port = url.port, (1...65535).contains(port),
                  reply == "http://127.0.0.1:\(port)/?app=\(app)" else { throw PiEndpoint.Failure.serverUnavailable }
            guard self.service === service else { throw CancellationError() }
            return url
        } catch {
            if self.service === service { close() }
            throw error
        }
    }

    func registerWidgetFrame(app: String, url: String) async throws -> String {
        guard let service else { throw PiEndpoint.Failure.serverUnavailable }
        let path = try await service.request(["app": app, "frame": url])
        guard self.service === service,
              path.wholeMatch(of: #/\/widget-frame\/[0-9a-f-]{36}\/[0-9a-f-]{36}/#) != nil
        else { throw PiEndpoint.Failure.wrongOrigin }
        return path
    }

    func close() {
        if let process = service?.process, process.isRunning { process.terminate() }
        service = nil
    }

    private actor Service {
        let origin: URL
        let process = Process()
        private let input = Pipe()
        private let output = Pipe()

        init(origin: URL, parent: Bundle) throws {
            self.origin = origin
            let installed = FileManager.default.homeDirectoryForCurrentUser
                .appendingPathComponent("Library/Application Support/Pi/Install/current/node/bin/node")
            let bundled = URL(fileURLWithPath: "/Applications/Pi Roam.app/Contents/Resources/runtime/node/bin/node")
            guard let node = [bundled, installed].first(where: { FileManager.default.isExecutableFile(atPath: $0.path) })
            else { throw PiEndpoint.Failure.runtimeUnavailable }
            let script = parent.bundleURL.appendingPathComponent("Contents/Resources/Client/assets-service.mjs")
            guard FileManager.default.isReadableFile(atPath: script.path) else { throw PiEndpoint.Failure.invalidDistribution }
            guard fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1) == 0
            else { throw PiEndpoint.Failure.serverUnavailable }
            process.executableURL = node
            process.environment = [:]
            process.arguments = [script.path, origin.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))]
            process.standardInput = input
            process.standardOutput = output
            process.standardError = FileHandle.nullDevice
            try process.run()
        }

        deinit {
            if process.isRunning { process.terminate() }
        }

        func request(_ fields: [String: String]) throws -> String {
            let timeout = DispatchWorkItem { [process] in if process.isRunning { process.terminate() } }
            DispatchQueue.global().asyncAfter(deadline: .now() + 20, execute: timeout)
            defer { timeout.cancel() }
            var line = try JSONEncoder().encode(fields)
            line.append(10)
            try input.fileHandleForWriting.write(contentsOf: line)
            var reply = Data()
            while reply.last != 10 {
                let chunk = output.fileHandleForReading.availableData
                guard !chunk.isEmpty else {
                    throw PiEndpoint.Failure.serverUnavailable
                }
                reply.append(chunk)
            }
            return String(decoding: reply.dropLast(), as: UTF8.self)
        }
    }
}
