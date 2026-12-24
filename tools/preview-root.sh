#!/bin/bash
set -euo pipefail
if [[ $# != 1 || -z ${PUBLIC_NAME:-} || ${PUBLIC_EMAIL:-} != ?*@?* || $PUBLIC_NAME$PUBLIC_EMAIL == *JJ_EMPTY_STRING* ]]; then
    echo 'Supply approved PUBLIC_NAME and PUBLIC_EMAIL and one reviewed Git revision.' >&2
    exit 2
fi
cd "$(dirname "$0")/.."
/usr/bin/env -i PATH=/usr/bin:/bin GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
    GIT_AUTHOR_NAME="$PUBLIC_NAME" GIT_COMMITTER_NAME="$PUBLIC_NAME" \
    GIT_AUTHOR_EMAIL="$PUBLIC_EMAIL" GIT_COMMITTER_EMAIL="$PUBLIC_EMAIL" \
    /bin/bash -euo pipefail -s -- "$1" <<'ROOT'
commit=$(git rev-parse --verify --end-of-options "$1^{commit}")
tree=$(git rev-parse "$commit^{tree}")
repo=$(mktemp -d /private/tmp/pippi-preview.XXXXXXXX)
trap 'rm -rf "$repo"' EXIT
git archive --format=tar "$commit" | tar -xf - -C "$repo"
cd "$repo"
git init -q -b main --template=
git add -f -- .
[[ $(git write-tree) == "$tree" ]] || { echo 'Export changed the reviewed tree.' >&2; exit 1; }
git commit -q -m 'Pippi developer preview' -m "Source snapshot: $commit"
identity="$GIT_AUTHOR_NAME <$GIT_AUTHOR_EMAIL>"
[[ $(git log -1 --format='%an <%ae> %cn <%ce>') == "$identity $identity" ]]
trap - EXIT
echo "Local preview repository: $repo"
ROOT
