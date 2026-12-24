#!/bin/bash
# run.sh <name for the pictures> [maestro options]: pictures and what went wrong end up in app/shots
cd "$(dirname "$0")/.." && mkdir -p shots && cd shots || exit 1
look=$1; shift
droid=; command -v adb > /dev/null && [ -n "$ANDROID_HOME" ] && [ "${look%%-*}" = droid ] && droid=1
if [ -n "$droid" ]; then   # a tidy bar at the top, and a phone from here: centimetres
  adb shell cmd locale set-app-locales uk.co.drakey.showroom --locales en-GB
  adb shell settings put global sysui_demo_allowed 1
  adb shell settings put global hide_error_dialogs 1   # the pretend phone's own complaints about being slow, over the top of the app. Ours are looked for below
  for x in "enter" "clock -e hhmm 1000" "battery -e level 100 -e plugged false" "network -e wifi show -e level 4 -e fully true" "network -e mobile hide" "notifications -e visible false"; do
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
if [ "$look" = droid-own-quick ]; then
  # Maestro lets go of a tap once the app has dealt with it. On a slow pretend phone that's a second later, which Android takes for a long press. A finger
  # doesn't wait, so here's one: the same two taps through the phone's own touch screen, and both have to work first time
  finger() { adb emu event mouse "$1" "$2" 0 1 > /dev/null; sleep 0.05; adb emu event mouse "$1" "$2" 0 0 > /dev/null; sleep 15; adb exec-out screencap -p > "$look-finger-$3.png"; }
  adb shell am force-stop uk.co.drakey.showroom
  adb shell am start -W -a android.intent.action.VIEW -d drakeyshowroom://concept/example uk.co.drakey.showroom > /dev/null; sleep 90
  adb shell log -t ReactNativeJS "a finger"
  finger 270 912 1; finger 540 1200 2   # above the comment that's already there
  did=$(adb logcat -d | sed -n '/ReactNativeJS.*a finger/,$p' | grep '"touch"' | sed 's/.*ReactNativeJS: //'); echo "The finger's taps:
$did" | tee -a "$look.txt"
  if ! echo "$did" | grep -q '"click".*cgo' || ! echo "$did" | grep -q '"focus".*TEXTAREA' || [ "$(echo "$did" | grep -c pointerdown)" != 2 ]; then echo "A finger's tap was lost" | tee -a "$look.txt"; code=1; fi
fi
if [ -n "$droid" ]; then
  adb exec-out screencap -p > "$look-screen.png"
  adb logcat -d | grep -E "ReactNativeJS|AndroidRuntime|FATAL|Fatal signal|ActivityManager: (ANR in|Reason|Load)|showroom" | grep -v "Maestro\|avc: " | cut -c1-400 | tail -400 > "$look-log.txt"
  # a crash counts, even if the taps went on without it
  if grep -qE "FATAL EXCEPTION|Fatal signal.*showroom|ANR in uk.co.drakey" "$look-log.txt"; then echo "The app crashed or stopped answering: $look-log.txt" | tee -a "$look.txt"; code=1; fi
  if grep -q "ANR in uk.co.drakey" "$look-log.txt"; then   # what it was doing
    adb root > /dev/null; adb wait-for-device; for f in $(adb shell ls /data/anr); do adb shell cat "/data/anr/$f" | grep -A70 '^"main"\|^Subject\|^"mqt\|^"RenderThread\|^"Chrome_InProcGpu' > "$look-$f.txt"; done
  fi
fi
exit "$code"
