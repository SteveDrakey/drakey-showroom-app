#!/bin/bash
# run.sh <name for the pictures> [maestro options]: pictures and what went wrong end up in app/shots
cd "$(dirname "$0")/.." && mkdir -p shots && cd shots || exit 1
look=$1; shift
droid=; command -v adb > /dev/null && [ -n "$ANDROID_HOME" ] && [ "${look%%-*}" = droid ] && droid=1
if [ -n "$droid" ]; then   # a tidy bar at the top, and a phone from here: centimetres
  adb shell cmd locale set-app-locales uk.co.drakey.showroom --locales en-GB
  adb shell settings put global sysui_demo_allowed 1
  adb shell settings put global hide_error_dialogs 1   # the pretend phone's own complaints about being slow, over the top of the app. Ours are looked for below
  for x in "enter" "clock -e hhmm 1000" "battery -e level 100 -e plugged false" "network -e wifi show -e level 4 -e fully true" "network -e mobile show -e datatype none -e level 4 -e fully true" "notifications -e visible false"; do
    adb shell am broadcast -a com.android.systemui.demo -e command $x > /dev/null
  done
fi
[ -n "$droid" ] && adb logcat -G 16M
MAESTRO_DRIVER_STARTUP_TIMEOUT=300000 ~/.maestro/bin/maestro "$@" test -e LOOK="$look" ../.maestro/${FLOW:-look}.yaml 2>&1 | tee -a "$look.txt"
code=${PIPESTATUS[0]}
find ~/.maestro/tests . -name "$look-*.png" -exec cp -n {} . \; 2>/dev/null   # newer versions keep them in their own folder
if [ "$code" != 0 ]; then   # what was on the screen when it stopped, and whether the app crashed
  f=$(find ~/.maestro/tests -name "screenshot*.png" 2>/dev/null | sort | tail -1); [ -n "$f" ] && cp "$f" "$look-stopped.png"
  cp ~/Library/Logs/DiagnosticReports/DrakeyShowroom* . 2>/dev/null
fi
if grep -q "Tap on point" "$look.txt"; then   # tap.yaml tries again: one tap each is right, and where the phone can keep up it has to be
  taps=$(grep -oE "Tap on point \([^)]*\)" "$look.txt" | sort | uniq -c); echo "How many taps each took:
$taps" | tee -a "$look.txt"
  if [ "$look" = droid-own-quick ] && echo "$taps" | grep -qvE "^ *1 "; then echo "A tap was lost" | tee -a "$look.txt"; code=1; fi
fi
if [ -n "$droid" ]; then
  adb exec-out screencap -p > "$look-screen.png"
  adb logcat -d | grep -E "ReactNativeJS|AndroidRuntime|FATAL|Fatal signal|ANR in|showroom" | grep -v "Maestro\|avc: " | cut -c1-400 | tail -400 > "$look-log.txt"
  # a crash counts, even if the taps went on without it
  if grep -qE "FATAL EXCEPTION|Fatal signal.*showroom|ANR in uk.co.drakey" "$look-log.txt"; then echo "The app crashed: $look-log.txt" | tee -a "$look.txt"; code=1; fi
fi
exit "$code"
