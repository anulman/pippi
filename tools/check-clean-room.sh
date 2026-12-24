#!/bin/bash
set -euo pipefail
if [[ $OSTYPE != darwin* || $# != 1 || ${PIP_ROAM_RUNTIME:-} != /* ]]; then
    echo 'Usage on macOS: PIP_ROAM_RUNTIME=/absolute/runtime tools/check-clean-room.sh <revision>' >&2
    exit 2
fi
runtime=$(cd -P "$PIP_ROAM_RUNTIME" && pwd)
if [[ ! -x $runtime/node/bin/node ]]; then
    echo "Missing Pi Node at $runtime/node/bin/node" >&2
    exit 2
fi
npm=$(type -P npm) || { echo 'Install npm separately and put it on PATH.' >&2; exit 2; }
[[ $npm = /* ]] || npm="$PWD/$npm"
cd "$(dirname "$0")/.."
room=$(/usr/bin/mktemp -d /private/tmp/pippi-clean.XXXXXXXX)
trap 'rm -rf "$room"' EXIT
mkdir "$room"/{bin,home,cache,tmp,source}
ln -s "$npm" "$room/bin/npm"

/usr/bin/env -i PATH="$runtime/node/bin:$room/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
    HOME="$room/home" CFFIXED_USER_HOME="$room/home" TMPDIR="$room/tmp/" \
    XDG_CACHE_HOME="$room/cache" CLANG_MODULE_CACHE_PATH="$room/cache/clang" \
    npm_config_cache="$room/cache/npm" npm_config_globalconfig="$room/home/global.npmrc" \
    GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_NO_LAZY_FETCH=1 \
    PIP_ROAM_RUNTIME="$runtime" \
    /bin/bash -euo pipefail -s -- "$1" "$room/source" <<'CHECK'
commit=$(git rev-parse --verify --end-of-options "$1^{commit}")
echo "Checking $commit with $PIP_ROAM_RUNTIME"
git archive --format=tar "$commit" | tar -xf - -C "$2"
cd "$2"
leftovers=$(find . \( -name .git -o -name node_modules \) -print)
if [[ -n $leftovers ]]; then
    echo "Unexpected snapshot contents: $leftovers" >&2
    exit 1
fi
node --version
npm --version
npm run setup
npm run check
npm run check:package
mkdir -p "$HOME/Library/Application Support"
tools/prepare-pip.sh
apps=(dist/Pip-clean.*/Pip.app)
[[ ${#apps[@]} == 1 && -x ${apps[0]}/Contents/MacOS/Pip ]]
id=$(plutil -extract CFBundleIdentifier raw "${apps[0]}/Contents/Info.plist")
[[ $id == local.pip.* && -f "$HOME/Library/Application Support/$id/Server/plugins/meal-plan/plugin.json" ]]
codesign -dv "${apps[0]}" 2>&1 | grep -Fx 'Signature=adhoc'
tools/check-managed-plugins.sh
echo "PASS: prepared $commit with Meal Plan and verified managed upgrades without Git history"
CHECK
