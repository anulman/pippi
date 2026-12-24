// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "LauncherIntegration",
    platforms: [.macOS(.v13)],
    targets: [.testTarget(name: "LauncherTests", path: "Tests")]
)
