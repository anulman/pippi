#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
run=$(mktemp -d)
trap 'rm -rf "$run"' EXIT
gzip -dc integration/fixtures/stock/e36f8151.tar.gz > "$run/stock.tar"
(
    cd "$run"
    echo 'ccd193d4d6e5073b24f3217c1ce7314d9b336b1ce01da4303e19ce03e024c6e1  stock.tar' | shasum -a 256 -c -
    tar -xf stock.tar
)
"${PIP_NODE:-node}" tools/copy-plugin-upgrades.mjs macos/distribution.json "$run/Upgrades"
printf '%s\n' '{"connection":"remote","pluginUpgrades":[{}]}' > "$run/remote.json"
"${PIP_NODE:-node}" tools/copy-plugin-upgrades.mjs "$run/remote.json" "$run/remote"
[[ ! -e $run/remote ]]
swiftc -swift-version 6 macos/Host/PippiManifest.swift macos/Pip/LocalPi.swift macos/Tests/ManagedPlugins.swift -o "$run/check"
"$run/check" "$run/plugins/pippi" "$run/examples/pip" "$run/examples/pop"
