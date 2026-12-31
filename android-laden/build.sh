#!/bin/bash
# Baut Buzz-laedt.apk ohne Android Studio.
# Ubuntu: apt install default-jdk-headless aapt apksigner zipalign dalvik-exchange curl
#
#   SCHLUESSEL=/pfad/zum/schluessel.p12 PASSWORT=… ./build.sh
#
# Für jedes Update denselben Schlüssel nehmen und versionCode im Manifest erhöhen, sonst lehnt Android es ab.
# Der Schlüssel gehört nie in dieses öffentliche Repo.
# TESTSEITE=http://localhost:8000/laden/ baut eine Testfassung, die statt der veröffentlichten Seite diese Adresse zeigt
# und die Dateien aus dem Ordner test enthält (nachgestellte Spracherkennung).
set -euo pipefail
cd "$(dirname "$0")"
: "${SCHLUESSEL:?Pfad zum Signaturschlüssel fehlt}" "${PASSWORT:?Passwort des Schlüssels fehlt}"
export PASSWORT
AUSGABE=${AUSGABE:-../Buzz-laedt.apk}

# Bausatz von Android 14 zum Übersetzen, vom Robolectric-Projekt (Google) auf Maven Central. Neuere liest aapt2 aus Ubuntu nicht.
VON=https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
SUMME=6be2218c6a53fe3c57bc22ebdc723edcb7270a8a6f187545708aa5c0ed813977
JAR=${ANDROID_JAR:-$HOME/.cache/buzz-laedt/android-14.jar} # ANDROID_JAR: android.jar aus einem vorhandenen Android-SDK
if [ ! -f "$JAR" ]; then
  mkdir -p "$(dirname "$JAR")"; curl -fsSL --retry 3 -o "$JAR.teil" "$VON"
  echo "$SUMME  $JAR.teil" | sha256sum -c --quiet; mv "$JAR.teil" "$JAR"
fi

rm -rf build && mkdir -p build/quelle build/klassen
cp -r src/. build/quelle/ && cp AndroidManifest.xml build/
OPTIONEN=()
if [ -n "${TESTSEITE:-}" ]; then
  sed -i "s#String SEITE = \"[^\"]*\"#String SEITE = \"$TESTSEITE\"#" build/quelle/de/buzzlaedt/app/MainActivity.java
  cp test/*.java build/quelle/de/buzzlaedt/app/
  sed -i 's#^        bord = imAuto();#&\n        Testohr.vorbereiten(this);#' build/quelle/de/buzzlaedt/app/MainActivity.java
  sed -i 's#new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)#new Testohr.Frage(this)#' build/quelle/de/buzzlaedt/app/MainActivity.java
  [ "$(grep -c Testohr build/quelle/de/buzzlaedt/app/MainActivity.java)" = 2 ]
  sed -i -e 's#<application #<application android:usesCleartextTraffic="true" #' \
    -e 's#  </application>#    <service android:name=".Testohr" android:process=":testohr" android:exported="true"><intent-filter><action android:name="android.speech.RecognitionService"/></intent-filter></service>\n&#' build/AndroidManifest.xml
  OPTIONEN+=(--debug-mode)
fi
aapt2 compile --dir res -o build/res.zip
aapt2 link "${OPTIONEN[@]}" -I "$JAR" --manifest build/AndroidManifest.xml --java build/quelle -o build/roh.apk build/res.zip
javac -nowarn -Xlint:-options -encoding UTF-8 --release 8 -classpath "$JAR" -d build/klassen $(find build/quelle -name "*.java")
dalvik-exchange --dex --min-sdk-version=26 --output=build/classes.dex build/klassen
(cd build && aapt add roh.apk classes.dex >/dev/null)
zipalign -f 4 build/roh.apk build/gerade.apk
apksigner sign --ks "$SCHLUESSEL" --ks-pass env:PASSWORT --out "$AUSGABE" build/gerade.apk
rm -f "$AUSGABE.idsig"
echo "Fertig: $AUSGABE"
