# Shared by build-linux.sh and build-macos.sh. Compatible with system Bash 3.2.
usage() {
  printf 'Usage: bash %s [format] [--check | --install]\nFormats: %s (default: %s)\n' "$0" "$formats" "$default_format"
  echo "--check only checks tools. --install offers missing tools before building."
  echo "A build replaces node_modules with npm ci. See BUILDING.md."
}
fail() { echo "$*" >&2; exit 1; }
format=
mode=
for arg in "$@"; do
  case "$arg" in
    --help|-h) usage; exit 0 ;;
    --check|--install) [[ -z "$mode" ]] || { usage >&2; exit 2; }; mode=$arg ;;
    *) [[ -z "$format" && "$arg" =~ ^[a-z]+$ && " $formats " == *" $arg "* ]] || { usage >&2; exit 2; }
       format=$arg ;;
  esac
done
format=${format:-$default_format}
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) fail "Unsupported CPU. See BUILDING.md." ;;
esac
if [[ $platform == darwin && $(/usr/sbin/sysctl -in sysctl.proc_translated 2>/dev/null || true) == 1 ]]; then
  fail "Please build in a native Apple Silicon terminal."
fi
has_node() {
  command -v node >/dev/null && command -v npm >/dev/null &&
    node scripts/check-build-node.cjs "$platform" "$arch" 2>/dev/null &&
    npm --version >/dev/null 2>&1
}
if ! has_node; then
  [[ $mode == --install ]] || fail "Use native Node.js 22.13+ (22.x) or 24+ with npm. Run with --install for a temporary copy."
  [[ -t 0 && -t 1 ]] || fail "Confirm the Node.js download in an interactive terminal."
  for tool in curl tar gzip mktemp; do
    command -v "$tool" >/dev/null || fail "Please install $tool first."
  done
  if command -v sha256sum >/dev/null; then
    hash=(sha256sum)
  elif command -v shasum >/dev/null; then
    hash=(shasum -a 256)
  else
    fail "Please install sha256sum or shasum first."
  fi
  version=v24.24.0
  name="node-$version-$platform-$arch"
  echo "Download $name from nodejs.org and use it temporarily? [y/N]"
  read -r answer && [[ "$answer" =~ ^([yY]|[yY][eE][sS]|[jJ]|[jJ][aA])$ ]] || fail "Cancelled."
  temp_node=$(mktemp -d "${TMPDIR:-/tmp}/vapicore-node.XXXXXXXX")
  trap 'rm -rf -- "$temp_node"' EXIT
  curl --disable --proto '=https' --proto-redir '=https' -fsSL --max-time 300 --max-filesize 120000000 \
    "https://nodejs.org/dist/$version/$name.tar.gz" -o "$temp_node/node.tar.gz"
  checksum=$("${hash[@]}" "$temp_node/node.tar.gz")
  grep -Fxq "${checksum%% *}  $name.tar.gz" scripts/build-node.sha256 || fail "Invalid Node.js checksum."
  tar -xzf "$temp_node/node.tar.gz" -C "$temp_node"
  export PATH="$temp_node/$name/bin:$PATH"
  has_node || fail "Cannot run Node.js. See BUILDING.md."
fi

if [[ $mode == --install ]]; then
  node scripts/build-prerequisites.mjs "$format" --install
else
  node scripts/build-prerequisites.mjs "$format"
fi
[[ $mode != --check ]] || exit 0
echo "Installing project dependencies into node_modules ..."
npm ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund
npm run build:local -- "$format"
