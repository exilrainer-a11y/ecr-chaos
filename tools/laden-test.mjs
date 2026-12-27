// Aufruf: node --test tools/laden-test.mjs
import test from "node:test"; import assert from "node:assert/strict";
import * as K from "../web/laden/kern.js"; import { TARIFE, BETREIBER } from "../web/laden/tarife.js";
const karte = id => TARIFE.find(t => t.id === id), d = s => new Date(s + "T12:00");
const st = (op, dc = 300, x = {}) => ({ op, dc, ac: 22, betreiber: op, name: op, ...x });

test("Tarifdaten sind schlüssig", () => {
  assert.equal(new Set(TARIFE.map(t => t.id)).size, TARIFE.length);
  for (const t of TARIFE) for (const r of t.regeln) assert.ok(BETREIBER[r.op], t.id + " " + r.op);
});
test("Betreiber werden erkannt", () => {
  for (const [n, k] of [["EnBW mobility+ AG und Co.KG ", "enbw"], ["BP Europa SE", "aral"], ["ALDI SÜD Immobilienverwaltungs-GmbH & Co. oHG", "aldisued"],
    ["EWE Go HOCHTIEF Ladepartner GmbH & Co. KG", "ewe"], ["EnBW Ostwürttemberg DonauRies AG", null], ["Mercedes-Benz AG", null]]) assert.equal(K.opSchluessel(n), k, n);
});
test("Preise: Leistungsklasse, Aktion mit Enddatum, Roaming", () => {
  const p = (id, s, tag = "2026-12-27", art = "dc") => K.kartenPreis(karte(id), s, art, d(tag))?.preis;
  assert.equal(p("aral-klassik", st("aral", 50)), .52); assert.equal(p("aral-klassik", st("aral", 300)), .62);
  assert.equal(p("lidl", st("lidl", 60)), .27); assert.equal(p("lidl", st("lidl", 60), "2027-01-01"), .44); assert.equal(p("lidl", st("lidl", 150), "2027-01-01"), .47);
  assert.equal(p("adac", st("aral")), .55); assert.equal(p("adac", st("aral"), "2027-01-01"), .52); assert.equal(p("adac", st(null)), .75);
  assert.equal(p("adac", st("lidl")), undefined); assert.equal(p("enbw-m", st("enbw"), undefined, "ac"), .44);
});
test("Günstigste Karte zuerst, Spannen vorsichtig gewertet", () => {
  const l = K.allePreise([karte("enbw-s"), karte("aral-klassik"), karte("adhoc")], st("allego"), "dc", d("2026-12-27"));
  assert.deepEqual(l.map(x => x.karte.id), ["adhoc", "aral-klassik", "enbw-s"]);
});
test("Preiseingabe", () => {
  assert.equal(K.lesePreis("0,54"), .54); assert.equal(K.lesePreis("54"), .54); assert.deepEqual(K.lesePreis("0,54–0,89"), [.54, .89]);
  assert.deepEqual(K.lesePreis("ab 0,74"), [.74, null]); assert.equal(K.lesePreis(""), undefined); assert.equal(K.lesePreis("abc"), null);
});
test("Öffnungszeiten", () => {
  assert.equal(K.istOffen({ op: "lidl", zeiten: null }, new Date("2026-12-27T12:00")), false); // Sonntag
  assert.equal(K.istOffen({ op: "lidl", zeiten: null }, new Date("2026-12-28T12:00")), true);
  assert.equal(K.istOffen({ op: "enbw", zeiten: null }, new Date("2026-12-27T03:00")), true);
  assert.equal(K.istOffen({ zeiten: Array(7).fill("06:00-22:00") }, new Date("2026-12-28T23:00")), false);
  assert.equal(K.istOffen({ zeiten: Array(7).fill("00:00-23:59") }, new Date("2026-12-28T23:59")), true);
});
const O = { strecke: 330, akku: 77, soc: 80, verbrauch: 25, reserve: 10, ziel: 15, maxSoc: 80, stundenwert: 8 };
const S = (km, preis, off = .3, x = {}) => ({ id: km + "", km, off, dc: 300, lat: 0, lon: 0, preis: { rang: preis, start: 0, block: null }, ...x });
test("Planung: nimmt die günstige Säule, hält Reserve und Ziel ein", () => {
  const p = K.plane([S(100, .79), S(150, .44), S(180, .79), S(200, .79)], O);
  assert.deepEqual(p.stopps.map(s => s.st.km), [150]); assert.ok(p.ankunft >= 15 && p.stopps[0].von >= 10);
});
test("Planung: ohne Stopp, unmöglich, und Umweg lohnt nicht für 1 Cent", () => {
  assert.equal(K.plane([], { ...O, strecke: 100 }).stopps.length, 0);
  assert.equal(K.plane([S(320, .4)], O), null);
  assert.equal(K.plane([S(150, .50), S(152, .49, 3)], O).stopps[0].st.km, 150);
});
test("Planung findet dasselbe Optimum wie erschöpfende Suche", () => {
  let r = 7; const z = () => (r = r * 16807 % 2147483647) / 2147483647;
  for (let v = 0; v < 25; v++) {
    const o = { ...O, strecke: 350 + z() * 250, soc: 50 + Math.floor(z() * 40) };
    const sts = Array.from({ length: 6 }, () => S(z() * o.strecke, .3 + z() * .5, z() * 2)).sort((a, b) => a.km - b.km);
    const k = K.kandidaten(sts, o), pct = o.verbrauch / o.akku; let best = Infinity;
    const geh = (i, soc, w) => { for (let t = 0; t <= 80; t++) { const c = k[i];
      const ziel = Math.ceil((o.strecke - c.km + c.umwegKm / 2) * pct + o.ziel);
      if (t <= soc || !(t === ziel || (t % 5 === 0 && t >= soc + K.MIN_LADUNG))) continue;
      const l = K.ladeKosten(c, soc, t, o.akku), h = w + l.euro + o.stundenwert * (l.min + K.STOPP_MIN + c.umwegMin) / 60;
      if (t >= ziel) best = Math.min(best, h);
      else for (let j = i + 1; j < k.length; j++) { const an = Math.floor(t - (k[j].km - c.km + (c.umwegKm + k[j].umwegKm) / 2) * pct); if (an >= o.reserve && k[j].km - c.km >= 15) geh(j, an, h); } } };
    k.forEach((c, i) => { const an = Math.floor(o.soc - (c.km + c.umwegKm / 2) * pct); if (an >= o.reserve && an < 80) geh(i, an, 0); });
    const p = o.soc - o.strecke * pct >= o.ziel ? null : K.plane(sts, o);
    if (p) assert.ok(Math.abs(p.wert - best) < 1e-6, `${p.wert} ${best}`); else if (o.soc - o.strecke * pct < o.ziel) assert.equal(best, Infinity);
  }
});
test("Ladezeit 10–80 % liegt beim ID. Buzz bei rund einer halben Stunde", () => { const m = K.ladeMinuten(10, 80, 300, 77); assert.ok(m > 26 && m < 34, m); });
