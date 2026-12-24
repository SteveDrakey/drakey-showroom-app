#!/bin/bash
# droid-3d.sh: taps through the pages with Android's own 3D, and notes what was drawing (StageView is ours, WebView the website's) and how much memory it took
adb install app.apk || exit 1
bash .maestro/run.sh droid-3d-app; code=$?
adb shell dumpsys activity top | grep -oE "(StageView|WebView|Drakey3DView)[{][^}]*[}]" | tee shots/views.txt
adb shell dumpsys meminfo uk.co.drakey.showroom | head -40 > shots/memory.txt
adb logcat -d > shots/logcat.txt
exit $code
