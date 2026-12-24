#!/bin/bash
# look.sh: puts look.apk on the phone that's running, has it touch and photograph itself (Look.kt), and brings back the pictures
cd "$(dirname "$0")"; id=uk.co.drakey.look; mkdir -p shots; date +%T
timeout 120 adb install -r look.apk || exit 1
adb shell settings put global hide_error_dialogs 1   # "Pixel Launcher isn't responding", over the page, takes the touches meant for it
adb logcat -c; adb logcat > shots/logcat.txt & watch=$!   # as it goes: if the pretend phone falls over, this says how far it got
if [ -n "$CORE" ]; then sudo sysctl -q kernel.core_pattern=/tmp/core.%e; pid=$(pgrep -f qemu-system | head -1); sudo prlimit --core=unlimited --pid "$pid"; echo 0x01 | sudo tee "/proc/$pid/coredump_filter"; fi
timeout ${MOST:-900} adb shell am instrument -w $ARGS "$id/.Look" | tee shots/said.txt; date +%T
timeout 60 adb exec-out run-as "$id" tar c -C files shots | tar x
kill $watch; [ -f shots/log.txt ] && cat shots/log.txt || grep -E " Look " shots/logcat.txt
grep -E "FATAL|Fatal signal|filament|Filament|Drakey3D" shots/logcat.txt | head -60
if ls /tmp/core.* 2>/dev/null; then   # the pretend phone itself fell over: where?
  c=$(ls /tmp/core.* | head -1); sudo chmod a+r "$c"; command -v gdb > /dev/null || sudo apt-get install -y -qq gdb > /dev/null
  gdb -batch -ex "bt 12" -ex "info registers" -ex "x/40i \$rip-120" -ex "x/6i \$rip" "$(ls "$ANDROID_HOME"/emulator/qemu/linux-x86_64/qemu-system-x86_64-headless)" "$c" 2>&1 | grep -v "^\[New\|warning" | tail -90 | tee shots/fell.txt
fi
sudo dmesg | tail -5; ls ~/.android/avd/*/ 2>/dev/null | grep -i crash; timeout 10 adb devices
tail -1 shots/log.txt | grep -q '^done'
