# Pippi

Pippi is an application host for Pi Roam. It turns a single authenticated Pi client runtime into multiple independently installed, independently presented, locally scoped applications.

![One authenticated Pi client in the Pippi host serves Meal Plan, a plant tracker and a book log over separate scoped channels.](docs/host.svg)

**Installed apps use the Host’s signed channel only.** The Host signs in once. Each window gets a scoped connection to that client. Closing the Host disconnects its apps. Pi lists the apps. A [plugin contribution](plugins/pippi/discovery.ts) describes which contracts an installed view needs. Meal Plan and Relay supply their own contributions. Pippi supplies one for HTML widgets. Other apps, including Coding, still open in Pi Roam.

Give a Pi Roam app its own macOS launcher, Dock icon and windows. The app still uses the same Pi resource. Editing a widget in chat updates the installed app without rebuilding it.

This repository contains two reference products. **Pip** is a personal assistant with a managed local Pi. **Pop** is a company-wide assistant on an existing remote Pi. They use the same host, but they don't share a profile or require the same apps.

This is an independent development project. The macOS bundles use ad hoc signing. **Do not redistribute the binaries or connect an untrusted Pi.** Use a disposable Pi and sample data. A separate server directory is not a filesystem sandbox.

## How the pieces fit

| Name | Responsibility |
| --- | --- |
| [Pi](https://github.com/earendil-works/pi) | Runs agents, models and tools. |
| Pi Roam | Hosts people, sessions, workspaces, plugins, app views, resources, permissions and live updates. |
| Pippi | Defines how a host presents a Pi app, installs a launcher, routes an activation and opens app chat. Implemented here by the [plugin](plugins/pippi/) and [macOS code](macos/). |
| Pippi host | Owns the distribution identity, connection, installation records and native capabilities. A **root** is the host's primary user experience. They currently share an executable. |
| Pippi app | Presents an existing app or widget in an independent rendering process. It does not acquire new server permissions just by opening a window. |
| Pip and Pop | Choose product defaults and examples. Neither product defines what every Pippi host must look like. |

Pip installs the matching Pippi plugin on a fresh local Pi. Pop needs a compatible deployment of Pippi, the Pop Root and Relay on a separate test Pi. Pi Roam itself is unchanged. An incompatible plugin cannot fall back to an independent sign-in.

## Where conversations start

Both products start on Pi Roam’s standard Home when no model is available. Once a model is available for new sessions, launching either host opens Coding. The Pi creates one private main session per person and assistant. Opening the host again returns to that session, not the newest chat. Select the host name in the sidebar to return to it, or **+** to start a separate conversation. Restore an archived main session to resume it.

The [Pip Root](examples/pip/persona.ts) supplies the personal assistant’s instructions and a focused persona for Meal Plan chats. The [Pop Root](examples/pop/persona.ts) supplies the company assistant’s instructions. Instructions do not share conversations or grant permissions. A user must already have permission to create a session on the Pi.

## Try Pip on a Mac

Use macOS with Swift, Xcode Command Line Tools, WebKit with the Navigation API (Safari 26.2 or newer), and an installed Pi Roam 1.10.0 runtime. The host looks for `/Applications/Pi Roam.app` or `~/.local/bin/pi-roam`. Run these commands from the repository root.

```sh
tools/prepare-pip.sh
```

1. Open the printed `Pip.app` path. Choose **Use local Pi**. The first connection starts a new Pi. This build includes [Meal Plan](examples/meal-plan/README.md). You don't need a model for the example.
2. In Pi Roam's **Switch app** menu, choose **Meal Plan**. Create a week and enter a dinner.
3. Choose **Install on this Mac**, then **Install & Open**. Look in `~/Applications/Pip Apps/`. The same dinner appears in the separate window.
4. Choose **Help → Chat**. If you want an agent to edit the plan, configure a model on this disposable Pi first. [Chat and access](docs/pip-chat.md) describes the experimental permissions.

For an unseeded host, run `tools/build-macos.sh clean` instead. For model setup, choose **Home** from **Switch app**.

## Try Pop alongside Pip

Use a trusted test Pi with [Pippi, the Pop Root and Relay](docs/two-hosts.md#set-up-the-engineering-pi) already deployed over authenticated HTTPS. Then build the client on your Mac:

```sh
PIP_HOST=macos/pop.json tools/build-macos.sh clean
```

Open `Pop.app` in the printed directory. Connect to the test Pi's HTTPS origin and sign in there. Pop cannot start or stop that server. Open **Relay** from **Switch app** or the Coding sidebar. Choose **Inspect change**, then **Review notes**. The example contains a sample project and diff. It does not read a repository. Use Pi Roam's Coding app for actual coding.

## Quit a disposable build

Choose **Quit and Keep Running** to leave other apps and agent work running. Choose **Stop Local Pi & Quit** before deleting a disposable build with a pending sign-in. This interrupts that Pi's apps and agents and ends its pending sign-ins. Your data stays on disk. Switching Pi does not stop the old server.

After a crash, quit the apps using that server. Open `Stop Local Pi.command` beside the original `Pip.app`. Check the build ID against `local-pi.id` and type `STOP`. Keep the command and ID together if you delete the app. Recovery requires a build marked by `tools/prepare-pip.sh`. It does not search for other builds or stop a remote Pi.

## Develop and review

- [Clean checkout, dependencies and tests](docs/development.md). Use Node 26.15.1 or newer. Run `npm run setup`, then `npm test`.
- [Host boundaries and limitations](docs/architecture.md), [device installations](docs/installations.md) and [native signing](docs/native-trust.md).
- [Two-host demo](docs/two-hosts.md) and [native lab](integration/macos/README.md). Test drivers are not part of a clean host.
- [Contributing](CONTRIBUTING.md) and [MIT license](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) before packaging.
