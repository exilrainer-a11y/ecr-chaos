# ECR – Experten für Chaos und Rambazamba

Aufbauspiel: Labor, Prüffeld und Funktionslabor aufbauen, Anlagen und Leute upgraden,
Störungen (Mechanik, Elektrik, IT) beheben. Du bist Schichtmeister Lümmer.

- **Spielen im Browser:** die GitHub-Pages-Adresse dieses Repos (Settings → Pages)
- **Android-APK:** wird mit `android-einfach/build.sh` gebaut und direkt weitergegeben
- **iPhone:** Webseite in Safari öffnen → Teilen → „Zum Home-Bildschirm“

Das Spiel steckt in `web/index.html` und `web/game.js`. Jeder Push auf `main`
veröffentlicht die Webseite neu (`tools/build-web.py` erzeugt `web/` aus `tools/spiel.html`).

## Buzz lädt (`web/laden/`)

Eigene App neben dem Spiel, erreichbar unter `<Pages-Adresse>/laden/`: Landkarte mit dem günstigsten Preis
der eigenen Ladekarten und Ladeplanung für den ID. Buzz mit Akkustand aus Home Assistant.

- **Preise pflegen:** `web/laden/tarife.js` (Preise, Betreiber, `STAND` anpassen)
- **Autos:** `web/laden/autos.js` (Akku, Verbrauch, Ladezeit; in der App änderbar)
- **Rechenkern:** `web/laden/kern.js`, Tests mit `node --test tools/laden-test.mjs`
- **Daten:** Säulen aus dem Register der Bundesnetzagentur (über Esri Deutschland, CC BY 4.0, nur Deutschland),
  Belegung von MobiData BW (Live-Meldungen der Betreiber, bundesweit, aber nicht für jede Säule),
  Route von OSRM (Ersatz: FOSSGIS), Ortssuche von Photon (Ersatz: Nominatim), Karte von OpenStreetMap,
  Temperatur unterwegs von Open-Meteo (CC BY 4.0, gefragt wird mit auf rund 10 km gerundeten Orten)
- **Vorheizen:** Der Ladeplan rechnet bei Kälte, ob sich das Vorheizen der Batterie vor einer Schnellladesäule lohnt, ab wann es nötig ist und was es kostet
  (`kern.js`, abgeglichen mit veröffentlichten Messungen am ID. Buzz und ID.7). Einschalten muss man es im Auto selbst, VW lässt andere Apps nicht heran
- Karten, Akkustand, letzte Strecken, Zuhause und der Home-Assistant-Zugang liegen nur im Browser des Geräts, nicht im Repo
- Direktlink auf einen Ausschnitt: `<Pages-Adresse>/laden/#51.3127,9.4797,13` (Breite, Länge, Zoom)
- **Spracheingabe:** `web/laden/sprache.js` setzt ein Mikrofon in jedes Ortsfeld und macht aus dem Satz den Ort („Plane die Route nach Erfurt“). Zuhören übernimmt im Browser dessen Spracherkennung, in der Android-App die des Handys, dort ab Fassung 6. Wo es beides nicht gibt, verweist das Feld auf das Mikrofon der Tastatur

### Android-App für den Bildschirm im Auto (`android-laden/`)

Dünne Hülle um dieselbe Webseite, auf dem Handy heißt sie „Buzz lädt Auto“. Android Auto zeigt sie, solange das Auto steht. Die Browser-Version läuft unverändert weiter,
und Änderungen an `web/laden/` kommen ohne neue APK in der App an.

- **Voraussetzung:** Android 15 oder neuer; in Android Auto unter „Entwicklereinstellungen“ die Option „Unbekannte Quellen“
- **Auto-Ansicht:** `web/laden/bord.js` und die Regeln mit `.bord` in `style.css`, nur aktiv, wenn die App sie über die Browserkennung anfordert. Im ID. Buzz hat sie rund 1036 × 482 Bildpunkte Platz
- **Bauen:** `android-laden/build.sh` (Schlüssel und Passwort als Umgebungsvariablen, nie im Repo). Für Updates denselben Schlüssel nehmen und die Fassung an drei Stellen erhöhen: im Manifest, bei `BuzzLaedtApp/` in `MainActivity.java` und als `APP_FASSUNG` in `web/laden/version.js` (der Test vergleicht sie). In einer älteren App weist die Webseite dann auf die neue hin
- **Navigation:** Google Maps läuft auf dem Handy. Auf einem gesperrten Handy verliert es den Auftrag, deshalb weckt `Uebergabe.java` das Handy, fragt nach dem Entsperren und öffnet erst danach die Route. Dann schließt sich die App im Auto und macht Platz
- **Erinnerung ans Vorheizen:** Die Webseite hängt Ort, Zeit und Text an den Link zu Google Maps (`ansageAnhang` in `app.js`). `Vorheizen.java` nimmt den Anhang ab, läuft während der Fahrt als sichtbarer Dienst mit und vergleicht den Standort auf dem Handy mit der Lage der Säule. Vom Handy aus zeigt Google Maps erst die Übersicht, deshalb gilt „gleich beim Losfahren“ dort erst, wenn sich das Handy vom Start entfernt hat. `Ansage.java` spricht über denselben Tonkanal wie eine Navigation
- **Prüfen:** `.github/workflows/laden-app-test.yml` probiert die App auf einem simulierten Handy mit zweitem Bildschirm aus, auch die Übergabe an Google Maps bei gesperrtem Handy. Android Auto selbst gibt es dort nicht
