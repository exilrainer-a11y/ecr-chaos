// WC, Essen und Hunderunde rund um eine Ladesäule aus OpenStreetMap. Ohne Browser-Abhängigkeiten, damit es testbar ist.
import { km } from "./kern.js";

export const NAHE = { wc: ["WC", 500], essen: ["Essen", 500], hund: ["Hunderunde", 600] }; // Umkreis in Metern, Luftlinie
const RAND = 620;
export const ortKey = s => s.lat.toFixed(4) + "," + s.lon.toFixed(4);

// Kästen [Süd, West, Nord, Ost] um die Säulen; überlappende werden zusammengelegt, das schont den Dienst
export function umKaesten(sts) {
  const flaeche = k => (k[2] - k[0]) * (k[3] - k[1]), aus = [];
  for (const s of sts) {
    const dy = RAND / 111190, dx = dy / Math.cos(s.lat * Math.PI / 180), k = [s.lat - dy, s.lon - dx, s.lat + dy, s.lon + dx];
    const da = aus.find(x => { const u = [Math.min(x.k[0], k[0]), Math.min(x.k[1], k[1]), Math.max(x.k[2], k[2]), Math.max(x.k[3], k[3])]; if (flaeche(u) > (flaeche(x.k) + flaeche(k)) * 1.05) return false; x.k = u; return true; });
    if (da) da.sts.push(s); else aus.push({ k, sts: [s] });
  }
  return aus;
}
export const umFrage = kaesten => "[out:json][timeout:25];(" + kaesten.map(k => {
  const b = "(" + k.map(x => x.toFixed(5)).join(",") + ");";
  return `nw["amenity"~"^(toilets|restaurant|fast_food|cafe|biergarten|fuel)$"]${b}nw["shop"~"^(bakery|supermarket)$"]${b}nw["leisure"~"^(park|dog_park)$"]${b}`
    + `way["highway"~"^(path|track|footway|services)$"]["footway"!~"^(sidewalk|crossing)$"]${b}way["landuse"="forest"]${b}way["natural"="wood"]${b}`;
}).join("") + ");out geom qt;";

const ESSEN = { restaurant: "Restaurant", fast_food: "Imbiss", cafe: "Café", biergarten: "Biergarten", bakery: "Bäcker", supermarket: "Supermarkt" };
const laenge = g => { let m = 0; for (let i = 1; i < g.length; i++) m += km([g[i - 1].lon, g[i - 1].lat], [g[i].lon, g[i].lat]) * 1000; return m; };
// -> [[Bereich, Bezeichnung, nurVermutet]]; geraten wird nur beim WC, etwa an Tankstellen
export function einordnen(t, meter) {
  const aus = [], zu = /^(no|private)$/.test(t.access || "");
  if (zu) return aus;
  const essen = ESSEN[t.amenity] || ESSEN[t.shop];
  if (essen) aus.push(["essen", essen]);
  if (t.amenity === "toilets") aus.push(["wc", t.access === "customers" ? "WC für Kunden" : "WC"]);
  else if (/^(yes|customers)$/.test(t.toilets || "")) aus.push(["wc", "WC bei"]);
  else if (t.toilets !== "no" && (t.amenity === "fuel" && !/^(yes|only)$/.test(t.automated || "") || t.highway === "services" || t.amenity === "fast_food" && t.brand)) aus.push(["wc", "WC wohl bei", true]);
  if (t.dog === "no") return aus;
  if (t.leisure === "dog_park") aus.push(["hund", "Hundewiese"]); else if (t.leisure === "park") aus.push(["hund", "Park"]);
  else if (t.landuse === "forest" || t.natural === "wood") aus.push(["hund", "Wald"]);
  else if (t.highway === "track" && meter >= 100) aus.push(["hund", "Feldweg"]);
  else if (/^(path|footway)$/.test(t.highway || "") && meter >= 150) aus.push(["hund", "Fußweg"]); // kurze Stücke sind meist Zugänge am Parkplatz
  return aus;
}
function naechster(s, g) { // nächster Punkt auf einer Linie oder einem Rand
  const c = Math.cos(s.lat * Math.PI / 180) * 111190, k = 111190; let best = { m: Infinity };
  const pruefe = (x, y) => { const m = Math.hypot(x, y); if (m < best.m) best = { m, lat: s.lat + y / k, lon: s.lon + x / c }; };
  const p = g.map(q => [(q.lon - s.lon) * c, (q.lat - s.lat) * k]);
  if (p.length === 1) pruefe(...p[0]);
  for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0; pruefe(ax + t * dx, ay + t * dy); }
  return best;
}
const TAGE = { Tu: "Di", We: "Mi", Th: "Do", Su: "So", PH: "Feiertag", off: "zu", closed: "zu" };
const zeiten = z => !z ? "" : z === "24/7" ? "rund um die Uhr" : z.length > 70 ? "" : z.replace(/\b(Tu|We|Th|Su|PH|off|closed)\b/g, x => TAGE[x]).replace(/;\s*/g, ", ");
// Je Säule { wc, essen, hund }: höchstens fünf Orte je Bereich, der nächste zuerst
export function zuordnen(sts, elemente) {
  const orte = elemente.map(e => ({ t: e.tags || {}, g: (e.geometry || (e.lat != null ? [e] : [])).filter(Boolean) })).filter(o => o.g.length).flatMap(o => einordnen(o.t, laenge(o.g)).map(([bereich, was, wohl]) => ({ ...o, bereich, was, wohl })));
  return sts.map(s => {
    const aus = { wc: [], essen: [], hund: [] };
    for (const o of orte) {
      const n = naechster(s, o.g); if (n.m > NAHE[o.bereich][1]) continue;
      aus[o.bereich].push({ was: o.was, name: String(o.t.name || o.t.brand || "").slice(0, 60), m: Math.round(n.m / 10) * 10, lat: +n.lat.toFixed(5), lon: +n.lon.toFixed(5), zeit: zeiten(o.t.opening_hours), ...(o.wohl ? { wohl: true } : {}), ...(o.t.fee === "yes" ? { kostet: true } : {}) });
    }
    for (const b in aus) { // beim Hund zählt jede Art nur einmal, sonst stünden dort fünf Feldwege
      aus[b].sort((x, y) => !!x.wohl - !!y.wohl || x.m - y.m);
      if (b === "hund") aus[b] = aus[b].filter((x, i, a) => a.findIndex(y => y.was === x.was) === i);
      aus[b] = aus[b].slice(0, 5);
    }
    return aus;
  });
}
