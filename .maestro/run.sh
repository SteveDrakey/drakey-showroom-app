#!/bin/bash
# run.sh <name for the pictures> [maestro options]: pictures and what went wrong end up in app/shots
cd "$(dirname "$0")/.." && mkdir -p shots && cd shots || exit 1
look=$1; shift
MAESTRO_DRIVER_STARTUP_TIMEOUT=300000 ~/.maestro/bin/maestro "$@" test -e LOOK="$look" ../.maestro/${FLOW:-look}.yaml 2>&1 | tee "$look.txt"
code=${PIPESTATUS[0]}
find ~/.maestro/tests . -name "$look-*.png" -exec cp -n {} . \; 2>/dev/null   # newer versions keep them in their own folder
if [ "$code" != 0 ] && command -v adb > /dev/null && [ "$look" = android ]; then
  adb exec-out screencap -p > android-stopped.png
  adb logcat -d | grep -E "ReactNativeJS|AndroidRuntime|FATAL|showroom" | tail -80 > android-log.txt
fi
exit "$code"
