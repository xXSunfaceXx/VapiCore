#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
[[ $(uname -s) == Linux ]] || { echo "Please run this script on Linux." >&2; exit 2; }
platform=linux
default_format=appimage
formats="appimage flatpak tar portable"
source scripts/build-unix.sh
