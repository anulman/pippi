# Where should Pippi attach to Pi Roam?

## Installed-app admission

The Host checks the local installation index and signs a receipt for the verified bundle. A fresh native issuer belongs to the connected Host generation. It uses Secure Enclave when available or a nonpersistent Security framework key otherwise. It is not the device sign-in key. No permanent issuer is enrolled, and a new Host cannot accept an old session’s receipt.

On launch the Host spawns its loader suspended. It verifies the receipt against the Host registration, directory identity, live code hash and path, then resumes the child. Its inherited socket is the only channel for app data and requests such as Help → Chat. Finder launches pass a request to the parent, not a credential. The parent resolves the installed bundle itself. Repair or removal closes that app’s channels; disconnect and Root navigation tear down the generation.

This assumes an intact Host and installation store. Ad hoc signing is not proof of a distributor. The separate TEST Keychain probes exercise persistence, not the default Host issuer.


**For review · macOS · local experiment, not a distribution build**

Keep the Pip parent authoritative for updates, app selection and shared client state. Give each installed process a thin window adapter, not another copy of the Pi app delegate. Give each leaf a persistent bundle ID before signing.

## Native upgrade policy

Pip does not yet support distribution upgrades on user devices. A distribution leaf needs a Developer ID signature over its final identity and resources. Copying the helper and signing the new bundle ad hoc removes that assurance. `RuntimeTrust.requireLocalComposition()` rejects local composition in distribution builds. The installer needs a distributor-signed leaf or a different approved installation model before release. Never install a signing key on a user's device.

### Build policies

`tools/build-macos.sh` embeds the parent identifier and one policy in the loader.

- The lab and default clean builds pin the exact SHA-256 digest of the signed framework executable. A changed executable requires a new leaf. Ad hoc signatures check integrity but cannot identify the distributor.
- The optional distribution build requires `clean`, `PIP_TEAM_ID` and `PIP_SIGN_IDENTITY`, the certificate fingerprint on the signing machine. The build requests hardened runtime and timestamps. The loader requires a Developer ID Application certificate for the configured team under Apple's Developer ID chain. It checks the parent identifier and the framework identifier with suffix `.kit` separately. It does not derive trust from the candidate parent or fall back to a digest.

Both policies verify nested code and read the ABI from the signed framework metadata. The loader accepts `PippiKitABI` string `1` and looks up `pippi_start_v1` in that library only. The ABI declaration is the signer's compatibility promise. It does not detect semantic breaks or prevent rollback to an older compatible build.

### Discovery and recovery

The loader matches the embedded identifier against nearby apps, the optional `PippiParentPath` leaf hint and Launch Services results. Paths are hints only. The lab uses its local distribution first to isolate demo builds. Multiple distinct matching paths stop launch rather than letting search order select a parent.

For a missing parent, restore one compatible Pip app and open it to register its location. For duplicate parents, remove the duplicate from the search locations. For invalid signatures or an incompatible ABI, restore the trusted build or repair the installation. Quit a running leaf before upgrading. Nothing hot-swaps its loaded framework.

### Limits of verification

`RuntimeTrust.verifyLeaf(at:bundleID:appID:)` checks a bundle on disk against the registry identity before a launch. An ad hoc install also needs a trusted record of the installed helper digest. A static path check cannot authenticate a running process or prevent concurrent replacement. Check the peer's audit token before granting IPC access. Neither signatures nor app identifiers grant macOS permissions or Pi session access.

`tools/check-upgrade.sh` uses disposable ad hoc bundles and the lab's non-windowed inspection command. It checks relocation, ambiguity, signature and digest failures, and unchanged loader bytes. The signed-mode positive case simulates the signer for two different framework binaries. It does not prove a Developer ID upgrade. Release evidence still needs a cold launch of an unchanged distributor-signed leaf after parent replacement, rejection of an unrelated signed parent, and the running-leaf upgrade case.

## Historical signing probe

`integration/signing/check.sh` creates a private temporary directory, compiles a fixture once, ad-hoc signs one test bundle, copies it twice, and deletes everything on exit. No installed Pi or developer signing identity is involved. This first experiment tested a stricter byte-identity constraint than the design now requires.

| Probe | Observed on Intel macOS 15.8.3, Swift 6.1.2 |
| --- | --- |
| Launch the two executables directly | `coding runtime=1`, `notes runtime=1` |
| Replace only the parent’s dylib and relaunch | Both reported `runtime=2`. Executables matched byte-for-byte, both bundles verified and manifest hashes were unchanged. |
| Replace the fixture parent’s ID | Loader rejected it with `wrongParent`. |
| Change only the original signed bundle’s ID | Executable still matched. `codesign --verify --strict` rejected the modified Info.plist. This diagnostic is expected. |

The fixture models a stable C entry point. The two directories each contain a `Loader.app` and adjacent `manifest.json`. The test finds the unique local parent by bundle ID, then renames it between releases and places a decoy at its old path. A matching identifier is not proof of trust. The test does **not** validate Developer ID, hardened runtime loading, notarization, permissions, independent Dock identities or live updates. Two processes loading a library still have two heaps. This proves upgrade indirection, not Option 3.

## What upstream actually does

Source snapshot: [earendil-works/pi at a187d38](https://github.com/earendil-works/pi/tree/a187d38f5f30c7018413163c158da1405d875dab/apps/roam-mac). Paths below are relative to `apps/roam-mac`. This is a source inspection, not a claim that this checkout matches the installed server.

| Trace | Implication for Pip |
| --- | --- |
| `App/PiApp.swift` creates a SwiftUI `WindowGroup` and injects the delegate’s directory, local Pis, windows and downloads. `PiKit/Sources/PiAppDelegate.swift` also coordinates the updater. | Reusing the entire entry point in a child would recreate parent services. Keep them in Pip. |
| `PiKit/Sources/Window/PiWindowModel.swift` creates `PageHost`. `Page/PageHost.swift` configures WebKit `WebPage`, a per-Pi website data store and the bridge. | “BrowserView” here means a WebKit surface, not Electron. Keep rendering and input local. Verify sign-in across bundle identities rather than assuming a matching data-store UUID suffices. |
| `PiKit/Sources/Window/OpenWindows.swift` tracks windows by value, with pending links by window ID. | Extend the routing decision to include installation identity. Two apps on one Pi must not receive each other’s launches. |
| `PiKit/Package.swift` declares a Swift library without specifying dynamic linkage. `PiKit/Sources/Pi/Runtime.swift` stages Node and Roam payloads by manifest hash; `Installation/Updater.swift` uses Sparkle for the app. | PiKit is a source reuse opportunity, not a documented stable loader ABI. The staged **server** runtime is not a shared native client framework. Keep old adapters usable until children exit during an upgrade. |

The [host bridge](https://github.com/earendil-works/pi/tree/a187d38f5f30c7018413163c158da1405d875dab/apps/roam/plugins/host-bridge/spec) speaks page-to-host navigation, sign-in, layout and drag messages. It does not register another native process’s windows with the parent. Option 3 needs cross-process coordination. Defer transport selection, not that requirement.

Upstream’s macOS README requires Apple Silicon and macOS 26.2+; PiKit uses Swift tools 6.2. This Mac cannot run that host build. The standalone probe deliberately uses only Foundation and a C dylib.

## Decision · one trusted producer, individually signed leaves

Pip ships the compiled helper in the signed parent. The installer copies it unchanged, generates the leaf’s metadata and resources, then signs the completed app. Byte identity applies **before** signing. App-specific embedded signatures are expected.

- **Leaf → parent:** the manifest identifies a candidate, not a trust anchor. Validate the parent and framework against independently pinned signing requirements before loading code, including after a move or update.
- **Parent → leaf:** Pip must distinguish a leaf it installed from an arbitrary self-signed app claiming the same ID. Keep a parent-controlled installation record binding the expected signed code identity to the app and Pi. Verify the actual caller before granting services, not just a supplied path or manifest. Test substitution, stale builds and legitimate upgrades.
- **macOS → leaf:** ad-hoc signing seals contents; it does not confer Pip’s Developer ID, notarization, entitlements or privacy permissions. Test Gatekeeper and permission behavior on a clean machine separately. Keep privileged operations in the authorized parent where appropriate and scope each request.

The installation and runtime trust checks are design requirements, not results of the signing probe.

## Upstream path

The [root license](https://github.com/earendil-works/pi/blob/a187d38f5f30c7018413163c158da1405d875dab/LICENSE) is MIT. Preserve notices when redistributing source. No upstream source is vendored here. The [contribution guide](https://github.com/earendil-works/pi/blob/a187d38f5f30c7018413163c158da1405d875dab/CONTRIBUTING.md) requires maintainer `lgtm` before a PR (`lgtmi` is insufficient) and asks for issues in the contributor’s own words. Discuss one narrow question first: would maintainers support an installation-aware window destination alongside today’s Pi-based routing? Keep packaging downstream until we have a working identity model.

## Follow-up · Chromium assembles a new bundle per installation

[Layout and naming](https://source.chromium.org/chromium/chromium/src/+/main:chrome/browser/web_applications/os_integration/mac/README.md) · [BuildShortcut](https://source.chromium.org/chromium/chromium/src/+/main:chrome/browser/web_applications/os_integration/mac/web_app_shortcut_creator.mm;l=650) · [CreateShortcutsAt](https://source.chromium.org/chromium/chromium/src/+/main:chrome/browser/web_applications/os_integration/mac/web_app_shortcut_creator.mm;l=755) · [UpdateSignature](https://source.chromium.org/chromium/chromium/src/+/main:chrome/browser/web_applications/os_integration/mac/web_app_shortcut_creator.mm;l=1062)

Adopt the assembly order: Pip stages a fresh bundle under its intended filename, copies a generic helper from the parent framework (not the parent UI executable), generates the plist and localized resources, and finalizes the bundle before publishing and registering it. Derive the parent identifier from the builder. Keep the Pi app ID distinct from the macOS bundle ID. Production leaf issuance remains unresolved.

`integration/signing/compose.sh` isolates the signing decision using a disposable no-op helper and the system codesign CLI, not Chromium’s signing APIs or entitlements. Both copies matched the parent helper before ad-hoc signing. Both assembled bundles verified afterward, but their executable bytes differed. This satisfies the selected pre-signing byte-identity requirement. It does not establish Developer ID continuity or inherited permissions. No app is installed or registered by this test.
