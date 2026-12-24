#!/bin/bash
set -euo pipefail
parent=${1:?Usage: tools/check-store.sh /path/to/Pip.app}
parent=$(cd "$parent" && pwd -P)
cd "$(dirname "$0")/.."
mkdir -p dist
scratch=$(mktemp -d "$PWD/dist/store.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
swiftc macos/Pippi/{AppShimRegistry,Router,InstallationIndex,DeviceStore,AppIcon}.swift macos/Tests/StoreTests.swift -o "$scratch/test"
"$scratch/test" "$parent" "$scratch"
