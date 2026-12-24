import Foundation

@main
struct DisposablePi {
    static func main() {
        let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let local = LocalPi(id: root.lastPathComponent, plugin: root)
        precondition(local.isDisposable(at: root) == (CommandLine.arguments[2] == "disposable"))
    }
}
