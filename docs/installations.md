# Device installations

Pip supplies `~/Library/Application Support/<parent bundle ID>/Accounts/<profile>/` as the store root. The profile is derived from the normalized HTTPS origin (or managed-local marker) and the authenticated person. Each directory owns `Bindings.json` and `installations.json`. Removing an installation does not unregister the Pi app. Profiles have separate records even when they share a macOS user.

Pip puts launchers in `~/Applications/Pip Apps/`, using the distribution’s configured name for the folder prefix. No administrator access is needed. The signed bundle ID and directory file ID identify the matching private installation record; the filename does not identify an account. On upgrade, quit running launchers before starting Pip. It moves verified launchers from the old profile-local `Apps/` folder on the same volume without changing their identity. This separates records, not browser cookies. An origin is a provisional deployment identifier, not a permanent server identity.

For standalone callers, `DeviceStore(parent:root:profile:)` defaults to `~/Library/Application Support/<parent bundle ID>/Pippi` and the `local:owner` profile. An explicit `root` replaces the whole path. Each distribution needs its own root. The store rejects an index from a different parent. Only the lab reads a catalog beside the parent.

## First launch and restore

Pip writes `Connection.json` under its own Application Support directory after authentication. It records the normalized origin (or managed-local selection), person and explicit stop state, never a credential. Installed apps verify their installation and require the same active account. The Host resolves the registered bundle in the active profile and verifies its signed process before passing any app traffic. Switching Pi clears the selection. Stopping local Pi keeps the account but disables automatic startup.

For HTTPS origins, the remote operator installs the matching Pippi plugin. The Host owns the authenticated client; local and remote apps use the same private channel. No browser cookies or Pi credentials move to installed apps.

## Identity and membership

The [Chromium AppShimRegistry](https://source.chromium.org/chromium/chromium/src/+/main:chrome/browser/web_applications/os_integration/mac/app_shim_registry.h;l=28) inspired the distinction between a device index and an [app catalog](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/web_applications/README.md#databases-and-sources-of-truth). Pip expects a canonical app ID. Callers must distinguish unrelated apps that use the same local ID on different servers before sharing a leaf.

A profile identifies a Pi and account, not a session. New profiles join the restore set. Reinstalling preserves each profile's handlers and restore preference. Removal drops its handlers and restore eligibility. The registry combines handlers across remaining profiles but does not register them with macOS.

`installations.json` holds the profile registry and a separate record for each shared leaf. The registry reserves a UUID suffix for each app ID, even after the last profile removes it. The bundle ID is `<parent bundle ID>.app.<suffix>`. Titles can change or coincide.

The initial filename is derived from the display title, e.g. `~/Applications/Pip Apps/Coding.app`. macOS can show the filename instead of `CFBundleDisplayName` in the Dock and app switcher. Pip replaces path separators, trims long titles and numbers collisions (`Coding 2.app`). Resolving a verified legacy `Apps/<suffix>.app` from Pip renames it once it is no longer running. The bundle ID and file ID stay unchanged. Pip follows renames of the same directory within the distribution’s folder by its file ID. Pip does not adopt copies or manage files moved outside that folder. Repair creates a new managed leaf if the original is missing. A different file at the required path blocks replacement.

| Call | Result |
| --- | --- |
| `install(id:name:)` | `.installed` on first install or reinstall after last removal. `.joined` adds a profile to a healthy leaf. A changed name, parent path, or source helper yields `.updated`. |
| `repair(_:)` | Requires membership. Restores a missing or damaged leaf as `.repaired` or refreshes a changed parent as `.updated`. Install also repairs damage. |
| `remove(_:)` | `.left` keeps the leaf for other profiles. `.removed` removes the final membership and managed leaf. Neither changes the Pi app. |
| `router()` | Returns a snapshot for the selected profile. Refresh after changes. Opening rechecks membership and verifies the leaf. |

A repeated command that needs no changes returns `.unchanged`. Profile membership grants no Pi permissions.

## Missing launchers

The host checks the active account’s launchers when it connects, when the catalog syncs, and when you choose **Refresh**. During an install or repair it keeps the previous snapshot until the change finishes. The host does not watch Finder.

Set `missingLauncherPolicy` in the host configuration before building. The build records it as `PippiMissingLauncherPolicy` in the parent’s `Info.plist`.

- `hide` omits a missing launcher from the installed list. If the app is still available on Pi, you see **Install** instead of **Open**. Install rebuilds the launcher with its previous bundle ID. If you return the original launcher before reinstalling, **Refresh** shows it again.
- `keep` leaves the app listed for **Repair** or **Remove**. The host falls back to `keep` for an absent or unknown key. Standalone stores default to `keep` unless you pass `missingLauncherPolicy: .hide`.

The `hide` check compares directory file IDs in the managed folder. It does not follow links, open launcher contents, or search elsewhere, including the Trash. Renames within the folder keep the same ID. A damaged launcher that still has its ID stays listed for repair. A failed scan rejects the refresh rather than reporting missing apps. Retry **Refresh** after restoring folder access.

Neither policy removes files, clears membership, or changes Pi access. Only an explicit removal clears the local membership.

## Publication and recovery

For a widget, ask the agent to reuse the app’s artwork or draw a distinctive icon in its [installation suggestion](pip-chat.md#suggest-an-app-in-chat). The card previews the artwork. **Install on this Mac** shows the final icon before signing. Installing without artwork, including from the library, uses the app’s initial. Registered plugin apps keep their own glyphs.

WebKit renders the proposed SVG as an image, not as page markup. The Host receives only 256 × 256 pixels: RGBA for artwork or an alpha mask for glyphs. It renders a macOS tile and signs the launcher with that icon.

Editing the widget does not replace the launcher. To change the Dock icon, ask for another suggestion for the same widget, choose **Update icon**, then confirm. Changing the icon disconnects open app windows. Reopen the app to keep working with the same data and bundle identity. **Repair** preserves existing artwork only if its digest matches the installation record.

The store locks its root during each operation. It verifies the parent and its helper, copies the helper, compares the copy against the source, then signs and verifies one staged bundle. The manifest includes the parent ID and path hint, app ID, bundle ID, and manifest version `1`. It contains no Pi endpoint, port, session, or credentials.

An atomic index write records the desired state and the previous file ID before publication. Pip moves or swaps the staged directory, clears the pending change, then removes the retired directory. On restart, Pip checks the file IDs to finish a pending move or recognize a completed one. Unexpected replacements block recovery. Do not edit the index or the hidden staging directory.

Pip checks the source helper and the final signed loader against their separate SHA-256 digests. Ad hoc signatures and these local records detect substitutions relative to an intact store. They do not authenticate a publisher or protect against someone who can replace both the store and the app.

## Lab compatibility

The [lab](../integration/macos/README.md) keeps `Apps/catalog.json` and `Apps/shims.json` beside its own parent. `Router.installed(in:)` filters that catalog by the lab profile. Lab composition accepts a local catalog or packaged defaults. Its session fixture is separate from membership. Device installations do not import lab records.

## Verification

`tools/check-store.sh /path/to/Pip.app` runs the headless lifecycle checks with a temporary root. It interrupts publication by denying writes to the test `Apps` directory. Run as a regular user on a local volume that supports directory swaps. The damaged helper test expects a signature error from a temporary copy of the parent. The test does not launch a window or contact Pi. `tools/check-profiles.sh` checks that moving a launcher out of a shared folder affects only the matching account and preserves its pin.

## Removing a launcher is not revoking access

**Remove from this Mac** removes this account’s local installation. It does not change other devices, delete the Pi resource, remove conversations or revoke grants. Closing an app is not a request to stop the server.

For a participating app, a Pi owner can use **Switch app → Pip → Chat access on this Pi** to change automatic access independently. **Off** disables Pippi’s default delegation and requests, not explicit grants. Review explicit session roles on the resource separately. Changing the Pi policy can affect other people and devices; it is not cleanup that a device should silently perform. If the host or app calls for a review on removal, the follow-up must be a separate, authorized decision, not an implicit second operation. A failed policy change must never be reported as a successful revocation.
