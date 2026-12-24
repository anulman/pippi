#!/bin/bash
# Build a private local distribution. Pi handles first sign-in and provider setup.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
seed_meal_plan() {
    mkdir "$1/meal-plan"
    cp examples/meal-plan/{README.md,plugin.json,package.json,plugin.ts,chat-access.ts,contract.ts,worker.ts,server.ts,web.tsx,style.css} "$1/meal-plan/"
}
if [[ $# == 2 && $1 == --seed-meal-plan && $2 == /* ]]; then
    seed_meal_plan "$2"
    exit 0
fi
[[ $# == 0 ]] || { echo 'Usage: tools/prepare-pip.sh [--seed-meal-plan /absolute/plugin/directory]' >&2; exit 2; }

unset PIP_HOST PIP_TEAM_ID PIP_SIGN_IDENTITY
export PIP_NAME=Pip PIP_BUNDLE_ID="local.pip.$(uuidgen)"
build=$(tools/build-macos.sh clean)
app="${build#Building in }/Pip.app"
codesign --verify --deep --strict "$app"
[[ $(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist") = "$PIP_BUNDLE_ID" ]]
profile="$HOME/Library/Application Support/$PIP_BUNDLE_ID"
plugins="$profile/Server/plugins"
mkdir "$profile"
trap 'rm -rf "$profile"' EXIT
mkdir "$profile/Server" "$plugins"
seed_meal_plan "$plugins"
printf '%s\n' "$PIP_BUNDLE_ID" > "$profile/Server/.pip-disposable"
cp "$profile/Server/.pip-disposable" "${app%/*}/local-pi.id"
cp tools/stop-pip.sh "${app%/*}/Stop Local Pi.command"
trap - EXIT
printf 'Open: %s\nLocal Pi: %s\n' "$app" "$profile"
printf 'After a crash: %s\n' "${app%/*}/Stop Local Pi.command"
