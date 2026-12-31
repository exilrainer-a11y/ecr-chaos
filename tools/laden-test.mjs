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
test("EWE Go: eigener Preis fest, Partnerpreis als unsicher gewertet; Electroverse ohne festen Preis", () => {
  const e = K.kartenPreis(karte("ewe"), st("ewe"), "dc"), f = K.kartenPreis(karte("ewe"), st("allego"), "dc");
  assert.deepEqual([e.preis, e.rang, e.teils], [.52, .52, false]); assert.equal(f.preis, .62); assert.ok(f.teils && f.rang > .66 && f.rang < .75);
  assert.equal(K.kartenPreis(karte("ewe"), st("lidl"), "dc"), null); assert.equal(K.kartenPreis(karte("electroverse"), st("aral"), "dc"), null);
});
const L = (operator_name, lat, lon, z = {}) => ({ geometry: { coordinates: [lon, lat] }, properties: { source: "a", operator_name, max_electric_power: 300000, chargepoint_available_count: 0, chargepoint_charging_count: 0,
  chargepoint_reserved_count: 0, chargepoint_unknown_count: 0, chargepoint_inoperative_count: 0, chargepoint_outoforder_count: 0, status_last_updated: "2026-12-27T11:00:00Z", realtime_data_outdated: false, ...z } });
const an = n => ({ chargepoint_available_count: n }), zu = n => ({ chargepoint_charging_count: n });
test("Live-Belegung landet beim richtigen Betreiber", () => {
  const P = (op, betreiber, lon, x = {}) => ({ op, betreiber, name: betreiber, lat: 51, lon, dc: 300, ac: 0, punkte: 8, ...x });
  const enbw = P("enbw", "EnBW mobility+ AG", 9), aral = P("aral", "BP Europa SE", 9.0003), stadt = P(null, "Städtische Werke AG", 9.1, { punkte: 2 }), ewe = P("ewe", "EWE Go", 9.2), langsam = P("ewe", "EWE Go", 9.2, { dc: 0, ac: 22 }), leer = P(null, "Bäckerei Muster", 9.3);
  K.belege([enbw, aral, stadt, ewe, langsam, leer], [L("ENBW", 51.0005, 9.0003, { ...an(3), ...zu(1) }), L("ENBW", 51, 9, { ...an(1) }), L("ENBW", 51, 9, { source: "b", ...zu(2) }), L("Aral pulse", 51, 9, zu(4)),
    L("Ladenetz", 51, 9.1001, zu(2)), L("DE*EWE", 51, 9.2, { ...an(4), realtime_data_outdated: true }), L("Tesla, Inc.", 51, 9.3, an(12)), L("Ladenetz", 51.0015, 9.3, an(1))], {}, +new Date("2026-12-27T11:10:00Z"));
  assert.deepEqual([enbw.live.frei, enbw.live.gesamt, K.belegung(enbw)], [4, 5, "frei"]); assert.equal(K.belegung(aral), "voll"); assert.equal(K.belegung(stadt), "voll");
  assert.ok(ewe.live.alt); assert.equal(K.belegung(ewe), null); assert.equal(langsam.live, null); assert.equal(leer.live, null);
});
test("Belegung: gestört, unklar, nicht gemeldet", () => {
  const b = x => K.belegung({ live: x && { frei: 0, belegt: 0, defekt: 0, unklar: 0, ...x } });
  assert.equal(b({ defekt: 2 }), "defekt"); assert.equal(b({ defekt: 1, belegt: 1 }), "voll"); assert.equal(b({ unklar: 1, belegt: 3 }), null); assert.equal(b(null), null);
});
test("Verspätete Quellen gelten nicht als live, geteilte Standorte zeigen denselben Stand", () => {
  const P = lon => ({ op: "enbw", betreiber: "EnBW mobility+ AG", name: "EnBW", lat: 51, lon, dc: 300, punkte: 4 }), jetzt = +new Date("2026-12-27T16:00:00Z"), a = P(9), b = P(9.0015), fern = P(9.02), f = [L("ENBW", 51, 9, an(3))];
  K.belege([a, b, fern], f, { a: "2026-12-27T15:58:00Z" }, jetzt); assert.equal(K.belegung(a), "frei"); assert.equal(K.belegung(b), "frei"); assert.equal(fern.live, null);
  K.belege([a, b], f, { a: "2026-12-27T11:52:00Z" }, jetzt); assert.equal(K.belegung(a), null); assert.ok(a.live.alt); assert.equal(a.live.zeit, "2026-12-27T11:52:00.000Z");
  K.belege([a], Array.from({ length: 20 }, () => f[0]), {}, jetzt); assert.equal(K.belegung(a), null); // Quellenliste nicht erreichbar
});

test("Alte Meldungen: Der letzte Stand hilft drei Stunden, danach ist die Belegung unbekannt", () => {
  const jetzt = Date.now(), l = (std, x = {}) => K.letzterStand({ live: { frei: 1, belegt: 1, defekt: 0, unklar: 0, gesamt: 2, alt: true, zeit: new Date(jetzt - std * 36e5).toISOString(), ...x } }, jetzt);
  assert.equal(l(2).frei, 1); assert.equal(l(25), null); assert.equal(l(1, { alt: false }), null); assert.equal(l(1, { unklar: 2 }), null); assert.equal(l(1, { zeit: null }), null); assert.equal(K.letzterStand({ live: null }), null);
});
test("Liste: günstigste zuerst, bei gleichem Preis die nächste, volle und gestörte ans Ende", () => {
  const s = (id, rang, lon, x) => ({ id, lat: 51, lon, preis: rang && { rang }, live: x && { frei: 0, belegt: 0, defekt: 0, unklar: 0, ...x } }), alle = [s("weit", .47, 9.2, { frei: 1 }), s("teuer", .62, 9), s("nah", .47, 9.01, { unklar: 2 }), s("voll", .3, 9, { belegt: 2 }), s("ohne Preis", null, 9), s("mittel", .47, 9.1)];
  const l = K.reihe(alle, { lat: 51, lon: 9 }); assert.deepEqual(l.map(x => x.id), ["nah", "mittel", "weit", "teuer", "ohne Preis", "voll"]); assert.ok(Math.abs(l[0].weit - .7) < .01, l[0].weit);
  assert.equal(K.reihe(alle, { lat: 51, lon: 9.3 })[0].id, "weit"); assert.equal(alle[0].weit, undefined);
});

test("Andere Autos: Ladezeit 10–80 % trifft den Richtwert, langsame Säule bremst", async () => {
  const { AUTOS } = await import("../web/laden/autos.js");
  assert.equal(new Set(AUTOS.map(a => a.id)).size, AUTOS.length);
  for (const a of AUTOS.filter(a => a.min)) { const m = K.ladeMinuten(10, 80, 400, a.akku, a.min); assert.ok(Math.abs(m - a.min) < 1, a.name + " " + m); assert.ok(K.ladeMinuten(10, 80, 50, a.akku, a.min) >= m); }
});

test("Versionsnummer passt zum Zwischenspeicher", async () => {
  const { VERSION } = await import("../web/laden/version.js"), { readFileSync } = await import("node:fs");
  assert.ok(readFileSync(new URL("../web/laden/sw.js", import.meta.url), "utf8").includes(`"laden-v${VERSION}"`));
});

test("Umgebung: WC, Essen, Hunderunde werden eingeordnet, der nächste Ort zuerst", async () => {
  const U = await import("../web/laden/umfeld.js"), s = { lat: 49, lon: 12 }, n = (m, tags) => ({ type: "node", lat: 49 + m / 111190, lon: 12, tags });
  const weg = (m, lang, tags) => ({ type: "way", tags, geometry: [{ lat: 49 + m / 111190, lon: 12 - lang / 2 / 72950 }, { lat: 49 + m / 111190, lon: 12 + lang / 2 / 72950 }] });
  const [u] = U.zuordnen([s], [n(300, { amenity: "toilets" }), n(90, { amenity: "fuel", name: "Aral" }), n(50, { amenity: "toilets", access: "private" }), n(80, { shop: "bakery", name: "Beck", opening_hours: "Mo-Sa 06:00-18:00; Su off" }), n(700, { amenity: "cafe" }),
    weg(150, 400, { highway: "track" }), weg(40, 60, { highway: "footway" }), weg(200, 500, { highway: "track" }), weg(100, 300, { leisure: "park", dog: "no" }), { type: "way", tags: { landuse: "forest" }, geometry: [null, { lat: 49.003, lon: 12 }] }]);
  assert.deepEqual(u.wc.map(x => [x.was, x.m, !!x.wohl]), [["WC", 300, false], ["WC wohl bei", 90, true]]);
  assert.deepEqual(u.essen.map(x => [x.was, x.m, x.zeit]), [["Bäcker", 80, "Mo-Sa 06:00-18:00, So zu"]]);
  assert.deepEqual(u.hund.map(x => [x.was, x.m]), [["Feldweg", 150], ["Wald", 330]]);
});
test("Umgebung: nahe Säulen teilen sich einen Kasten, ferne nicht", async () => {
  const U = await import("../web/laden/umfeld.js"), k = U.umKaesten([{ lat: 49, lon: 12 }, { lat: 49.001, lon: 12.001 }, { lat: 49.5, lon: 12 }]);
  assert.deepEqual(k.map(x => x.sts.length), [2, 1]); assert.ok(k[0].k[0] < 49 - .0055 && k[0].k[2] > 49.001 + .0055);
  const f = U.umFrage(k.map(x => x.k)); assert.equal(f.split("(").length, f.split(")").length); assert.ok(!/NaN|undefined/.test(f));
});
test("Auto-Ansicht: im Browser aus, in der Android-App passt sie auf jeden Autobildschirm", async () => {
  const { readFileSync } = await import("node:fs"), { runInNewContext } = await import("node:vm"), lies = f => readFileSync(new URL("../web/laden/" + f, import.meta.url), "utf8");
  const lauf = (kennung, width = 0, height = 0) => { const meta = { content: "alt" }, klassen = [], sicht = { width, height, scale: 1, addEventListener() {} }, window = { visualViewport: sicht };
    runInNewContext(lies("bord.js"), { window, navigator: { userAgent: "Mozilla/5.0 Chrome/140 " + kennung }, document: { querySelector: () => meta, documentElement: { classList: { add: k => klassen.push(k) } } }, localStorage: { getItem: () => null }, addEventListener() {} }); return { ...window, klassen, meta: meta.content }; };
  for (const k of ["Mobile Safari/537.36", "BuzzLaedtApp/1"]) { const r = lauf(k, 412, 800); assert.equal(r.BORD, false); assert.deepEqual([r.klassen, r.meta], [[], "alt"]); }
  for (const [b, h, breite] of [[800, 480, 800], [1280, 720, 943], [1920, 1080, 942], [1920, 484, 1920], [1042, 1080, 940]]) { const r = lauf("BuzzLaedtApp/1 BuzzLaedtBord", b, h); assert.deepEqual(r.klassen, ["bord"]); assert.match(r.meta, new RegExp(`^width=${breite},`)); }
  const fremd = lies("style.css").split("/* Bildschirm im Auto")[1].replace(/\/\*.*?\*\//g, "").split("}").map(z => z.split("{")[0].split("*/").at(-1).trim()).filter(Boolean).flatMap(z => z.split(",")).filter(z => !/^(\.bord\b|#aufHandy)/.test(z.trim()));
  assert.deepEqual(fremd, [], "Regeln für den Autobildschirm gelten nur dort");
});
test("Tastatur im Auto: Wörter beginnen groß, Zahlen und Umlaute bleiben", async () => {
  const { dazu } = await import("../web/laden/tasten.js"), tippe = w => [...w].reduce((t, z) => dazu(t, z), "");
  for (const w of ["Bad Hersfeld", "Baden-Baden", "Musterstraße 12, Köln", "Überlingen", "St. Wendel"]) assert.equal(tippe(w.replace(/[a-zäöü]/g, z => z.toUpperCase())), w);
});
test("Spracheingabe: Aus dem Satz bleibt der Ort", async () => {
  const { gesprochen } = await import("../web/laden/tasten.js");
  for (const [satz, ort] of [["Würzburg", "Würzburg"], ["würzburg hauptbahnhof", "Würzburg hauptbahnhof"], ["Navigiere bitte nach Würzburg.", "Würzburg"], ["navigiere mich zum Hauptbahnhof Kassel", "Hauptbahnhof Kassel"], ["fahr nach Bad Hersfeld", "Bad Hersfeld"], ["bitte fahre mich nach Fulda", "Fulda"],
    ["ich möchte nach Frankfurt am Main fahren", "Frankfurt am Main"], ["Route nach Göttingen bitte", "Göttingen"], ["suche Musterstraße 12 in Köln", "Musterstraße 12, Köln"], ["Königsplatz 5 a in Kassel", "Königsplatz 5 a, Kassel"], ["Neustadt in Holstein", "Neustadt in Holstein"], ["Straße des 17. Juni in Berlin", "Straße des 17. Juni in Berlin"], ["nach München", "München"], ["Ziel Berlin", "Berlin"], ["bring mich zur Messe Hannover", "Messe Hannover"],
    ["nach Hause", "Zu Hause"], ["fahr mich nach Hause", "Zu Hause"], ["zuhause", "Zu Hause"], ["Navigiere nach Hause bitte", "Zu Hause"],
    // Ortsnamen, die wie ein Befehl anfangen, bleiben ganz
    ["Zum Wiesengrund 4", "Zum Wiesengrund 4"], ["An der Heide 5 Kassel", "An der Heide 5 Kassel"], ["In der Au 3", "In der Au 3"], ["Fahrenzhausen", "Fahrenzhausen"], ["Suchsdorf", "Suchsdorf"], ["Leiterstraße 2", "Leiterstraße 2"], ["Nachrodt-Wiblingwerde", "Nachrodt-Wiblingwerde"], ["Zielitz", "Zielitz"], ["Weg am Bach 3", "Weg am Bach 3"], ["", ""], [" . ", ""], ["Navigiere bitte nach", ""], ["Fahr zum", ""], ["Nach", ""], ["navigiere", ""], ["Navigiere bitte", ""], ["Bring mich", ""], ["Führe uns bitte", ""], ["Fahr mich zur", ""], ["Bitte", ""], ["Such bitte", ""], ["In Kassel", "In Kassel"], ["Uns Dorf 3", "Uns Dorf 3"], ["Nachterstedt", "Nachterstedt"], ["Anif", "Anif"], ["Route", ""], ["Suhl", "Suhl"], ["Fahr", "Fahr"], ["Zug", "Zug"], ["Inning", "Inning"], ["Navigiere nach Fahr", "Fahr"], ["Bringhausen", "Bringhausen"]]) assert.equal(gesprochen(satz), ort, satz);
});
test("Ortssuche: Derselbe Bahnhof steht nur einmal da, gleichnamige Orte woanders bleiben", () => {
  const o = (name, zusatz, lon, lat) => ({ name, zusatz, lon, lat }), hbf = "Würzburg Hauptbahnhof";
  const l = K.ohneDoppelte([{ name: "Mein Standort", ich: true }, o(hbf, "Bahnhofplatz 4, 97070 Würzburg, Bayern", 9.9360, 49.8015), o(hbf, "Bahnhofplatz, 97070 Würzburg, Bayern", 9.9361, 49.8019), o("Fulda", "Hessen", 9.6762, 50.5515), o("Fulda", "Hessen", 9.7017, 50.8607), o("Fulda", "Minnesota, USA", -95.6, 43.87), o("Goethestraße 12", "34119 Kassel, Hessen", 9.4755, 51.3148), o("Goethestraße 12", "34225 Baunatal, Hessen", 9.4036, 51.2473)]);
  assert.deepEqual(l.map(x => x.name + (x.zusatz ? ", " + x.zusatz : "")), ["Mein Standort", hbf + ", Bahnhofplatz 4, 97070 Würzburg, Bayern", "Fulda, Hessen", "Fulda, Minnesota, USA", "Goethestraße 12, 34119 Kassel, Hessen", "Goethestraße 12, 34225 Baunatal, Hessen"]);
});
