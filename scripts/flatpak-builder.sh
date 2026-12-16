#!/bin/sh
exec flatpak run --no-documents-portal --share=network --filesystem="$VAPICORE_BUILD_CACHE" \
  --env=FLATPAK_USER_DIR="$FLATPAK_USER_DIR" --command=flatpak-builder org.flatpak.Builder "$@"
