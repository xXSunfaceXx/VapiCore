#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
[[ $(uname -s) == Darwin ]] || { echo "Please run this script on macOS." >&2; exit 2; }
platform=darwin
default_format=dmg
formats=dmg
source scripts/build-unix.sh
