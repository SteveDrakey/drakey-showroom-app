#!/bin/bash
# look.sh: puts look.apk on the phone that's running, has it touch and photograph itself (Look.kt), and brings back the pictures
cd "$(dirname "$0")"; id=uk.co.drakey.look; mkdir -p shots; date +%T
timeout 120 adb install -r look.apk || exit 1
adb shell settings put global hide_error_dialogs 1   # "Pixel Launcher isn't responding", over the page, takes the touches meant for it
if [ -f ar.apk ]; then   # the view of your room: Google's part of it, and somebody to walk the pretend camera round its pretend room
  timeout 180 adb install -r ar.apk; adb shell pm grant $id android.permission.CAMERA
  E="$ANDROID_HOME/emulator"; adb shell dumpsys media.camera | grep -v "^ *$" | head -60; adb shell getprop | grep -i camera; grep -i camera ~/.android/avd/*/config.ini
  ( sleep 60; while true; do for m in "$E"/resources/macros/*; do echo "$(date +%T) $m"; adb emu automation play "$m"; sleep 25; done; sleep 1; done ) > shots/walk.txt 2>&1 & walk=$!
fi
adb logcat -c; adb logcat > shots/logcat.txt & watch=$!   # as it goes: if the pretend phone falls over, this says how far it got
if [ -n "$CORE" ]; then sudo sysctl -q kernel.core_pattern=/tmp/core.%e; pid=$(pgrep -f qemu-system | head -1); sudo prlimit --core=unlimited --pid "$pid"; echo 0x01 | sudo tee "/proc/$pid/coredump_filter"; fi
if [ -n "$KILLS" ]; then   # brought down with 3D on the screen, as a bad graphics driver would, and started again: does it step down by itself?
  for n in 1 2 3 4; do
    adb shell am instrument -w $ARGS "$id/.Look" & sleep 50
    if [ $n = 1 ]; then echo "killed by the phone's owner"; adb shell am force-stop $id; else echo "falls over"; adb shell run-as $id sh -c "'kill -11 \$(pidof $id)'"; fi; sleep 6; wait $!
  done; adb logcat -d | grep -E " Look " | grep -E "this phone|works|waiting|no 3D"
  echo done > shots/log.txt
else
timeout ${MOST:-900} adb shell am instrument -w $ARGS "$id/.Look" | tee shots/said.txt
fi; date +%T
timeout 60 adb exec-out run-as "$id" tar c -C files shots | tar x
[ -n "$walk" ] && { kill $walk; head -40 shots/walk.txt; }; kill $watch; [ -n "$KILLS" ] && echo done >> shots/log.txt; [ -f shots/log.txt ] && cat shots/log.txt || grep -E " Look " shots/logcat.txt
grep -E "FATAL|Fatal signal|filament|Filament|Drakey3D" shots/logcat.txt | head -60
if ls /tmp/core.* 2>/dev/null; then   # the pretend phone itself fell over: where?
  c=$(ls /tmp/core.* | head -1); sudo chmod a+r "$c"; command -v gdb > /dev/null || sudo apt-get install -y -qq gdb > /dev/null
  gdb -batch -ex "bt 12" -ex "info registers" -ex "p \$xmm4.v4_int32" -ex "p \$xmm7.v4_int32" -ex "x/40i \$rip-120" -ex "x/6i \$rip" "$(ls "$ANDROID_HOME"/emulator/qemu/linux-x86_64/qemu-system-x86_64-headless)" "$c" 2>&1 | grep -v "^\[New\|warning" | tail -90 | tee shots/fell.txt
fi
sudo dmesg | tail -5; ls ~/.android/avd/*/ 2>/dev/null | grep -i crash; timeout 10 adb devices
grep "WRONG" shots/log.txt && exit 1   # something didn't happen, even if it got to the end
tail -1 shots/log.txt | grep -q '^done'
