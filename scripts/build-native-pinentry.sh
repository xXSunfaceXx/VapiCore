#!/usr/bin/env bash
# Build the same Pinentry frontend as Flatpak against the target OS's window system.
set -eo pipefail
platform=$1
sources=$2
output=$3
patchfile=$4
shift 4
if [[ $platform == win32 ]]; then
  sources=$(cygpath -au "$sources")
  output=$(cygpath -au "$output")
  patchfile=$(cygpath -au "$patchfile")
fi
# Use an MSYS path without spaces for autotools' private build prefix.
if [[ $platform == win32 ]]; then export TMPDIR=/tmp; fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
prefix="$PWD/prefix"
cmake_args=()
while [[ $1 != -- ]]; do cmake_args+=("$1"); shift; done
shift
for name in fltk pinentry libgpg-error libassuan; do
  mkdir "$name"
  tar -xf "$sources/$name.archive" --strip-components=1 -C "$name"
done
patch -d pinentry -p1 -i "$patchfile"
export PATH="$prefix/bin:$PATH"
export PKG_CONFIG_PATH="$prefix/lib/pkgconfig:$prefix/share/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
export CPPFLAGS="-I$prefix/include ${CPPFLAGS:-}"
export LDFLAGS="-L$prefix/lib ${LDFLAGS:-}"
host=()
case "$platform" in
  darwin) export LDFLAGS="$LDFLAGS -Wl,-headerpad_max_install_names" ;;
  win32)
    host=("--host=$(gcc -dumpmachine)")
    export LDFLAGS="$LDFLAGS -static-libgcc -static-libstdc++"
    ;;
esac
for library in libgpg-error libassuan; do
  (
    cd "$library"
    ./configure --prefix="$prefix" "${host[@]}" --disable-shared --enable-static --disable-nls --disable-doc --disable-tests
    make -j4
    make install
  )
done
cmake -S fltk -B fltk-build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$prefix" \
  -DFLTK_BUILD_SHARED_LIBS=OFF -DFLTK_USE_SYSTEM_LIBPNG=OFF -DFLTK_USE_SYSTEM_LIBJPEG=OFF \
  -DFLTK_USE_SYSTEM_ZLIB=OFF "${cmake_args[@]}"
cmake --build fltk-build --parallel 4
cmake --install fltk-build
(
  cd pinentry
  # On Windows the static Assuan and gpg-error libraries require Winsock at the end of the link line.
  if [[ $platform == win32 ]]; then export LIBS="${LIBS:+$LIBS }-lws2_32"; fi
  ./configure --prefix="$prefix" "${host[@]}" "$@"
  # On case-insensitive macOS volumes, -I.. makes VERSION shadow libc++'s <version>.
  if [[ $platform == darwin && VERSION -ef version ]]; then
    mv VERSION "$work/pinentry-version.txt"
  fi
  # Upstream also selects the w32 frontend automatically. Build only the frontend that we ship.
  make -j4 SUBDIRS="secmem pinentry fltk"
)
exe=pinentry
[[ $platform != win32 ]] || exe=pinentry.exe
if [[ $platform == win32 ]]; then
  # libtool can select native DLLs on Windows even where a static archive was requested.
  shopt -s nullglob
  for dll in "$prefix"/bin/*.dll; do cp "$dll" "$output/"; done
fi
strip "pinentry/fltk/pinentry-fltk${exe#pinentry}"
for dep in fltk pinentry libassuan libgpg-error; do
  for notice in "$dep"/COPYING "$dep"/COPYING.LIB; do
    if [[ -f $notice ]]; then cp "$notice" "$output/pinentry-sources/$dep-${notice##*/}"; fi
  done
done
install -m 755 "pinentry/fltk/pinentry-fltk${exe#pinentry}" "$output/$exe"
