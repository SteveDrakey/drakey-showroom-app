#!/bin/bash
# droid-3d.sh <pages> <phone>: taps through some of the pages with Android's own 3D (droid-3d-<pages>.yaml), and notes what was drawing (Drakey3DView is ours, WebView
# the website's) and how much memory it took. falls: then it's brought down twice with 3D on the screen, as a bad graphics driver would: the third time it has to be
# the website's 3D, in the same place, and what each of them takes is written down
app=uk.co.drakey.showroom
adb install app.apk || exit 1
[ "$2" = pixel_tablet ] && { adb shell wm size 1600x1000; adb shell wm density 200; sleep 5; }   # the same page, in fewer dots: Maestro can't take a picture of more than 4 MB
bash .maestro/run.sh "droid-3d-$1-$2"; code=$?
drawing() { adb shell dumpsys activity top | grep -oE "(Drakey3DView|WebView)[{][^}]*[}]" | sed "s/^/$1: /" | tee -a shots/views.txt; }
memory() {   # the website's 3D is drawn by a second program, so that counts too
  { echo "== $1"; adb shell dumpsys meminfo | sed -n '/by process/,/by OOM/p' | grep -E "drakey|webview|chrom"; adb shell dumpsys meminfo $app | grep -E "Native Heap|TOTAL PSS|Graphics|GL|Java Heap"; } | tee -a shots/memory.txt; }
adb logcat -d > shots/logcat.txt
drawing "after the flow"; memory "after the flow"
adb root > /dev/null; adb wait-for-device; sleep 2
for f in $(adb shell ls /sdcard/Pictures/Drakey*/ 2>/dev/null | tr -d '\r' | tr ' ' '?'); do adb pull "$(adb shell "ls /sdcard/Pictures/Drakey*/$f" | head -1 | tr -d '\r')" "shots/saved-${f//\?/-}"; done
echo "Big files it keeps, and how they start:"; adb shell "cd /data/data/$app; find . -type f -size +100k | grep -v '/app_webview/' | while read f; do echo \$(head -c 4 \$f | od -An -c) \$f; done" | tee shots/kept.txt
if [ "$1" = falls ]; then
  shelf() { adb shell "am start -W -a android.intent.action.VIEW -d 'drakeyshowroom://together?these=chrysler-building,empire-state-building' $app" > /dev/null; sleep "$1"; adb exec-out screencap -p > "shots/$2.png"; drawing "$2"; memory "$2"; }
  adb shell am force-stop $app; shelf 45 falls-1
  adb shell "kill -11 \$(pidof $app)"; sleep 8; shelf 45 falls-2
  adb shell "kill -11 \$(pidof $app)"; sleep 8; shelf 90 falls-3
  # and one picture with nothing left out, however long this phone takes over it
  adb shell pm clear $app > /dev/null; adb shell setprop log.tag.Drakey3D VERBOSE
  for m in willis-tower-colour empire-state-building; do adb shell "am start -W -a android.intent.action.VIEW -d drakeyshowroom://model/$m $app" > /dev/null; sleep 100; adb exec-out screencap -p > "shots/best-$m.png"; done
fi
exit $code
