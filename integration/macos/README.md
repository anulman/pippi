# macOS integration lab

Run from the repository root on a logged-in Mac with Node 24 and Swift Command Line Tools. Use a fresh namespace for every smoke test. The lab is the only target that accepts installation and diagnostic commands.

```sh
PIP_BUNDLE_ID=test.pippi.$(uuidgen) tools/build-macos.sh lab
out=dist/Pip-lab.REPLACE  # printed directory
name=${PIP_NAME:-Pip}
node tools/compose-lab.ts "$out/$name.app"
node integration/check.ts "$out" --smoke  # once per fresh build
open "$out/$name.app"
```

`integration/macos/apps.json` supplies the sample apps. Each stable `bundleSuffix` belongs to one Pi app ID. The resulting bundle ID is `<parent>.app.<bundleSuffix>`. Composition is separate from building. It requires an unused installation directory.

1. Open Coding and Notes in **Launcher**. Switch back to Pip and open Coding again: look for the existing PID, not another window in Pip.
2. In **Settings**, pin Notes to Personal. Change the active session to VP Eng · Review 003. Coding should follow; Notes should not. Choose Follow Pip to rejoin. Quit and reopen Pip to check persistence.
3. ⌘N creates a second window in a leaf. Its counter is local. Both windows should reflect the same app binding. Quit one leaf and open it again from Pip.

## What is shared?

`Hub.swift` owns a local active context and optional per-app pins. `Router.swift` handles catalog selection and Launch Services activation. It coalesces pending opens and checks bundle identity and location, not just a display name. `Federation.swift` writes the non-sensitive test settings atomically beside the paired bundles. Each running leaf observes the directory and updates its native title and WebKit header without reloading the page. Move the build as a unit with apps closed. Delete the output directory to remove the demo.

`RoutingTests.swift` checks real PIDs and window titles, not the visual position of buttons. It requires a logged-in desktop and visibility of the demo window titles. Run only on a fresh build. `--smoke` verifies two WebKit views and independent termination.

This is one-way, local state distribution, not a permission boundary or shared JavaScript heap. Do not put session content or secrets in this file. A real assistant action needs a Pi identity, authorized session and app target, with access evaluated by Pi before routing. Agent actions and human clicks should use the same routing decision. A session label or app pin must never grant access. Neither Pi Roam’s own switcher nor real team sessions are integrated yet.

## What runs

1. `tools/build-macos.sh lab` builds the framework, loader and installer once. `apps.json` is a pair of local fixtures, not live app registrations. No credentials or remote content.
2. `Installer.swift` runs from the signed parent. It copies the same helper twice, compares bytes before signing, writes the manifest and icon (`Icon.swift`), signs and verifies both leaves, then publishes the pair as `Apps/`. It never invokes a compiler.
3. `Loader.swift` reads the parent ID, tries a sibling hint and registered parents, and calls the fixed `pippi_start_v1` entry point. `Kit.swift` runs inside each leaf. It creates AppKit windows with local WebKit content. The counters intentionally belong to individual views.
4. `integration/check.ts` verifies signatures and calls through the actual loader for both identities. `--smoke` briefly opens windows: two WebKit pages per process, then `Lifecycle.swift` opens the pair via Launch Services, quits Coding, checks Notes survives and quits it too.

## What is deliberately missing

- **Production trust and upgrades.** Everything is ad-hoc signed. The demo pins the signed framework binary’s exact digest at build time because there is no Developer ID here. That rejects changed bytes but does not authenticate the parent, prevent file replacement between checking and loading, or allow a new framework build. Do not ship this resolver. Production needs an independently trusted signing policy, compatibility negotiation and authenticated leaf registration.
- **Option 3.** A shared framework on disk is not shared live client state. Pip routes windows and publishes context; it does not run the real Pi client yet. Both pages are local diagnostics, not the real Coding app or a connected Pi. No authenticated IPC, sign-in or permission grants.
- **OS behavior.** Launch Services and process lifetime are automated. Dock presentation, pinning, restoration and permission prompts still require manual review. `--smoke` needs a logged-in desktop.

## Catalog and shim registry

See [the design](../../docs/installations.md). The operator can pass an absolute path to an initial catalog (`node tools/compose-lab.ts "$out/$name.app" /path/to/catalog.json`), or use the default demo. The installed index lives outside the parent, under `Apps/shims.json`. Only use local lab input. These checks exercise the pure registry and reuse an existing compiled parent to compose two different catalogs:

```sh
tmp=$(mktemp -d)
swiftc macos/Pippi/AppShimRegistry.swift macos/Tests/RegistryTests.swift -o "$tmp/test"
"$tmp/test"
node integration/check-catalog.ts "$out/$name.app"
```

`--smoke` and `--test-routing` expect the standard Coding and Notes fixtures. No GUI is required for the registry unit tests.

## Same Pi app, different window owner

For a registered Pi app the canonical definition is its Pi Roam `appView`, not `apps.json`. The Pip web plugin reads `useRegistry(Apps)` and offers **Export for native installation** for listed peers. The JSON is a versioned ID and title, not a package of code, a session or an origin. It requests app home, not a snapshot of the active workspace. An HTML widget is not itself a registered app.

**Lab only:** with Pip and its leaves closed, run the following against a disposable build and a trusted local Pi HTTP port. Do not put unrelated files in `Apps/`: the lab copies and swaps the entire directory under an advisory lock. Restart Pip to refresh its catalog.

```sh
"$out/$name.app/Contents/MacOS/Pip" --install-roam /absolute/path/to/app.pippi.json "$PI_PORT"
```

The operator supplies the loopback port, never the reference. The launcher joins the local install snapshot to the registry. An existing app ID keeps its native suffix and name even if the export title changes. New IDs get a deterministic suffix unless it collides, in which case installation fails. A promoted window loads `/?app=<id>` rather than the demo HTML. It does not inject the diagnostic session code into Pi. Top-level navigations are limited to the configured origin, not confined to one app within that origin.

`node integration/check-promotion.ts "$out/$name.app"` tests the TypeScript → Swift → WebKit path in a disposable copy with a loopback HTTP fixture. It does not install the plugin into a running Pi or test real sign-in. The reference does not prove registration or grant access. Production needs an authenticated parent to check availability and resolve the current Pi endpoint rather than pinning a port in the leaf. Missing apps must surface an unavailable state instead of Pi’s generic fallback. No support yet for team authorization, dynamic port changes or live UI refresh after installation.

## Generated install sequences

Use Node 24 and Bun. Install the development runner with `npm install --prefix integration/tear`. Run `PIP_PARENT="$PWD/$out/$name.app" npm --prefix integration/tear test`. Each Tear trial starts from an empty disposable install. It retries promotion with changed titles and invalid references and checks the resulting identity, count and signature. This exercises the real installer, not a Pi server.
