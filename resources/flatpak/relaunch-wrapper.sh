#!/bin/sh

# Electron's relaunch helper cannot outlive this Flatpak instance. Keep the
# sandbox alive and start the packaged Electron/Zypak launcher again on request.
export VAPICORE_FLATPAK_LAUNCHER=1
while :; do
    /app/bin/vapicore-launch-once "$@"
    status=$?
    [ "$status" -eq 75 ] || exit "$status"
done
