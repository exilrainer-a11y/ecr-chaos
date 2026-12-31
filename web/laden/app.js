import { TARIFE, STAND, BETREIBER, OHNE_ROAMING } from "./tarife.js";
import * as K from "./kern.js";
import * as HA from "./ha.js";
import { AUTOS } from "./autos.js";
import * as U from "./umfeld.js";
import { getippt, mikrofone } from "./sprache.js";
import { VERSION, VOM, APP_FASSUNG } from "./version.js";

// Die Android-App gibt sich über die Browserkennung zu erkennen. BORD: Sie zeigt die Seite gerade auf dem Bildschirm im Auto (siehe bord.js)
const FASSUNG = +(navigator.userAgent.match(/BuzzLaedtApp\/(\d+)/)?.[1] || 0), APP = FASSUNG > 0, BORD = window.BORD, ALT = APP && FASSUNG < APP_FASSUNG;
const $ = s => document.querySelector(s), inhalt = $("#inhalt"), blatt = $("#blatt");
const h = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const euro = n => n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const uhr = d => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const dauer = m => m < 60 ? Math.round(m) + " Min." : Math.floor(Math.round(m) / 60) + " Std. " + Math.round(m) % 60 + " Min.";

/* ---------- Gespeichertes (nur auf diesem Gerät) ---------- */
const M = Object.assign({ aktiv: ["adhoc", "enbw-s", "ewe", "adac", "electroverse"], eigene: [], aender: {}, minKw: 50, nurFrei: false, auto: { soc: 80, verbrauch: 24, akku: 77 }, ha: null, haSoc: "",
  strecken: [], zuhause: null, hand: null, fahrt: null, autoId: "buzz", garage: {}, zehn80: null,
  plan: { reserve: 10, ziel: 15, maxSoc: 80, aufschlag: 10, modus: 10, minKw: 100 } }, JSON.parse(localStorage.getItem("laden") || "{}"));
M.plan.maxWeg ??= 5; // km Luftlinie neben der Strecke
M.plan.heizen ??= 1; // Batterie vorheizen: 0 nie, 1 wenn es lohnt, 2 immer
M.nahe ??= []; M.plan.nahe ??= []; // gewünscht an der Säule: wc, essen, hund (Karte und Route getrennt, wie bei der Leistung)
// Direktlink auf einen Kartenausschnitt: #51.3127,9.4797,13
const ausschnitt = location.hash.match(/^#(-?[\d.]+),(-?[\d.]+),(\d+)$/); if (ausschnitt) M.blick = ausschnitt.slice(1).map(Number);
const merke = () => localStorage.setItem("laden", JSON.stringify(M));
const alleKarten = () => [...TARIFE.map(t => M.aender[t.id] ? { ...t, ...M.aender[t.id], angepasst: true } : t), ...M.eigene];
let aktive = []; const ladeKarten = () => { aktive = alleKarten().filter(k => M.aktiv.includes(k.id)); }; ladeKarten();
const art = st => M.minKw === 0 && !st.dc ? "ac" : st.dc ? "dc" : "ac";
const klasse = r => r == null ? "" : r <= .47 ? "gut" : r <= .62 ? "mittel" : "teuer";
const preisZahl = p => (p.teils ? "~" : "") + K.preisText(p.preis);
const fremdText = p => p.teils ? "nur bei EWE-Partnern, vorher in der App prüfen" : "Roaming, vorher prüfen";
const chip = p => p ? `<span class="preis ${klasse(p.rang)}">${preisZahl(p)}</span>` : `<span class="preis">?</span>`;

/* ---------- Dienste ---------- */
const REGISTER = "https://services2.arcgis.com/jUpNdisbWqRpMo35/arcgis/rest/services/Ladesaeulen_in_Deutschland/FeatureServer/0/query";
async function hole(url, opt = {}, ms = 12000) { // wartet nie länger als ms
  const ab = new AbortController(), uhrwerk = setTimeout(() => ab.abort(), ms); opt.signal?.addEventListener("abort", () => ab.abort());
  try {
    const r = await fetch(url, { ...opt, signal: ab.signal });
    if (!r.ok) throw Object.assign(new Error(r.status === 429 ? "Der Dienst ist gerade überlastet. Versuch es in einer Minute noch einmal." : "Der Dienst antwortet nicht (Fehler " + r.status + ")."), { fertig: true });
    return await r.json();
  } catch (e) {
    if (e.fertig || opt.signal?.aborted) throw e;
    throw new Error(!navigator.onLine ? "Keine Verbindung. Bist du online?" : `${new URL(url).hostname} antwortet gerade nicht. Versuch es gleich noch einmal.`);
  } finally { clearTimeout(uhrwerk); }
}
// Umgebung der Säulen (OpenStreetMap über Overpass). Ein Monat Zwischenspeicher, damit der Gemeinschaftsdienst wenig zu tun hat
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
let umfeld = new Map(), umFehler = 0; const umLaeuft = new Map();
try { umfeld = new Map(JSON.parse(localStorage.getItem("laden-umfeld") || "[]").filter(([, [zeit]]) => Date.now() - zeit < 30 * 864e5)); } catch {}
const um = s => umfeld.get(U.ortKey(s))?.[1], hatNahe = (s, was) => was.every(w => um(s)?.[w].length);
async function umfeldFrage(sts) {
  const body = () => new URLSearchParams({ data: U.umFrage(U.umKaesten(sts).map(x => x.k)) });
  for (const url of OVERPASS) try {
    const d = await hole(url, { method: "POST", body: body() }, 28000); if (d.remark && /error|timed out/i.test(d.remark)) throw new Error(d.remark);
    U.zuordnen(sts, d.elements).forEach((x, i) => umfeld.set(U.ortKey(sts[i]), [Date.now(), x]));
    while (umfeld.size > 700) umfeld.delete(umfeld.keys().next().value);
    try { localStorage.setItem("laden-umfeld", JSON.stringify([...umfeld])); } catch { localStorage.removeItem("laden-umfeld"); } return true;
  } catch {}
  umFehler = Date.now(); return false;
}
// Lädt, was noch fehlt: höchstens zwei Anfragen gleichzeitig, keine Säule doppelt. true = alles da
async function umfeldLaden(sts) {
  const fehlt = [...new Map(sts.filter(s => !um(s)).map(s => [U.ortKey(s), s])).values()], neu = fehlt.filter(s => !umLaeuft.has(U.ortKey(s))), warte = new Set(fehlt.map(s => umLaeuft.get(U.ortKey(s))).filter(Boolean));
  const pakete = []; for (let i = 0; i < neu.length; i += 30) pakete.push(neu.slice(i, i + 30));
  const spur = async n => { for (let i = n; i < pakete.length; i += 2) if (!await umfeldFrage(pakete[i])) return; };
  if (neu.length) { const p = Promise.all([spur(0), spur(1)]); neu.forEach(s => umLaeuft.set(U.ortKey(s), p)); p.finally(() => neu.forEach(s => umLaeuft.delete(U.ortKey(s)))); warte.add(p); }
  await Promise.all(warte); return sts.every(um);
}
const meter = m => m < 30 ? "direkt hier" : m + " m";
const umText = s => { const u = um(s); if (!u) return "";
  const w = u.wc[0], e = u.essen[0], d = u.hund[0];
  return [w && (/bei$/.test(w.was) ? `${w.was} ${w.name || "Tankstelle"} ${meter(w.m)}` : `${w.was} ${meter(w.m)}`), e && `${e.was} ${meter(e.m)}`, d && `${d.was} ${meter(d.m)}`].filter(Boolean).join(" · "); };
function umInhalt(s) {
  const u = um(s); if (!u) return `<p class="leise"><small>${Date.now() - umFehler < 6e4 && !umLaeuft.has(U.ortKey(s)) ? "WC, Essen und Hunderunde sind gerade nicht abrufbar" : "WC, Essen und Hunderunde werden gesucht …"}</small></p>`;
  const auf = umOffen.has(U.ortKey(s)), t = umText(s);
  if (!t) return `<p class="leise"><small>WC, Essen, Hunderunde: in der Nähe nichts eingetragen</small></p>`;
  return `<details ${auf ? "open" : ""}><summary>${h(t)}</summary>${Object.entries(U.NAHE).map(([b, [titel]]) => `<h3>${titel}</h3>` + (u[b].map(x => `<a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin=${s.lat},${s.lon}&destination=${x.lat},${x.lon}&travelmode=walking"><span>${h(/bei$/.test(x.was) ? x.was + " " + (x.name || "Tankstelle") : x.name ? x.name + " (" + x.was + ")" : x.was)}${x.zeit || x.kostet ? `<small>${h([x.kostet && "kostenpflichtig", x.zeit].filter(Boolean).join(" · "))}</small>` : ""}</span><b>${meter(x.m)}</b></a>`).join("") || `<p class="leise"><small>nichts eingetragen</small></p>`)).join("")}
    <p class="leise"><small>Aus OpenStreetMap, Luftlinie. Es kann mehr geben, als dort eingetragen ist. „Wohl“ heißt: dort gibt es meist ein WC, eingetragen ist es nicht.</small></p></details>`;
}
const umOffen = new Set(), umFeld = s => `<div class="umfeld" data-um="${U.ortKey(s)}">${umInhalt(s)}</div>`;
function umAnzeige(sts) { // füllt die Felder, sobald die Daten da sind; nach einem Fehler eine Minute Pause
  const male = () => ohneRutschen(() => sts.forEach(s => { document.querySelectorAll(`[data-um="${U.ortKey(s)}"]`).forEach(e => { e.innerHTML = umInhalt(s); e.querySelector("details")?.addEventListener("toggle", x => umOffen[x.target.open ? "add" : "delete"](U.ortKey(s))); }); document.querySelectorAll(`[data-umt="${U.ortKey(s)}"]`).forEach(e => { e.textContent = umText(s); }); }));
  if (Date.now() - umFehler > 6e4 && !sts.every(um)) umfeldLaden(sts).then(male); male();
}
async function register(where, geo, signal) {
  const alle = [];
  for (let seite = 0; seite < 5; seite++) {
    const d = await hole(REGISTER, { method: "POST", signal, body: new URLSearchParams({ where: `Status='In Betrieb' AND ${where}`, ...geo, inSR: 4326, outSR: 4326, spatialRel: "esriSpatialRelIntersects",
      outFields: K.FELDER.join(","), orderByFields: "OBJECTID", resultOffset: seite * 2000, resultRecordCount: 2000, f: "json" }) }, 25000);
    if (d.error) throw new Error("Das Ladesäulenregister antwortet mit einem Fehler.");
    alle.push(...d.features); if (!d.exceededTransferLimit) break;
  }
  return alle;
}
// Kästen [West, Süd, Ost, Nord]; ohne Live-Daten läuft die App normal weiter
const LIVE = "https://api.mobidata-bw.de/geoserver/MobiData-BW/wfs";
async function belegungLaden(sts, kaesten, mitAc) {
  const cql = `(${kaesten.map(k => `BBOX(geometry,${k.map(x => x.toFixed(4)).join(",")},'EPSG:4326')`).join(" OR ")}) AND source<>'bnetza_api'${mitAc ? "" : " AND max_electric_power>=43000"}`;
  try {
    const quellen = hole("https://api.mobidata-bw.de/ocpdb/api/public/v1/sources?limit=200").then(q => Object.fromEntries(q.items.map(x => [x.uid, x.realtime_data_updated_at]))).catch(() => ({}));
    const d = await hole(LIVE + "?" + new URLSearchParams({ service: "WFS", version: "2.0.0", request: "GetFeature", typeNames: "MobiData-BW:charge_points", outputFormat: "application/json", srsName: "EPSG:4326", count: 6000, propertyName: K.LIVE_FELDER.join(","), cql_filter: cql }), {}, 35000);
    K.belege(sts, d.features, await quellen); return true;
  } catch { return false; }
}
// Zwei gleichartige Routendienste: fällt einer aus, übernimmt der andere
let router = ["https://router.project-osrm.org", "https://routing.openstreetmap.de/routed-car"];
async function strecke(pts, form = "false") {
  const pfad = `/route/v1/driving/${pts.map(p => p.map(x => x.toFixed(6)).join(",")).join(";")}?overview=${form}&geometries=geojson${form === "full" ? "&annotations=duration,distance" : ""}`; let d; // Zeiten je Teilstück: für die Stelle, an der das Vorheizen beginnt
  const [eins, zwei] = router;
  try { d = await hole(eins + pfad, {}, 8000); } catch {
    try { d = await hole(zwei + pfad, {}, 12000); router = [zwei, eins]; } catch { d = await hole(eins + pfad, {}, 8000); }
  }
  if (d.code !== "Ok") throw new Error("Für diese Strecke gibt es keine Route."); return d.routes[0];
}
const orte = async (q, signal) => (await hole("https://photon.komoot.io/api/?limit=10&lang=de&q=" + encodeURIComponent(q), { signal })).features.map(f => {
  const p = f.properties, str = [p.street, p.housenumber].filter(Boolean).join(" ");
  return { name: p.name || str || p.city, zusatz: [p.name && str, [p.postcode, p.city].filter(Boolean).join(" "), p.state, p.countrycode !== "DE" && p.country].filter(x => x && x !== p.name).join(", "), lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
});
async function ortSicher(q) { // für die Suche beim Rechnen, mit Ersatzdienst
  try { return (await orte(q))[0]; } catch {
    const o = (await hole("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=de&q=" + encodeURIComponent(q)))[0]; return o && { name: o.name || q, zusatz: o.display_name, lon: +o.lon, lat: +o.lat };
  }
}
let zuletzt = null; // letzter Standort, gilt 3 Minuten
const ortFrei = ja => { if (!!M.ortFrei !== ja) { M.ortFrei = ja; merke(); } }; // merkt sich, ob der Standort freigegeben ist
const standort = (genau = false, geduld = 15000) => new Promise((ok, nein) => {
  if (!genau && zuletzt && Date.now() - zuletzt.um < 18e4) return ok(zuletzt.ort);
  if (!navigator.geolocation) return nein(new Error("Dieses Gerät liefert keinen Standort."));
  // Zwei Uhren: Neuere Browser zählen ihre Zeitgrenze schon, während die Freigabefrage noch offen ist, ältere erst danach
  const uhrwerk = setTimeout(() => nein(new Error(`Dein Standort wurde nicht gefunden. Erlaube ihn ${APP ? "der App" : "im Browser"} oder tippe beim Start einen Ort ein.`)), geduld);
  navigator.geolocation.getCurrentPosition(p => { clearTimeout(uhrwerk); zuletzt = { um: Date.now(), ort: { name: "Mein Standort", lat: p.coords.latitude, lon: p.coords.longitude } }; ortFrei(true); ok(zuletzt.ort); },
    e => { clearTimeout(uhrwerk); if (e.code === 1) ortFrei(false); nein(new Error(e.code === 1 ? "Dein Standort ist nicht freigegeben. " + (BORD ? "Öffne die App auf dem Handy, tippe dort auf das Standort-Symbol und erlaube ihn." : APP ? "Erlaube ihn in den Android-Einstellungen der App oder tippe beim Start einen Ort ein." : "Tippe beim Start stattdessen einen Ort ein.") : "Dein Standort wurde nicht gefunden. Tippe beim Start stattdessen einen Ort ein.")); },
    { enableHighAccuracy: genau || APP, timeout: geduld - 3000, maximumAge: genau ? 5000 : 18e4 });
});

/* ---------- Ortssuche mit Vorschlägen ---------- */
// schnell() liefert Orte, die schon beim Antippen des Feldes angeboten werden
function suchfeld(input, gewaehlt, schnell = () => []) {
  const liste = input.parentElement.querySelector(".vorschlag"); let t, ab, gleich = false; // gleich: Eingabetaste gedrückt, bevor Vorschläge da waren
  const leer = () => { liste.hidden = true; liste.innerHTML = ""; };
  const zeig = (o, nichts = "") => {
    liste.innerHTML = o.map(x => `<button type="button">${h(x.name)}<small>${h(x.zusatz)}</small></button>`).join("") || (nichts && `<button type="button" disabled>${h(nichts)}</button>`); liste.hidden = !liste.innerHTML;
    liste.querySelectorAll("button:not([disabled])").forEach((b, i) => b.onclick = () => { leer(); if (o[i].tun) return o[i].tun(); input.value = o[i].name; gewaehlt(o[i]); });
  };
  const angebot = () => { liste.dataset.schnell = 1; zeig(schnell()); }, nimmErsten = () => { gleich = false; liste.querySelector("button:not([disabled])")?.click(); };
  input.addEventListener("focus", () => { if (liste.hidden) angebot(); });
  input.addEventListener("input", () => {
    clearTimeout(t); ab?.abort(); gleich = false; const q = getippt(input.value.trim()); if (!q) return angebot(); if (q.length < 3) return leer();
    const passend = schnell().filter(x => x.name.toLowerCase().startsWith(q.toLowerCase())); delete liste.dataset.schnell; zeig(passend);
    t = setTimeout(async () => {
      const meins = ab = new AbortController();
      try { const o = await orte(q, meins.signal); if (!meins.signal.aborted && document.activeElement === input) { zeig(K.ohneDoppelte([...passend, ...o]).slice(0, 6), "Nichts gefunden"); if (gleich) nimmErsten(); } }
      catch (e) { if (!meins.signal.aborted) zeig(passend, e.message); }
    }, 300);
  });
  liste.addEventListener("mousedown", e => e.preventDefault()); // Feld behält beim Antippen den Fokus
  input.addEventListener("keydown", e => { if (e.key === "Escape") leer(); if (e.key === "Enter" && !liste.dataset.schnell) { if (liste.hidden) gleich = input.value.trim().length > 2; else nimmErsten(); } });
  input.addEventListener("blur", () => { gleich = false; setTimeout(() => { if (document.activeElement === input) return; clearTimeout(t); ab?.abort(); leer(); }, 250); }); // Ist nur das Fenster gerade nicht vorn, bleibt die Liste stehen
}

/* ---------- Landkarte ---------- */
const karte = L.map("karte", { zoomControl: false, preferCanvas: true }).setView(M.blick?.slice(0, 2) || [51.2, 10.2], M.blick?.[2] || 6);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Säulen: Bundesnetzagentur, Esri Deutschland (CC BY 4.0) · Belegung: MobiData BW, EnBW, Eco-Movement (CC BY 4.0)' }).addTo(karte);
karte.attributionControl.setPrefix("").setPosition("bottomright");
if (BORD) L.control.zoom({ position: "bottomright", zoomInTitle: "Näher heran", zoomOutTitle: "Weiter weg" }).addTo(karte); // nicht jeder Autobildschirm erkennt zwei Finger
const saeulen = L.layerGroup().addTo(karte), weg = L.layerGroup().addTo(karte); let ich;
const pin = (st, text, kl, z = 0, klein = "") => L.marker([st.lat, st.lon], { icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<span class="pin ${kl}">${h(text)}${klein && `<i>${h(klein)}</i>`}</span>` }), zIndexOffset: z, title: st.name, alt: `${st.name} ${text} ${klein}` });
let geladen = null, sicht = [], vonMir = false, offen = null, seite = "karte", abbruch, plan = null;
const mitPreis = st => { const p = K.allePreise(aktive, st, art(st)); return { ...st, preise: p, preis: p[0] || null }; };
const minZoom = () => M.minKw === 0 ? 12 : M.minKw === 50 ? 9 : 8;
let kartenHinweis = "", ortHinweis = "", ortUhr; // warum der Standort fehlt, hat zwölf Sekunden Vorrang
const zeigeHinweis = () => { const t = ortHinweis || kartenHinweis; $("#hinweis").hidden = !t; $("#hinweis").textContent = t; };
const hinweis = t => { kartenHinweis = t || ""; zeigeHinweis(); };
const ortMeldung = t => { clearTimeout(ortUhr); ortHinweis = t; zeigeHinweis(); if (t) ortUhr = setTimeout(ortMeldung, 12000, ""); };

async function aktualisiere() {
  if (seite === "route" && plan) return;
  const zoom = karte.getZoom(); abbruch?.abort();
  if (zoom < minZoom()) { saeulen.clearLayers(); sicht = []; hinweis("Zoom näher heran, um Ladesäulen zu sehen"); if (seite === "karte" && !offen) zeigeListe(); return; }
  const b = karte.getBounds();
  if (!geladen || geladen.kw !== M.minKw || !geladen.b.contains(b)) {
    const g = b.pad(.25), ab = abbruch = new AbortController(); hinweis("Ladesäulen werden geladen …");
    try {
      const f = await register(M.minKw ? `Nennleistung_Ladeeinrichtung__kW_>=${M.minKw}` : "1=1", { geometry: [g.getWest(), g.getSouth(), g.getEast(), g.getNorth()].map(x => x.toFixed(5)).join(","), geometryType: "esriGeometryEnvelope" }, ab.signal);
      geladen = { b: g, kw: M.minKw, sts: K.stationen(f).filter(s => !M.minKw || s.dc >= M.minKw) };
    } catch (e) { if (e.name !== "AbortError") hinweis(e.message); return; }
  }
  hinweis(""); zeichne(); liveKarte(); karteUmfeld();
}
let umStand = ""; // Umgebungsfilter der Karte: laedt, weit (zu viele Säulen), aus (Dienst fehlt)
async function karteUmfeld() {
  const setze = (s, t) => { umStand = s; hinweis(t); zeichne(); };
  if (!M.nahe.length || !geladen) { if (umStand) setze("", ""); return; }
  const g = geladen, b = karte.getBounds(), da = g.sts.filter(s => b.contains([s.lat, s.lon])), fehlt = da.filter(s => !um(s));
  if (!fehlt.length) return setze("", "");
  if (fehlt.length > 120) return setze("weit", "Zoom näher heran, um nach WC, Essen oder Hunderunde zu filtern");
  setze("laedt", "Umgebung der Säulen wird geprüft …"); const ok = await umfeldLaden(da);
  if (seite !== "karte" || g !== geladen || !karte.getBounds().equals(b)) return;
  setze(ok ? "" : "aus", ok ? "" : "WC, Essen und Hunderunde sind gerade nicht abrufbar. Du siehst alle Säulen.");
}
async function liveKarte() { // höchstens einmal je Minute
  const g = geladen; if (!g || Date.now() - (g.live || 0) < 55e3) return; g.live = Date.now();
  g.ok = await belegungLaden(g.sts, [[g.b.getWest(), g.b.getSouth(), g.b.getEast(), g.b.getNorth()]], !g.kw);
  if (g !== geladen || seite !== "karte") return;
  zeichne(); const s = offen && g.sts.find(x => x.id === offen.id); if (s && $("#live")) { offen.live = s.live; ohneRutschen(() => { $("#live").innerHTML = liveZeile(s); }); }
}
// Kurz für Karte und Liste, lang für die Einzelansicht
const LIVEKURZ = { frei: l => `${l.frei}/${l.gesamt} frei`, voll: () => "voll", defekt: () => "gestört" };
const liveKurz = st => { const b = K.belegung(st); return b ? LIVEKURZ[b](st.live) : ""; };
const liveChip = st => { const b = K.belegung(st); return b ? `<b class="live ${b}">${b === "frei" ? `${st.live.frei} von ${st.live.gesamt} frei` : b === "voll" ? "Alle belegt" : "Außer Betrieb"}</b>` : st.live ? `<small class="leise">${standText(st) || "Belegung unbekannt"}</small>` : ""; };
const standText = st => { const l = K.letzterStand(st); return l ? `${h(alter(l.zeit)).replace(/^v/, "V")}: ${l.frei} von ${l.gesamt} frei, neuer Stand fehlt` : ""; };
const warum = st => st.live === undefined ? "Noch keine Antwort vom Dienst." : !st.live ? "Der Betreiber meldet sie für diese Säule nicht." : standText(st) || (st.live.alt ? `Letzte Meldung ${alter(st.live.zeit)}` : "Der Betreiber meldet gerade keinen klaren Stand.");
function liveZeile(st) {
  const l = st.live, b = K.belegung(st);
  if (b) return `${liveChip(st)} <small class="leise">${[l.belegt && l.belegt + " belegt", b !== "defekt" && l.defekt && l.defekt + " gestört", l.unklar && l.unklar + " unklar", "letzte Änderung " + alter(l.zeit)].filter(Boolean).join(" · ")}</small>`;
  return `<small class="leise">${standText(st) || "Belegung unbekannt. " + warum(st)}</small>`;
}
function zeichne() {
  const b = karte.getBounds(), c = karte.getCenter(); // die nächste Säule zählt ab dem eigenen Standort, beim Blick auf eine ganz andere Gegend ab der Kartenmitte
  vonMir = !!zuletzt && Date.now() - zuletzt.um < 6e5 && karte.distance(c, zuletzt.ort) < 15e4;
  sicht = K.reihe((geladen?.sts || []).filter(s => b.contains([s.lat, s.lon])).filter(s => !M.nurFrei || K.belegung(s) === "frei").filter(s => !M.nahe.length || umStand === "aus" || hatNahe(s, M.nahe)).map(mitPreis), vonMir ? zuletzt.ort : { lat: c.lat, lon: c.lng });
  saeulen.clearLayers(); const belegt = new Set();
  sicht.forEach((s, i) => { // günstigste zuerst; wo es eng wird, bleibt für die teureren ein Punkt
    const p = karte.latLngToContainerPoint([s.lat, s.lon]), x = Math.round(p.x / 58), y = Math.round(p.y / 40), eng = [-1, 0, 1].some(d => belegt.has((x + d) + "," + y));
    const farbe = { gut: "#15743f", mittel: "#d9a800", teuer: "#b93a24", "": "#6d7d83" }[K.blockiert(s) ? "" : klasse(s.preis?.rang)];
    const m = eng ? L.circleMarker([s.lat, s.lon], { radius: 6, color: "#fff", weight: 1.5, fillColor: farbe, fillOpacity: K.blockiert(s) ? .45 : 1 })
      : (belegt.add(x + "," + y), pin(s, s.preis ? preisZahl(s.preis) : "?", (K.blockiert(s) ? "zu" : klasse(s.preis?.rang)) + (offen?.id === s.id ? " wahlpin" : ""), 1000 - i, liveKurz(s)));
    m.on("click", () => zeigeStation(s)).addTo(saeulen);
  });
  if (seite === "karte" && !offen) zeigeListe();
}
let zugT; karte.on("moveend", () => { const c = karte.getCenter(); M.blick = [c.lat, c.lng, karte.getZoom()]; merke(); clearTimeout(zugT); zugT = setTimeout(aktualisiere, 350); });

const naheText = was => was.map(w => U.NAHE[w][0]).join(" und ");
const kw = st => st.dc ? st.dc + " kW" : "AC " + st.ac + " kW";
const zeileSt = (s, i, extra = "", weit = "") => `<button class="zeile" data-i="${i}">${chip(s.preis)}<div><strong>${weit && `<span class="km">${weit}</span>`}${h(s.name)}</strong><small>${s.preis ? h(s.preis.karte.name) + (s.preis.teils ? " (nur EWE-Partner)" : s.preis.roaming ? " (Roaming)" : "") : "Kein Preis bekannt"} · ${kw(s)}${extra || " · " + h(s.ort)}</small>${liveChip(s)}<small class="umt" data-umt="${U.ortKey(s)}">${h(umText(s))}</small></div></button>`;
function zeigeListe() {
  const erst = M.aktiv.length === 1 && M.aktiv[0] === "adhoc";
  inhalt.innerHTML = (erst ? `<div class="meldung"><b>Welche Ladekarten hast du?</b><p>Gerade siehst du nur Preise ohne Vertrag.</p><button class="knopf" id="zuKarten">Ladekarten auswählen</button></div>` : "")
    + `<h2 style="margin-top:0">Am günstigsten hier</h2>` + (geladen?.ok === false ? `<p class="meldung">Die Belegung ist gerade nicht abrufbar. Preise und Säulen stimmen trotzdem.</p>` : "") + (sicht.length ? sicht.slice(0, 30).map((s, i) => zeileSt(s, i, "", vonMir ? kmText(Math.max(.1, s.weit)) : "")).join("") : `<p class="leise">${umStand === "laedt" ? "Die Umgebung der Säulen wird gerade geprüft." : umStand === "weit" ? "Für den Filter nach WC, Essen oder Hunderunde sind hier zu viele Säulen." : M.nahe.length ? `Hier ist an keiner Säule ${naheText(M.nahe)} eingetragen.` : M.nurFrei ? "Hier ist gerade keine Säule als frei gemeldet. Schalte „Nur freie“ aus, um alle zu sehen." : "Im Kartenausschnitt sind keine passenden Säulen geladen."} Such einen Ort oder zoom näher heran.</p>`)
    + (M.nurFrei ? `<p class="leise"><small>Säulen ohne aktuelle Belegungsmeldung sind ausgeblendet.</small></p>` : "")
    + `<p class="leise"><small>Preise in € je kWh, Stand ${datumText(STAND)}. Bei „?“, „~“ und „ab“ vor dem Laden in der App nachsehen.${vonMir && sicht.length ? " Kilometer: Luftlinie ab deinem Standort." : ""}</small></p>`;
  const da = sicht; inhalt.querySelectorAll(".zeile").forEach(b => b.onclick = () => { const s = da[b.dataset.i]; karte.panTo([s.lat, s.lon]); zeigeStation(s); });
  const z = $("#zuKarten"); if (z) z.onclick = () => wechsle("tarife");
}
const kmText = x => x.toLocaleString("de-DE", { maximumFractionDigits: x < 10 ? 1 : 0 }) + " km";
const wegText = s => s.off < .1 ? "direkt an der Route" : kmText(s.off) + " neben der Route"; // Luftlinie
const umwegText = s => s.umwegKm < .3 ? "kein Umweg" : `Umweg ${kmText(s.umwegKm)}, ${Math.max(1, Math.round(s.umwegMin))} Min.`;
const datumText = t => t.split("-").reverse().join(".");
const LOS = BORD ? "&dir_action=navigate" : ""; // vom Auto aus startet Google Maps auf dem Handy gleich mit der Führung
const navi = st => `https://www.google.com/maps/dir/?api=1&destination=${st.lat},${st.lon}&travelmode=driving${LOS}`;
function zeigeStation(st) {
  if (blatt.classList.contains("klein")) setzeBlatt(seite === "route" ? "mitte" : "");
  offen = st; const a = art(st), preise = K.allePreise(aktive, st, a), best = preise[0];
  const tipp = K.allePreise(alleKarten().filter(k => !M.aktiv.includes(k.id)), st, a)[0], kwh = M.auto.akku * .6 / (1 - K.VERLUST);
  const offenJetzt = K.istOffen(st, new Date());
  inhalt.innerHTML = `<div class="kopf"><h1>${h(st.name)}</h1><button class="text" id="zu">Schließen</button></div>
    <p>${h(st.adresse)}, ${h(st.ort)}</p><p class="leise">${[st.dc && "Schnellladen bis " + st.dc + " kW", st.ac && "AC bis " + st.ac + " kW"].filter(Boolean).join(" · ")} · ${st.punkte} Ladepunkt${st.punkte === 1 ? "" : "e"}<br>
    ${st.zeiten === "247" ? "Rund um die Uhr offen" : st.zeiten ? (offenJetzt ? "Jetzt offen" : "Jetzt geschlossen") : offenJetzt ? "Öffnungszeiten nicht gemeldet" : "Vermutlich geschlossen (Marktzeiten)"}</p>
    ${st.off != null ? `<p class="leise">${wegText(st)}</p>` : ""}<p id="live">${liveZeile(st)}</p>${umFeld(st)}
    <div class="paar">${seite === "karte" ? `<button class="knopf" id="planHin">Route planen</button>` : ""}<a class="knopf ${seite === "karte" ? "zweit" : ""}" href="${navi(st)}" target="_blank" rel="noopener">Google Maps</a></div>
    <h2>Deine Karten hier</h2>${preise.map(p => `<div class="zeile">${chip(p)}<div><strong>${h(p.karte.name)}</strong><small>20 auf 80 % ${p.preis !== p.rang ? "bis ca." : "ca."} ${euro(kwh * p.rang + p.start)}${p.roaming ? " · " + fremdText(p) : ""}${p.block ? ` · ab ${p.block[1]} Min. ${K.preisText(p.block[0])} €/Min.` : ""}${p.bis ? " · Aktion bis " + datumText(p.bis) : ""}</small></div></div>`).join("") || `<p class="leise">Für ${h(st.betreiber)} ist bei deinen Karten kein Preis hinterlegt. Unter „Ladekarten“ kannst du ihn ergänzen.</p>`}
    ${OHNE_ROAMING.includes(st.op) ? "" : aktive.filter(k => k.nurApp && !preise.some(p => p.karte.id === k.id)).map(k => `<div class="zeile">${chip()}<div><strong>${h(k.name)}</strong><small>Preis je Säule, nur in der App zu sehen</small></div></div>`).join("")}
    ${tipp && (!best || tipp.rang < best.rang - .005) ? `<p class="meldung">Günstiger ginge es mit <b>${h(tipp.karte.name)}</b>: ${K.preisText(tipp.preis)} €/kWh${tipp.karte.gebuehr ? ", dafür " + euro(tipp.karte.gebuehr) + " im Monat" : ", ohne Grundgebühr"}${tipp.karte.hinweis ? " (" + h(tipp.karte.hinweis) + ")" : ""}.</p>` : ""}
`;
  umAnzeige([st]);
  if ($("#planHin")) $("#planHin").onclick = () => planeZu(st);
  inhalt.scrollTop = 0; $("#zu").onclick = () => { offen = null; if (seite === "route") { zeigeRoute(); if (R.nachholen) rechne(false, !!R.unterwegs, plan?.nr === lauf); } else zeichne(); }; if (seite === "karte") zeichne();
}

/* ---------- Route ---------- */
// Von der Karte aus: Route vom Standort zur gewählten Säule. Dort wird ja geladen, also genügt die Reserve bei der Ankunft
function planeZu(st) {
  const { preise, preis, weit, ...saeule } = st;
  R.start = { ...ICH }; R.ziel = { name: st.name, zusatz: `${st.adresse}, ${st.ort}`, lat: st.lat, lon: st.lon, saeule }; R.zielSoc = null; R.ab = null; plan = null; weg.clearLayers();
  wechsle("route"); rechne();
}
const zielSoc = () => R.ziel?.saeule ? R.zielSoc ?? Math.max(5, M.plan.reserve) : M.plan.ziel;
const R = { start: { name: "Mein Standort", ich: true }, ziel: null };
const ICH = { name: "Mein Standort", ich: true };
const heim = () => M.zuhause && { ...M.zuhause, name: "Zu Hause", heim: true };
const HEIM = /^(zu ?hause|nach hause|daheim)$/i;
const alsOrt = o => o.ich ? { ...ICH } : o.heim ? heim() : o; // das Zuhause immer mit der aktuellen Adresse
const kennung = o => o.ich ? "ich" : o.heim ? "heim" : [o.name, o.lat.toFixed(3), o.lon.toFixed(3)].join();
const gleich = (a, b) => kennung(a.von) === kennung(b.von) && kennung(a.nach) === kennung(b.nach);
let heimFuer = null; // Feld, in das ein neu festgelegtes Zuhause gleich eingetragen wird
function merkeStrecke(von, nach) {
  const kurz = o => o.ich ? ICH : o.heim ? { name: "Zu Hause", heim: true } : { name: o.name, zusatz: o.zusatz || "", lat: o.lat, lon: o.lon }, s = { von: kurz(von), nach: kurz(nach) };
  M.strecken = [s, ...M.strecken.filter(x => !gleich(x, s))].slice(0, 8); merke();
}
const schnellwahl = feld => () => {
  const orte = [...new Map(M.strecken.flatMap(s => [s.nach, s.von]).filter(o => !o.ich && !o.heim).map(o => [kennung(o), o])).values()].slice(0, 4);
  return [...(feld === "von" ? [ICH] : []), heim() || { name: "Zu Hause festlegen", zusatz: "Einmal die Adresse eintragen", tun: () => { heimFuer = feld; $("#heim").open = true; $("#heimOrt").focus(); $("#heim").scrollIntoView({ block: "center" }); if (BORD) $("#heimOrt").click(); } }, ...orte];
};
const MODI = [[2, "Günstig"], [10, "Ausgewogen"], [35, "Schnell"]];
const wahl = (id, werte, akt) => `<div class="wahl" id="${id}" role="group">${werte.map(([w, t]) => `<button type="button" data-w="${w}" aria-pressed="${w === akt}">${t}</button>`).join("")}</div>`;
const amWahl = (id, f) => $("#" + id).querySelectorAll("button").forEach(b => b.onclick = () => { $("#" + id).querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); f(+b.dataset.w); });
const mehrwahl = (id, an) => `<div class="wahl" id="${id}" role="group" aria-label="In der Nähe der Säule">${Object.entries(U.NAHE).map(([w, [t]]) => `<button type="button" data-w="${w}" aria-pressed="${an.includes(w)}">${t}</button>`).join("")}</div>`;
const amMehr = (id, f) => $("#" + id).querySelectorAll("button").forEach(b => b.onclick = () => { b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"); f([...$("#" + id).querySelectorAll("[aria-pressed=true]")].map(x => x.dataset.w)); });
const lokalZeit = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
// Gewähltes Auto. Home Assistant zählt beim Buzz von selbst, bei anderen Autos erst mit gewähltem Sensor
const auto = () => AUTOS.find(x => x.id === M.autoId) || AUTOS[0], istBuzz = () => auto().id === "buzz";
const kurz = () => istBuzz() ? "Buzz" : "Auto", haAktiv = () => !!(M.ha && (istBuzz() || M.haSoc));
const zehn80 = () => istBuzz() ? null : M.zehn80 || auto().min;
function waehleAuto(id) { // jedes Auto behält seine eigenen Werte
  if (id === auto().id) return;
  M.garage[auto().id] = { auto: M.auto, haSoc: M.haSoc, zehn80: M.zehn80 };
  M.autoId = id; const a = auto(), g = M.garage[id];
  M.auto = g?.auto || { soc: 80, akku: a.akku, verbrauch: a.verbrauch }; M.haSoc = g?.haSoc || ""; M.zehn80 = g?.zehn80 || null; M.hand = null;
  if (a.kw <= 60 && M.plan.minKw > 50) M.plan.minKw = 50; // mehr nutzt diesem Auto nichts
  haFehler = ""; plan = null; R.key = null; lauf++; weg.clearLayers(); merke(); leisteAuto(); zeigeAuto(); liesAuto();
}
// Ein von Hand eingetragener Akkustand gilt, bis das Auto etwas Neueres meldet, höchstens 2 Stunden
const handGilt = () => !!(haAktiv() && M.hand && Date.now() - M.hand.um < 72e5 && !(new Date(M.auto.zeit) > M.hand.um));
const akkuJetzt = () => handGilt() ? M.hand.soc : M.auto.soc;
const setzeAkku = soc => { if (haAktiv()) M.hand = { soc, um: Date.now() }; else M.auto.soc = soc; merke(); leisteAuto(); };
const autoZeile = () => `${istBuzz() ? "ID. Buzz" : h(auto().name)} mit <b>${akkuJetzt()} %</b>${handGilt() ? " (von Hand eingetragen)" : haAktiv() ? (M.auto.zeit ? " · Stand " + alter(M.auto.zeit) : "") : " (von Hand eingetragen)"}`;
// Temperaturen fürs Vorheizen. Außen zählt zwölf Stunden lang der Wert von Hand, sonst die Vorhersage für unterwegs, sonst Home Assistant
const heizt = () => !!auto().heizt, luftVonHand = () => R.luft && Date.now() - R.luft.um < 432e5 ? R.luft.t : null, luftVonSelbst = () => R.wetter?.luft ?? (haAktiv() ? M.auto.luft ?? null : null), luft = () => luftVonHand() ?? luftVonSelbst();
function batterieBei(ab) { // bei der Abfahrt: Seit der letzten Meldung des Autos gleicht sie sich an die Luft an. Ohne Meldung stand das Auto wohl zwölf Stunden draußen
  const l = luft(), zeit = haAktiv() && M.auto.batterie != null ? +new Date(M.auto.zeit) : NaN; if (!heizt() || l == null) return null;
  const drum = luftVonHand() ?? (R.wetter?.start ? K.tempMittel(R.wetter.start, zeit < ab ? zeit : zeit ? ab : ab - 432e5, ab) : null) ?? l;
  return zeit ? K.geparkt(M.auto.batterie, drum, Math.max(0, ab - zeit) / 6e4) : drum;
}
// Vorhersage beim Losfahren, nach einer und nach zwei Stunden (Open-Meteo). Die Orte gehen nur auf rund 10 km genau hinaus. Ohne Antwort geht es ohne sie weiter
async function wetter(ab) {
  const min = R.r.duration / 60, wann = [0, 60, 120].map(x => Math.min(x, min)), orte = wann.map(x => K.punktBei(R.voll, R.cumVoll, x / min * R.laenge)), tage = Math.max(1, Math.ceil((ab - Date.now()) / 864e5) + 2); if (tage > 16) return {};
  const d = await hole(`https://api.open-meteo.com/v1/forecast?latitude=${orte.map(o => o[1].toFixed(1))}&longitude=${orte.map(o => o[0].toFixed(1))}&hourly=temperature_2m&timeformat=unixtime&past_days=1&forecast_days=${tage}`, {}, 5000);
  const t = d.map((x, i) => K.tempMittel(x.hourly, +ab + wann[i] * 6e4)); return t.includes(null) ? {} : { luft: t.reduce((a, x) => a + x, 0) / t.length, start: d[0].hourly };
}
const grad = t => String(Math.round(t)).replace("-", "−") + "\u00a0°C";
const alter = z => { const m = (Date.now() - new Date(z)) / 6e4; return !(m >= 0) ? "unbekannt" : m < 2 ? "gerade eben" : m < 90 ? `vor ${Math.round(m)} Min.` : m < 2880 ? `vor ${Math.round(m / 60)} Std.` : `vor ${Math.round(m / 1440)} Tagen`; };

function zeigeRoute(meldung) {
  offen = null;
  const ziel = fahrtziel(), auf = !!$("#reserven")?.open;
  inhalt.innerHTML = `<h1>Ladeplan</h1>${ziel ? `<button type="button" class="knopf" id="neuAb">Ab hier neu planen<small>Ziel ${h(ziel.name)}</small></button><div id="neuFrage"></div>` : ""}<form id="rf" autocomplete="off">
    <div class="feld"><label for="von">Start</label><input id="von" type="search" value="${h(R.start?.name)}"><div class="vorschlag" hidden></div></div>
    <div class="feld"><label for="nach">Ziel</label><input id="nach" type="search" placeholder="Ort oder Adresse" value="${h(R.ziel?.name || "")}"><div class="vorschlag" hidden></div></div>
    ${M.strecken.length ? `<details id="alte" ${plan || R.ziel ? "" : "open"}><summary>Letzte Strecken</summary>${M.strecken.map((s, i) => `<div class="strecke"><button type="button" data-i="${i}">${h(s.von.name)} – ${h(s.nach.name)}<small>${h(s.nach.zusatz || s.von.zusatz || "")}</small></button><button type="button" class="weg" data-i="${i}" aria-label="${h(s.von.name)} – ${h(s.nach.name)} löschen">×</button></div>`).join("")}</details>` : ""}
    <details id="heim"><summary>${M.zuhause ? "Zu Hause ändern" : "Zu Hause festlegen"}</summary><div class="feld"><label for="heimOrt">Adresse</label><input id="heimOrt" type="search" placeholder="Straße, Hausnummer, Ort"><div class="vorschlag" hidden></div></div>
      <p class="leise" id="heimText"><small>${M.zuhause ? h(M.zuhause.zusatz) + ". " : ""}Wird nur auf diesem Gerät gespeichert.</small></p>${M.zuhause ? `<button type="button" class="text" id="heimWeg">Zu Hause löschen</button>` : ""}</details>
    <p>${autoZeile()}</p>${wahl("modus", MODI, M.plan.modus)}
    <p class="leise" style="margin:12px 0 4px">Nur Säulen mit mindestens</p>${wahl("routeKw", [[50, "50 kW"], [100, "100 kW"], [150, "150 kW"], [300, "300 kW"]], M.plan.minKw)}
    <p class="leise" style="margin:12px 0 4px">Zu Fuß von der Säule erreichbar</p>${mehrwahl("routeNahe", M.plan.nahe)}
    <p class="leise" style="margin:12px 0 4px">Höchstens von der Route entfernt</p>${wahl("routeWeg", [[1, "1 km"], [2, "2 km"], [5, "5 km"], [10, "10 km"]], M.plan.maxWeg)}
    <p class="leise" style="margin:12px 0 4px">Ladestopps</p>${wahl("routeLive", [[0, "Alle Säulen"], [1, "Nur mit Belegungsanzeige"]], M.plan.nurLive ? 1 : 0)}
    ${heizt() ? `<p class="leise" style="margin:12px 0 4px">Batterie vor dem Schnellladen heizen</p>${wahl("routeHeizen", [[1, "Wenn es lohnt"], [2, "Immer"], [0, "Nie"]], M.plan.heizen)}<small class="leise">Mit Google Maps heizt der ${kurz()} nicht von selbst. Der Plan sagt dir, wann du es einschaltest.</small>` : ""}
    <label for="p-ziel" class="regler">Am Ziel noch im Akku<b id="zielwert">${zielSoc()} %</b></label><input type="range" id="p-ziel" min="5" max="80" step="5" value="${zielSoc()}">
    <details id="reserven" ${auf ? "open" : ""}><summary>Abfahrt und Reserven</summary><label>Abfahrt<input id="ab" type="datetime-local" value="${R.ab ? lokalZeit(R.ab) : ""}"></label><small class="leise">Leer lassen für jetzt</small>${heizt() ? `<label for="p-luft" class="regler">Außentemperatur<b id="luftwert"></b></label><input type="range" id="p-luft" min="-20" max="30" step="1"><div id="luftText"></div>` : ""}<div class="paar">
      ${[["soc", "Akku beim Start (%)", akkuJetzt()], ["reserve", "Unterwegs mindestens (%)", M.plan.reserve], ["maxSoc", "Laden höchstens bis (%)", M.plan.maxSoc], ["aufschlag", "Autobahn-Aufschlag (%)", M.plan.aufschlag]].map(([k, t, v]) => `<label>${t}<input type="number" inputmode="numeric" id="p-${k}" value="${v}" min="0" max="100"></label>`).join("")}</div></details>
    <button class="knopf" id="los">Ladestopps suchen</button></form><div id="erg" aria-live="polite"></div>`;
  const gleichLos = () => { if (BORD && $("#nach").value) $("#rf").requestSubmit(); }; // im Auto ohne Umweg über den Knopf ganz unten im Formular
  suchfeld($("#von"), o => { R.start = o; gleichLos(); }, schnellwahl("von")); suchfeld($("#nach"), o => { R.ziel = o; gleichLos(); }, schnellwahl("nach"));
  suchfeld($("#heimOrt"), o => {
    M.zuhause = { lat: o.lat, lon: o.lon, zusatz: [o.name, o.zusatz].filter(Boolean).join(", "), hand: true }; merke();
    if (heimFuer === "von") R.start = heim(); else if (heimFuer === "nach") R.ziel = heim(); heimFuer = null; const nach = $("#nach").value, von = $("#von").value; zeigeRoute();
    if (R.ziel?.heim !== true) $("#nach").value = nach; if (R.start?.heim !== true) $("#von").value = von;
  });
  $("#heimOrt").addEventListener("keydown", e => { if (e.key === "Enter") e.preventDefault(); });
  if (M.zuhause) $("#heimWeg").onclick = () => { M.zuhause = null; M.strecken = M.strecken.filter(s => !s.von.heim && !s.nach.heim); if (R.start?.heim) R.start = { ...ICH }; if (R.ziel?.heim) R.ziel = null; merke(); zeigeRoute(); };
  inhalt.querySelectorAll(".strecke button").forEach(b => b.onclick = () => {
    const s = M.strecken[b.dataset.i];
    if (b.className === "weg") { M.strecken.splice(b.dataset.i, 1); merke(); zeigeRoute(); if ($("#alte")) $("#alte").open = true; return; }
    R.start = alsOrt(s.von); R.ziel = alsOrt(s.nach); plan = null; weg.clearLayers(); zeigeRoute(); rechne();
  });
  if (ziel) $("#neuAb").onclick = abHier;
  $("#von").onfocus = e => e.target.select();
  amWahl("modus", w => { M.plan.modus = w; merke(); neuRechnen(); });
  amWahl("routeKw", w => { M.plan.minKw = w; merke(); neuRechnen(); });
  amMehr("routeNahe", w => { M.plan.nahe = w; merke(); neuRechnen(); });
  amWahl("routeWeg", w => { M.plan.maxWeg = w; merke(); neuRechnen(); });
  amWahl("routeLive", w => { M.plan.nurLive = !!w; merke(); neuRechnen(); });
  if (heizt()) {
    amWahl("routeHeizen", w => { M.plan.heizen = w; merke(); neuRechnen(); });
    maleLuft(); $("#p-luft").oninput = e => { $("#luftwert").textContent = grad(e.target.value); };
    $("#p-luft").onchange = e => { R.luft = { t: e.target.valueAsNumber, um: Date.now() }; maleLuft(); neuRechnen(); };
  }
  $("#p-ziel").oninput = e => { $("#zielwert").textContent = e.target.value + " %"; };
  $("#p-ziel").onchange = e => { if (R.ziel?.saeule) R.zielSoc = e.target.valueAsNumber; else M.plan.ziel = e.target.valueAsNumber; merke(); neuRechnen(); };
  $("#rf").onsubmit = e => { e.preventDefault(); document.activeElement.blur(); rechne(); }; // die Tastatur soll nicht über Karte und Plan stehen bleiben
  if (meldung) $("#erg").innerHTML = `<p class="meldung fehler">${h(meldung)}</p>`; else if (plan) zeigePlan();
}
function maleLuft() {
  const l = luft(), s = luftVonSelbst(), akku = haAktiv() && M.auto.batterie != null ? `. Akku zuletzt ${grad(M.auto.batterie)}, ${alter(M.auto.zeit)}` : "";
  $("#luftwert").textContent = l == null ? "noch unbekannt" : grad(l); $("#p-luft").value = Math.round(l ?? 5);
  $("#luftText").innerHTML = luftVonHand() != null ? `<button type="button" class="text" id="luftAuto">Wieder automatisch${s == null ? "" : ` (${grad(s)})`}</button>`
    : `<small class="leise">${R.wetter?.luft != null ? `Vorhersage für unterwegs von <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>` : l != null ? "Aus Home Assistant" : R.wetter ? "Die Wettervorhersage ist gerade nicht abrufbar. Stell ein, wie kalt es ist" : "Kommt beim Planen aus der Wettervorhersage"}${akku}</small>`;
  if ($("#luftAuto")) $("#luftAuto").onclick = () => { R.luft = null; maleLuft(); neuRechnen(); };
}
async function ortAus(id, r) {
  let t = $(id).value.trim(); if (r?.name !== t) t = getippt(t);
  if (HEIM.test(t)) { if (heim()) return heim(); throw new Error("Dein Zuhause ist noch nicht eingetragen. Tippe auf „Zu Hause festlegen“."); }
  if (r?.name === t && r.lat != null) return r;
  if (!t || /^mein standort$/i.test(t)) { if (id === "#nach") throw new Error("Wohin soll es gehen? Bitte ein Ziel eintragen."); return { ...await standort(), ich: true }; }
  const o = await ortSicher(t); if (!o) throw new Error(`„${t}“ wurde nicht gefunden.`); return o;
}
// Unterwegs: Standort und Akkustand frisch holen und zum selben Ziel neue Ladestopps suchen
const fahrtziel = () => plan ? plan.nach : M.fahrt && Date.now() - M.fahrt.um < 18 * 36e5 ? alsOrt(M.fahrt.nach) : null;
async function abHier() {
  const ziel = fahrtziel(), knopf = $("#neuAb"); if (!ziel) return;
  knopf.disabled = true; $("#neuFrage").innerHTML = `<p class="meldung">Standort und Akkustand werden geholt …</p>`;
  // Läuft neben der Akkuabfrage. Kommt kein frischer Standort, etwa im Parkhaus, zählt der letzte von höchstens drei Minuten
  const ort = standort(true).catch(e => { if (zuletzt && Date.now() - zuletzt.um < 18e4) return zuletzt.ort; throw e; }).then(o => ({ o }), e => ({ e }));
  if (haAktiv()) await Promise.race([liesAuto(), new Promise(f => setTimeout(f, 8000))]);
  const { o, e } = await ort; if (seite !== "route" || !$("#neuFrage")) return;
  if (e) { $("#neuAb").disabled = false; $("#neuFrage").innerHTML = `<p class="meldung fehler">${h(e.message)}</p>`; return; }
  const los = () => { R.start = { ...o, ich: true }; R.ziel = ziel; R.ab = null; plan = null; weg.clearLayers(); zeigeRoute(); rechne(true, true); };
  if (haAktiv() && !haFehler && !handGilt() && Date.now() - new Date(M.auto.zeit) < 6e5) return los();
  // Kein frischer Wert vom Auto: lieber einmal nachfragen als mit einem alten Akkustand planen
  $("#neuAb").disabled = false;
  const was = `Wie viel Prozent zeigt ${istBuzz() ? "der Buzz" : "das Auto"} gerade?`, stand = `Zuletzt ${akkuJetzt()} %${haAktiv() && !handGilt() && M.auto.zeit ? ", " + alter(M.auto.zeit) : ""}`;
  $("#neuFrage").innerHTML = `<form class="meldung" id="nf">${BORD ? `<label class="regler" for="neuSoc" style="margin-top:0"><span>${was}<small class="leise" style="display:block">${stand}</small></span><b id="neuSocWert">${akkuJetzt()} %</b></label><input id="neuSoc" type="range" min="1" max="100" value="${akkuJetzt()}">`
    : `<label style="margin-top:0">${was}<input id="neuSoc" type="number" inputmode="numeric" min="1" max="100" required placeholder="${stand}"></label>`}<button class="knopf">Neu planen</button></form>`;
  if (BORD) $("#neuSoc").oninput = ev => { $("#neuSocWert").textContent = ev.target.value + " %"; };
  $("#nf").onsubmit = ev => { ev.preventDefault(); setzeAkku($("#neuSoc").valueAsNumber); los(); };
  if (!BORD) $("#neuSoc").focus();
}
let lauf = 0, sprung = false; // sprung: Das Ergebnis soll noch nach oben rücken, auch wenn eine neuere Rechnung die erste ablöst
const neuRechnen = () => { if (plan || R.key || $("#los")?.disabled) rechne(false, !!R.unterwegs); }; // sobald einmal gesucht wurde, wirkt jede Änderung sofort
const zumErgebnis = () => { inhalt.scrollTop += $("#erg").getBoundingClientRect().top - inhalt.getBoundingClientRect().top - (BORD ? 14 : 0); }; // scrollIntoView tut in der Auto-Ansicht älterer Webansichten manchmal nichts
// Kommen Daten nach, wächst die Liste. Was jemand gerade antippen will, bleibt dabei an seinem Platz: der Knopf für die ganze Route oder, weiter oben im Plan, „Hierhin navigieren“
function ohneRutschen(f) {
  const lage = e => e.getBoundingClientRect(), knoepfe = () => [...inhalt.querySelectorAll(".paar > a.knopf, .plan > li > a, #erg > a.knopf")].reverse(), vor = knoepfe().map(lage), feld = lage(inhalt), mitte = (feld.top + feld.bottom) / 2;
  const da = r => r.bottom > feld.top && r.top < feld.bottom, weit = r => Math.abs((r.top + r.bottom) / 2 - mitte), summe = $("#erg .summe");
  const i = summe && lage(summe).top >= feld.top - 1 ? -1 : vor.length && da(vor[0]) ? 0 : vor.reduce((b, r, k) => da(r) && (b < 0 || weit(r) < weit(vor[b])) ? k : b, -1); // steht der Plan noch von oben da, bleibt er so stehen
  f(); const nach = knoepfe(); if (i >= 0 && nach[i] && (!i || nach.length === vor.length)) inhalt.scrollTop += lage(nach[i]).top - vor[i].top;
}
const frischRoute = meldung => { // neu aufbauen, ohne dass die Liste springt oder „Zu Hause ändern“ mitten im Tippen zugeht
  const oben = inhalt.scrollTop, auf = $("#heim")?.open, ort = $("#heimOrt"), dort = ort && document.activeElement === ort; zeigeRoute(meldung);
  if (auf) { $("#heim").open = true; $("#heimOrt").value = ort.value; if (dort) $("#heimOrt").focus(); } inhalt.scrollTop = oben;
};
async function rechne(springen = true, unterwegs = false, halten = false) { // halten: Scheitert diese Nachbesserung, bleibt der gezeigte Plan stehen
  springen = sprung ||= springen; R.unterwegs = unterwegs; R.nachholen = false; const nr = ++lauf, knopf = $("#los"), sag = t => { if (nr !== lauf || !$("#erg")) return; if (!springen && plan) $("#erg").classList.add("rechnet"); else $("#erg").innerHTML = `<p class="meldung">${t}</p>`; };
  for (const k of ["reserve", "maxSoc", "aufschlag"]) { const n = $("#p-" + k).valueAsNumber; if (n >= 0) M.plan[k] = n; }
  const feld = $("#p-soc"), n = feld.valueAsNumber; if (feld.value !== feld.defaultValue && n > 0 && n <= 100) { setzeAkku(n); feld.defaultValue = feld.value; }
  const soc = akkuJetzt(); merke();
  R.ab = $("#ab").value ? new Date($("#ab").value) : null; knopf.disabled = true;
  try {
    sag("Ziel wird gesucht …"); R.ziel = await ortAus("#nach", R.ziel);
    sag(R.start.ich ? "Dein Standort wird ermittelt …" : "Start wird gesucht …"); R.start = await ortAus("#von", R.start.ich ? null : R.start);
    sag("Route wird berechnet …");
    const A = [R.start.lon, R.start.lat], Z = [R.ziel.lon, R.ziel.lat], maxWeg = M.plan.maxWeg, key = [A, Z, M.plan.minKw, maxWeg].join();
    if (R.key !== key) {
      const r = await strecke([A, Z], "full"), voll = r.geometry.coordinates, laenge = r.distance / 1000;
      const pts = K.vereinfache(voll, .1), cum = K.kumuliert(pts, laenge), grob = K.vereinfache(voll, .8);
      sag("Ladesäulen entlang der Strecke werden gesucht …");
      const teile = []; let akt = [grob[0]], l = 0; // lange Strecken in Stücken abfragen
      for (let i = 1; i < grob.length; i++) { l += K.km(grob[i - 1], grob[i]); akt.push(grob[i]); if (l > 200 && i < grob.length - 1) { teile.push(akt); akt = [grob[i]]; l = 0; } } teile.push(akt);
      const f = (await Promise.all(teile.map(t => register(`Nennleistung_Ladeeinrichtung__kW_>=${M.plan.minKw}`, { geometry: JSON.stringify({ paths: [t], spatialReference: { wkid: 4326 } }), geometryType: "esriGeometryPolyline", distance: maxWeg * 1000 + 800, units: "esriSRUnit_Meter" })))).flat();
      const einmal = [...new Map(f.map(x => [x.attributes.OBJECTID, x])).values()];
      const kaesten = []; let k0 = null, k1 = 0; // Kästen von rund 40 km Länge entlang der Strecke
      pts.forEach(([x, y], i) => { if (!k0 || cum[i] - k1 > 40) { if (k0) kaesten.push(k0); k1 = cum[i]; const v = pts[Math.max(0, i - 1)]; k0 = [Math.min(x, v[0]), Math.min(y, v[1]), Math.max(x, v[0]), Math.max(y, v[1])]; } else k0 = [Math.min(k0[0], x), Math.min(k0[1], y), Math.max(k0[2], x), Math.max(k0[3], y)]; }); kaesten.push(k0);
      Object.assign(R, { key, r, voll, kaesten: kaesten.map(k => [k[0] - maxWeg / 60 - .01, k[1] - maxWeg / 111 - .005, k[2] + maxWeg / 60 + .01, k[3] + maxWeg / 111 + .005]), laenge, cumVoll: K.kumuliert(voll, laenge), sts: K.verorte(K.stationen(einmal), pts, cum).filter(s => s.dc >= M.plan.minKw && s.off <= maxWeg) });
    }
    sag("Freie Ladepunkte werden abgefragt …"); const start = R.ab || new Date(), wetterKey = [key, Math.floor(start / 36e5)].join();
    const vorhersage = heizt() && (R.wetter?.key !== wetterKey || !R.wetter.start && Date.now() - R.wetter.um > 6e4) ? wetter(start).catch(() => wetter(start)).catch(() => ({})) : null; // Scheitert auch der zweite Versuch, frühestens in einer Minute wieder
    if (R.liveKey !== key || Date.now() - R.liveUm > 6e4) { R.liveKey = key; R.liveUm = Date.now(); R.liveOk = null; const p = R.live = belegungLaden(R.sts, R.kaesten).then(ok => { if (R.live === p) { R.liveOk = ok; if (!ok) R.liveUm = 0; } return ok; }); }
    // Der Dienst braucht manchmal über 20 Sekunden: nach 6 Sekunden ohne ihn planen und nachbessern, sobald er da ist
    const frage = R.live, spaet = R.liveOk == null && !await Promise.race([frage.then(() => true), new Promise(f => setTimeout(f, 6000))]), liveOk = !!R.liveOk;
    if (spaet) frage.then(ok => { if (nr === lauf && seite === "route" && R.live === frage) { if (ok && !$("#rf")) R.nachholen = true; else if (ok) rechne(springen && plan?.nr !== nr, unterwegs, plan?.nr === nr); else if (plan?.nr === nr) { plan.spaet = false; if ($("#rf")) ohneRutschen(frischRoute); } } });
    if (vorhersage) { const d = await vorhersage; if (nr !== lauf) return; R.wetter = { ...d, key: wetterKey, um: Date.now() }; }
    let nahe = M.plan.nahe.length ? [...M.plan.nahe] : null, naheAus = false, naheTeil = false, ohneNahe = false;
    if (nahe) { // auf langen Strecken je Abschnitt nur die routennächsten Säulen prüfen, sonst dauert es zu lange
      sag("WC, Essen und Hunderunde werden geprüft …");
      const teile = new Map(); [...R.sts].sort((a, b) => a.off - b.off).forEach(s => { const k = Math.floor(s.km / 50); (teile.get(k) || teile.set(k, []).get(k)).push(s); });
      const je = Math.max(8, Math.floor(240 / teile.size)), pruef = [...teile.values()].flatMap(x => x.slice(0, je)); naheTeil = pruef.length < R.sts.length;
      const ok = pruef.every(um) || Date.now() - umFehler > 3e4 && await Promise.race([umfeldLaden(pruef), new Promise(f => setTimeout(f, 45000, false))]); if (nr !== lauf) return;
      if (!ok) { naheAus = true; nahe = null; }
    }
    sag("Günstigste Ladestopps werden ausgewählt …");
    const o = { strecke: R.laenge, akku: M.auto.akku, zehn80: zehn80(), soc, verbrauch: M.auto.verbrauch * (1 + M.plan.aufschlag / 100), reserve: M.plan.reserve, ziel: zielSoc(), maxSoc: Math.max(50, Math.min(100, M.plan.maxSoc)), stundenwert: M.plan.modus,
      batterie: batterieBei(start), luft: luft(), heizen: M.plan.heizen, lohnt: { 2: .15, 35: 1 }[M.plan.modus] || .5, // € je gesparter Minute
      zielSt: R.ziel.saeule?.dc ? { dc: R.ziel.saeule.dc, preis: K.allePreise(aktive, R.ziel.saeule, "dc", start)[0] || { rang: .79 } } : null };
    o.vorrat = K.heizVorrat(o);
    const tempo = R.r.duration / 60 / R.laenge, zu = new Set(), besetzt = new Map(), echt = o.verbrauch;
    // Unbekannte Preise mit dem mittleren Ad-hoc-Preis (Dezember 2026: 0,79 €) ansetzen, damit die Reise nicht an Lücken scheitert
    const preis = s => K.allePreise(aktive, s, "dc", start)[0] || { karte: { name: "Preis nicht bekannt" }, preis: .79, rang: .79, start: 0, block: null, geschaetzt: true };
    let p, erg, voller = false, egal = false, knapp = false, nurLive = M.plan.nurLive && liveOk, ohneLive = false;
    for (let n = 0; n < 30; n++) {
      const v = R.sts.filter(s => !zu.has(s.id) && (!nurLive || K.belegung(s)) && (!nahe || hatNahe(s, nahe))).map(s => ({ ...s, preis: preis(s) }));
      p = K.plane(v, o);
      if (o.vorrat) { const q = K.plane(v, { ...o, vorrat: 0 }); if (!p || q && q.stopps.length < p.stopps.length) { p = q; o.vorrat = 0; } } // Fürs Heizen gibt es weder einen Halt mehr noch gar keinen Plan
      if (!p && besetzt.size && !egal) { egal = true; besetzt.forEach((_, id) => zu.delete(id)); continue; } // lieber eine volle Säule als gar kein Plan
      if (!p && !voller && o.maxSoc < 100) { voller = true; o.maxSoc = 100; continue; }
      if (!p && nurLive) { nurLive = false; ohneLive = true; voller = egal = false; besetzt.forEach((_, id) => zu.add(id)); o.maxSoc = Math.max(50, Math.min(100, M.plan.maxSoc)); continue; }
      if (!p && nahe) { nahe = null; ohneNahe = true; nurLive = M.plan.nurLive && liveOk; ohneLive = voller = egal = false; besetzt.forEach((_, id) => zu.add(id)); o.maxSoc = Math.max(50, Math.min(100, M.plan.maxSoc)); continue; }
      if (!p && unterwegs && !knapp && o.reserve > 5) { knapp = true; o.reserve = 5; voller = false; o.maxSoc = Math.max(50, Math.min(100, M.plan.maxSoc)); continue; } // unterwegs lieber knapp zur Säule als gar kein Plan
      if (!p) throw new Error(`Mit ${soc} % beim Start, ${o.reserve} % Reserve und ${o.ziel} % am Ziel ist die Strecke so nicht zu schaffen. Nimm am Ziel weniger Rest, senk die Reserve oder die Mindestleistung, oder erlaube mehr Abstand zur Route${R.sts.length < R.laenge / 25 ? ". Säulen im Ausland kennt die App noch nicht" : ""}.`);
      let neu = false;
      for (const s of p.stopps) { // echten Umweg messen statt Luftlinie
        const org = R.sts.find(x => x.id === s.st.id); if (org.umwegKm != null) continue;
        const w = Math.max(5, org.off * 1.5), a = Math.max(0, org.km - w), b = Math.min(R.laenge, org.km + w);
        const u = await strecke([K.punktBei(R.voll, R.cumVoll, a), [org.lon, org.lat], K.punktBei(R.voll, R.cumVoll, b)]);
        org.umwegKm = Math.max(0, u.distance / 1000 - (b - a)); org.umwegMin = Math.max(0, u.duration / 60 - (b - a) * tempo);
        if (Math.abs(org.umwegKm - s.st.umwegKm) > 1.5) neu = true;
      }
      if (neu) continue;
      let pos = 0; const grob = p.stopps.map(s => { const d = s.st.km - pos; pos = s.st.km; return { km: d, min: d * tempo + s.st.umwegMin }; }); grob.push({ km: R.laenge - pos, min: (R.laenge - pos) * tempo });
      const halte = K.nachrechnen(p, grob, o, start).stopps;
      // Belegung sagt nur etwas über die nächste Zeit aus, eine Störung etwas länger
      const dicht = egal ? [] : halte.filter(s => { const b = K.belegung(s.st), h = (s.ankunft - Date.now()) / 36e5; return b === "voll" && h < .75 || b === "defekt" && h < 12; });
      if (dicht.length) { dicht.forEach(s => { zu.add(s.st.id); besetzt.set(s.st.id, `${s.st.name} in ${s.st.ort.replace(/^\d+ /, "")}`); }); continue; }
      const zuhaben = halte.filter(s => !K.istOffen(s.st, s.ankunft)); if (zuhaben.length) { zuhaben.forEach(s => zu.add(s.st.id)); continue; }
      const ganz = p.stopps.length ? await strecke([A, ...p.stopps.map(s => [s.st.lon, s.st.lat]), Z], "full") : R.r;
      erg = K.nachrechnen(p, ganz.legs.map(l => ({ km: l.distance / 1000, min: l.duration / 60 })), { ...o, verbrauch: echt }, start); erg.linie = ganz.geometry.coordinates; erg.etappen = ganz.legs;
      if ((p.stopps.length && erg.tief < o.reserve - 1.5 || erg.ankunftSoc < o.ziel - 1.5) && n < 24) { o.verbrauch *= 1.03; erg = null; continue; }
      break;
    }
    if (nr !== lauf) return;
    if (erg) { if (!unterwegs) merkeStrecke(R.start, R.ziel); M.fahrt = { nach: { ...R.ziel }, um: Date.now() }; merke(); }
    if (!erg) throw new Error("Es wurde kein sicherer Ladeplan gefunden. Versuch es mit mehr Reserve oder einem anderen Zwischenziel.");
    erg.stopps.forEach(s => { const o = R.sts.find(x => x.id === s.st.id); s.st.umwegKm = o.umwegKm; s.st.umwegMin = o.umwegMin; });
    let bisher = 0; const wegKm = K.kumuliert(erg.linie, erg.km); // Stelle auf der Route, an der das Vorheizen beginnt
    erg.etappen.forEach((e, i) => { const H = i < erg.stopps.length ? erg.stopps[i].heizen : erg.heizen; if (H?.plan) { const da = K.kmNach(e, H.ab); H.km = e.distance / 1000 - da; H.ort = K.punktBei(erg.linie, wegKm, bisher + da); } bisher += e.distance / 1000; });
    const drin = new Set(erg.stopps.map(s => s.st.id));
    erg.stopps.forEach(s => { s.alt = R.sts.filter(x => !drin.has(x.id) && !zu.has(x.id) && (!nahe || hatNahe(x, nahe)) && Math.abs(x.km - s.st.km) < 20 && K.istOffen(x, s.ankunft)).map(x => ({ ...x, preis: K.allePreise(aktive, x, "dc", start)[0] })).filter(x => x.preis).sort((a, b) => K.blockiert(a) - K.blockiert(b) || a.preis.rang - b.preis.rang || a.off - b.off);
      const frei = s.alt.filter(x => K.belegung(x) === "frei").slice(0, 3); s.alt = K.belegung(s.st) === "frei" ? s.alt.slice(0, 3) : [...frei, ...s.alt.filter(x => !frei.includes(x))].slice(0, 4); });
    sprung = false; plan = Object.assign(erg, { luft: o.luft, nr, liveOk, spaet: spaet && R.liveOk == null, gemieden: egal ? [] : [...besetzt.values()], startSoc: soc, start, voller, ohneLive, nahe, naheAus, naheTeil, ohneNahe, knapp, unterwegs, von: R.start, nach: R.ziel }); if (seite === "route") { if (springen) setzeBlatt("mitte"); if (halten && !springen && $("#rf")) ohneRutschen(frischRoute); else if (springen || $("#rf")) frischRoute(); if (springen) zumErgebnis(); maleRoute(springen || !blatt.classList.contains("klein")); }
  } catch (e) {
    if (nr === lauf && halten && plan) { plan.spaet = false; if (seite === "route" && $("#rf")) ohneRutschen(frischRoute); }
    else if (nr === lauf) { plan = null; sprung = false; $("#legende").hidden = true; weg.clearLayers(); if (seite === "route") { frischRoute(e.message); if (springen) zumErgebnis(); } }
  }
  finally { if (nr === lauf && $("#los")) $("#los").disabled = false; }
}
let halte;
const passtNahe = s => !plan.nahe || hatNahe(s, plan.nahe);
const FARBE = { frei: "#22a35a", voll: "#d0432b", defekt: "#d0432b" };
const maleHalte = () => { halte.clearLayers();
  const drin = new Set(plan.stopps.map(s => s.st.id)), rang = s => ({ frei: 2, voll: 1, defekt: 1 })[K.belegung(s)] || 0; // freie zuletzt, also obenauf
  R.sts.filter(s => !drin.has(s.id) && passtNahe(s)).sort((a, b) => rang(a) - rang(b)).forEach(s => { const f = FARBE[K.belegung(s)]; L.circleMarker([s.lat, s.lon], { radius: f ? 7 : 4, color: "#fff", weight: f ? 1.5 : 1, fillColor: f || "#7d8f96", fillOpacity: 1 }).on("click", () => zeigeStation(mitPreisDc(s))).addTo(halte); });
  plan.stopps.forEach((s, i) => pin(s.st, `${i + 1} · ${s.st.preis.geschaetzt ? "?" : preisZahl(s.st.preis)}`, "halt", 0, liveKurz(s.st)).on("click", () => zeigeStation(s.st)).addTo(halte)); };
function maleRoute(einpassen = true) { // wer die Karte gerade groß ansieht, behält seinen Ausschnitt
  weg.clearLayers(); saeulen.clearLayers(); hinweis(""); if (!plan) return;
  const l = L.polyline(plan.linie.map(p => [p[1], p[0]]), { color: nacht.matches ? "#54cdf0" : "#0b7fa3", weight: 6, opacity: .85 }).addTo(weg);
  halte = L.layerGroup().addTo(weg); maleHalte();
  L.circleMarker([plan.nach.lat, plan.nach.lon], { radius: 8, color: "#fff", weight: 3, fillColor: "#0b4a5a", fillOpacity: 1 }).addTo(weg);
  [...plan.stopps.map(s => s.heizen), plan.heizen].filter(H => H?.plan && H.ab).forEach(H => pin({ lat: H.ort[1], lon: H.ort[0], name: "Batterie vorheizen" }, "Vorheizen", "heizen", -200, uhr(H.um)).addTo(weg));
  $("#legende").hidden = false; linie = l; if (einpassen) passeEin();
}
const nacht = matchMedia("(prefers-color-scheme:dark)"); nacht.addEventListener("change", () => { if (seite === "route" && plan) maleRoute(false); });
let linie = null, ganz = null, passUhr; // ganz: Mitte und Zoom, bei denen die ganze Route ins Bild passt
function passeEin() {
  if (!plan || !linie) return;
  const g = linie.getBounds(), k = karte.getSize().multiplyBy(.45), z = karte.getBoundsZoom(g, false, [Math.min(80, k.x), Math.min(80, k.y)]); // 40 Punkte Rand je Seite, bei sehr wenig Platz weniger
  ganz = [karte.unproject(karte.project(g.getSouthWest(), z).add(karte.project(g.getNorthEast(), z)).divideBy(2), z), z]; karte.setView(...ganz);
}
// Tastatur zu oder Handy gedreht: Die Karte hat jetzt anders viel Platz. Wer sie selbst bewegt hat, behält seinen Ausschnitt
karte.on("resize", () => { clearTimeout(passUhr); passUhr = setTimeout(() => {
  if (seite === "route" && ganz && karte.getZoom() === ganz[1] && karte.project(karte.getCenter()).distanceTo(karte.project(ganz[0])) < 20) passeEin();
}, 300); });
// Ein Kästchen je Ladepunkt: grün frei, rot belegt, grau gestört oder unklar
function platzBild(st) {
  const l = st.live, b = K.belegung(st); if (!b) return `<div class="plaetze unbekannt"><b>Belegung unbekannt</b><small>${warum(st)}</small></div>`;
  const n = Math.min(12, l.gesamt), teil = [["f", l.frei], ["b", l.belegt], ["g", l.gesamt - l.frei - l.belegt]].flatMap(([k, z]) => Array(Math.max(0, z)).fill(k)).slice(0, n);
  return `<div class="plaetze ${b}"><b>${b === "frei" ? `${l.frei} von ${l.gesamt} frei` : b === "voll" ? "Alle belegt" : "Außer Betrieb"}</b><span aria-hidden="true">${teil.map(k => `<i class="${k}"></i>`).join("")}</span><small>Letzte Änderung ${alter(l.zeit)}</small></div>`;
}
const freiListe = () => R.sts.filter(s => K.belegung(s) === "frei" && passtNahe(s)).sort((a, b) => a.km - b.km).map(mitPreisDc);
const mitPreisDc = s => ({ ...s, preis: K.allePreise(aktive, s, "dc", new Date())[0] || null });
function maleFreiListe() { // eigene Liste, damit die Minutenaktualisierung nur sie neu zeichnet
  const e = $("#freiListe"); if (!e || !plan) return; const l = freiListe(), alle = R.sts.filter(passtNahe), gemeldet = alle.filter(s => K.belegung(s)).length;
  $("#freiTitel").textContent = `Freie Säulen an der Route (${l.length})`;
  e.innerHTML = `<p class="leise"><small>${gemeldet} von ${alle.length} ${plan.nahe ? "passenden " : ""}Säulen melden ihre Belegung aktuell. Sortiert nach Entfernung vom Start.</small></p>` + l.slice(0, 60).map((s, i) => zeileSt(s, i, ` · bei km ${Math.round(s.km)}, ${wegText(s)}, ${h(s.ort)}`)).join("");
  e.querySelectorAll(".zeile").forEach(b => b.onclick = () => { const s = l[b.dataset.i]; karte.setView([s.lat, s.lon], 14); zeigeStation(s); });
}
function zielSaeule(p) { // Ziel ist selbst eine Säule: Belegung und bester Preis
  const s = p.nach.saeule; if (!s) return ""; const b = K.allePreise(aktive, s, art(s), p.ankunft)[0];
  return `<small class="leise">${h(p.nach.zusatz)} · ${kw(s)}</small><div id="zielLive">${platzBild(s)}</div>${umFeld(s)}${b ? `<p>${chip(b)} Mit ${h(b.karte.name)}</p>` : ""}`;
}
/* ---------- Batterie vorheizen ---------- */
const ansageText = () => `Hinweis vom Ladeplan. Jetzt die Batterie vorheizen. Im ${kurz()} auf ${auto().heizt.join(", dann auf ")}.`;
// Ab Fassung 4 sagt die Android-App unterwegs Bescheid. Was sie dafür braucht, hängt hinten am Link, Google Maps bekommt es nicht zu sehen. Ein leerer Anhang beendet eine alte Erinnerung. Der erste Satz wird auf dem Handy zur Überschrift.
// Fällig ist die Ansage, sobald die Säule höchstens m Meter Luftlinie entfernt ist, frühestens nach ab und spätestens nach bis Minuten. welche: Nummer des Halts oder "alle"
function ansageAnhang(welche) {
  const v = plan.von, alle = welche === "alle"; // nur für eine Fahrt, die bald und hier losgeht. Ein Plan für morgen lässt die Erinnerung von heute in Ruhe
  if (plan.start - Date.now() > 36e5 || !v.ich && zuletzt && K.km([v.lon, v.lat], [zuletzt.ort.lon, zuletzt.ort.lat]) > 5) return "";
  const stopps = [...plan.stopps.map((s, i) => [s.heizen, s.st, i]), [plan.heizen, plan.nach, plan.stopps.length]].filter(([H, , i]) => H?.plan && (alle || i === +welche)).map(([H, s, i]) => {
    const rest = Math.max(0, (H.um - Date.now()) / 6e4), sofort = !H.ab && !(alle && i); // gleich nach einem Ladestopp heißt: sobald der 3 km zurückliegt
    return { lat: s.lat, lon: s.lon, m: sofort ? 1e7 : Math.round((K.km(H.ort, [s.lon, s.lat]) - (H.ab ? 0 : 3)) * 1000), ab: sofort ? 0 : Math.round(rest / 2), bis: Math.round(rest * 1.5 + 90) };
  });
  return "#vorheizen=" + (stopps.length ? encodeURIComponent(JSON.stringify({ text: ansageText(), stopps })) : "");
}
if (FASSUNG > 3) document.addEventListener("click", e => { // erst beim Antippen, denn der Plan kann schon lange offen sein
  const a = e.target.closest("a[data-halt]"); if (a && plan) a.href = a.href.split("#")[0] + ansageAnhang(a.dataset.halt);
}, true);
const heizKosten = H => `rund ${euro(Math.ceil(H.euro * 10) / 10)} Strom`, heizSpart = H => `etwa ${Math.round(H.spart)} Min.`;
const heizEintrag = (H, wo) => !H?.plan ? "" : `<li class="heizen"><b>${uhr(H.um)} Batterie vorheizen</b>
  <p>${H.ab ? `Rund ${kmText(H.km)} vor ${wo}` : "Gleich beim Losfahren"}${H.mit < 22 ? ". Ganz warm wird der Akku bis dahin nicht, es hilft trotzdem" : `, dauert etwa ${dauer(Math.ceil(H.min / 5) * 5)}`}<br>Im ${kurz()}: <b>${auto().heizt.join(" → ")}</b></p>
  <p class="leise"><small>${H.spart >= 1 ? `Spart an der Säule ${heizSpart(H)}, kostet ${heizKosten(H)}.` : `Spart hier kaum Zeit, kostet ${heizKosten(H)}.`} Ohne Heizen hätte der Akku dort bei ${grad(plan.luft)} draußen etwa ${grad(H.ohne)}.${FASSUNG > 3 ? M.ortFrei ? " Startest du die Route bei der Abfahrt aus dieser App, sagt dir dein Handy unterwegs Bescheid." : " Damit dir dein Handy unterwegs Bescheid sagen kann, erlaube der App den Standort." : ALT ? " Mit der neuen App-Fassung sagt dir dein Handy unterwegs Bescheid." : ""}</small></p></li>`;
function heizHinweis(H) { // warum es an dieser Säule nicht eingeplant ist, aber nur, wenn es kalt genug für die Frage ist
  if (!H || H.plan || plan.luft >= 15) return "";
  const t = !M.plan.heizen ? H.spart >= 2 ? `Mit Vorheizen ginge es hier ${heizSpart(H)} schneller, es würde ${heizKosten(H)} kosten` : ""
    : H.warm ? `Vorheizen ist hier nicht nötig, der Akku hat noch etwa ${grad(H.ohne)}` : H.knapp ? "Zum Vorheizen reicht der Akku bis hierher nicht"
    : H.spart >= 2 && M.plan.modus < 5 ? `Mit Vorheizen ginge es hier ${heizSpart(H)} schneller, es kostet aber ${heizKosten(H)}. Bei „Günstig“ ist es deshalb nicht eingeplant` : `Vorheizen lohnt hier nicht: spart ${H.spart < 1 ? "weniger als 1 Min." : heizSpart(H)}, kostet ${heizKosten(H)}`;
  return t && `<p class="leise"><small>${t}.</small></p>`;
}
function zeigePlan() {
  const p = plan, tagAnders = p.ankunft.toDateString() !== p.start.toDateString();
  const zwischen = p.stopps.map(s => `${s.st.lat},${s.st.lon}`).join("|");
  $("#erg").innerHTML = `<div class="summe"><div><b>${p.stopps.length ? euro(p.euro) : "0 €"}</b><span>Laden, ${Math.round(p.kwh)} kWh</span></div><div><b>${uhr(p.ankunft)}</b><span>Ankunft${tagAnders ? " " + p.ankunft.toLocaleDateString("de-DE", { day: "numeric", month: "numeric" }) : ""}</span></div><div><b>${Math.round(p.ankunftSoc)} %</b><span>am Ziel</span></div></div>
    <p class="leise">${Math.round(p.km)} km, ${dauer(p.fahrMin)} Fahrt ohne Verkehr${p.stopps.length ? ` und ${dauer(p.ladeMin)} an der Säule` : ". Du kommst ohne Laden an"}.</p>
    ${p.voller ? `<p class="meldung">Mit deiner Obergrenze geht es nicht. Dieser Plan lädt deshalb auch über ${M.plan.maxSoc} %.</p>` : ""}
    ${p.ohneLive ? `<p class="meldung">Nur mit Säulen, die ihre Belegung melden, geht diese Strecke nicht. Der Plan nutzt deshalb auch andere.</p>` : ""}
    ${p.naheAus ? `<p class="meldung">WC, Essen und Hunderunde sind gerade nicht abrufbar. Dieser Plan berücksichtigt den Filter nicht. Such später noch einmal.</p>` : p.ohneNahe ? `<p class="meldung">Nur mit Säulen, an denen ${naheText(M.plan.nahe)} eingetragen ist, geht diese Strecke nicht. Der Plan nutzt deshalb auch andere.</p>` : p.nahe && p.naheTeil ? `<p class="meldung">Entlang der Route gibt es sehr viele Säulen. Geprüft wurden die, die ihr am nächsten liegen.</p>` : ""}
    ${p.knapp ? `<p class="meldung">Mit ${M.plan.reserve} % Reserve ist keine Säule erreichbar. Dieser Plan geht unterwegs bis auf 5 % herunter. Fahr sparsam.</p>` : ""}
    ${p.gemieden.length ? `<p class="meldung">Übersprungen, weil gerade voll oder gestört: ${p.gemieden.map(h).join(", ")}.</p>` : ""}
    ${heizt() && M.plan.heizen && p.luft == null && (p.stopps.length || p.nach.saeule?.dc) ? `<p class="meldung">Ob sich das Vorheizen der Batterie lohnt, ist offen: Es gibt gerade keine Wettervorhersage. Stell unter „Abfahrt und Reserven“ ein, wie kalt es draußen ist.</p>` : ""}
    <ol class="plan"><li><b>${uhr(p.start)} ${h(p.von.name)}</b><div class="akku"><i style="left:0;width:${p.startSoc}%"></i></div><small class="leise">Start mit ${p.startSoc} %</small></li>
    ${p.stopps.map((s, i) => `${heizEintrag(s.heizen, "der Säule")}<li><div class="kopf"><div><b>${uhr(s.ankunft)} ${h(s.st.name)}</b><br><small class="leise">${h(s.st.adresse)}, ${h(s.st.ort)} · ${s.st.dc} kW, ${s.st.punkte} Ladepunkte<br>${wegText(s.st)} · ${umwegText(s.st)}</small></div>${s.st.preis.geschaetzt ? `<span class="preis">?</span>` : chip(s.st.preis)}</div>
      <div data-live="${i}">${platzBild(s.st)}</div>${umFeld(s.st)}
      <div class="akku"><i class="alt" style="left:0;width:${Math.max(0, s.von)}%"></i><i style="left:${Math.max(0, s.von)}%;width:${s.bis - Math.max(0, s.von)}%"></i></div>
      <p><b>${Math.round(s.von)} auf ${Math.round(s.bis)} % in ${Math.round(s.min)} Min., ${s.st.preis.geschaetzt ? "geschätzt " : "ca. "}${euro(s.euro)}</b><br>${s.st.preis.geschaetzt ? "Preis nicht bekannt, vorher prüfen" : "Mit " + h(s.st.preis.karte.name) + (s.st.preis.roaming ? ` (${fremdText(s.st.preis)})` : "")}${Array.isArray(s.st.preis.preis) || s.st.preis.teils ? ", vorsichtig gerechnet" : ""}</p>${heizHinweis(s.heizen)}
      <a href="${navi(s.st)}" data-halt="${i}" target="_blank" rel="noopener">Hierhin navigieren</a>
      ${s.alt.length ? `<details ${K.belegung(s.st) !== "frei" && K.belegung(s.alt[0]) === "frei" ? "open" : ""}><summary>${K.belegung(s.st) !== "frei" && K.belegung(s.alt[0]) === "frei" ? "In der Nähe ist gerade frei" : "Alternativen in der Nähe"}</summary>${s.alt.map((x, n) => zeileSt(x, i + "-" + n, ` · ${Math.abs(x.km - s.st.km) < 1 ? "gleiche Stelle" : Math.round(Math.abs(x.km - s.st.km)) + " km " + (x.km < s.st.km ? "vorher" : "danach")}, ${wegText(x)}, ${h(x.ort)}`)).join("")}</details>` : ""}</li>`).join("")}
    ${heizEintrag(p.heizen, "dem Ziel")}<li><b>${uhr(p.ankunft)} ${h(p.nach.name)}</b><div class="akku"><i style="left:0;width:${Math.max(0, p.ankunftSoc)}%"></i></div>${zielSaeule(p)}${heizHinweis(p.heizen)}</li></ol>
    <details id="freiAlle"><summary id="freiTitel"></summary><div id="freiListe"></div></details>
    <a class="knopf" target="_blank" rel="noopener" data-halt="alle" href="https://www.google.com/maps/dir/?api=1&travelmode=driving${LOS}${p.von.ich ? "" : `&origin=${p.von.lat},${p.von.lon}`}&destination=${p.nach.lat},${p.nach.lon}${zwischen ? "&waypoints=" + encodeURIComponent(zwischen) : ""}">Ganze Route in Google Maps</a>
    ${p.stopps.length ? `<p class="leise"><small>Google Maps kennt deine Ladezeit nicht. Zur Ankunftszeit dort kommen rund ${dauer(p.ladeMin)} für ${p.stopps.length === 1 ? "den Ladestopp" : "die Ladestopps"} dazu.${p.stopps.length > 3 ? " Im Handybrowser nimmt Google nur drei Zwischenziele an. Prüfe, ob alle Ladestopps da sind." : ""}</small></p>` : ""}
    <p class="leise"><small>${p.liveOk ? "Die Belegung gilt für jetzt und wird jede Minute erneuert. Bis du ankommst, kann sie sich ändern: Schau kurz vorher noch einmal nach." : p.spaet ? "Die Belegung lädt noch. Der Plan wird danach automatisch geprüft." : "Die Belegung ist gerade nicht abrufbar."}</small></p>`;
  $("#erg").querySelectorAll(".plan .zeile").forEach(b => b.onclick = () => { const [i, n] = b.dataset.i.split("-"), s = p.stopps[i].alt[n]; karte.setView([s.lat, s.lon], 14); zeigeStation(s); });
  maleFreiListe(); umAnzeige([...p.stopps.flatMap(s => [s.st, ...s.alt]), ...(p.nach.saeule ? [p.nach.saeule] : [])]);
}

async function livePlan() {
  const p = plan; if (!p) return; const ok = await belegungLaden(R.sts, R.kaesten); if (!ok || p !== plan) return;
  ohneRutschen(() => p.stopps.forEach((s, i) => { const neu = R.sts.find(x => x.id === s.st.id); if (!neu) return; s.st.live = neu.live; const e = document.querySelector(`[data-live="${i}"]`); if (e) e.innerHTML = platzBild(s.st); }));
  if (p.nach.saeule) { const s = p.nach.saeule; if (await belegungLaden([s], [[s.lon - .01, s.lat - .006, s.lon + .01, s.lat + .006]], true) && p === plan && $("#zielLive")) ohneRutschen(() => { $("#zielLive").innerHTML = platzBild(s); }); }
  if (p === plan && seite === "route") { maleHalte(); ohneRutschen(maleFreiListe); }
}

/* ---------- Ladekarten ---------- */
function preisKurz(k) {
  const r = k.regeln.filter(r => (!r.bis || K.tagText(new Date()) <= r.bis) && (!r.von || K.tagText(new Date()) >= r.von)), t = [], op = new Set();
  for (const x of r) { const n = x.op ? BETREIBER[x.op][0] : x.name; if (op.has(n)) continue; op.add(n); const p = [x.dc, x.hpc].filter(y => y != null).map(K.preisText); if (p.length || x.ac != null) t.push(`${n} ${[...new Set(p)].join("/") || K.preisText(x.ac)}`); }
  if (k.fremd?.dc != null || k.fremd?.ac != null) t.push((k.fremd.teils ? "Partner " : "andere ") + K.preisText(k.fremd.dc ?? k.fremd.ac)); return t.join(", ") || (k.nurApp ? "Preis je Säule" : "noch kein Preis hinterlegt");
}
function zeigeTarife() {
  const g = new Map(); for (const k of alleKarten()) { const n = k.gruppe || "Eigene Karten"; (g.get(n) || g.set(n, []).get(n)).push(k); }
  const alt = (Date.now() - new Date(STAND)) / 864e5 > 45;
  inhalt.innerHTML = `<h1>Meine Ladekarten</h1><p>Schalte ein, was du hast. Die Landkarte zeigt dann an jeder Säule deinen günstigsten Preis.</p>
    <p class="${alt ? "meldung fehler" : "leise"}">Preise Stand ${datumText(STAND)}, laut ADAC-Übersicht${alt ? ". Das ist schon länger her, prüf sie bitte" : ""}. Du kannst jeden Preis ändern.</p>
    <button class="knopf zweit" id="neu">Eigene Karte anlegen, z. B. vom Stadtwerk</button>
    ${[...g].map(([n, l]) => `<h2>${h(n)}</h2>${l.map(k => `<div class="zeile"><div><label for="k-${h(k.id)}" style="margin:0;font-size:16px;color:var(--ink)"><b>${h(k.name)}${k.angepasst ? " (angepasst)" : ""}</b><small>${h(preisKurz(k))}${k.gebuehr ? " · " + euro(k.gebuehr) + " im Monat" : ""}${k.hinweis ? "<br>" + h(k.hinweis) : ""}</small></label></div><button class="text" data-e="${h(k.id)}" aria-label="Preise von ${h(k.name)} ändern">Preise</button><input type="checkbox" role="switch" class="schalter" id="k-${h(k.id)}" data-k="${h(k.id)}" ${M.aktiv.includes(k.id) ? "checked" : ""}></div>`).join("")}`).join("")}`;
  inhalt.querySelectorAll(".schalter").forEach(c => c.onchange = () => { M.aktiv = c.checked ? [...M.aktiv, c.dataset.k] : M.aktiv.filter(x => x !== c.dataset.k); tarifeNeu(); });
  inhalt.querySelectorAll("[data-e]").forEach(b => b.onclick = () => bearbeite(alleKarten().find(k => k.id === b.dataset.e)));
  $("#neu").onclick = () => bearbeite(null);
}
function tarifeNeu() { merke(); ladeKarten(); plan = null; weg.clearLayers(); }
function bearbeite(k) {
  const d = $("#dialog"), eigen = !k || M.eigene.some(x => x.id === k.id), regeln = structuredClone(k?.regeln.length ? k.regeln : [{}]);
  const ops = Object.entries(BETREIBER);
  const zeile = (r, i) => `<div class="regel" data-r="${i}"><label>Betreiber<input list="ops" data-f="name" value="${h(r.op ? BETREIBER[r.op][0] : r.name || "")}" placeholder="z. B. Stadtwerke Kassel"></label>${[["ac", "AC"], ["dc", `DC bis ${r.dcBis ?? 50} kW`], ["hpc", "darüber"]].map(([f, t]) => `<label>${t}<input data-f="${f}" value="${h(K.preisText(r[f]))}" placeholder="0,00"></label>`).join("")}${r.bis ? `<small class="leise" style="grid-column:1/-1">Gilt bis ${datumText(r.bis)}</small>` : ""}</div>`;
  d.innerHTML = `<form method="dialog"><h1>${k ? h(k.name) : "Eigene Karte"}</h1>${eigen ? `<label>Name der Karte<input id="d-name" value="${h(k?.name || "")}" maxlength="40"></label>` : ""}
    <p class="leise">Preise in € je kWh. Auch „0,54–0,89“ oder „ab 0,74“ geht.</p><datalist id="ops">${ops.map(([, [n]]) => `<option value="${h(n)}">`).join("")}</datalist><div id="d-r">${regeln.map(zeile).join("")}</div>
    <button type="button" class="text" id="d-mehr">Weiterer Betreiber</button><h2>Bei allen anderen (Roaming)</h2><div class="paar"><label>AC<input id="d-fac" value="${h(K.preisText(k?.fremd?.ac))}" placeholder="unbekannt"></label><label>DC<input id="d-fdc" value="${h(K.preisText(k?.fremd?.dc))}" placeholder="unbekannt"></label></div>
    <p id="d-f" class="meldung fehler" hidden></p><button type="button" class="knopf" id="d-ok">Speichern</button>${k && (eigen || M.aender[k.id]) ? `<button type="button" class="knopf zweit" id="d-weg">${eigen ? "Karte löschen" : "Auf Standardpreise zurücksetzen"}</button>` : ""}<button class="knopf zweit">Abbrechen</button></form>`;
  $("#d-mehr").onclick = () => { regeln.push({}); $("#d-r").insertAdjacentHTML("beforeend", zeile({}, regeln.length - 1)); };
  $("#d-ok").onclick = () => {
    let fehler = ""; const lies = v => { const p = K.lesePreis(v); if (p === null) fehler = `„${v}“ ist kein Preis. Schreib zum Beispiel 0,54.`; return p ?? undefined; };
    const neu = [...d.querySelectorAll(".regel")].map(z => {
      const f = n => z.querySelector(`[data-f=${n}]`).value.trim(), name = f("name"), alt = regeln[z.dataset.r]; if (!name) return null;
      const op = ops.find(([, [n]]) => n.toLowerCase() === name.toLowerCase())?.[0], r = { ...alt, op, name: op ? undefined : name, ac: lies(f("ac")), dc: lies(f("dc")), hpc: lies(f("hpc")) }; return JSON.parse(JSON.stringify(r));
    }).filter(Boolean);
    const fac = lies($("#d-fac").value), fdc = lies($("#d-fdc").value), fremd = fac == null && fdc == null ? null : { ...k?.fremd, ac: fac, dc: fdc }, name = $("#d-name")?.value.trim();
    if (eigen && !name) fehler = "Gib der Karte bitte einen Namen."; if (eigen && !fehler && !neu.length && !fremd) fehler = "Trag mindestens einen Preis ein.";
    if (fehler) { $("#d-f").hidden = false; $("#d-f").textContent = fehler; return; }
    if (eigen) { const id = k?.id || "e" + Date.now(), x = { id, name, regeln: neu, fremd }; M.eigene = k ? M.eigene.map(y => y.id === id ? x : y) : [...M.eigene, x]; if (!k) M.aktiv.push(id); } else M.aender[k.id] = { regeln: neu, fremd };
    d.close(); tarifeNeu(); zeigeTarife();
  };
  const w = $("#d-weg"); if (w) w.onclick = () => { if (eigen) { M.eigene = M.eigene.filter(x => x.id !== k.id); M.aktiv = M.aktiv.filter(x => x !== k.id); } else delete M.aender[k.id]; d.close(); tarifeNeu(); zeigeTarife(); };
  d.showModal();
}

/* ---------- Mein Buzz ---------- */
let haVorschlag = (() => { try { const m = location.hash.match(/^#ha=(.+)$/); return m ? HA.saubereUrl(decodeURIComponent(m[1])) : ""; } catch { return ""; } })(); // aus einem Familienlink, nur vorausgefüllt
let haFehler = "", haLaeuft = false, states = [];
const BUZZ = soc => `<svg class="buzz" viewBox="0 0 420 200" role="img" aria-label="ID. Buzz, Akku ${soc} Prozent"><ellipse cx="208" cy="182" rx="180" ry="8" fill="#000" opacity=".15"/><path d="M26 160V82c0-38 20-60 58-60h196c34 0 56 12 74 40l28 42c10 14 12 30 12 44v12z" fill="#f7f9f9" stroke="#b9c8cc" stroke-width="2"/><path d="M26 98h352l4 6c10 14 12 30 12 44 0 14-8 20-20 20H46c-13 0-20-7-20-20z" fill="#1d3f7a"/><path d="M26 98h352l4 6H26z" fill="#fff" opacity=".7"/><path d="M42 88V80c0-26 12-42 36-42h38v50zM126 38h84v50h-84zM220 38h58c24 0 40 8 54 28l15 22H220z" fill="#12404d"/><path d="M290 40l-26 48h-14l26-49zM170 38l-26 50h-12l26-50z" fill="#fff" opacity=".18"/><path d="M121 38v124M215 38v124" stroke="#000" stroke-opacity=".18" stroke-width="2"/><path d="M188 108h16M282 108h16" stroke="#a9c3ee" stroke-width="4" stroke-linecap="round"/><path d="M372 122l18 4c3 6 4 12 4 16h-16c-6 0-9-6-6-20z" fill="#fff"/><path d="M26 112h9v22h-9z" fill="#c8331f"/><rect x="126" y="142" width="164" height="18" rx="5" fill="#0f2a33"/><rect x="129" y="145" width="${158 * Math.max(0, Math.min(100, soc)) / 100}" height="12" rx="3" fill="${soc < 20 ? "#e2553b" : "#38c172"}"/><g fill="#17262b" stroke="#dfe7e9" stroke-width="7"><circle cx="88" cy="162" r="25"/><circle cx="330" cy="162" r="25"/></g><g fill="#dfe7e9"><circle cx="88" cy="162" r="9"/><circle cx="330" cy="162" r="9"/></g></svg>`;
function zeigeAuto() {
  const werte = [["soc", "Akkustand (%)", 1, 100], ["verbrauch", "Verbrauch (kWh/100 km)", 10, 60], ...(istBuzz() ? [] : [["akku", "Akku nutzbar (kWh)", 15, 150], ["zehn80", "Laden 10 auf 80 % (Min.)", 10, 120]])];
  const a = { ...M.auto, soc: akkuJetzt() }, ha = haAktiv();
  inhalt.innerHTML = `<h1>Mein ${kurz()}</h1>${ALT ? `<div class="meldung fehler" id="appAlt"><b>Installiere die neue App-Fassung</b><p>Auf deinem Handy läuft „Buzz lädt Auto“ in Fassung ${FASSUNG}, aktuell ist Fassung ${APP_FASSUNG}. Öffne dort die Datei „Buzz-laedt-Auto-Fassung-${APP_FASSUNG}.apk“ und wähle „Aktualisieren“. Deine Einstellungen bleiben erhalten.</p>${FASSUNG < 2 ? "<p>Bis dahin klappt es nicht zuverlässig, die Route vom Auto an Google Maps zu übergeben.</p>" : ""}</div>` : ""}<label>Auto<select id="wagen">${AUTOS.map(x => `<option value="${x.id}" ${x.id === auto().id ? "selected" : ""}>${h(x.name)}</option>`).join("")}</select></label>${istBuzz() ? BUZZ(a.soc) : `<div class="akku gross"><i style="left:0;width:${a.soc}%"></i></div>`}<div class="summe"><div><b>${a.soc} %</b><span>${ha && !handGilt() && a.zeit ? "Stand " + alter(a.zeit) : "von Hand"}</span></div><div><b>${a.reichweite && ha && !handGilt() ? a.reichweite : Math.round(a.soc / 100 * a.akku / a.verbrauch * 100)} km</b><span>Reichweite</span></div><div><b>${String(a.verbrauch).replace(".", ",")}</b><span>kWh je 100 km</span></div></div>
    ${ha && (a.batterie ?? a.luft) != null ? `<p class="leise">${[a.batterie != null && "Akku " + grad(a.batterie), a.luft != null && "draußen " + grad(a.luft)].filter(Boolean).join(", ")}</p>` : ""}
    ${haFehler ? `<p class="meldung fehler">${h(haFehler)}</p>` : ""}
    ${M.ha ? `<p>Verbunden mit Home Assistant.</p><button class="knopf" id="frisch" ${haLaeuft ? "disabled" : ""}>${haLaeuft ? "Wird gelesen …" : "Jetzt aktualisieren"}</button>
      <label>Sensor für den Ladestand<select id="haSoc"><option value="">${istBuzz() ? "Automatisch" : "Keiner, von Hand eintragen"}${istBuzz() && a.sensor && !M.haSoc ? " (" + h(a.sensor) + ")" : ""}</option>${states.filter(s => s.attributes?.unit_of_measurement === "%" && s.entity_id.startsWith("sensor.") && (s.attributes.device_class === "battery")).map(s => `<option value="${h(s.entity_id)}" ${s.entity_id === M.haSoc ? "selected" : ""}>${h(s.attributes.friendly_name || s.entity_id)}</option>`).join("")}</select></label>
      ${istBuzz() ? `<button class="knopf zweit" id="teilen">Für die Familie freigeben</button><p class="leise" id="teilText"><small>Schickt einen Link mit der Adresse deines Home Assistant. Anmelden muss sich jeder mit seinem eigenen Benutzer.</small></p>` : ""}<button class="knopf zweit" id="trennen">Verbindung trennen</button>`
    : BORD ? `<h2>Akkustand vom Buzz</h2><p>Öffne „Buzz lädt Auto“ auf dem Handy und verbinde dort unter „Mein ${kurz()}“ Home Assistant. Danach kommt der Akkustand auch hier von selbst.</p>`
    : `<h2>Mit Home Assistant verbinden</h2><p>${istBuzz() ? "Akkustand und Verbrauch kommen dann automatisch vom Buzz." : "Den Sensor für den Akkustand wählst du nach dem Anmelden selbst aus."} Du meldest dich auf deiner eigenen Home-Assistant-Seite an.</p><form id="hf" novalidate><label>Adresse deines Home Assistant<input id="haUrl" type="url" inputmode="url" placeholder="https://…" autocomplete="url" value="${h(haVorschlag)}"></label><button class="knopf">Verbinden</button></form>`}
    ${ha && istBuzz() ? "" : `<h2>${M.ha ? "Werte von Hand" : "Oder von Hand"}</h2><div class="paar">${werte.map(([k, t]) => `<label>${t}<input type="number" step="any" id="a-${k}" value="${k === "zehn80" ? zehn80() : a[k]}"></label>`).join("")}</div>${istBuzz() ? "" : `<p class="leise"><small>Akku, Verbrauch und Ladezeit sind Richtwerte. Trag ein, was dein Auto wirklich anzeigt, dann passt der Plan besser.</small></p>`}`}`;
  if (FASSUNG > 3 && heizt()) {
    inhalt.insertAdjacentHTML("beforeend", `<h2>Erinnerung ans Vorheizen</h2><p>Startest du die Route aus dem Ladeplan, sagt dir dein Handy unterwegs, wann du die Batterie vorheizen sollst. Mit Android Auto hörst du das über die Lautsprecher im Auto.</p><button class="knopf zweit" id="ansage">Ansage testen</button><p class="leise" id="ansageStand" role="status"></p>`);
    $("#ansage").onclick = () => { $("#ansageStand").textContent = "Einen Moment …"; location.href = "buzzlaedt:ansage?" + encodeURIComponent(ansageText()); };
  }
  inhalt.insertAdjacentHTML("beforeend", `<p class="leise" id="version"><small>Buzz lädt, Version ${VERSION} vom ${datumText(VOM)}. Preise Stand ${datumText(STAND)}.${APP ? ` Android-App, Fassung ${FASSUNG}.` + uebergabeText() : ""}</small></p>`);
  $("#wagen").onchange = e => waehleAuto(e.target.value);
  if (BORD) {
    inhalt.firstElementChild.insertAdjacentHTML("afterend", `<div class="zeile"><div><b>Größe der Anzeige</b></div><div class="wahl" id="groesse"><button type="button" data-d="-1">Kleiner</button><button type="button" data-d="1">Größer</button></div></div>`);
    $("#groesse").querySelectorAll("button").forEach(b => b.onclick = () => BORD.groesse(+b.dataset.d));
  }
  if (M.ha) {
    $("#frisch").onclick = liesAuto; $("#haSoc").onchange = e => { M.haSoc = e.target.value; merke(); liesAuto(); };
    $("#trennen").onclick = () => { HA.abmelden(M.ha); M.ha = null; if (M.zuhause && !M.zuhause.hand) { M.zuhause = null; M.strecken = M.strecken.filter(s => !s.von.heim && !s.nach.heim); } haFehler = ""; merke(); zeigeAuto(); };
  } else if (!BORD) {
    $("#hf").onsubmit = e => { e.preventDefault(); try { const u = HA.saubereUrl($("#haUrl").value); if (location.protocol === "https:" && u.startsWith("http:")) throw 0; HA.anmelden(u); } catch { haFehler = "Bitte die Adresse mit https:// eintragen, unter der du Home Assistant auch unterwegs erreichst."; zeigeAuto(); } };
  }
  if ($("#teilen")) $("#teilen").onclick = async () => {
    const url = location.origin + location.pathname + "#ha=" + encodeURIComponent(M.ha.url);
    try { if (navigator.share) await navigator.share({ title: "Buzz lädt", text: "Unsere Lade-App für den Buzz. Öffnen, auf „Verbinden“ tippen und mit deinem Home-Assistant-Benutzer anmelden.", url }); else { await navigator.clipboard.writeText(url); $("#teilText").textContent = "Link kopiert."; } }
    catch (e) { if (e.name !== "AbortError") $("#teilText").textContent = url; }
  };
  for (const [k, , lo, hi] of werte) if ($("#a-" + k)) $("#a-" + k).onchange = e => {
    const n = e.target.valueAsNumber; if (n >= lo && n <= hi) { if (k === "soc") setzeAkku(n); else if (k === "zehn80") M.zehn80 = n; else M.auto[k] = n; plan = null; merke(); leisteAuto(); } zeigeAuto();
  };
}
const leisteAuto = () => { $("#leisteAuto").textContent = haAktiv() ? `${kurz()} ${akkuJetzt()} %` : "Mein " + kurz(); };
async function liesAuto() {
  if (!M.ha || haLaeuft) return; haLaeuft = true; if (seite === "auto") zeigeAuto(); const ha = M.ha, fuer = M.autoId;
  try {
    states = await HA.lese(ha);
    const z = states.find(s => s.entity_id === "zone.home")?.attributes; // Zuhause aus Home Assistant, außer es wurde von Hand eingetragen
    if (z?.latitude != null && !M.zuhause?.hand) { M.zuhause = { lat: z.latitude, lon: z.longitude, zusatz: "Aus Home Assistant übernommen" }; merke(); }
    if (fuer !== M.autoId || !haAktiv()) { haLaeuft = false; haFehler = ""; merke(); leisteAuto(); if (seite === "auto") zeigeAuto(); if (fuer !== M.autoId) liesAuto(); return; }
    const f = HA.fahrzeug(states, M.haSoc, !istBuzz());
    if (!f) throw new Error("In Home Assistant wurde kein Ladestand vom Auto gefunden. Wähl den Sensor unten selbst aus.");
    if (M.ha) M.auto = { soc: f.soc, reichweite: f.reichweite, zeit: f.zeit, sensor: f.sensor, akku: f.akku || M.auto.akku, verbrauch: f.verbrauch || M.auto.verbrauch, batterie: f.batterie, luft: f.luft }; haFehler = "";
  } catch (e) { haFehler = e instanceof TypeError ? "Home Assistant ist nicht erreichbar. Gezeigt wird der letzte bekannte Stand." : e.message; }
  haLaeuft = false; merke(); leisteAuto(); if (seite === "auto") zeigeAuto(); else if (seite === "route" && !plan && !$("#nach")?.value && document.activeElement?.tagName !== "INPUT") zeigeRoute();
}

/* ---------- Seiten ---------- */
function setzeBlatt(k) { // Größe des unteren Felds; die Karte füllt immer den Rest
  const vorher = blatt.className; blatt.className = k; if (k !== "voll") document.body.dataset.blatt = k;
  const kn = $("#kartegross"), klein = k === "klein"; kn.hidden = seite !== "route"; kn.setAttribute("aria-label", klein ? "Karte verkleinern" : "Karte vergrößern"); kn.setAttribute("aria-pressed", klein); $("#legende").hidden = seite !== "route" || !plan;
  $("#griff").dataset.text = seite === "route" ? "Ladeplan anzeigen" : "Liste anzeigen";
  if (k !== "voll" && k !== vorher) { karte.invalidateSize({ pan: false }); if (seite === "route" && plan) passeEin(); }
}
function wechsle(s) {
  seite = s; offen = null; document.querySelectorAll("#leiste button").forEach(b => b.dataset.seite === s ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  setzeBlatt(s === "tarife" || s === "auto" ? "voll" : s === "route" ? (plan ? "mitte" : "gross") : ""); inhalt.scrollTop = 0; $("#oben").hidden = s === "route" || (blatt.classList.contains("voll") && innerWidth < 900 && !BORD);
  if (s === "route") { zeigeRoute(); if (plan) maleRoute(); } else { weg.clearLayers(); if (s === "karte") { zeigeListe(); aktualisiere(); if (zuletzt) ortStill(); } else if (s === "tarife") zeigeTarife(); else { zeigeAuto(); liesAuto(); } }
}
document.querySelectorAll("#leiste button").forEach(b => b.onclick = () => wechsle(b.dataset.seite));
// Unteres Feld ziehen: rastet auf klein (fast nur Karte), mittel oder groß ein. Antippen schaltet weiter.
{ const griff = $("#griff"); let von = null, zug = false;
  const mitte = () => seite === "route" ? "mitte" : "", jetzt = () => blatt.className;
  griff.onpointerdown = e => { von = { y: e.clientY, h: blatt.offsetHeight }; zug = false; griff.setPointerCapture(e.pointerId); };
  griff.onpointermove = e => { if (!von || !zug && Math.abs(e.clientY - von.y) < 6) return; zug = true; blatt.style.transition = "none"; blatt.style.height = Math.max(52, Math.min(innerHeight * .8, von.h + von.y - e.clientY)) + "px"; };
  griff.onpointerup = griff.onpointercancel = () => {
    if (zug) { const a = blatt.offsetHeight / innerHeight, m = seite === "route" ? .5 : .38; blatt.style.transition = blatt.style.height = ""; setzeBlatt(a < m / 2 + .04 ? "klein" : a < (m + .72) / 2 ? mitte() : "gross"); }
    von = null; };
  griff.onclick = () => { if (zug) { zug = false; return; } setzeBlatt(jetzt() === mitte() ? "gross" : mitte()); };
  $("#kartegross").onclick = () => setzeBlatt(jetzt() === "klein" ? mitte() : "klein"); }
$("#filter").outerHTML = wahl("filter", [[0, "Alle"], [50, "ab 50"], [150, "ab 150"], [300, "ab 300 kW"]], M.minKw);
$("#filter").insertAdjacentHTML("afterend", `<button id="nurFrei" type="button" aria-pressed="${M.nurFrei}">Nur freie</button>`);
$("#filterzeile").insertAdjacentHTML("afterend", mehrwahl("nahe", M.nahe));
amMehr("nahe", w => { M.nahe = w; merke(); offen = null; umStand = ""; zeichne(); karteUmfeld(); });
$("#nurFrei").onclick = e => { M.nurFrei = !M.nurFrei; e.currentTarget.setAttribute("aria-pressed", M.nurFrei); merke(); offen = null; zeichne(); };
amWahl("filter", w => { M.minKw = w; merke(); offen = null; aktualisiere(); });
suchfeld($("#ort"), o => { offen = null; karte.setView([o.lat, o.lon], 13); });
async function orten(leise) { // leise: beim ersten Start, wartet auch länger auf die Antwort zur Freigabe und lässt eine inzwischen verschobene Karte stehen
  const mitte = karte.getCenter(), zoom = karte.getZoom(); ortMeldung("");
  try { const p = await standort(false, leise ? 18e4 : undefined); zeigeIch(p); if (!leise || karte.getZoom() === zoom && karte.distance(karte.getCenter(), mitte) < 2e4) karte.setView([p.lat, p.lon], Math.max(12, minZoom())); else listeNeu(); } catch (e) { if (!leise) ortMeldung(e.message); }
}
const zeigeIch = p => { ich?.remove(); ich = L.circleMarker([p.lat, p.lon], { radius: 8, color: "#fff", weight: 3, fillColor: "#1677ff", fillOpacity: 1 }).addTo(karte); };
const listeNeu = () => { if (seite === "karte" && karte.getZoom() >= minZoom()) zeichne(); };
// Eigener Standort für die Kilometer in der Liste, höchstens alle drei Minuten, ohne Frage und ohne Meldung. Die Karte bleibt stehen.
// Nur im Auto folgt sie, wenn es inzwischen woanders steht.
let still = 0;
async function ortStill() {
  if (Date.now() - Math.max(still, zuletzt?.um || 0) < 18e4) return; still = Date.now();
  // Browser sagen, ob der Standort freigegeben ist. Die Webansicht der Android-App weiß es nicht, dort zählt das letzte Mal
  if (!(APP ? M.ortFrei : (await navigator.permissions?.query({ name: "geolocation" }).catch(() => null))?.state === "granted")) return;
  const imBild = () => !!ich && karte.getBounds().contains(ich.getLatLng()), war = imBild();
  try { zeigeIch(await standort()); } catch { still = 0; return; } // beim nächsten Auffrischen noch einmal
  if (BORD && war && !imBild() && !offen && seite === "karte") karte.setView(ich.getLatLng()); else listeNeu();
}
$("#orten").onclick = () => orten();
document.addEventListener("visibilitychange", () => { if (!document.hidden) { liesAuto(); frisch(); } });
const frisch = () => { if (seite === "karte") { ortStill(); if (karte.getZoom() >= minZoom()) liveKarte(); } else if (seite === "route") livePlan(); };
setInterval(() => { if (!document.hidden) frisch(); }, 6e4);
setInterval(() => { if (!document.hidden) liesAuto(); }, 5 * 6e4);

function uebergabeText() { // wie die letzte Übergabe vom Auto an das Handy lief
  let l = []; try { l = JSON.parse(localStorage.getItem("laden-uebergabe") || "[]"); } catch {} if (!l.length) return "";
  return ` Letzte Übergabe an das Handy am ${new Date(l[0][0]).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" })}: ${l.map(([zeit, stand]) => new Date(zeit).toLocaleTimeString("de-DE") + " " + ({ gesperrt: "Handy gesperrt", offen: "geöffnet", ersatz: "keine Antwort vom Handy", fehlt: "keine App dafür" }[stand] || h(stand))).join(", ")}.`;
}
const eingabeZu = BORD ? () => BORD.zu?.() : mikrofone(FASSUNG); // im Auto die eigene Tastatur, sonst das Mikrofon neben den Ortsfeldern
// Zurück-Taste der Android-App: erst Offenes schließen, dann zur Karte. false heißt, die App darf in den Hintergrund
window.zurueck = () => { if (eingabeZu()) return true; if ($("#dialog").open) $("#dialog").close(); else if (offen) $("#zu").click(); else if (seite !== "karte") wechsle("karte"); else return false; return true; };
window.ansage = stand => { const e = $("#ansageStand"); if (e) e.textContent = { laeuft: "Dein Handy spricht jetzt.", fertig: "Hast du es gehört? Genauso klingt die Erinnerung unterwegs.", // meldet die App ab Fassung 4
  belegt: "Der Ton ist gerade belegt, zum Beispiel durch ein Telefonat. Versuch es danach noch einmal.", stumm: "Dein Handy konnte die Ansage nicht sprechen. Prüf in den Android-Einstellungen die „Sprachausgabe“." }[stand] || ""; };
if (BORD) { // fremde Seiten öffnen sich auf dem Handy, im Auto steht dann, wie weit es ist
  let t, maps = false, notiz = []; document.body.insertAdjacentHTML("beforeend", `<p id="aufHandy" role="status" hidden></p>`);
  const sage = (text, sek) => { const e = $("#aufHandy"); e.textContent = text; e.hidden = false; clearTimeout(t); t = setTimeout(() => { e.hidden = true; }, sek * 1000); };
  const merkeStand = stand => { notiz.push([Date.now(), stand]); try { localStorage.setItem("laden-uebergabe", JSON.stringify(notiz.slice(-6))); } catch {} }; // steht unter „Mein Buzz“, falls etwas nicht klappt
  // Fassung 1 der App nennt Google Maps nicht das Handy als Ziel und kommt mit einem gesperrten Handy nicht zurecht. Dann geht der Auftrag verloren
  document.addEventListener("click", e => { const a = e.target.closest("a[target=_blank]"); if (!a) return; maps = a.href.includes("dir_action=navigate"); notiz = []; merkeStand("getippt"); FASSUNG > 1 ? sage("Einen Moment, dein Handy übernimmt …", 9) : sage(`Dafür ist die App auf deinem Handy zu alt (Fassung ${FASSUNG || 1}). Installiere dort die neue Fassung, dann klappt es.`, 20); });
  window.uebergabe = stand => (merkeStand(stand), sage)(...{ // meldet die App ab Fassung 2
    gesperrt: ["Entsperre jetzt dein Handy. Danach " + (maps ? "startet die Navigation." : "öffnet sich die Seite."), 120],
    offen: [maps ? "Google Maps startet auf dem Handy. Buzz lädt schließt sich hier gleich und macht Platz für die Navigation." : "Das ist jetzt auf dem Handy offen.", 8],
    abgebrochen: ["Das Handy ist noch gesperrt. Tippe hier noch einmal und entsperre es dann.", 12],
    ersatz: ["Schau bitte auf dein Handy. Ist dort nichts zu sehen, entsperre es und tippe hier noch einmal.", 12],
    fehlt: ["Das Handy konnte das nicht öffnen.", 9] }[stand]);
}
if (BORD) import("./tasten.js").then(t => t.starte({ sprache: FASSUNG > 2 })).catch(() => {}); // Tastatur und Spracheingabe
leisteAuto();
try { const neu = await HA.rueckkehr(); if (neu) { M.ha = neu; merke(); wechsle("auto"); } else { wechsle(haVorschlag && !M.ha ? "auto" : BORD && fahrtziel() ? "route" : "karte"); liesAuto(); if (BORD) orten(); else if (!M.blick && !haVorschlag) orten(true); else ortStill(); } }
catch (e) { haFehler = e instanceof TypeError ? "Home Assistant ist nicht erreichbar." : e.message; wechsle("auto"); }
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
