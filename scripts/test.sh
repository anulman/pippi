#!/bin/sh
set -eu

home=$(mktemp -d "${TMPDIR:-/tmp}/pippi-test.XXXXXX")
trap 'rm -rf "$home"' EXIT
env -i HOME="$home" TMPDIR="$home" PATH="$PATH" node --test 'integration/*.test.ts'
env -i HOME="$home" TMPDIR="$home" PATH="$PATH" \
  node --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=60000 \
  'plugins/pippi/test/*.test.ts' 'examples/meal-plan/test/*.test.ts'

if [ "$(uname)" = Darwin ]; then
  PIP_NODE="$(node -p 'process.execPath')" tools/remote/check.sh
fi
