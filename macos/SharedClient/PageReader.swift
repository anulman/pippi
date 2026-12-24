import Foundation

@MainActor
final class PageReader {
    private let input: FileHandle
    private var buffer = Data()
    private var scanned = 0
    private static let limit = 1_400_000

    init?(_ channel: FileHandle) {
        let fd = fcntl(channel.fileDescriptor, F_DUPFD_CLOEXEC, 0)
        guard fd >= 0 else { return nil }
        input = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    }

    func next() async -> String? {
        while !Task.isCancelled {
            if let end = buffer.dropFirst(scanned).firstIndex(of: 10) {
                let line = buffer[..<end]
                guard line.count <= Self.limit else { return nil }
                buffer.removeSubrange(...end)
                scanned = 0
                return String(data: line, encoding: .utf8)
            }
            scanned = buffer.count
            guard scanned <= Self.limit else { return nil }
            let chunk: Data = await withCheckedContinuation { continuation in
                DispatchQueue.global().async { [input] in
                    var bytes = Data(count: 65536)
                    var count: Int
                    repeat {
                        count = bytes.withUnsafeMutableBytes { recv(input.fileDescriptor, $0.baseAddress, $0.count, 0) }
                    } while count < 0 && errno == EINTR
                    continuation.resume(returning: bytes.prefix(max(count, 0)))
                }
            }
            guard !chunk.isEmpty else { return nil }
            buffer.append(chunk)
        }
        return nil
    }
}
