#!/bin/bash
# run.sh <name for the pictures> [maestro options]: pictures and what went wrong end up in app/shots
cd "$(dirname "$0")/.." && mkdir -p shots && cd shots || exit 1
look=$1; shift
MAESTRO_DRIVER_STARTUP_TIMEOUT=300000 ~/.maestro/bin/maestro "$@" test -e LOOK="$look" ../.maestro/${FLOW:-look}.yaml 2>&1 | tee -a "$look.txt"
code=${PIPESTATUS[0]}
find ~/.maestro/tests . -name "$look-*.png" -exec cp -n {} . \; 2>/dev/null   # newer versions keep them in their own folder
if [ "$code" != 0 ]; then   # what was on the screen when it stopped, and whether the app crashed
  f=$(find ~/.maestro/tests -name "screenshot*.png" 2>/dev/null | sort | tail -1); [ -n "$f" ] && cp "$f" "$look-stopped.png"
  cp ~/Library/Logs/DiagnosticReports/DrakeyShowroom* . 2>/dev/null
fi
if command -v adb > /dev/null && [ -n "$ANDROID_HOME" ] && [ "${look%%-*}" = droid ]; then
  adb exec-out screencap -p > "$look-screen.png"
  adb logcat -d | grep -E "ReactNativeJS|AndroidRuntime|FATAL|showroom" | tail -150 > "$look-log.txt"
fi
exit "$code"
