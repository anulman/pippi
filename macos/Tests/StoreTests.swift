import AppKit
import ImageIO

@main
struct StoreTests {
    static let fm = FileManager.default

    @MainActor static func main() throws {
        alarm(45)
        let parent = Bundle(url: URL(fileURLWithPath: CommandLine.arguments[1]))!
        let root = URL(fileURLWithPath: CommandLine.arguments[2]).appendingPathComponent("Device")
        let owner = try DeviceStore(parent: parent, root: root, missingLauncherPolicy: .hide)
        let work = try DeviceStore(parent: parent, root: root, profile: "work")
        let id = "local.notes", other = "local.board"
        try check(owner.router().apps.isEmpty)
        try check(owner.install(id: id, name: "Notes") == .installed)
        let url = try owner.bundleURL(for: id)
        let info = try plist(url)
        try check(url.lastPathComponent == "Notes.app" && info["CFBundleDisplayName"] == "Notes")
        let bundleID = try owner.router().bundleID(for: id)!
        try check(info["CFBundleIdentifier"] == bundleID && info["PippiAppIdentifier"] == id)
        try check(info["PippiParentBundleIdentifier"] == parent.bundleIdentifier && info["PippiManifestVersion"] == "1")
        try check(info["PippiParentPath"] == parent.bundleURL.path && info["PippiRoamPort"] == nil)
        let apps = url.deletingLastPathComponent()
        let legacy = apps.appendingPathComponent("\(bundleID.split(separator: ".").last!).app")
        let original = try snapshot(url)
        try fm.moveItem(at: url, to: legacy)
        try check(owner.bundleURL(for: id).path == url.path && snapshot(url) == original)
        try check(owner.install(id: id, name: "Notes") == .unchanged)
        try check(work.install(id: id, name: "Notes") == .joined)
        try check(snapshot(url) == original)
        try check(owner.install(id: other, name: "Notes") == .installed)
        let untouched = try owner.bundleURL(for: other)
        try check(untouched.lastPathComponent == "Notes 2.app")
        let baseline = try snapshot(untouched)
        try check(untouched != url && owner.router().apps.count == 2 && work.router().apps.count == 1)
        let reserved = apps.appendingPathComponent("Calendar.app")
        try fm.createSymbolicLink(atPath: reserved.path, withDestinationPath: "missing")
        try owner.install(id: "local.calendar", name: "Calendar")
        try check(owner.bundleURL(for: "local.calendar").lastPathComponent == "Calendar 2.app")
        try checkIconRepair(owner, id: "local.calendar")
        try owner.remove("local.calendar")
        try check(fm.destinationOfSymbolicLink(atPath: reserved.path) == "missing")
        let title = "../Meal:Plan/" + String(repeating: "🍲", count: 100)
        try owner.install(id: "local.meals", name: title)
        let meals = try owner.bundleURL(for: "local.meals")
        try check(meals.deletingLastPathComponent().path == apps.path)
        try check(meals.lastPathComponent.hasPrefix("-Meal-Plan-") && meals.lastPathComponent.utf8.count <= 255)
        try check(plist(meals)["CFBundleDisplayName"] == title)
        try owner.remove("local.meals")
        print("PASS: human-readable app filenames, legacy UUID migration and safe long titles")
        let moved = apps.appendingPathComponent("Moved.app")
        try fm.moveItem(at: url, to: moved)
        try check(owner.bundleURL(for: id).path == moved.path)
        try checkDisappearance(owner, keep: work, moved: moved, id: id, other: other)
        try check(owner.install(id: id, name: "Notebook") == .updated)
        try check(plist(moved)["CFBundleName"] == "Notebook")
        try check(owner.router().bundleID(for: id) == bundleID)
        print("PASS: signed leaf, duplicate install, profile join, colliding names, move and update")

        let loader = moved.appendingPathComponent("Contents/MacOS/PippiLoader")
        try fm.removeItem(at: loader)
        try fm.copyItem(at: URL(fileURLWithPath: CommandLine.arguments[0]), to: loader)
        let signer = Process()
        signer.executableURL = URL(fileURLWithPath: "/usr/bin/codesign")
        signer.arguments = ["--force", "--sign", "-", moved.path]
        try signer.run()
        signer.waitUntilExit()
        try check(signer.terminationStatus == 0)
        do {
            _ = try owner.bundleURL(for: id)
            fatalError("Accepted a replacement loader")
        } catch DeviceStore.Failure.damagedLeaf {}
        try check(owner.router().bundleID(for: id) == bundleID)
        try check(owner.repair(id, icon: owner.installedIcon(for: id)) == .repaired)
        try check(owner.repair(id, icon: owner.installedIcon(for: id)) == .unchanged)
        try fm.removeItem(at: moved)
        try check(owner.router().bundleID(for: id) == nil)
        try check(owner.repair(id, icon: owner.installedIcon(for: id)) == .repaired)
        try check(owner.router().bundleID(for: id) == bundleID)
        try fm.removeItem(at: owner.bundleURL(for: id))
        try check(owner.install(id: id, name: "Notebook") == .repaired)
        try check(owner.router().bundleID(for: id) == bundleID)
        let repaired = try owner.bundleURL(for: id)
        try check(plist(repaired)["CFBundleIdentifier"] == bundleID)
        print("PASS: rejected a re-signed replacement, repaired modified and missing leaves")

        try interrupt(owner, at: repaired, id: id)
        let index = root.appendingPathComponent("installations.json")
        let beforePublish = try Data(contentsOf: index)
        let reopened = try DeviceStore(parent: parent, root: root)
        try check(plist(reopened.bundleURL(for: id))["CFBundleName"] == "Recovered")
        let published = try snapshot(repaired)
        try beforePublish.write(to: index, options: .atomic)
        try check(snapshot(reopened.bundleURL(for: id)) == published)
        try check(reopened.install(id: id, name: "Recovered") == .unchanged)
        try check(reopened.remove(id) == .left)
        try check(reopened.remove(id) == .unchanged)
        do {
            _ = try owner.bundleURL(for: id)
            fatalError("Profile retained access after removal")
        } catch AppShimRegistry.Failure.notInstalled {}
        try check(work.bundleURL(for: id).path == repaired.path)
        try check(work.remove(id) == .removed)
        try check(!fm.fileExists(atPath: repaired.path))
        try check(owner.install(id: id, name: "Again") == .installed)
        try check(owner.router().bundleID(for: id) == bundleID)
        try check(snapshot(untouched) == baseline)
        print("PASS: interrupted publish, restore, profile removal, last removal, reinstall, untouched neighbor")

        let foreign = root.deletingLastPathComponent().appendingPathComponent("Foreign.app")
        try fm.createDirectory(at: foreign.appendingPathComponent("Contents"), withIntermediateDirectories: true)
        let metadata = ["CFBundleIdentifier": "foreign.\(UUID().uuidString)", "CFBundlePackageType": "APPL"]
        try PropertyListEncoder().encode(metadata).write(to: foreign.appendingPathComponent("Contents/Info.plist"))
        do {
            _ = try DeviceStore(parent: Bundle(url: foreign)!, root: root)
            fatalError("Accepted a foreign registry")
        } catch AppShimRegistry.Failure.incompatibleStore {}
        print("PASS: rejected a different parent")

        let copy = root.deletingLastPathComponent().appendingPathComponent("Copy.app")
        try fm.copyItem(at: parent.bundleURL, to: copy)
        let helper = copy.appendingPathComponent("Contents/Helpers/PippiLoader")
        try Data("invalid helper".utf8).write(to: helper)
        let broken = try DeviceStore(parent: Bundle(url: copy)!, root: root)
        do {
            try broken.install(id: id, name: "Wrong")
            fatalError("Published an invalid helper")
        } catch InstallError.signingFailed {}
        try check(plist(owner.bundleURL(for: id))["CFBundleName"] == "Again")
        print("PASS: invalid parent helper left the signed installation intact")
    }

    @MainActor static func checkDisappearance(_ store: DeviceStore, keep: DeviceStore, moved: URL, id: String, other: String) throws {
        let bundleID = try keep.router().bundleID(for: id)!
        try check(store.router().bundleID(for: id) == bundleID)
        let index = store.root.appendingPathComponent("installations.json")
        let before = try Data(contentsOf: index)
        let outside = store.root.appendingPathComponent("Outside.app")
        try fm.moveItem(at: moved, to: outside)
        try fm.createSymbolicLink(at: moved, withDestinationURL: outside)
        for _ in 0..<2 {
            let visible = try store.router()
            try check(visible.apps.map(\.id) == [other] && visible.bundleID(for: id) == nil)
        }
        try check(keep.router().bundleID(for: id) == bundleID && keep.router().bundleID(for: other) == nil)
        try check(Data(contentsOf: index) == before)
        try fm.removeItem(at: moved)
        try fm.moveItem(at: outside, to: moved)
        try check(store.router().bundleID(for: id) == bundleID)
        let directory = moved.deletingLastPathComponent().path
        let original = try fm.attributesOfItem(atPath: directory)[.posixPermissions]!
        do {
            try fm.setAttributes([.posixPermissions: 0o111], ofItemAtPath: directory)
            defer { try! fm.setAttributes([.posixPermissions: original], ofItemAtPath: directory) }
            do {
                _ = try store.router()
                fatalError("Accepted an unreadable launcher folder")
            } catch DeviceStore.Failure.conflict {}
        }
        try check(store.router().apps.count == 2 && Data(contentsOf: index) == before)
        print("PASS: snapshot follows rename and restore, ignores links, preserves profile records on absence or scan failure")
    }

    @MainActor static func checkIconRepair(_ store: DeviceStore, id: String) throws {
        let identity = try store.router().bundleID(for: id)
        let icon = try AppIcon.registered(id: id, mask: Data(repeating: 255, count: 256 * 256))
        try check(store.repair(id, icon: icon) == .updated)
        let url = try store.bundleURL(for: id)
        try check(plist(url)["CFBundleIconFile"] == "App.icns")
        let file = url.appendingPathComponent("Contents/Resources/App.icns")
        try check(Data(contentsOf: file) == icon.data)
        try check(store.repair(id, icon: icon) == .unchanged)
        try Data("damaged".utf8).write(to: file)
        try check(store.repair(id, icon: icon) == .repaired)
        try check(Data(contentsOf: file) == icon.data && store.router().bundleID(for: id) == identity)
        let color = try checkArtwork()
        try check(store.repair(id, icon: color) == .updated)
        try check(store.repair(id, icon: store.installedIcon(for: id)) == .unchanged)
        try Data("damaged".utf8).write(to: url.appendingPathComponent("Contents/Info.plist"))
        try check(store.installedIcon(for: id)?.data == color.data)
        try check(store.repair(id, icon: store.installedIcon(for: id)) == .repaired)
        try check(Data(contentsOf: file) == color.data && store.router().bundleID(for: id) == identity)
        try icon.data.write(to: file)
        try check(store.installedIcon(for: id) == nil)
        try store.repair(id, icon: store.installedIcon(for: id))
        try check(!fm.fileExists(atPath: file.path) && plist(url)["CFBundleIconFile"] == nil)
        print("PASS: repair preserves verified artwork and bundle identity, never substituted icons")
    }

    static func checkArtwork() throws -> AppIcon {
        var rgba = Data(repeating: 0, count: 256 * 256 * 4)
        for i in stride(from: 0, to: rgba.count, by: 4) {
            rgba[i < rgba.count / 2 ? i : i + 2] = 255
        }
        for invalid in [rgba, Data(repeating: 255, count: rgba.count - 1)] {
            try check((try? AppIcon.artwork(invalid)) == nil)
        }
        for i in stride(from: 3, to: rgba.count, by: 4) { rgba[i] = 255 }
        let icon = try AppIcon.artwork(rgba)
        guard let source = CGImageSourceCreateWithData(icon.data as CFData, nil),
              let image = (0..<CGImageSourceGetCount(source)).compactMap({ CGImageSourceCreateImageAtIndex(source, $0, nil) })
                .max(by: { $0.width < $1.width }) else { fatalError("Unreadable ICNS artwork") }
        let bitmap = NSBitmapImageRep(cgImage: image)
        guard let top = bitmap.colorAt(x: bitmap.pixelsWide / 2, y: bitmap.pixelsHigh / 4)?.usingColorSpace(.sRGB),
              let bottom = bitmap.colorAt(x: bitmap.pixelsWide / 2, y: bitmap.pixelsHigh * 3 / 4)?.usingColorSpace(.sRGB)
        else { fatalError("Unreadable ICNS artwork") }
        try check(top.redComponent > 0.9 && top.blueComponent < 0.1)
        try check(bottom.blueComponent > 0.9 && bottom.redComponent < 0.1)
        try check(bitmap.colorAt(x: 0, y: 0)?.alphaComponent == 0)
        return icon
    }

    static func interrupt(_ store: DeviceStore, at url: URL, id: String) throws {
        let directory = url.deletingLastPathComponent().path
        let original = try fm.attributesOfItem(atPath: directory)[.posixPermissions]!
        try fm.setAttributes([.posixPermissions: 0o555], ofItemAtPath: directory)
        defer { try! fm.setAttributes([.posixPermissions: original], ofItemAtPath: directory) }
        do {
            try store.install(id: id, name: "Recovered")
            fatalError("Published to a read-only directory")
        } catch let error as POSIXError where error.code == .EACCES {}
        try check(plist(url)["CFBundleName"] == "Notebook")
    }

    static func check(_ predicate: @autoclosure () throws -> Bool, line: Int = #line) throws {
        guard try predicate() else { fatalError("Store test failed at line \(line)") }
    }

    static func plist(_ url: URL) throws -> [String: String] {
        let data = try Data(contentsOf: url.appendingPathComponent("Contents/Info.plist"))
        return try PropertyListDecoder().decode([String: String].self, from: data)
    }

    static func snapshot(_ url: URL) throws -> [String: Data] {
        var result = [String: Data]()
        for path in [""] + (try fm.subpathsOfDirectory(atPath: url.path)) {
            let file = url.appendingPathComponent(path)
            let attrs = try fm.attributesOfItem(atPath: file.path)
            var bytes = Data("\(attrs[.systemFileNumber]!) \(attrs[.modificationDate]!)".utf8)
            if attrs[.type] as? FileAttributeType == .typeRegular { bytes += try Data(contentsOf: file) }
            result[path] = bytes
        }
        return result
    }
}
