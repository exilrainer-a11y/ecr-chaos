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
  // Im Auto drückt man leicht etwas länger. Ab etwa 0,4 Sekunden ist das für die Webansicht kein Tipp mehr, und es passiert nichts. Hier zählt es trotzdem
  const WAS = "button, a, summary, label, input, .leaflet-marker-icon", name = e => e.title || (e.querySelector("strong") || e).textContent;
  let druck = null, uhr = 0, wischt = false, rollte = -1e3; const bei = (was, f) => addEventListener(was, f, true);
  bei("scroll", () => { if (wischt) rollte = performance.now(); }); // Ein Finger, der die rollende Liste anhält, drückt nichts
  bei("pointerdown", e => {
    clearTimeout(uhr); wischt = false; const ziel = e.isPrimary && performance.now() - rollte > 200 && e.target.closest(WAS);
    druck = ziel ? { um: performance.now(), x: e.clientX, y: e.clientY, ziel, name: name(ziel) } : null;
  });
  bei("pointercancel", () => { druck = null; wischt = true; });
  // Zeichnet die Seite das Gedrückte derweil neu, etwa weil frische Belegung kommt, zählt das Gleiche an derselben Stelle
  const noch = d => { const n = !d.ziel.isConnected && document.elementFromPoint(d.x, d.y)?.closest(WAS); return n && name(n) === d.name ? n : d.ziel; };
  bei("pointerup", e => { const d = druck; if (d && performance.now() - d.um > 350 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 15) uhr = setTimeout(() => { d.fertig = performance.now(); noch(d).click(); }, 120); });
  bei("click", e => { if (!e.isTrusted) return; clearTimeout(uhr); if (druck?.fertig && performance.now() - druck.fertig < 700) { e.preventDefault(); e.stopImmediatePropagation(); } }); // meldet die Webansicht doch noch einen Tipp, zählt er nur einmal
  bei("contextmenu", e => e.preventDefault());
  return { groesse(d) { stufe = Math.max(-3, Math.min(3, stufe + d)); localStorage.setItem("laden-bord", stufe); anpassen(); } };
})();
