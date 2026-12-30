// Ansicht für den Bildschirm im Auto. Aktiv ist sie nur, wenn die Android-App (Ordner android-laden) die Seite
// bei stehendem Auto über Android Auto zeigt. Im Browser und in der App auf dem Handy tut diese Datei nichts.
window.BORD = /BuzzLaedtBord/.test(navigator.userAgent) && (() => {
  const meta = document.querySelector("meta[name=viewport]"), sicht = window.visualViewport;
  let stufe = +localStorage.getItem("laden-bord") || 0, breite = 0, hoehe = 0;
  document.documentElement.classList.add("bord");
  // Der Bildschirm ist weiter weg als ein Handy: Die Seite wird so vergrößert, dass rund 960 × 540 Punkte darauf passen
  const anpassen = () => {
    const b = sicht.width * sicht.scale, h = sicht.height * sicht.scale; if (!b || !h) return;
    if (Math.abs(b - breite) > 20) { breite = b; hoehe = h; } else if (h > hoehe + 20) hoehe = h; // die Tastatur verkleinert nur die Höhe, das zählt nicht
    const f = +Math.min(4, breite / 620, Math.max(.7, Math.max(1, Math.min(breite / 940, hoehe / 530)) * 1.15 ** stufe)).toFixed(3);
    const neu = `width=${Math.round(breite / f)}, initial-scale=${f}, minimum-scale=${f}, maximum-scale=${f}, user-scalable=no, viewport-fit=cover`;
    if (meta.content !== neu) meta.content = neu;
  };
  sicht.addEventListener("resize", anpassen); addEventListener("resize", anpassen); anpassen();
  return { groesse(d) { stufe = Math.max(-3, Math.min(3, stufe + d)); localStorage.setItem("laden-bord", stufe); anpassen(); } };
})();
