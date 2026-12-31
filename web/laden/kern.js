// Rechenkern: Preise, Stationen, Ladeplanung. Ohne Browser-Abhängigkeiten, damit er testbar ist.
import { BETREIBER, OHNE_ROAMING, MAERKTE } from "./tarife.js";

/* ---------- Preise ---------- */
export const tagText = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function opSchluessel(betreiber) {
  for (const k in BETREIBER) if (BETREIBER[k][1].test(betreiber || "")) return k;
  return null;
}

// "0,54" | "0,54-0,89" | "ab 0,74" -> Preis; leer -> undefined; Unsinn -> null
export function lesePreis(text) {
  const t = String(text ?? "").replace(/€|\/kWh/gi, "").trim();
  if (!t) return undefined;
  const zahl = x => { const n = parseFloat(x.replace(",", ".")); return n > 3 ? n / 100 : n; }; // 54 = Cent
  let m;
  if ((m = t.match(/^ab\s*(\d+(?:[.,]\d+)?)$/i))) return [zahl(m[1]), null];
  if ((m = t.match(/^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)$/))) return [zahl(m[1]), zahl(m[2])];
  if (/^\d+(?:[.,]\d+)?$/.test(t)) return zahl(t);
  return null;
}
const z = n => n.toFixed(2).replace(".", ",");
export function preisText(p) {
  if (p == null) return "";
  if (!Array.isArray(p)) return z(p);
  return p[1] == null ? "ab " + z(p[0]) : z(p[0]) + "–" + z(p[1]);
}
// Vorsichtiger Wert zum Vergleichen: bei Spannen die obere Grenze, bei "ab" zehn Prozent Aufschlag
export const rangPreis = p => Array.isArray(p) ? (p[1] ?? p[0] * 1.1) : p;

const passt = (regel, st) => regel.op ? regel.op === st.op
  : !!regel.name && (st.betreiber + " " + st.name).toLowerCase().includes(regel.name.toLowerCase());

// Preis einer Karte an einer Station. art: "ac" | "dc"
export function kartenPreis(karte, st, art, datum = new Date()) {
  const tag = tagText(datum);
  const r = karte.regeln.find(r => passt(r, st) && (!r.von || tag >= r.von) && (!r.bis || tag <= r.bis));
  const aus = r || (karte.fremd && !OHNE_ROAMING.includes(st.op) ? karte.fremd : null);
  if (!aus) return null;
  const preis = art === "ac" ? aus.ac : (st.dc > (aus.dcBis ?? 50) ? aus.hpc ?? aus.dc : aus.dc ?? aus.hpc);
  if (preis == null) return null;
  return { karte, preis, teils: !!aus.teils, rang: rangPreis(preis) * (aus.teils ? 1.1 : 1), start: aus.start || 0, block: art === "dc" ? aus.block : null, roaming: !r, bis: r?.bis };
}
export function allePreise(karten, st, art, datum) {
  return karten.map(k => kartenPreis(k, st, art, datum)).filter(Boolean).sort((a, b) => a.rang - b.rang || a.roaming - b.roaming);
}

/* ---------- Stationen aus dem Ladesäulenregister ---------- */
export const FELDER = ["OBJECTID", "Betreiber", "Anzeigename__Karte_", "Anzahl_Ladepunkte", "Nennleistung_Ladeeinrichtung__kW_", "Straße", "Hausnummer",
  "Postleitzahl", "Ort", "Öffnungszeiten", "Öffnungszeiten__Tageszeiten",
  ...[1, 2, 3, 4].flatMap(i => ["Steckertypen" + i, "Nennleistung_Stecker" + i])];

export function stationen(features) {
  const map = new Map();
  for (const { attributes: a, geometry: g } of features) {
    if (!g || !a.Betreiber || /milence|daimler truck/i.test(a.Betreiber)) continue; // reine Lkw-Netze
    let ac = 0, dc = 0;
    for (const i of [1, 2, 3, 4]) {
      const typen = (a["Steckertypen" + i] || "").split(";"), kw = String(a["Nennleistung_Stecker" + i] || "").split(";");
      typen.forEach((t, n) => {
        const p = parseFloat((kw[n] ?? kw[0] ?? "").replace(",", ".")) || 0;
        if (/CCS/.test(t)) dc = Math.max(dc, p); else if (/Typ 2/.test(t)) ac = Math.max(ac, p);
      });
    }
    if (!ac && !dc) continue;
    const betreiber = a.Betreiber.trim(), op = opSchluessel(betreiber);
    // Säulen desselben Betreibers im Umkreis von rund 150 m sind ein Standort
    const key = [betreiber, dc ? "d" : "a", Math.round(g.y * 700), Math.round(g.x * 450)].join("|");
    const da = map.get(key);
    if (da) { da.punkte += a.Anzahl_Ladepunkte || 1; da.dc = Math.max(da.dc, dc); da.ac = Math.max(da.ac, ac); da.zeiten ??= oeffnung(a); continue; }
    map.set(key, {
      id: key, lat: g.y, lon: g.x, betreiber, op, name: op ? BETREIBER[op][0] : (a.Anzeigename__Karte_ || betreiber).trim(),
      adresse: [a.Straße, a.Hausnummer].filter(Boolean).join(" "), ort: [a.Postleitzahl, a.Ort].filter(Boolean).join(" "),
      punkte: a.Anzahl_Ladepunkte || 1, ac, dc, zeiten: oeffnung(a),
    });
  }
  return [...map.values()];
}
// -> null (keine Angabe) | "247" | 7 Einträge "HH:MM-HH:MM" ab Montag
function oeffnung(a) {
  if (a.Öffnungszeiten === "247") return "247";
  const t = (a.Öffnungszeiten__Tageszeiten || "").split(";").map(s => s.trim()).filter(Boolean);
  return t.length === 7 ? t : null;
}
export function istOffen(st, datum) {
  if (st.zeiten === "247") return true;
  const tag = (datum.getDay() + 6) % 7;
  const fenster = st.zeiten ? st.zeiten[tag] : MAERKTE.includes(st.op) ? (tag === 6 ? "00:00-00:00" : "07:00-21:00") : null;
  if (!fenster) return true;
  const [von, bis] = fenster.split("-").map(s => { const [h, m] = s.split(":"); return h * 60 + +m; });
  const jetzt = datum.getHours() * 60 + datum.getMinutes();
  return bis >= von ? jetzt >= von && jetzt < bis + (bis === 1439 ? 1 : 0) : jetzt >= von || jetzt < bis;
}

/* ---------- Live-Belegung (MobiData BW, Meldungen der Betreiber) ---------- */
export const LIVE_FELDER = ["geometry", "source", "operator_name", "max_electric_power", ...["available", "charging", "reserved", "unknown", "inoperative", "outoforder"].map(x => `chargepoint_${x}_count`), "status_last_updated", "realtime_data_outdated"];
const LIVE_OP = [["enbw", /^enbw$/i], ["ewe", /^de\*ewe/i], ["tesla", /^tesla/i], ["electra", /^electra$/i]]; // heißen dort anders als im Register
const liveOp = n => opSchluessel(n) || LIVE_OP.find(([, r]) => r.test(n || ""))?.[0] || null;
const FUELL = new Set("gmbh mbh deutschland germany energie energien service services charging stadtwerke holding ladestation dienstleistung gesellschaft".split(" "));
const worte = s => (s || "").toLowerCase().split(/[^a-zäöüß0-9]+/).filter(w => w.length > 3 && !FUELL.has(w));

// Schreibt an jede Station .live = { frei, belegt, defekt, unklar, gesamt, zeit, alt } oder null
// quellen: { uid: Zeitpunkt der letzten Meldung }. Manche Betreiber hängen Stunden hinterher, ohne dass der Dienst das kennzeichnet.
export const HOECHSTALTER = 45 * 6e4;
export function belege(sts, features, quellen = {}, jetzt = Date.now()) {
  const an = new Map(), neu = {}, zahl = {};
  for (const { properties: p } of features) { zahl[p.source] = (zahl[p.source] || 0) + 1; const z = +new Date(p.status_last_updated || 0); if (!(neu[p.source] > z)) neu[p.source] = z; }
  const stand = q => quellen[q] ? +new Date(quellen[q]) : zahl[q] >= 20 ? neu[q] : jetzt;
  for (const { geometry: g, properties: p } of features) {
    if (!g || p.realtime_data_outdated == null) continue;
    const [lon, lat] = g.coordinates, op = liveOp(p.operator_name), w = worte(p.operator_name), dc = p.max_electric_power >= 43000, n = x => p[`chargepoint_${x}_count`] || 0;
    const l = { frei: n("available"), belegt: n("charging") + n("reserved"), defekt: n("inoperative") + n("outoforder"), unklar: n("unknown") }; l.gesamt = l.frei + l.belegt + l.defekt + l.unklar;
    if (!l.gesamt) continue;
    let best = null, wert = Infinity;
    for (const s of sts) {
      if (Math.abs(s.lat - lat) > .002 || !s.dc === dc) continue;
      const d = km([s.lon, s.lat], [lon, lat]); if (d > .18 || op !== s.op) continue;
      // Kleine Betreiber melden oft über Sammelanbieter mit anderem Namen: nur direkt nebenan und bei passender Größe gleichsetzen
      const sicher = op || w.some(x => worte(s.betreiber + " " + s.name).includes(x));
      if (!sicher && (d > .06 || l.gesamt > s.punkte + 1)) continue;
      const v = d + (sicher ? 0 : 1); if (v < wert) { wert = v; best = s; }
    }
    if (!best) continue;
    const q = an.get(best) || an.set(best, new Map()).get(best), spaet = jetzt - stand(p.source) > HOECHSTALTER, alt = p.realtime_data_outdated || spaet, key = p.source + alt, da = q.get(key);
    if (da) { for (const k of ["frei", "belegt", "defekt", "unklar", "gesamt"]) da[k] += l[k]; if (!da.spaet && p.status_last_updated > da.zeit) da.zeit = p.status_last_updated; }
    else q.set(key, { ...l, zeit: spaet ? new Date(stand(p.source)).toISOString() : p.status_last_updated, alt, spaet });
  }
  // Meldet mehr als eine Quelle denselben Standort, zählt die aktuelle mit den meisten Ladepunkten
  for (const s of sts) s.live = an.has(s) ? [...an.get(s).values()].sort((a, b) => a.alt - b.alt || b.gesamt - a.gesamt)[0] : null;
  // Große Standorte stehen im Register manchmal als zwei Einträge: beide zeigen dann den Stand des ganzen Standorts
  for (const s of sts) if (!s.live) s.live = sts.find(t => an.has(t) && t.betreiber === s.betreiber && !t.dc === !s.dc && Math.abs(t.lat - s.lat) < .002 && km([t.lon, t.lat], [s.lon, s.lat]) < .2)?.live || null;
}
// -> "frei" | "voll" | "defekt" | null (nicht gemeldet oder veraltet)
export function belegung(st) {
  const l = st.live; if (!l || l.alt) return null;
  return l.frei ? "frei" : l.unklar ? null : l.belegt ? "voll" : "defekt";
}
export const blockiert = st => /voll|defekt/.test(belegung(st) || "");
// Der letzte Stand einer verspäteten Quelle hilft nur kurz. Nach drei Stunden sagt er nichts mehr aus, dann ist die Belegung einfach unbekannt
export const letzterStand = (st, jetzt = Date.now()) => { const l = st.live; return l?.alt && l.unklar < l.gesamt && jetzt - new Date(l.zeit) < 3 * 36e5 ? l : null; };
// Reihenfolge der Liste: volle und gestörte Säulen ans Ende, sonst nach Preis, bei gleichem Preis die nächste zuerst. .weit ist die Luftlinie in km
export const reihe = (sts, von) => sts.map(s => ({ ...s, weit: km([von.lon, von.lat], [s.lon, s.lat]) }))
  .sort((a, b) => blockiert(a) - blockiert(b) || (a.preis?.rang ?? 9) - (b.preis?.rang ?? 9) || a.weit - b.weit);

/* ---------- Strecke ---------- */
const RAD = Math.PI / 180;
export function km(a, b) { // [lon, lat]
  const x = (b[0] - a[0]) * RAD * Math.cos((a[1] + b[1]) / 2 * RAD), y = (b[1] - a[1]) * RAD;
  return Math.hypot(x, y) * 6371;
}
// Die Ortssuche meldet einen Bahnhof oder Platz mehrfach: Gebäude, Gleise, Haltestellen. Gleiches steht nur einmal da
export const ohneDoppelte = orte => orte.filter((o, i) => !orte.slice(0, i).some(x => x.name === o.name && (x.zusatz === o.zusatz || km([x.lon, x.lat], [o.lon, o.lat]) < .5)));
export function vereinfache(pts, tolKm) { // Douglas-Peucker ohne Rekursion
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stapel = [[0, pts.length - 1]];
  while (stapel.length) {
    const [a, b] = stapel.pop(); let max = 0, idx = 0;
    for (let i = a + 1; i < b; i++) { const d = abstand(pts[i], pts[a], pts[b]).d; if (d > max) { max = d; idx = i; } }
    if (max > tolKm) { keep[idx] = 1; stapel.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function abstand(p, a, b) {
  const c = Math.cos(p[1] * RAD) * 111.19, k = 111.19;
  const ax = (a[0] - p[0]) * c, ay = (a[1] - p[1]) * k, dx = (b[0] - a[0]) * c, dy = (b[1] - a[1]) * k;
  const l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
  return { d: Math.hypot(ax + t * dx, ay + t * dy), t };
}
export function kumuliert(pts, gesamtKm) {
  const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + km(pts[i - 1], pts[i]));
  const f = gesamtKm ? gesamtKm / s[s.length - 1] : 1; return s.map(x => x * f);
}
export function punktBei(pts, cum, ziel) {
  let a = 0, b = cum.length - 1;
  while (a < b) { const m = (a + b) >> 1; if (cum[m] < ziel) a = m + 1; else b = m; }
  return pts[a];
}
// Lage jeder Station an der Strecke: km = Streckenkilometer, off = Luftlinie zur Strecke
export function verorte(sts, pts, cum) {
  return sts.map(st => {
    let best = Infinity, pos = 0; const p = [st.lon, st.lat];
    for (let i = 1; i < pts.length; i++) {
      if (Math.min(Math.abs(pts[i][1] - p[1]), Math.abs(pts[i - 1][1] - p[1])) > .3) continue;
      const r = abstand(p, pts[i - 1], pts[i]);
      if (r.d < best) { best = r.d; pos = cum[i - 1] + r.t * (cum[i] - cum[i - 1]); }
    }
    return { ...st, km: pos, off: best };
  });
}

/* ---------- Ladekurve ID. Buzz Pro (Näherung für die 77-kWh-Batterie) ---------- */
const KURVE = [[0, 100], [8, 160], [25, 165], [35, 145], [45, 122], [55, 105], [65, 90], [75, 76], [80, 66], [90, 38], [100, 8]];
function kurve(soc) {
  for (let i = 1; i < KURVE.length; i++) if (soc <= KURVE[i][0]) {
    const [a, pa] = KURVE[i - 1], [b, pb] = KURVE[i]; return pa + (pb - pa) * (soc - a) / (b - a);
  }
  return 8;
}
const zeitTab = new Map();
// zehn80: Minuten von 10 auf 80 % bei anderen Autos; ohne Angabe gilt die Kurve des Buzz.
// Die Form der Kurve bleibt gleich, ihre Höhe wird so gestreckt, dass die Ladezeit des Autos stimmt.
let buzzZeit = 0;
const streckung = (akku, zehn80) => { if (!zehn80) return 1; if (!buzzZeit) for (let s = 10; s < 80; s++) buzzZeit += .6 * 77 / kurve(s + .5); return buzzZeit * akku / 77 / zehn80; };
export function ladeMinuten(von, bis, kw, akku, zehn80) { // Prozentwerte
  const f = streckung(akku, zehn80), key = [Math.min(kw, 400), akku, zehn80].join("|");
  let t = zeitTab.get(key);
  if (!t) { t = [0]; for (let s = 0; s < 100; s++) t.push(t[s] + akku / 100 / Math.min(kw * .95, kurve(s + .5) * f) * 60); zeitTab.set(key, t); }
  const g = x => { x = Math.max(0, Math.min(100, x)); const i = Math.floor(x); return i >= 100 ? t[100] : t[i] + (x - i) * (t[i + 1] - t[i]); };
  return Math.max(0, g(bis) - g(von));
}
export const VERLUST = .06;     // Ladeverlust an DC-Säulen, wird mitbezahlt
export const STOPP_MIN = 7;            // Einparken, anstecken, freischalten
export const MIN_LADUNG = 15;     // Prozentpunkte: kürzere Halte lohnen den Aufwand nicht
export function ladeKosten(st, von, bis, akku, zehn80, mehrMin = 0) { // mehrMin: so viel länger dauert es mit kalter Batterie
  const kwh = (bis - von) / 100 * akku / (1 - VERLUST), min = ladeMinuten(von, bis, st.dc, akku, zehn80) + mehrMin;
  const b = st.preis.block; // Blockiergebühr zählt nur, soweit sie in die Ladezeit fällt
  return { kwh, min, euro: kwh * st.preis.rang + (st.preis.start || 0) + (b ? Math.max(0, min + 5 - b[1]) * b[0] : 0) };
}

/* ---------- Batterietemperatur und Vorheizen ----------
   Näherung für die ID.-Modelle von VW, auf etwa 1 bis 2 °C und wenige Minuten genau. Abgeglichen mit Messungen an ID. Buzz, ID.7,
   ID.4 und ID.3 (bevolt.com, ADAC, ÖAMTC, elektroautofahrer.net). t: Batterie, luft: außen, beides in °C */
const WARM = 20;           // darüber bietet das Auto das Heizen nicht an
const HEIZT_BIS = 23, HEIZ_KW = 4.4, HEIZ_RESERVE = 3; // Grad, kW, Minuten
const zieht = (t, ziel, min, traege) => ziel + (t - ziel) * Math.exp(-min / traege);
export const geparkt = (t, luft, min) => zieht(t, luft, min, 480); // gleicht sich in einigen Stunden an die Luft an
export function gefahren(t, luft, min) { // pendelt sich je nach Wetter ein, bei Frost um 10 °C. Nach dem Schnellladen kühlt das Auto erst zügig auf 25 °C
  const ziel = 12 + .7 * luft;
  if (t > 25 && ziel < 25) { const bis25 = 30 * Math.log((t - ziel) / (25 - ziel)); if (min <= bis25) return zieht(t, ziel, min, 30); min -= bis25; t = 25; }
  return zieht(t, ziel, min, 90);
}
const heizMin = (t, akku) => .03 * akku * (24.5 - t); // so lange zeigt es ungefähr auch das Auto an
// Späteste Minute der Fahrt, in der das Heizen beginnen muss, damit die Batterie an der Säule warm ist. Ist die Fahrt zu kurz: gleich beim Losfahren.
// ohne, mit: Temperatur an der Säule. ab ist null, wenn sie auch ohne Heizen warm genug ist
export function heizplan(t, luft, min, akku) {
  const ohne = gefahren(t, luft, min); if (ohne >= WARM) return { ab: null, ohne, mit: ohne, min: 0, kwh: 0 };
  let ab = Math.floor(min); while (ab > 0 && min - ab < heizMin(gefahren(t, luft, ab), akku) + HEIZ_RESERVE) ab--;
  const los = gefahren(t, luft, ab), dauer = Math.min(min - ab, heizMin(los, akku));
  return { ab, ohne, mit: Math.min(HEIZT_BIS, los + dauer / (.03 * akku)), min: dauer, kwh: HEIZ_KW * dauer / 60 };
}
// Kalt nimmt die Batterie weniger Leistung an und wärmt sich beim Laden auf. mehr: Minuten länger als warm, t: Temperatur danach
export function kaltLaden(von, bis, kw, akku, zehn80, t) {
  const f = streckung(akku, zehn80); let mehr = 0;
  for (let s = von; s < bis; s++) {
    const kwh = Math.min(1, bis - s) * akku / 100, warm = Math.min(kw * .95, kurve(s + .5) * f), kalt = Math.min(warm, Math.max(45, 7 * t) * akku / 77), min = kwh / kalt * 60;
    mehr += min - kwh / warm * 60; t = Math.max(t, Math.min(46, t + Math.max(t < WARM ? .8 : 0, 1.6 * Math.min(1, (kalt * 77 / akku / 150) ** 2)) * min));
  }
  return { mehr, t };
}
// Säule st nach min Minuten Fahrt, Ankunft ohne Heizen mit an %, geladen bis bis %: Was bringt das Vorheizen, und wird es eingeplant?
// o.heizen: 0 nie, 1 wenn es mindestens zwei Minuten spart und jede davon höchstens o.lohnt Euro kostet, 2 immer. boden: So viel % müssen bei der Ankunft bleiben
export function vorheizen(o, t, min, an, bis, st, boden) {
  const h = heizplan(t, o.luft, min, o.akku), weg = h.kwh / o.akku * 100, euro = h.kwh / (1 - VERLUST) * st.preis.rang, lade = (von, grad) => { const v = Math.max(0, von), k = kaltLaden(v, Math.max(v, bis), st.dc, o.akku, o.zehn80, grad); return { mehr: k.mehr, t: k.t, min: k.mehr + ladeMinuten(v, Math.max(v, bis), st.dc, o.akku, o.zehn80) }; };
  const kalt = lade(an, h.ohne); if (h.ab == null) return { ...h, warm: true, plan: false, an, mehr: kalt.mehr, t: kalt.t, spart: 0, euro };
  const warm = lade(an - weg, h.mit), spart = kalt.min - warm.min, reicht = an - weg >= boden - 1.5; // Der Strom fürs Heizen muss nachgeladen werden, das zählt mit
  const plan = !!o.heizen && reicht && h.min >= 8 && (o.heizen > 1 || spart >= 2 && euro <= spart * o.lohnt), w = plan ? warm : kalt;
  return { ...h, plan, knapp: !reicht, spart, euro, an: plan ? an - weg : an, mehr: w.mehr, t: w.t };
}
// So viel Ladung braucht das Vorheizen vor dem ersten Stopp ungefähr, in %. Dann plant plane() dort mehr Rest ein
export function heizVorrat(o) {
  if (o.batterie == null || !o.heizen) return 0;
  const v = vorheizen(o, o.batterie, 75, 15, 65, { dc: 300, preis: { rang: .5 } }, 0); return v.plan ? Math.ceil(v.kwh / o.akku * 100) : 0;
}
// Mittel der stündlichen Wettervorhersage von a bis b (Zeitpunkte). null, wenn sie nicht so weit reicht
export function tempMittel({ time, temperature_2m: grad }, a, b = a) {
  const w = grad.filter((x, i) => x != null && time[i] * 1000 >= +a - 18e5 && time[i] * 1000 <= +b + 18e5); return w.length ? w.reduce((s, x) => s + x, 0) / w.length : null;
}
// Weg nach min Minuten auf einer Etappe des Routendienstes, in km. Ohne dessen Einzelzeiten zählt das mittlere Tempo
export function kmNach(etappe, min) {
  const { duration: s, distance: m } = etappe.annotation || {}, teil = Math.min(1, Math.max(0, min * 60 / etappe.duration)); if (!s?.length) return etappe.distance / 1000 * teil;
  let rest = s.reduce((a, x) => a + x, 0) * teil, weg = 0; for (let i = 0; i < s.length && rest > 0; i++) { weg += m[i] * Math.min(1, s[i] ? rest / s[i] : 1); rest -= s[i]; } return weg / 1000;
}

/* ---------- Ladeplanung ----------
   Dynamische Programmierung über (Station, Ladestand bei Ankunft).
   o: { strecke km, akku kWh, soc %, verbrauch kWh/100km, reserve %, vorrat % (zusätzlich vor dem ersten Stopp), ziel %, maxSoc %, stundenwert €/h }
   sts: verortete Stationen mit .preis; optional .umwegKm / .umwegMin (echt gemessen) */
export function kandidaten(sts, o) {
  const breite = Math.max(8, o.strecke / 70), faecher = new Map();
  for (const s of sts) {
    const umwegKm = s.umwegKm ?? s.off * 2.6 + .4, umwegMin = s.umwegMin ?? umwegKm * 1.2;
    const wert = s.preis.rang * 35 + o.stundenwert * (umwegMin + ladeMinuten(20, 65, s.dc, o.akku, o.zehn80)) / 60 + umwegKm * o.verbrauch / 100 * s.preis.rang;
    const f = Math.floor(s.km / breite); (faecher.get(f) || faecher.set(f, []).get(f)).push({ ...s, umwegKm, umwegMin, wert });
  }
  return [...faecher.values()].flatMap(l => l.sort((a, b) => a.wert - b.wert).slice(0, 4)).sort((a, b) => a.km - b.km);
}

export function plane(sts, o) {
  const k = kandidaten(sts, o), n = k.length, pct = o.verbrauch / o.akku; // % je km
  const memo = new Map();
  const bedarf = (kmA, umA, kmB, umB) => (Math.max(0, kmB - kmA) + umA / 2 + umB / 2) * pct;
  function ab(i, soc) { // beste Fortsetzung ab Station i bei Ankunft mit soc (ganzzahlig, abgerundet)
    const key = i * 101 + soc; if (memo.has(key)) return memo.get(key);
    const s = k[i]; let best = null;
    const zumZiel = Math.ceil(bedarf(s.km, s.umwegKm, o.strecke, 0) + o.ziel);
    const stufen = new Set([zumZiel]); for (let t = Math.ceil((soc + MIN_LADUNG) / 5) * 5; t <= o.maxSoc; t += 5) stufen.add(t);
    for (const t of stufen) {
      if (t <= soc || t > o.maxSoc) continue;
      const l = ladeKosten(s, soc, t, o.akku, o.zehn80);
      const hier = l.euro + o.stundenwert * (l.min + STOPP_MIN + s.umwegMin) / 60;
      if (best && hier >= best.wert) continue;
      if (t >= zumZiel) { if (!best || hier < best.wert) best = { wert: hier, t, j: -1 }; continue; }
      for (let j = i + 1; j < n; j++) {
        const an = Math.floor(t - bedarf(s.km, s.umwegKm, k[j].km, k[j].umwegKm));
        if (an < o.reserve) { if (t - (k[j].km - s.km) * pct < o.reserve) break; continue; }
        if (k[j].km - s.km < 15) continue;
        const w = ab(j, an); if (w && (!best || hier + w.wert < best.wert)) best = { wert: hier + w.wert, t, j };
      }
    }
    memo.set(key, best); return best;
  }
  const direkt = o.soc - o.strecke * pct;
  if (direkt >= o.ziel) return { stopps: [], ankunft: direkt, wert: 0 };
  let best = null; const boden = o.reserve + (o.vorrat || 0);
  for (let j = 0; j < n; j++) {
    const an = Math.floor(o.soc - bedarf(0, 0, k[j].km, k[j].umwegKm));
    if (an < boden) { if (o.soc - k[j].km * pct < boden) break; continue; }
    if (an >= o.maxSoc) continue;
    const w = ab(j, an); if (w && (!best || w.wert < best.wert)) best = { wert: w.wert, j, an };
  }
  if (!best) return null;
  const stopps = []; let { j, an } = best;
  while (j >= 0) {
    const w = ab(j, an), s = k[j]; stopps.push({ st: s, von: an, bis: w.t, ...ladeKosten(s, an, w.t, o.akku, o.zehn80) });
    if (w.j < 0) return { stopps, wert: best.wert, ankunft: Math.floor(w.t - bedarf(s.km, s.umwegKm, o.strecke, 0)) };
    an = Math.floor(w.t - bedarf(s.km, s.umwegKm, k[w.j].km, k[w.j].umwegKm)); j = w.j;
  }
}
// Rechnet den Plan mit den tatsächlichen Etappen (km, min) nach und setzt Uhrzeiten
// o.batterie: Temperatur beim Losfahren, fehlt sie, spielt Kälte keine Rolle. o.zielSt: { dc, preis }, wenn am Ziel selbst schnell geladen wird
export function nachrechnen(plan, etappen, o, start) {
  let soc = o.soc, zeit = +start, tief = 100, t = o.batterie ?? null; const stopps = [], kennt = t != null;
  const anfahrt = (e, bis, st, boden) => { // Fahrt zur Säule. heizen.um: ab wann die Batterie geheizt wird
    let an = soc - e.km * o.verbrauch / o.akku, heizen = null; const los = zeit; zeit += e.min * 6e4;
    if (kennt) { heizen = vorheizen(o, t, e.min, an, Math.max(an, bis), st, boden); an = heizen.an; t = heizen.t; if (heizen.plan) heizen.um = new Date(los + heizen.ab * 6e4); }
    return { an, heizen };
  };
  plan.stopps.forEach((s, i) => {
    const { an, heizen } = anfahrt(etappen[i], s.bis, s.st, o.reserve); tief = Math.min(tief, an);
    const l = ladeKosten(s.st, Math.max(0, an), Math.max(an, s.bis), o.akku, o.zehn80, heizen?.mehr), ankunft = new Date(zeit);
    zeit += (l.min + STOPP_MIN) * 6e4; stopps.push({ ...s, ...l, von: an, bis: Math.max(an, s.bis), ankunft, abfahrt: new Date(zeit), heizen }); soc = Math.max(an, s.bis);
  });
  const e = etappen[etappen.length - 1], z = o.zielSt ? anfahrt(e, 80, o.zielSt, o.ziel) : null; if (z) soc = z.an; else { zeit += e.min * 6e4; soc -= e.km * o.verbrauch / o.akku; }
  return { stopps, heizen: z?.heizen || null, ankunftSoc: soc, ankunft: new Date(zeit), tief, euro: stopps.reduce((a, s) => a + s.euro, 0), kwh: stopps.reduce((a, s) => a + s.kwh, 0), ladeMin: stopps.reduce((a, s) => a + s.min + STOPP_MIN, 0), fahrMin: etappen.reduce((a, x) => a + x.min, 0), km: etappen.reduce((a, x) => a + x.km, 0) };
}
