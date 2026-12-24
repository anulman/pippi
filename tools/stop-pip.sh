#!/bin/bash
set -euo pipefail

refuse() { echo 'Expected the local.pip UUID of a disposable build with its original Server folder.' >&2; exit 2; }
case $# in
    0) IFS= read -r id < "$(dirname "$0")/local-pi.id" || refuse ;;
    1) id=$1 ;;
    *) refuse ;;
esac
[[ $id =~ ^local\.pip\.[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$ ]] || refuse
profile="$HOME/Library/Application Support/$id"
server="$profile/Server"
marker="$server/.pip-disposable"
verify() {
    for dir in "$profile" "$server"; do
        [[ -d $dir && ! -L $dir && -O $dir ]] || refuse
    done
    [[ -f $marker && ! -L $marker && -O $marker ]] || refuse
    IFS= read -r owner < "$marker" || refuse
    [[ $owner == "$id" ]] || refuse
}
verify

printf 'Stop Local Pi for %s?\nThis interrupts its apps, agent work and pending sign-ins. Data stays on disk.\n' "$id"
read -r -p 'Type STOP to confirm: ' answer
[[ $answer == STOP ]] || exit 1
runtime='/Applications/Pi Roam.app/Contents/Resources/runtime'
if [[ -x "$runtime/node/bin/node" ]]; then
    cli=("$runtime/node/bin/node" "$runtime/pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js")
else
    cli=("$HOME/.local/bin/pi-roam")
fi
verify
exec "${cli[@]}" stop --wait 3 --dir "$server"
