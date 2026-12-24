#!/bin/bash
# Comparison only: does signing two assembled bundles preserve loader bytes?
# No launch, registration, install or developer signing identity.
set -euo pipefail
cd "$(dirname "$0")"
lab=$(mktemp -d)
trap 'rm -rf "$lab"' EXIT
cd "$lab"
mkdir -p Parent.app/Contents/Helpers
loader=Parent.app/Contents/Helpers/Loader
printf 'int main(void) { return 0; }\n' | clang -x c - -o "$loader"
codesign --force --sign - "$loader"

for name in Coding Notes; do
    app="$name.app"
    mkdir -p "$app/Contents/MacOS"
    exe="$app/Contents/MacOS/Loader"
    cp "$loader" "$exe"
    info="$app/Contents/Info.plist"
    plutil -create xml1 "$info"
    plutil -insert CFBundlePackageType -string APPL "$info"
    plutil -insert CFBundleName -string "$name" "$info"
    plutil -insert CFBundleExecutable -string Loader "$info"
    plutil -insert CFBundleIdentifier -string "org.example.pippi.$name" "$info"
    plutil -insert PippiParentBundleIdentifier -string org.example.pip "$info"
    cmp "$loader" "$exe"
    echo "$name: copied loader matches parent helper"
    # Test only: compare against Chromium's per-bundle ad-hoc signing strategy.
    codesign --force --sign - "$app"
    codesign --verify --strict "$app"
done
shasum -a 256 *.app/Contents/MacOS/Loader
if cmp -s Coding.app/Contents/MacOS/Loader Notes.app/Contents/MacOS/Loader; then
    echo 'Unexpected: signed loaders match' >&2
    exit 1
fi
echo 'Both bundles verify, but the installed executables differ.'
