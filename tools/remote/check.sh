#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
node=${PIP_NODE:-"$HOME/Library/Application Support/Pi/Install/current/node/bin/node"}
[[ -x $node ]] || { echo 'Set PIP_NODE to the absolute path of Node 26.15.1 or newer.' >&2; exit 1; }

umask 077
mkdir -p tools/remote/dist
run=$(mktemp -d "$(pwd -P)/tools/remote/dist/pi.XXXXXX")
trap 'rm -rf "$run"' EXIT
env -i HOME="$run" TMPDIR="$run" PATH=/usr/bin:/bin:/usr/sbin:/sbin \
  perl -e 'alarm 660; exec @ARGV or die $!' "$node" tools/remote/fixture.mjs "$@" 3>&1 >/dev/null 2>&1 &
pid=$!
trap 'trap "" INT TERM HUP; kill -TERM "$pid" 2>/dev/null || true; wait "$pid"; exit' INT TERM HUP
wait "$pid"
echo 'PASS: disposable Pi stopped'
