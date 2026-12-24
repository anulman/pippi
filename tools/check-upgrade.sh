#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
unset PIP_SIGN_IDENTITY PIP_TEAM_ID
export PIP_NAME=Pip PIP_BUNDLE_ID="local.pippi.upgrade.$(uuidgen)"
log=$(tools/build-macos.sh lab)
root=${log#Building in }
[[ $root == "$PWD"/dist/Pip-lab.?????? && -d $root ]] || exit 1
trap 'rm -rf "$root"' EXIT
parent="$root/Pip.app"
leaf="$root/Apps/Coding.app"
loader="$leaf/Contents/MacOS/PippiLoader"
inspect() {
    perl -e 'alarm 10; exec @ARGV or die $!' "$loader" --inspect
}
reject() {
    if inspect >"$root/result" 2>&1; then echo "Unexpected success $1" >&2; exit 1; fi
    grep -F "$1" "$root/result"
}
"$parent/Contents/MacOS/Pip" --compose
inspect | grep -F "$PIP_BUNDLE_ID.app.coding"
before=$(shasum -a 256 "$loader")
cp -R "$parent" "$root/Moved.app"
reject ambiguousParents
for name in Moved Incompatible; do
    bundle="$root/$name.app"
    framework="$bundle/Contents/Frameworks/PippiKit.framework"
    if [[ $name == Incompatible ]]; then
        cp -R "$parent" "$bundle"
        plutil -replace PippiKitABI -string 2 "$framework/Resources/Info.plist"
    fi
    codesign --force -s - --options runtime "$framework"
    codesign --force -s - "$bundle"
    codesign --verify --deep --strict "$bundle"
done
swiftc -D PIP_DISTRIBUTION macos/Loader/{Trust,ParentLookup}.swift macos/Tests/TrustTests.swift -o "$root/TrustTests"
"$root/TrustTests" "$root" "$PIP_BUNDLE_ID"
mkdir "$root/archive"
mv "$root/Incompatible.app" "$parent" "$root/archive/"
reject invalidSignature
mv "$root/Moved.app" "$root/archive/"
mv "$root/archive/Pip.app" "$root/Renamed.app"
inspect | grep -F "$PIP_BUNDLE_ID.app.coding"
[[ $(shasum -a 256 "$loader") == "$before" ]]
mkdir -p "$root/elsewhere/Apps"
mv "$leaf" "$root/elsewhere/Apps/"
leaf="$root/elsewhere/Apps/Coding.app"
loader="$leaf/Contents/MacOS/PippiLoader"
plutil -insert PippiParentPath -string "$root/Renamed.app" "$leaf/Contents/Info.plist"
codesign --force -s - "$leaf"
inspect | grep -F "$PIP_BUNDLE_ID.app.coding"
plutil -replace PippiAppIdentifier -string changed "$leaf/Contents/Info.plist"
reject invalidSignature
