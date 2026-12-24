# Contributing

Start with the [development setup](docs/development.md). Use a disposable Pi, never your daily profile. Keep private links, model credentials, local installation records and recordings out of Git.

Describe the user-visible behavior, the affected host or app, the Pi Roam version and the checks you ran. Include a failing example for a bug. Keep plugin contracts, distribution choices and sample app changes independently reviewable. State which workflows you exercised on macOS and which used simulated responses.

Target Pi Roam 1.10.0 until another version passes the same checks. Prefer documented SDK exports. If a change depends on Pi Roam's rendered markup, identify the dependency and exercise it in WebKit. Test account changes, app removal and revoked access when changing routing or authorization.

Do not submit signed binaries, generated launchers, private keys or third-party code without its licensing and attribution information. Contributions are under the repository's MIT license.

## First public snapshot (maintainers, macOS)

Do not push the development history. It contains commits without valid attribution. For a source-only archive, use `git archive --format=tar.gz --prefix=pippi/ -o ../pippi.tar.gz <reviewed-commit>` with the reviewed commit ID. Keep the license and [notices](THIRD_PARTY_NOTICES.md) intact.

For a new public Git repository, first run the [clean-room check](docs/development.md#check-the-source-preview-on-macos) on that same commit. Export `PUBLIC_NAME` and `PUBLIC_EMAIL` with the approved snapshot publisher's identity (a public Git noreply address is fine). Run `tools/preview-root.sh <reviewed-commit>`. It creates a separate temporary repository with one root commit, checks that its tree matches the reviewed source and verifies both author and committer. It does not change this checkout, configure an identity or publish anything. Inspect the result and move it out of temporary storage before using it. This is a one-time import, not the workflow for subsequent releases.
