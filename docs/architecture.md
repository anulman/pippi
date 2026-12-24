# Pip as a chat-first host for server-managed apps

Pip is a client. The Pi it connects to may be on a VPS, another machine or the same Mac. An administrator enables Pippi on an existing Pi. Only the optional managed-local mode runs lifecycle commands, using a separate data directory and an installed runtime. The clean build does not bundle a server.

The Root is the authenticated Pi client. Its page supplies the client and SDK to the packaged Host broker. The broker maps reviewed app policies to Chord contracts, checks grants and holds the upstream references. Each admitted process gets a separate local reader over an inherited socket. Its nonpersistent WebKit page cannot open an upstream connection. The loopback asset service supplies matching public scripts and single-use sandboxed widget frames, not a sign-in endpoint.

The library joins Pi’s `Apps` registry to `pippi.host.app-scopes` by app ID and contributing plugin. Pi records the contributor on both entries. Matching name prefixes do not establish ownership. Apps use `pippi.host.install-control` for the optional Mac button. These names identify the protocol, not the distribution. Only `pippi.host` tokens are recognized. Duplicate scopes are rejected. An app without a scope can open in Root, but not as a separate installation. An app scope names exact contracts, parameters, state and operations. A scope cannot publish a sibling’s contracts. See `examples/meal-plan/contract.ts` for a writable app and `examples/engineering/plugin.ts` for a presentation-only app.

The embedded view uses Pi’s `useHostedRoute` for its own route. Plain installed app links activate that app. Session-specific links stay in Pi Roam. The reviewed apps use Pi-wide resources or a specific widget, not a pinned Coding session. The browser plugin still works as a browser plugin outside the native Host.

## Deployment decision

Pop is the company’s assistant on a separately hosted company Pi. It keeps working when a personal Mac goes offline. Engineering may be a workspace on that Pi; it is not a separate installation of each application. A personal Pi is a different host, even when the same person connects to both.

Each app has one logical instance per Pi, not one per user, workspace, window or device. That does not imply one process or one set of permissions. For example, two colleagues can edit a shared roadmap in the same app while keeping private drafts on the company Pi. The server checks resource permissions on reads, writes and subscriptions. A private draft must survive replacing a Mac; window placement need not. Neither installing the app nor knowing a resource ID grants access.

## Target architecture

**Package a host, not a fixed suite.** The signed distribution identifies Pip and ships a chat-first client, Pippi’s installer and a generic loader. A fresh installation must work with zero leaf apps. `integration/macos/apps.json` is seed data for the demo, not the inventory or an allowlist baked into the product.

## Three independent lifetimes

- **Optional local server:** one managed Pi per configured instance, with persistent data outside the bundle. Start or reconnect on demand, stay available after the last window closes, and support user-authorized login startup. Explicitly stopping the server is different from dismissing chat. Define restart and upgrade recovery before relying on unattended tasks.
- **Client:** opening Pip brings up the assistant’s base session, with launcher and settings always accessible. The native host coordinates local windows and installations. Selecting an installed destination activates or launches its leaf, never a duplicate parent view.
- **Leaf:** owns windows and views. A Finder launch asks the parent to start an admitted process for the current profile. Closing the leaf does not cancel agent work. Removing a local installation does not delete the server app or its sessions.

## Authority and identity

| Record | Owner | Example |
| --- | --- | --- |
| Distribution | Signed package | `dev.pippi.pip` |
| App instance | Pi server | Pi ID + immutable app ID; shared definition, title, revision and view target |
| Installation membership | Device-local Pip host | On this Mac, account + app instance → installed status and native launch identity |
| Durable resource | Pi server | Shared roadmap or private draft; access determined by the resource ACL, not install membership |
| Session binding | Authorized user/workspace | Choose a session for Back to chat in the Root |

Pi Roam’s Apps registry is page-side (`pi:apps`). Add a server-side Pippi catalog instead of assuming the server can enumerate that registry. A definition can reference an existing registered app or a server-created view rendered by a generic Pippi client. Creating a view must not require installing a privileged plugin. A separate reviewed path is needed for new executable functionality.

The server can propose an install. The local host verifies the target, obtains consent, reserves a collision-free suffix, and composes a leaf using only the parent’s trusted helper. Persist the mapping through renames, server revisions and reinstalls. Do not take arbitrary local paths, executable names, code or bundle IDs from generated content. Per-device installation is distinct from sharing an app definition with a team.

## Chat authority by creation origin

The Pippi server plugin stores chat origins in its own durable `chat-origins` document, scoped to the Pi and keyed by session ID. Each record contains the creator, the originating app (empty for Root) and, for a main chat, the assistant name. The plugin binds a session once and joins that record to the caller’s live and archived sessions. Renaming a chat does not change its origin. Creation and binding are separate operations. A session missing a binding stays out of leaf history, even if its title matches. The record describes history, not access or proof of which native window sent a request.

A trusted Root server plugin contributes instructions through the `pippi.host.personas` registry. Keys are `main:<assistant name>` for a persistent main chat or `app:<canonical app ID>` for an app chat. See [Pip](../examples/pip/persona.ts) and [Pop](../examples/pop/persona.ts). The worker reads the matching text through its own session context. The name supplied by a client is a lookup key, never prompt text. Pippi ships no product instructions. Unbound sessions, ordinary Root chats and unknown keys get no persona.

Instructions guide the model. They do not disable tools. For a session-specific restriction, configure the session workspace before the first input. For example, a local Coding tools override can disable `write`, `edit`, `bash` and `manage`. This does not restrict other providers, such as terminals or MCP, or cancel operations already running. Existing Pi roles and tool checks still apply.

The following requirements describe the intended boundary, not a guarantee for every Pi surface or plugin:

**Help → Chat** opens a native window in the process that received the menu command. The Root supplies the data. It does not take focus when a leaf opens Chat. The root shows every session the signed-in person may access on this Pi. A federated app shows only authorized sessions originating in that app in this cluster. This applies to history, search, archive, restoration, direct links and session pickers, not just the visible sidebar. Never expose another app’s titles, snippets or counts. A root chat following an app is not eligible for that app’s Chat window. Root can resume an app chat, but must show its original scope.

The native sidebar requests a session. The broker checks it against the live list for that channel and follows the session’s main conversation. The app’s second WebKit view renders Pi’s `Transcript` and `SessionComposer` over a dedicated stream on the existing channel. Switching conversations closes the old stream. Pi handles drafts, submit, pagination and read marks. The installed app page never receives the Chat stream. Only Root gets aggregate history. The broker does not expose the entire Coding workspace.

The embedded page and the provider model-list contract depend on Pi Roam 1.10.0 internals. The build checks the version and fails if the required entry points disappear. The model picker can request only providers listed for the selected session. Public plugin scripts follow Pi’s `WebScripts`; a changed scope is checked again before traffic resumes. A changed set of permissions closes that app’s channel. Reopen it to bind the new scope.

Both root and federated apps create ordinary Pi sessions. Before the first prompt runs, the server must bind the new session to its creating account, Pippi cluster and immutable origin: root or one canonical app ID. A session started inside an installed Coding window is not a root session just because both use Coding. Neither a URL, a model-supplied argument nor the current window proves origin. Sessions without a verified origin keep their existing permissions.

| New chat created in | Default Editor scope for its agents |
| --- | --- |
| Root Pip | All installed apps in that Pippi cluster |
| Federated app | Only that app, even if the root follows this chat |

Editor applies to the app’s declared editable resources, not Global, the containing workspace, unrelated data, or administration. An app must map its identity to resources on the server. The policy cannot delegate more than the creator may delegate, bypass a denial, or expand access to private data when a session is shared. Account for the main agent and subagents. Keep explicit grants separate from defaults. Changing focus, pinning, renaming or reopening a chat must not alter its origin.

Cluster membership is server-owned and determines default edit scope at operation time, including for existing sessions. Cluster installation adds an app to root scope; cluster removal withdraws default access without deleting history. Device installation determines local launcher availability only. Neither the native registry nor the page’s list of available apps is a server authorization record.

Acceptance: install Meal Plan and a second editable app. From a new root chat, edit each without a grant dialog. From Meal Plan’s New chat, edit dinner but reject an edit to the second app. Repeat after moving both sessions between windows and after restart. Test revocation, a second account, another cluster, sharing and an unverified legacy chat before enabling the defaults.

## First vertical test

Start with no catalog entries. From chat create a Meal Planning view. Preview it, approve installation, and open `dev.pippi.pip.app.meal-planning` twice. Observe one leaf process. Change the view on the server and confirm the installed app updates without recompiling or re-signing Pip. Close chat, reopen the leaf, then remove only the local shortcut. The server definition and session should survive. Repeat with a second user lacking access: knowing the app or session ID must not authorize access.

Then grant both users access to the same app and one shared resource. Verify an edit propagates to both, while each user’s private draft is inaccessible to the other even by direct ID. Reinstall on a second device and recover the first user’s draft. Revoke access to the shared resource while both clients are open: subsequent reads, writes and live updates must respect revocation without uninstalling the app.

## Host compatibility

Host protocol **1** is independent of the Pi Roam package version, device request format and native loader ABI. The packaged broker advertises its protocol before the plugin passes it a Pi client. The broker checks the plugin’s declaration on bind. The native Host checks the declaration and broker readiness on each catalog sync. Missing or different versions block installed apps, including when a plugin changes during a session. There is no negotiation down to an unversioned client.

On mismatch, use the Host and Pippi plugin from the same source revision and reconnect. For a managed Pi, preserve any local plugin edits before manually updating an unrecognized copy. For Pop, ask the test Pi operator to deploy matching plugins. Ordinary browser use does not require a native broker.
