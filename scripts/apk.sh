#!/bin/bash
# apk.sh <app.apk>: what the Android app asks the phone for, and that the view of your room isn't in it. That's been tried on no real phone yet, so the app has no
# camera permission and none of Google's part for it (modules/drakey-3d/android/build.gradle, DRAKEY_ROOM)
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
"$tools/aapt2" dump badging "$1" | grep -E "^package|sdkVersion|targetSdkVersion|uses-permission|uses-feature|native-code"; ls -la "$1"
bad=$("$tools/aapt2" dump xmltree --file AndroidManifest.xml "$1" | grep -E "permission\.CAMERA|google\.ar\.core")
for f in $(unzip -Z1 "$1" | grep -E "^classes[0-9]*\.dex$|arcore"); do case $f in *.dex) unzip -p "$1" "$f" | grep -qa "com/google/ar/core" && bad="$bad $f has ARCore";; *) bad="$bad $f";; esac; done
[ -z "$bad" ] || { echo "::error::The view of your room is in this app: $bad"; exit 1; }
echo "No camera, and no view of your room"
