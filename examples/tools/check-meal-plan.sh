#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
run=$(mktemp -d /tmp/pip-meal.XXXXXX)
export PIP_JOURNEY_DIR="$run/state"
mkdir "$PIP_JOURNEY_DIR"
cleanup() {
    if [[ -n ${pid:-} ]]; then
        touch "$PIP_JOURNEY_DIR/stop"
        wait "$pid" || echo 'Fixture did not exit cleanly' >&2
    fi
    rm -rf "$run"
}
trap cleanup EXIT
swift_test() {
    perl -e 'alarm 80; exec @ARGV' swift test --package-path integration/launcher --scratch-path "$run/build" \
        --filter MealPlanTests "$@"
}
perl -e 'alarm 80; exec @ARGV' swift build --build-tests --package-path integration/launcher --scratch-path "$run/build"
integration/journey/run-fixture.sh "$PIP_JOURNEY_DIR" & pid=$!
for i in {1..200}; do
    [[ ! -s $PIP_JOURNEY_DIR/ready.json ]] || break
    kill -0 "$pid"
    sleep .2
done
[[ -s $PIP_JOURNEY_DIR/ready.json ]] || { echo 'Timed out waiting for Meal Plan' >&2; exit 1; }
swift_test --skip-build
touch "$PIP_JOURNEY_DIR/stop"
worker=$pid
unset pid
wait "$worker"
[[ -f $PIP_JOURNEY_DIR/edited ]] || { echo 'Expected the live edit' >&2; exit 1; }
