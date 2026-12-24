#!/bin/bash
# droid-3d.sh <phone>: taps through the pages with Android's own 3D, and notes what was drawing (Drakey3DView is ours, WebView the website's) and how much memory it took.
# Then it's brought down twice with 3D on the screen, as a bad graphics driver would: the third time it has to be the website's 3D
app=uk.co.drakey.showroom
adb install app.apk || exit 1
bash .maestro/run.sh "droid-3d-$1"; code=$?
drawing() { adb shell dumpsys activity top | grep -oE "(Drakey3DView|WebView)[{][^}]*[}]" | sed "s/^/$1: /" | tee -a shots/views.txt; }
drawing "after the flow"
adb shell dumpsys meminfo $app | head -40 > shots/memory.txt
adb logcat -d > shots/logcat.txt
if [ "$1" = pixel_7 ]; then
  adb root > /dev/null; adb wait-for-device
  shelf() { adb shell "am start -W -a android.intent.action.VIEW -d 'drakeyshowroom://together?these=chrysler-building,empire-state-building' $app" > /dev/null; sleep "$1"; adb exec-out screencap -p > "shots/$2.png"; drawing "$2"; }
  adb shell am force-stop $app; shelf 45 falls-1
  adb shell "kill -11 \$(pidof $app)"; sleep 8; shelf 45 falls-2
  adb shell "kill -11 \$(pidof $app)"; sleep 8; shelf 90 falls-3
fi
exit $code
