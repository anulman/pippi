import Foundation

// The installation directory is a first-launch hint, not a trust anchor.
func localParents(in directory: URL, matching identifier: String) throws -> [URL] {
    try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
        .filter { url in
            url.pathExtension.lowercased() == "app" && Bundle(url: url)?.bundleIdentifier == identifier
        }
}

func resolveParent(id: String, nearby: [URL], hint: URL?, registered: @autoclosure () -> [URL],
                   isolatedLab: Bool) throws -> URL {
    var candidates = nearby
    if let hint { candidates.append(hint) }
    if !isolatedLab || candidates.isEmpty { candidates += registered() }
    let parents = Set(candidates.compactMap { url -> String? in
        guard url.isFileURL, url.pathExtension.lowercased() == "app",
              FileManager.default.fileExists(atPath: url.path), Bundle(url: url)?.bundleIdentifier == id else { return nil }
        return url.resolvingSymlinksInPath().path
    })
    guard let path = parents.first else { throw RuntimeTrust.Failure.missingParent }
    guard parents.count == 1 else { throw RuntimeTrust.Failure.ambiguousParents }
    return URL(fileURLWithPath: path, isDirectory: true)
}
