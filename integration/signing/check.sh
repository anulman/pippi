#!/bin/bash
# Local signing and upgrade experiment. No installed apps, Pi data or keychain identities.
set -euo pipefail
cd "$(dirname "$0")"
lab=$(mktemp -d)
trap 'rm -rf "$lab"' EXIT

plist() {
    mkdir -p "$1/Contents"
    local file="$1/Contents/Info.plist"
    plutil -create xml1 "$file"
    plutil -insert CFBundleIdentifier -string "$2" "$file"
    plutil -insert CFBundlePackageType -string APPL "$file"
    plutil -insert CFBundleExecutable -string Loader "$file"
}

parent="$lab/Pip.app"
plist "$parent" org.example.pip
mkdir -p "$parent/Contents/Frameworks"
app="$lab/Loader.app"
plist "$app" org.example.pippi.loader
mkdir -p "$app/Contents/MacOS"
exe=Contents/MacOS/Loader
swiftc Loader.swift ../../macos/Loader/{ParentLookup,Trust}.swift -o "$app/$exe"
codesign --force --sign - "$app"

for id in coding notes; do
    mkdir "$lab/$id"
    ditto "$app" "$lab/$id/Loader.app"
    printf '{"parent":{"bundleIdentifier":"org.example.pip"},"appID":"%s"}\n' "$id" > "$lab/$id/manifest.json"
done
(cd "$lab" && shasum -a 256 */manifest.json > checksums)

for release in 1 2; do
    if [[ $release == 2 ]]; then
        mv "$parent" "$lab/Pippi VP Eng.app"
        parent="$lab/Pippi VP Eng.app"
        plist "$lab/Pip.app" org.example.decoy
    fi
    frameworks="$parent/Contents/Frameworks"
    clang -dynamiclib -DRELEASE=$release runtime.c -o "$frameworks/libPippiProbe.dylib"
    for id in coding notes; do
        copy="$lab/$id/Loader.app"
        cmp "$app/$exe" "$copy/$exe"
        codesign --verify --strict "$copy"
        result=$("$copy/$exe")
        echo "$result"
        [[ $result == "$id runtime=$release" ]]
    done
done
(cd "$lab" && shasum -a 256 -c checksums)

# A different parent must not be selected just because it occupies the same path.
plutil -replace CFBundleIdentifier -string org.example.other "$parent/Contents/Info.plist"
if "$lab/coding/Loader.app/$exe" 2> "$lab/error"; then exit 1; fi
grep -F 'wrongParent' "$lab/error"

# Negative control: change only the bundle ID of a disposable copy.
plutil -replace CFBundleIdentifier -string org.example.notes "$app/Contents/Info.plist"
cmp "$app/$exe" "$lab/notes/Loader.app/$exe"
if codesign --verify --strict "$app"; then
    echo 'Unexpected: modified bundle passed verification' >&2
    exit 1
fi
echo 'PASS: changing only Info.plist invalidated the signature despite identical executable bytes.'
