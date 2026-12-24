#!/bin/bash
# build.sh <simulator id>: compiles the stage on its own, runs it on a simulated iPhone, and leaves the pictures in ./shots
set -eo pipefail
cd "$(dirname "$0")"; id=$1; ios=../../ios; app=Look.app; rm -rf "$app" shots; mkdir -p "$app" shots
node look.mjs "$app/look.json"
cp $ios/Places/*.room "$app/"
cat > "$app/Info.plist" <<X
<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>uk.co.drakey.look</string><key>CFBundleExecutable</key><string>Look</string><key>CFBundleName</key><string>Look</string>
<key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>1</string><key>CFBundleShortVersionString</key><string>1.0</string>
<key>MinimumOSVersion</key><string>18.0</string><key>UILaunchScreen</key><dict/>
<key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/></dict>
</dict></plist>
X
code="$ios/PlaceFile.swift $ios/ModelFile.swift $ios/StageView.swift $ios/CameraPicture.swift $ios/PrintShow.swift $ios/RealView.swift"
# PHONE=1: the camera code isn't in a simulator's build, so check it for a real phone too
if [ -n "$PHONE" ]; then xcrun --sdk iphoneos swiftc -typecheck -swift-version 5 -target arm64-apple-ios18.0 -import-objc-header $ios/DrakeyMesh.h $code; fi & phone=$!; date +%T
sdk=$(xcrun --sdk iphonesimulator --show-sdk-path); arch=$(uname -m)
xcrun clang++ -std=c++17 -O2 -target $arch-apple-ios18.0-simulator -isysroot "$sdk" -c $ios/DrakeyMesh.cpp -o mesh.o
xcrun clang++ -std=c++17 -O2 -target $arch-apple-ios18.0-simulator -isysroot "$sdk" -c $ios/DrakeyPrint.cpp -o print.o
xcrun --sdk iphonesimulator swiftc -O -swift-version 5 -parse-as-library -target $arch-apple-ios18.0-simulator -import-objc-header $ios/DrakeyMesh.h $code Look.swift mesh.o print.o -lc++ -o "$app/Look"
wait $phone; date +%T
codesign -s - "$app"
xcrun simctl bootstatus "$id" -b > /dev/null
date +%T
xcrun simctl install "$id" "$app"
if [[ "$ONLY" = [46] ]]; then xcrun simctl io "$id" recordVideo --codec h264 shots/slides.mp4 > /dev/null 2>&1 & film=$!; sleep 3; fi   # to see the pages slide
xcrun simctl launch "$id" uk.co.drakey.look
docs="$(xcrun simctl get_app_container "$id" uk.co.drakey.look data)/Documents"
# it asks for photos of the screen by name
for _ in $(seq 1200); do
  sleep 0.5; w=$(cat "$docs/want" 2>/dev/null || true)
  if [ -n "$w" ] && [ "$w" != "$(cat "$docs/got" 2>/dev/null || true)" ]; then xcrun simctl io "$id" screenshot "shots/$w.png" > /dev/null 2>&1 || true; cp "$docs/log.txt" shots/ || true; printf %s "$w" > "$docs/got"; fi
  tail -1 "$docs/log.txt" 2>/dev/null | grep -q done && break
done
if [ -n "$film" ]; then kill -INT $film; wait $film || true; avconvert -p Preset960x540 -s shots/slides.mp4 -o shots/film.mp4 && rm shots/slides.mp4 || true; fi   # a tenth the size
date +%T; cp "$docs"/* shots/ || true
xcrun simctl io "$id" screenshot shots/screen.png || true
cp ~/Library/Logs/DiagnosticReports/Look* shots/ 2>/dev/null || true
cat shots/log.txt; tail -1 shots/log.txt | grep -q done
