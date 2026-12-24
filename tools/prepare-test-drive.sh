#!/bin/bash
# Development only: a fresh signed launcher with a disposable local Pi, not a replacement executable.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
node=${PIP_NODE:-"$HOME/Library/Application Support/Pi/Install/current/node/bin/node"}
[[ $node = /* && -x $node ]] || { echo 'Set PIP_NODE to an absolute Node 26.15.1+ executable.' >&2; exit 1; }
unset PIP_HOST PIP_TEAM_ID PIP_SIGN_IDENTITY
export PIP_NAME=Pip PIP_BUNDLE_ID="test.pippi.$(uuidgen)"
build=$(tools/build-macos.sh clean)
root=${build#Building in }
app="$root/Pip.app"
codesign --verify --deep --strict "$app"
[[ $(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist") = "$PIP_BUNDLE_ID" ]]
profile="$HOME/Library/Application Support/$PIP_BUNDLE_ID"
server="$profile/Server"
run=$(mktemp -d /tmp/pip-drive.XXXXXX)
trap 'rm -rf "$run"' EXIT
mkdir "$profile"
trap 'rm -rf "$run" "$profile"' EXIT
mkdir "$server" "$server/plugins"
plugin="$app/Contents/Resources/Pippi"
name=$(plutil -extract name raw "$plugin/plugin.json")
[[ $name =~ ^[a-z][a-z0-9.-]*$ ]]
cp -R "$plugin" "$server/plugins/$name"
tools/prepare-pip.sh --seed-meal-plan "$server/plugins"
env -i HOME="$run" TMPDIR="$run" PATH=/usr/bin:/bin:/usr/sbin:/sbin \
  perl -e 'alarm 60; exec @ARGV' "$node" integration/drive/seed.mjs "$server"
cp integration/drive/Start\ Here.txt "$root/"
trap 'rm -rf "$run"' EXIT
printf 'Open: %s\nDisposable profile: %s\n' "$app" "$profile"
