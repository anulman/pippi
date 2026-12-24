#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
ulimit -c 0
run=$(mktemp -d /tmp/pippi-trust.XXXXXXXX)
id=$(uuidgen)
owned=no
cleanup() {
    local status=$?
    trap - EXIT
    trap '' INT TERM HUP
    if [[ $owned = yes ]]; then
        if ! "$run/admit" remove || ! "$run/admit" absent; then
            echo "FAIL: retained test helper at $run/admit for exact cleanup" >&2
            exit 1
        fi
        echo 'PASS installation test key removed'
    fi
    rm -rf "$run"
    exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
printf 'import Foundation\nlet fixtureID = UUID(uuidString: "%s")!\n' "$id" > "$run/Fixture.swift"
swiftc -O -swift-version 6 macos/Pippi/{AppShimRegistry,Router,InstallationIndex,DeviceStore,AppIcon}.swift \
    macos/Loader/Trust.swift macos/InstallationTrust/*.swift \
    integration/trust/Admission.swift "$run/Fixture.swift" -o "$run/admit"
cp integration/trust/fixture.mjs integration/trust/installation.mjs "$run/"
echo "test.pippi.$id" > "$run/host"
"$run/admit" absent
owned=yes
"$run/admit" create
case ${1:---all} in
    --interrupt-test) exit 77 ;;
    --native)
        node=${PIP_NODE:-"$HOME/Library/Application Support/Pi/Install/current/node/bin/node"}
        mkdir "$run/home"
        clang -O2 integration/trust/echo.c -o "$run/view"
        cd "$run"
        env -i HOME="$HOME" PATH=/usr/bin:/bin "$node" fixture.mjs --install
        env -i PATH=/usr/bin:/bin HOME="$run/home" TMPDIR="$run/home" "$node" fixture.mjs --native 3>&1
        ;;
    --all) PIP_TEST_INSTALLATION="$run/fixture.mjs" bash integration/shared/run.sh --all ;;
    *) exit 2 ;;
esac
