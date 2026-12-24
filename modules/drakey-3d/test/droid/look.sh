#!/bin/bash
# look.sh: puts look.apk on the phone that's running, has it touch and photograph itself (Look.kt), and brings back the pictures
cd "$(dirname "$0")"; id=uk.co.drakey.look; mkdir -p shots
adb shell getprop ro.product.cpu.abi; adb install -r look.apk || exit 1
adb logcat -c; adb shell dumpsys SurfaceFlinger | grep -m1 GLES
timeout 1200 adb shell am instrument -w "$id/.Look" | tee shots/said.txt
adb logcat -d > shots/logcat.txt
adb exec-out run-as "$id" tar c -C files shots | tar x
cat shots/log.txt; grep -E "FATAL|Fatal signal|filament|Filament|Drakey3D" shots/logcat.txt | head -60
tail -1 shots/log.txt | grep -q '^done'
