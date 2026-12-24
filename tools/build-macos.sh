#!/bin/bash
set -euo pipefail
host=${PIP_HOST:-$(dirname "$0")/../macos/distribution.json}
[[ $host = /* ]] || host="$PWD/$host"
cd "$(dirname "$0")/../macos"
case ${1:-clean} in
    clean)
        host_sources=(Host/{PippiManifest,PiEndpoint,SessionBindings,PiAccount,AppLink}.swift)
        parent_sources=(PippiKit/Chat.swift Pippi/Router.swift Pip/*.swift InstallationTrust/{Launch,Receipt,Issuer}.swift SharedClient/*.swift "${host_sources[@]}" Pippi/{DeviceStore,InstallationIndex,AppIcon}.swift)
        kit_sources=(PippiKit/*.swift SharedClient/*.swift)
        ;;
    lab)
        lab=../integration/macos
        parent_sources=("$lab"/{AppCatalog,Router,Installer,Icon,Hub,Federation,AppReference,RoamApp}.swift "$lab"/{RoutingTests,Lifecycle}.swift)
        kit_sources=("$lab"/Windows.swift "$lab"/RoamApp.swift "$lab"/{Kit,Federation}.swift)
        ;;
    *) echo 'Usage: tools/build-macos.sh [clean|lab]' >&2; exit 2 ;;
esac
name=${PIP_NAME-$(plutil -extract name raw "$host")}
bundle_id=${PIP_BUNDLE_ID-$(plutil -extract bundleIdentifier raw "$host")}
if [[ ! $bundle_id =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]]; then
    echo 'Expected a reverse-DNS bundle identifier, e.g. dev.pippi.pip' >&2
    exit 2
fi
if [[ ! $name =~ [^[:space:]] || $name == *[/:]* || $name == *.[aA][pP][pP] || $name =~ [[:cntrl:]] ]]; then
    echo 'Set PIP_NAME to a nonempty name without a path or .app suffix.' >&2
    exit 2
fi
label=$(plutil -extract label raw "$host")
connection=$(plutil -extract connection raw "$host")
assistant=$(plutil -extract assistant raw "$host")
featured=$(plutil -extract featuredApp raw "$host" 2>/dev/null) || featured=
missing=$(plutil -extract missingLauncherPolicy raw "$host" 2>/dev/null) || missing=keep
if [[ ! $assistant =~ ^[^[:space:][:cntrl:]] || $assistant =~ [[:cntrl:]] || ${#assistant} -gt 128 || ! $connection =~ ^(local|remote)$ || ! $missing =~ ^(hide|keep)$ ||
      -n $featured && ! $featured =~ ^[A-Za-z0-9][A-Za-z0-9.-]{0,255}$ ]]; then
    echo 'Invalid assistant, connection, missingLauncherPolicy or featuredApp in host manifest.' >&2
    exit 2
fi
origin=${PIP_REMOTE_ORIGIN:-}
if [[ -n $origin ]]; then
    if [[ $connection != remote || ! $origin =~ ^https://[A-Za-z0-9.-]+(:[1-9][0-9]{0,4})?/?$ ]]; then
        echo 'PIP_REMOTE_ORIGIN requires a remote host and an HTTPS origin without a path or credentials.' >&2
        exit 2
    fi
    port=${BASH_REMATCH[1]#:}
    if (( port > 65535 )); then echo 'Invalid remote port.' >&2; exit 2; fi
fi
sign=(--force --sign -)
flags=()
isolated=false
if [[ ${1:-clean} == lab ]]; then isolated=true; fi
if [[ -n ${PIP_TEAM_ID+x} || -n ${PIP_SIGN_IDENTITY+x} ]]; then
    if [[ $isolated == true || ! ${PIP_TEAM_ID:-} =~ ^[A-Z0-9]{10}$ || ! ${PIP_SIGN_IDENTITY:-} =~ ^[a-fA-F0-9]{40}$ ]]; then
        echo 'Distribution builds require clean, PIP_TEAM_ID and PIP_SIGN_IDENTITY certificate fingerprint.' >&2
        exit 2
    fi
    flags=(-D PIP_DISTRIBUTION)
    sign=(--force --sign "$PIP_SIGN_IDENTITY" --options runtime --timestamp)
fi
mkdir -p ../dist
out=$(mktemp -d "$(cd ../dist && pwd)/Pip-${1:-clean}.XXXXXX")
echo "Building in $out"
parent="$out/$name.app"
contents="$parent/Contents"
kit="$contents/Frameworks/PippiKit.framework"
version="$kit/Versions/A"
mkdir -p "$version/Resources" "$contents/"{MacOS,Helpers,Resources}
ln -s A "$kit/Versions/Current"
for item in PippiKit Resources; do ln -s "Versions/Current/$item" "$kit/$item"; done

metadata() {
    plutil -create xml1 "$1"
    plutil -insert CFBundleIdentifier -string "$2" "$1"
    plutil -insert CFBundleExecutable -string "$3" "$1"
    plutil -insert CFBundlePackageType -string "$4" "$1"
    plutil -insert CFBundleVersion -string 1 "$1"
}
metadata "$version/Resources/Info.plist" "${bundle_id}.kit" PippiKit FMWK
plutil -insert PippiKitABI -string 1 "$version/Resources/Info.plist"
if [[ $isolated == false ]]; then
    plutil -insert PippiPlugin -string "$(plutil -extract name raw ../plugins/pippi/plugin.json)" "$version/Resources/Info.plist"
fi
swiftc -emit-library "${kit_sources[@]}" -module-name PippiKit -o "$version/PippiKit" \
    -Xlinker -install_name -Xlinker @rpath/PippiKit.framework/Versions/A/PippiKit
codesign "${sign[@]}" "$kit"
policy="$out/Policy.swift"
printf 'let expectedParent = "%s"\nlet isolatedLab = %s\n' "$bundle_id" "$isolated" > "$policy"
if [[ -n ${PIP_TEAM_ID:-} ]]; then
    printf 'let policy = RuntimeTrust.Policy.developerID(team: "%s")\n' "$PIP_TEAM_ID" >> "$policy"
else
    hash=$(shasum -a 256 "$version/PippiKit" | cut -d' ' -f1)
    printf 'let policy = RuntimeTrust.Policy.pinned(sha256: "%s")\n' "$hash" >> "$policy"
fi
swiftc -parse-as-library Loader/{Loader,ParentLookup,Trust}.swift "$policy" -o "$contents/Helpers/PippiLoader"
rm "$policy"
codesign "${sign[@]}" --identifier PippiLoader "$contents/Helpers/PippiLoader"
metadata "$contents/Info.plist" "$bundle_id" Pip APPL
plutil -insert CFBundleName -string "$name" "$contents/Info.plist"
plutil -insert CFBundleDisplayName -string "$name" "$contents/Info.plist"
swiftc Pippi/AppIcon.swift ../tools/PipIcon.swift -o "$out/make-icon"
"$out/make-icon" "$contents/Resources/Pip.icns"
rm "$out/make-icon"
plutil -insert CFBundleIconFile -string Pip.icns "$contents/Info.plist"
if [[ ${1:-clean} == lab ]]; then
    cp "$lab/apps.json" "$contents/Resources/"
else
    plutil -insert PippiConnection -string "$connection" "$contents/Info.plist"
    plutil -insert PippiLabel -string "$label" "$contents/Info.plist"
    plutil -insert PippiMissingLauncherPolicy -string "$missing" "$contents/Info.plist"
    plutil -insert PippiAssistant -string "$assistant" "$contents/Info.plist"
    if [[ -n $origin ]]; then plutil -insert PippiRemoteOrigin -string "$origin" "$contents/Info.plist"; fi
    if [[ -n $featured ]]; then plutil -insert PippiFeaturedApp -string "$featured" "$contents/Info.plist"; fi
    runtime='/Applications/Pi Roam.app/Contents/Resources/runtime'
    if [[ ! -x "$runtime/node/bin/node" ]]; then runtime="$HOME/Library/Application Support/Pi/Install/current"; fi
    runtime=${PIP_ROAM_RUNTIME:-$runtime}
    export PI_ROAM_ROOT=${PI_ROAM_ROOT:-"$runtime/pi-roam/node_modules/@earendil-works/pi-roam"}
    if [[ ! -f "$PI_ROAM_ROOT/package.json" ]]; then PI_ROAM_ROOT="$runtime/node_modules/@earendil-works/pi-roam"; fi
    PI_ROAM_ROOT=$(cd -P "$PI_ROAM_ROOT" && pwd)
    node=${PIP_NODE:-"$runtime/node/bin/node"}
    client="$contents/Resources/Client"
    "$node" ../client/embedded/build.mjs "$client"
    "$node" ../client/build-broker.mjs "$client"
    cp ../client/connect.html "$contents/Resources/"
    mkdir "$contents/Resources/Pippi"
    if [[ $connection == local ]] && root_plugin=$(plutil -extract rootPlugin raw "$host" 2>/dev/null); then
        root_dir=$(dirname "$host")/$root_plugin
        mkdir "$contents/Resources/Root"
        cp "$root_dir"/{README.md,package.json,plugin.json,plugin.ts,persona.ts,server.ts} "$contents/Resources/Root/"
    fi
    if [[ $connection == local ]]; then
        "$node" ../tools/copy-plugin-upgrades.mjs "$host" "$contents/Resources/Upgrades"
    fi
    cp ../plugins/pippi/{access.ts,chat-access.ts,chat-server.ts,chat.module.css,chat.ts,discovery.ts,place.tsx,plugin.json,package.json,launch.ts,plugin.ts,server.ts,web.tsx,worker.ts} "$contents/Resources/Pippi/"
fi
if [[ -n ${PIP_TEAM_ID:-} ]]; then plutil -insert PippiTeamID -string "$PIP_TEAM_ID" "$contents/Info.plist"; fi
swiftc ${flags[@]+"${flags[@]}"} Loader/Trust.swift Pippi/AppShimRegistry.swift "${parent_sources[@]}" -o "$contents/MacOS/Pip"
codesign "${sign[@]}" "$parent"
codesign --verify --deep --strict "$parent"
if [[ -n ${PIP_TEAM_ID:-} ]]; then
    requirement="anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"$PIP_TEAM_ID\""
    codesign --verify -R="$requirement" "$parent" "$kit" "$contents/Helpers/PippiLoader"
fi
