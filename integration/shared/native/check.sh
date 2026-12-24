#!/bin/bash
set -eu
cd "$(dirname "$0")/../../.."
work=$(mktemp -d /tmp/pippi-native.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
clean() { env -i HOME="$work" TMPDIR="$work/" PATH=/usr/bin:/bin "$@"; }
clean swiftc -swift-version 6 -module-cache-path "$work/modules" macos/SharedClient/*.swift integration/shared/native/Check.swift -o "$work/check"
clean "$work/check" "${1:-node_modules/@earendil-works/chord}"
