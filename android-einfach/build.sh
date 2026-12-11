#!/bin/bash
# Baut ECR-Chaos.apk ohne Android Studio (Ubuntu: apt install aapt apksigner zipalign dalvik-exchange android-sdk-platform-23)
# Für Updates immer denselben Schlüssel (ecr.keystore) verwenden und versionCode im Manifest erhöhen.
set -e
cd "$(dirname "$0")"
AJ=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf build && mkdir -p build/obj build/bin build/assets build/res/drawable build/gen
cp ../web/game.js ../web/icon.svg build/assets/
cp -r ../web/fonts build/assets/
# In der App (file://) die Sicherheitsregel weglassen: Android-WebView erkennt 'self' bei lokalen Dateien nicht zuverlässig
grep -v 'http-equiv="Content-Security-Policy"' ../web/index.html > build/assets/index.html
cp ../web/icon-192.png build/res/drawable/icon.png
cp -r src/* build/gen/
aapt package -f -m -J build/gen -M AndroidManifest.xml -S build/res -I $AJ
javac -source 8 -target 8 -bootclasspath $AJ -d build/obj $(find build/gen -name '*.java')
dalvik-exchange --dex --output=build/bin/classes.dex build/obj
aapt package -f -M AndroidManifest.xml -S build/res -A build/assets -I $AJ -F build/bin/unsigned.apk
(cd build/bin && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 build/bin/unsigned.apk build/bin/aligned.apk
apksigner sign --ks ecr.keystore --ks-pass pass:ecrchaos --key-pass pass:ecrchaos --out ../ECR-Chaos.apk build/bin/aligned.apk
echo "Fertig: ../ECR-Chaos.apk"
