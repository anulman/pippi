#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
runtime=${PIP_ROAM_RUNTIME:-'/Applications/Pi Roam.app/Contents/Resources/runtime'}
node=${PIP_NODE:-"$runtime/node/bin/node"}
root=${PI_ROAM_ROOT:-"$runtime/pi-roam/node_modules/@earendil-works/pi-roam"}
[[ -x $node && -f $root/package.json ]]
umask 077
run=$(mktemp -d /tmp/pippi-page.XXXXXX)
trap 'rm -rf "$run"' EXIT
mkdir -p "$run/home" "$run/examples" "$run/integration/shared"
ln -s "$root/../.." "$run/node_modules"
mkdir "$run/plugins"
cp -R plugins/pippi "$run/plugins/"
cp -R client "$run/"
cp -R examples/meal-plan examples/engineering "$run/examples/"
cp -R integration/shared/. "$run/integration/shared/"
cp integration/shared/Page.swift "$run/main.swift"
swiftc -swift-version 6 -module-cache-path "$run/cache" macos/SharedClient/*.swift "$run/main.swift" -o "$run/view"
cp "$run/view" "$run/relay"
if [[ ${1:-} == --all ]]; then
  bash integration/shared/native/check.sh "$root/../chord"
fi
cd "$run"
if [[ -n ${PIP_TEST_INSTALLATION:-} ]]; then
  env -i HOME="$HOME" PATH=/usr/bin:/bin "$node" "$PIP_TEST_INSTALLATION" --install
fi
clean() { env -i HOME="$run/home" TMPDIR="$run/home" PI_ROAM_ROOT="$root" PATH=/usr/bin:/bin:/usr/sbin:/sbin \
  perl -e 'alarm 120; exec @ARGV or die $!' "$node" "$@"; }
if [[ ${1:-} == --all ]]; then
  clean client/build-broker.mjs .
  clean integration/shared/broker.mjs
  clean integration/shared/boot/check.mjs
  clean integration/shared/launch.mjs
  clean integration/shared/host.mjs
  clean integration/shared/assets.mjs
  clean integration/shared/refresh.mjs
fi
clean integration/shared/page.mjs "${PIP_TEST_INSTALLATION:-}" 3>&1 >/dev/null
