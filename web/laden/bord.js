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
  let druck = null, uhr = 0, rollte = -1e3; const bei = (was, f) => addEventListener(was, f, true);
  bei("scroll", () => { rollte = performance.now(); });
  bei("pointerdown", e => { clearTimeout(uhr); druck = e.isPrimary && performance.now() - rollte > 200 ? { um: performance.now(), x: e.clientX, y: e.clientY, ziel: e.target.closest("button, a, summary, label, .leaflet-marker-icon") } : null; });
  bei("pointercancel", () => { druck = null; }); // gewischt
  bei("pointerup", e => { const d = druck; if (d?.ziel && performance.now() - d.um > 350 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 15) uhr = setTimeout(() => { d.fertig = performance.now(); d.ziel.click(); }, 120); });
  bei("click", e => { if (!e.isTrusted) return; clearTimeout(uhr); if (druck?.fertig && performance.now() - druck.fertig < 700) { e.preventDefault(); e.stopImmediatePropagation(); } }); // meldet die Webansicht doch noch einen Tipp, zählt er nur einmal
  bei("contextmenu", e => { if (!e.target.closest("input")) e.preventDefault(); });
  return { groesse(d) { stufe = Math.max(-3, Math.min(3, stufe + d)); localStorage.setItem("laden-bord", stufe); anpassen(); } };
})();
