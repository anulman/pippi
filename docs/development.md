# Test Pip and Pop from a clean checkout

Run the commands below at the repository root. Use Node **26.15.1 or newer**, npm, and Pi Roam **1.10.0**. Node 24 cannot run the Pi worker tests. The tests use temporary Pi servers, scripted model responses, and loopback connections. You do not need a Pi account, model key, or remote host.

## Set up with an installed Pi runtime

On macOS, use the Node binary from the Pi command-line installation. Install npm separately if `npm --version` fails. Pi includes Node but not npm.

```sh
export PIP_ROAM_RUNTIME="$HOME/Library/Application Support/Pi/Install/current"
export PATH="$PIP_ROAM_RUNTIME/node/bin:$PATH"
node --version
npm --version
npm run setup
```

For a different installation, set `PIP_ROAM_RUNTIME` to the directory that contains `node_modules/@earendil-works/pi-roam` or `pi-roam/node_modules/@earendil-works/pi-roam`. For example, with the macOS app:

```sh
export PIP_ROAM_RUNTIME="/Applications/Pi Roam.app/Contents/Resources/runtime"
export PATH="$PIP_ROAM_RUNTIME/node/bin:$PATH"
npm run setup
```

Setup links the SDK and its Node and React types into the checkout's ignored `node_modules/`. It installs TypeScript 5.9.3 there with npm. The first run needs npm registry access unless you already cached the compiler. To use only the cache, run `npm_config_offline=true npm run setup`.

## Set up with a package instead

If your registry provides `@earendil-works/pi-roam@1.10.0` and its dependencies, use `npm install --ignore-scripts --no-package-lock` **instead of** `npm run setup`. The SDK must include the testing entry points and built-in plugins. Do not assume the package is on the public registry.

Use a fresh checkout to switch methods or replace stale links after moving Pi. Do not run `npm install` over the runtime links.

## Run the checks

```sh
npm test
```

The command checks TypeScript for Pippi and the [Meal Plan](../examples/meal-plan/README.md) and [Engineering](../examples/engineering/README.md) examples. It checks the Pippi package contents and size, then runs the integration, Pippi, and Meal Plan tests. Look for zero failures and zero skips.

On macOS the command also runs the [remote fixture](../tools/remote/README.md) without `--serve`. It checks the plugin registry and a disposable Viewer sign-in, then prints `PASS: disposable Pi stopped`. This does not test a live remote connection or TLS.

For a faster check, use `npm run check` for types or `npm run check:package` for the plugin package.

## Check the source preview on macOS

From a Git checkout, set `PIP_ROAM_RUNTIME` as above. Use the revision you intend to share, not an uncommitted working tree.

```sh
tools/check-clean-room.sh HEAD
```

This exports the commit to a temporary directory without Git history, dependencies or a populated npm cache. It needs npm registry access for TypeScript. It runs setup, type and package checks, then follows the README’s `tools/prepare-pip.sh` path. It checks the ad hoc signature, Meal Plan seed and managed upgrades. It deletes the temporary build and home on exit. It does not launch an app, start Pi or replace the interactive checks below.

## Test the native apps separately

Native builds require macOS, Swift, the Xcode Command Line Tools, and Safari 26.2 or newer for WebKit. See the [host instructions](../README.md) for the personal and Engineering builds. `npm test` does not launch either app.

For the launcher XCTest, install full Xcode. Put `pi-roam` 1.10.0 on `PATH` or set `PIP_ROAM_RUNTIME` to the macOS app's bundled runtime. Run `npm run test:launcher`.

### Native checks on disposable builds

- `tools/check-managed-plugins.sh` checks local plugin upgrades against the [bundled stock source fixture](../integration/fixtures/stock/README.md). No prior commits are required. A clean profile does not install optional upgrades. Unknown or edited copies remain in place. Update those sources explicitly before using a Host that requires a newer plugin.
- `tools/check-journey.sh` briefly takes focus. It exercises local startup, app chat, launcher installation, routing, activation and removal with real WebKit windows. A test callback approves the installation.
- `examples/tools/check-meal-plan.sh` uses XCTest, a disposable Pi and scripted model replies. It checks a suggested install and live edits, not a real model's willingness to suggest installation.
- `tools/check-store.sh /path/to/Pip.app`, `tools/check-profiles.sh` and `tools/check-upgrade.sh` exercise store recovery, account separation and simulated upgrade policies. `tools/check-stop-pip.sh` tests build-specific server recovery.
- `node tools/check-clean.ts /path/to/Pip.app` checks the development package and renders its first-run view. Use a new bundle identifier.
- With Bun and the dependencies in `integration/tear/`, use `tools/check-profiles.sh --tear --runs 5` to generate account lifecycle sequences. Pass `--replay` and a witness instead of `--runs` to reproduce a sequence.

## Test the shared Host runtime

Run `tools/check-journey.sh` for the default path. It builds a disposable Host, connects a real Root, installs signed apps and exercises Help → Chat, warm opens, disconnect, Finder handoff and removal. The Counter fixture creates a widget through the Root SDK. It verifies a live edit and checks saved state after relaunch. Run `tools/check-journey.sh --cold-meal` or `tools/check-journey.sh --cold-widget` to stop both processes before launching the installed bundle through LaunchServices. A locked session cannot check foreground activation.

For lower-level contract and transport tests on a Mac with Safari 26.2 or newer and Pi Roam 1.10.0 in Applications, run:

```sh
bash integration/shared/run.sh --all
```

This starts a disposable loopback Pi and opens one authenticated Chord connection. Separate WebKit processes render Relay, a Meal Plan editor and a read-only Meal Plan view. The test applies an edit to a disposable copy of Relay and checks the open page. It changes the locale in both apps, updates the plan, relaunches the editor and withdraws its scope. Revoking Meal Plan closes both remaining Meal Plan windows. Relay continues to receive updates until the Pi stops. The runner also measures upstream plugin script downloads for two page loads and a relaunch.

The lower-level check uses test executables and does not authenticate installed bundles. To test the native installation path on an approved Mac, run:

```sh
bash integration/trust/run.sh --all
```

This creates a temporary `Pippi TEST installation <UUID>` Keychain item, using Secure Enclave when available. It verifies absence before creation and after cleanup. `DeviceStore` installs the same compiled WebKit test loader in two ad hoc signed bundles. A separate installation key signs a receipt for each app, profile, Host, installation generation, directory identity and code hash. The Host pins the issuer and expected registration outside the bundle. A native supervisor starts each child suspended and checks the receipt and live process before the Host attaches the inherited channel. Copying the bundle or swapping the executable must fail. `--native` tests admission with a byte echo process instead of WebKit.

These lower-level fixtures use a disposable Node client to count connections and test authorization. They are not packaged in Pip or Pop. The product uses the signed-in Root’s client and SDK. Both use the installed 1.10.0 page entry, not a stable upstream embedding API.

To check device identity separately, see [the Keychain test](../integration/identity/keychain/README.md). It creates a different temporary key on an approved Mac. Its disposable provider verifies that revoking a Pi sign-in closes both attached Host pipes. It does not enroll a real device.
