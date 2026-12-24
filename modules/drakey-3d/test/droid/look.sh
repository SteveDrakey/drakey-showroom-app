#!/bin/bash
# look.sh: puts look.apk on the phone that's running, has it touch and photograph itself (Look.kt), and brings back the pictures
cd "$(dirname "$0")"; id=uk.co.drakey.look; mkdir -p shots; date +%T
timeout 120 adb install -r look.apk || exit 1
adb logcat -c; adb logcat > shots/logcat.txt & watch=$!   # as it goes: if the pretend phone falls over, this says how far it got
timeout ${MOST:-900} adb shell am instrument -w "$id/.Look" | tee shots/said.txt; date +%T
timeout 60 adb exec-out run-as "$id" tar c -C files shots | tar x
kill $watch; [ -f shots/log.txt ] && cat shots/log.txt || grep -E " Look " shots/logcat.txt
grep -E "FATAL|Fatal signal|filament|Filament|Drakey3D" shots/logcat.txt | head -60
sudo dmesg | tail -5; ls ~/.android/avd/*/ 2>/dev/null | grep -i crash; timeout 10 adb devices
tail -1 shots/log.txt | grep -q '^done'
