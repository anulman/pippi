#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
install="$HOME/Library/Application Support/Pi/Install/current"
node=${PIP_NODE:-"$install/node/bin/node"}
root=${PI_ROAM_ROOT:-"$install/node_modules/@earendil-works/pi-roam"}
[[ $node = /* && -x $node && $root = /* && -f $root/package.json ]]
umask 077
ulimit -c 0
run=$(mktemp -d /tmp/pippi-protected.XXXXXX)
id=$(/usr/bin/uuidgen)
owned=no
cleanup() {
  local status=$?
  trap - EXIT
  trap '' INT TERM HUP
  if [[ $owned = yes ]]; then
    if ! "$run/device" remove || ! "$run/device" absent; then
      echo "FAIL cleanup: Pippi TEST device $id; retained helper $run/device" >&2
      exit 1
    fi
    echo "PASS exact TEST Keychain entry absent after cleanup"
  fi
  rm -rf "$run"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
printf 'import Foundation\nlet fixtureID = UUID(uuidString: "%s")!\n' "$id" > "$run/Fixture.swift"
swiftc -swift-version 6 -module-cache-path "$run/cache" Device.swift "$run/Fixture.swift" \
  ../../../macos/InstallationTrust/InstallationKey.swift -o "$run/device"
mkdir "$run/home"
ln -s "$root/../.." "$run/node_modules"
mkdir -p "$run/client/runtime" "$run/integration/shared"
cp ../../../client/runtime/host.mjs "$run/client/runtime/"
cp -R ../../shared/fixture "$run/integration/shared/"
cp probe.mjs "$run/"
cd "$run"
./device absent
owned=yes
echo "Creating Pippi TEST device $id"
./device create
if [[ ${1:-} = --interrupt-test ]]; then exit 77; fi
env -i NATIVE_HOME="$HOME" HOME="$run/home" TMPDIR="$run/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin \
  perl -e 'alarm 120; exec @ARGV or die $!' "$node" probe.mjs 3>&1 >/dev/null 2>&1
