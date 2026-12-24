#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
runtime='/Applications/Pi Roam.app/Contents/Resources/runtime'
if [[ -x "$runtime/node/bin/node" ]]; then
    cli=("$runtime/node/bin/node" "$runtime/pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js")
else
    cli=("$HOME/.local/bin/pi-roam")
fi
mkdir -p dist
root=$(mktemp -d "$PWD/dist/stop-test.XXXXXX")
export HOME="$root" TMPDIR="$root"
if [[ ${#cli[@]} == 1 ]]; then
    mkdir -p "$root/.local/bin"
    ln -s "${cli[0]}" "$root/.local/bin/pi-roam"
fi
id="local.pip.$(uuidgen)"
server="$HOME/Library/Application Support/$id/Server"
other="$root/Other"
mkdir -p "$server" "$other"
run() { env -i HOME="$root" TMPDIR="$root" PATH=/usr/bin:/bin:/usr/sbin:/sbin perl -e 'alarm 40; exec @ARGV' "${cli[@]}" "$@"; }
cleanup() {
    for dir in "$server" "$other"; do run stop --wait 3 --dir "$dir" >/dev/null 2>&1 || return; done
    rm -rf "$root"
}
trap cleanup EXIT
swiftc macos/Host/{PippiManifest,PiEndpoint}.swift macos/Pip/LocalPi.swift macos/Tests/DisposablePi.swift -o "$root/disposable"
running() { run status --dir "$1" 2>/dev/null | grep -qx running; }
reject() { if tools/stop-pip.sh "$1" <<< STOP >/dev/null 2>&1; then exit 1; fi; }
reject '../Server'
reject "$id"
"$root/disposable" "${server%/*}" missing
printf '%s\n' "$id" > "$root/local-pi.id"
ln -s "$root/local-pi.id" "$server/.pip-disposable"
reject "$id"
"$root/disposable" "${server%/*}" symlink
otherID="local.pip.$(uuidgen)"
printf '%s\n' "$otherID" > "$other/.pip-disposable"
mkdir "${server%/*}/../$otherID"
ln -s "$other" "${server%/*}/../$otherID/Server"
reject "$otherID"
"$root/disposable" "${server%/*}/../$otherID" linked-server
rm "$server/.pip-disposable"
cp "$root/local-pi.id" "$server/.pip-disposable"
"$root/disposable" "${server%/*}" disposable
cp tools/stop-pip.sh "$root/Stop Local Pi.command"
for dir in "$server" "$other"; do run start --dir "$dir" >/dev/null 2>&1; done
if "$root/Stop Local Pi.command" <<< no >/dev/null; then exit 1; fi
running "$server"
for i in 1 2; do "$root/Stop Local Pi.command" <<< STOP >/dev/null; done
status=$(run status --dir "$server" 2>/dev/null || true)
[[ ${status%%$'\n'*} == "not running" ]]
running "$other"
echo 'PASS: invalid targets refused, cancellation preserved the server, repeated stops left the other Pi running'
