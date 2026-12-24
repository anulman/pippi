#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
node=${PIP_NODE:-"$HOME/Library/Application Support/Pi/Install/current/node/bin/node"}
[[ $node = /* && -x $node ]] || { echo 'Set PIP_NODE to the absolute path of Node 26.15.1 or newer.' >&2; exit 1; }
[[ $# = 1 && ($1 = --self-check || $1 = /*) ]] || {
  echo 'usage: integration/journey/run-fixture.sh --self-check | /absolute/path/to/private-empty-directory' >&2
  exit 1
}

umask 077
run=$(mktemp -d /tmp/pip-journey.XXXXXX)
trap 'rm -rf "$run"' EXIT
env -i HOME="$run" TMPDIR="$run" PATH=/usr/bin:/bin:/usr/sbin:/sbin \
  PIP_PLUGIN_ROOT="${PIP_PLUGIN_ROOT:-$PWD/plugins/pippi}" \
  MEAL_PLAN_PLUGIN_ROOT="${MEAL_PLAN_PLUGIN_ROOT:-$PWD/examples/meal-plan}" \
  perl -e 'alarm 200; exec @ARGV or die $!' "$node" integration/journey/fixture.mjs "$1" 3>&1 >/dev/null 2>&1 &
pid=$!
trap 'trap "" INT TERM HUP; kill -TERM "$pid" 2>/dev/null || true; wait "$pid"; exit' INT TERM HUP
wait "$pid"
