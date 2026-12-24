#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export PIP_BUNDLE_ID="test.pippi.$(uuidgen)"
export PIP_NAME="$PIP_BUNDLE_ID"
unset PIP_HOST PIP_REMOTE_ORIGIN PIP_TEAM_ID PIP_SIGN_IDENTITY
case ${1:-} in
    '') flags=() ;;
    --cold-meal|--cold-widget) flags=(-D COLD_SEED) ;;
    *) echo 'Usage: tools/check-journey.sh [--cold-meal|--cold-widget]' >&2; exit 2 ;;
esac
build=$(tools/build-macos.sh clean)
root=${build#Building in }
[[ $root == "$PWD"/dist/Pip-clean.?????? && -d $root ]] || exit 1
trap 'rm -rf "$root"' EXIT
parent="$root/$PIP_NAME.app"
tools/prepare-pip.sh --seed-meal-plan "$root"
cp -R examples/engineering "$root/engineering"
sources=()
for file in macos/Pip/*.swift; do
    [[ $file == macos/Pip/Launcher.swift ]] || sources+=("$file")
done
swiftc -O ${flags[@]+"${flags[@]}"} macos/Host/*.swift macos/Pippi/*.swift macos/Loader/Trust.swift \
    macos/InstallationTrust/*.swift macos/SharedClient/*.swift "${sources[@]}" \
    macos/PippiKit/Chat.swift macos/Tests/{Journey,WidgetJourney}.swift -o "$root/journey"
exe="$parent/Contents/MacOS/Pip"
if [[ -n ${1:-} ]]; then
    swiftc macos/Host/{PiAccount,PiEndpoint}.swift macos/Tests/Cold.swift -o "$root/cold"
    mv "$exe" "$root/launcher"
fi
mv "$root/journey" "$exe"
codesign --force --sign - "$parent"
codesign --verify --deep --strict "$parent"
if [[ -z ${1:-} ]]; then
    perl -e 'alarm 200; exec @ARGV or die $!' "$exe"
    exit
fi
"$root/cold" preflight "$parent" "$1"
trap '"$root/cold" cleanup "$parent" "$1" && rm -rf "$root" || exit 1' EXIT
perl -e 'alarm 120; exec @ARGV or die $!' "$exe" "$1"
mv -f "$root/launcher" "$exe"
codesign --force --sign - "$parent"
codesign --verify --deep --strict "$parent"
perl -e 'alarm 90; exec @ARGV or die $!' "$root/cold" launch "$parent" "$1"
