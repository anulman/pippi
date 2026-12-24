import CryptoKit
import Foundation

struct InstalledLaunch {
    let installation: Installation
    let bundle: URL
    let issuer: P256.Signing.PublicKey

    func start(receipt: InstallationReceipt, page: URL, channel: Int32) throws -> pid_t {
        let path = bundle.appendingPathComponent("Contents/MacOS/PippiLoader").path
        var attributes: posix_spawnattr_t?
        var files: posix_spawn_file_actions_t?
        guard posix_spawnattr_init(&attributes) == 0 else { throw POSIXError(.EINVAL) }
        defer { posix_spawnattr_destroy(&attributes) }
        guard posix_spawn_file_actions_init(&files) == 0 else { throw POSIXError(.EINVAL) }
        defer { posix_spawn_file_actions_destroy(&files) }
        let flags = Int16(POSIX_SPAWN_START_SUSPENDED | POSIX_SPAWN_CLOEXEC_DEFAULT)
        guard posix_spawnattr_setflags(&attributes, flags) == 0,
              posix_spawn_file_actions_addinherit_np(&files, 0) == 0,
              posix_spawn_file_actions_addinherit_np(&files, 1) == 0,
              posix_spawn_file_actions_addinherit_np(&files, 2) == 0,
              posix_spawn_file_actions_adddup2(&files, channel, 3) == 0 else { throw POSIXError(.EINVAL) }
        var args = [strdup(path), strdup(page.absoluteString), nil]
        var environment = [strdup("HOME=\(NSHomeDirectory())"), strdup("TMPDIR=\(NSTemporaryDirectory())"),
                           strdup("PATH=/usr/bin:/bin:/usr/sbin:/sbin"), nil]
        defer { (args + environment).forEach { free($0) } }
        var pid: pid_t = 0
        let error = posix_spawn(&pid, path, &files, &attributes, &args, &environment)
        guard error == 0 else { throw POSIXError(POSIXErrorCode(rawValue: error) ?? .EINVAL) }
        do {
            try receipt.verify(child: pid, at: bundle, expected: installation, issuer: issuer)
            guard kill(pid, SIGCONT) == 0 else { throw POSIXError(.ESRCH) }
            return pid
        } catch {
            kill(pid, SIGKILL)
            while waitpid(pid, nil, 0) == -1 && errno == EINTR {}
            throw error
        }
    }
}
