# ECR – Experten für Chaos und Rambazamba

Aufbauspiel: Labor, Prüffeld und Funktionslabor aufbauen, Anlagen und Leute upgraden,
Störungen (Mechanik, Elektrik, IT) beheben. Du bist Schichtmeister Lümmer.

- **Spielen im Browser:** die GitHub-Pages-Adresse dieses Repos (Settings → Pages)
- **Android-APK:** wird mit `android-einfach/build.sh` gebaut und direkt weitergegeben
- **iPhone:** Webseite in Safari öffnen → Teilen → „Zum Home-Bildschirm“

Das Spiel steckt in `web/index.html` und `web/game.js`. Jeder Push auf `main`
veröffentlicht die Webseite neu (`tools/build-web.py` erzeugt `web/` aus `tools/spiel.html`).
