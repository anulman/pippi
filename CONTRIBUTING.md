# Contributing

Start with the [development setup](docs/development.md). Use a disposable Pi, never your daily profile. Keep private links, model credentials, local installation records and recordings out of Git.

Describe the user-visible behavior, the affected host or app, the Pi Roam version and the checks you ran. Include a failing example for a bug. Keep plugin contracts, distribution choices and sample app changes independently reviewable. State which workflows you exercised on macOS and which used simulated responses.

Target Pi Roam 1.10.0 until another version passes the same checks. Prefer documented SDK exports. If a change depends on Pi Roam's rendered markup, identify the dependency and exercise it in WebKit. Test account changes, app removal and revoked access when changing routing or authorization.

Do not submit signed binaries, generated launchers, private keys or third-party code without its licensing and attribution information. Contributions are under the repository's MIT license.
