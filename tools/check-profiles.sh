#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PIP_NAME=Pip PIP_BUNDLE_ID="test.pippi.$(uuidgen)"
unset PIP_TEAM_ID PIP_SIGN_IDENTITY
build=$(tools/build-macos.sh)
root=${build#Building in }
[[ $root == "$PWD"/dist/Pip-clean.?????? && -d $root ]] || exit 1
trap 'rm -rf "$root"' EXIT
swiftc macos/Host/*.swift macos/Pippi/*.swift macos/Tests/Profiles.swift -o "$root/profiles"
"$root/profiles" "$root/Pip.app"
if [[ ${1:-} == --tear ]]; then
    shift
    swiftc macos/Host/*.swift macos/Pippi/*.swift macos/Tests/StoreStep.swift -o "$root/step"
    export PIP_STORE_STEP="$root/step" PIP_PARENT="$root/Pip.app"
    cd integration/tear
    node_modules/.bin/tear test profiles.tear.ts "$@"
fi
