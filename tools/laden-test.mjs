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
  const { APP_FASSUNG } = await import("../web/laden/version.js"), app = f => readFileSync(new URL("../android-laden/" + f, import.meta.url), "utf8"); // die Android-App nennt überall dieselbe Fassung
  assert.ok(app("AndroidManifest.xml").includes(`android:versionCode="${APP_FASSUNG}" android:versionName="${APP_FASSUNG}"`)); assert.ok(app("src/de/buzzlaedt/app/MainActivity.java").includes(`BuzzLaedtApp/${APP_FASSUNG}"`));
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
  const { gesprochen } = await import("../web/laden/sprache.js");
  for (const [satz, ort] of [["Würzburg", "Würzburg"], ["würzburg hauptbahnhof", "Würzburg hauptbahnhof"], ["Navigiere bitte nach Würzburg.", "Würzburg"], ["navigiere mich zum Hauptbahnhof Kassel", "Hauptbahnhof Kassel"], ["fahr nach Bad Hersfeld", "Bad Hersfeld"], ["bitte fahre mich nach Fulda", "Fulda"],
    ["ich möchte nach Frankfurt am Main fahren", "Frankfurt am Main"], ["Route nach Göttingen bitte", "Göttingen"], ["suche Musterstraße 12 in Köln", "Musterstraße 12, Köln"], ["Königsplatz 5 a in Kassel", "Königsplatz 5 a, Kassel"], ["Neustadt in Holstein", "Neustadt in Holstein"], ["Straße des 17. Juni in Berlin", "Straße des 17. Juni in Berlin"], ["nach München", "München"], ["Ziel Berlin", "Berlin"], ["bring mich zur Messe Hannover", "Messe Hannover"],
    ["nach Hause", "Zu Hause"], ["fahr mich nach Hause", "Zu Hause"], ["zuhause", "Zu Hause"], ["Navigiere nach Hause bitte", "Zu Hause"],
    // ganze Sätze
    ["Plane eine Route nach Erfurt", "Erfurt"], ["Plane bitte die Route zum Hauptbahnhof Kassel", "Hauptbahnhof Kassel"], ["Route nach Bad Hersfeld planen", "Bad Hersfeld"], ["Wir fahren nach Hamburg", "Hamburg"], ["ich fahre zu Marktplatz 3 in Melsungen", "Marktplatz 3, Melsungen"], ["Zeig mir den Weg nach Göttingen", "Göttingen"], ["Kannst du mich nach Fulda bringen", "Fulda"], ["Lass uns nach Bremen fahren bitte", "Bremen"], ["Okay, navigiere nach Ulm", "Ulm"], ["Auf geht's nach Bremen", "Bremen"], ["Wie komme ich nach Kassel", "Kassel"], ["Wie weit ist es nach Kassel", "Kassel"],
    ["Das Ziel ist Leipzig", "Leipzig"], ["Neues Ziel Leipzig", "Leipzig"], ["Mein Ziel ist die Neue Straße 5 in Kassel", "Neue Straße 5, Kassel"], ["suche Neue Straße 5", "Neue Straße 5"], ["Zeige mir Kassel auf der Karte", "Kassel"], ["Zeig mir den Edersee", "Edersee"], ["Ladesäulen in Fulda", "Fulda"], ["Suche eine Ladesäule in der Nähe von Fulda", "Fulda"], ["Wo kann ich in Kassel laden", "Kassel"], ["Bring uns heim", "Zu Hause"], ["Ich möchte bitte nach Hause fahren", "Zu Hause"], ["Von hier", "Mein Standort"], ["mein Standort", "Mein Standort"],
    // Der Anfang fehlt, weil jemand gleich nach dem Antippen losgesprochen hat
    ["regiere bitte nach Bad Hersfeld", "Bad Hersfeld"], ["giere bitte nach Fulda", "Fulda"], ["Planet die Route nach Erfurt", "Erfurt"], ["ring mich nach Hause", "Zu Hause"], ["ahr uns nach Marktplatz 3 in Melsungen", "Marktplatz 3, Melsungen"], ["Radweg nach Alsfeld", "Radweg nach Alsfeld"],
    // Antwort auf „Wohin?“: ohne Hausnummer fällt der Anfang weg, mit Hausnummer ist es eine Straße
    ["Zum Flughafen Frankfurt", "Flughafen Frankfurt"], ["zur Messe Hannover", "Messe Hannover"], ["Zum Bahnhof in Fulda", "Bahnhof in Fulda"], ["Ins Sauerland", "Sauerland"], ["An den Edersee", "Edersee"], ["In Kassel", "Kassel"], ["Von Kassel", "Kassel"], ["Zur Schule 1 in Osdorf", "Zur Schule 1, Osdorf"], ["Zu den Tannen 4", "Zu den Tannen 4"], ["In der Au", "In der Au"], ["Zum", ""],
    // Ortsnamen, die wie ein Befehl anfangen, bleiben ganz
    ["Meine", "Meine"], ["Müssen", "Müssen"], ["navigiere nach Müssen", "Müssen"], ["Suche Meine", "Meine"], ["Weg zum Wasserwerk", "Weg zum Wasserwerk"], ["Neue Fahrt 2", "Neue Fahrt 2"], ["Auf Burghöh", "Auf Burghöh"], ["Los Angeles Platz", "Los Angeles Platz"], ["Die Freiheit", "Die Freiheit"], ["suche An Gut Nazareth", "An Gut Nazareth"], ["Straße nach Fichtenwalde", "Straße nach Fichtenwalde"], ["Von der Heydt", "Von der Heydt"],
    ["Zum Wiesengrund 4", "Zum Wiesengrund 4"], ["An der Heide 5 Kassel", "An der Heide 5 Kassel"], ["In der Au 3", "In der Au 3"], ["Fahrenzhausen", "Fahrenzhausen"], ["Suchsdorf", "Suchsdorf"], ["Leiterstraße 2", "Leiterstraße 2"], ["Nachrodt-Wiblingwerde", "Nachrodt-Wiblingwerde"], ["Zielitz", "Zielitz"], ["Weg am Bach 3", "Weg am Bach 3"], ["", ""], [" . ", ""], ["Navigiere bitte nach", ""], ["Fahr zum", ""], ["Nach", ""], ["navigiere", ""], ["Navigiere bitte", ""], ["Bring mich", ""], ["Führe uns bitte", ""], ["Fahr mich zur", ""], ["Bitte", ""], ["Such bitte", ""], ["Uns Dorf 3", "Uns Dorf 3"], ["Nachterstedt", "Nachterstedt"], ["Anif", "Anif"], ["Route", ""], ["Suhl", "Suhl"], ["Fahr", "Fahr"], ["Zug", "Zug"], ["Inning", "Inning"], ["Navigiere nach Fahr", "Fahr"], ["Bringhausen", "Bringhausen"]]) assert.equal(gesprochen(satz), ort, satz);
});
test("Diktat über die Tastatur: Ein ganzer Satz mit „nach“ wird zum Ort, Getipptes bleibt sonst, wie es ist", async () => {
  const { getippt } = await import("../web/laden/sprache.js");
  for (const [text, ort] of [["Plane die Route nach Erfurt", "Erfurt"], ["Route nach Bad Hersfeld", "Bad Hersfeld"], ["Bitte navigiere mich nach Königsplatz 5 in Kassel", "Königsplatz 5, Kassel"], ["Okay, fahr nach Ulm", "Ulm"], ["nach Fulda", "Fulda"], ["ich möchte nach Hause", "Zu Hause"], ["Plane die Route nach", "Plane die Route nach"],
    ["Erfurt", "Erfurt"], ["Zum Bahnhof 3", "Zum Bahnhof 3"], ["Zur Alten Post", "Zur Alten Post"], ["In der Au", "In der Au"], ["Weg nach Süden 3", "Weg nach Süden 3"], ["Straße nach Fichtenwalde", "Straße nach Fichtenwalde"], ["Planegg", "Planegg"], ["Nachterstedt", "Nachterstedt"], ["Nach der Heide 5", "Nach der Heide 5"], ["Nach dem Berge 3 in Uslar", "Nach dem Berge 3, Uslar"], ["nach Dernbach", "Dernbach"], ["regiere bitte nach Bad Hersfeld", "Bad Hersfeld"], ["Radweg nach Alsfeld", "Radweg nach Alsfeld"], ["Wiesbaden Hbf", "Wiesbaden Hbf"], ["", ""]]) assert.equal(getippt(text), ort, text);
});
test("Ortssuche: Derselbe Bahnhof steht nur einmal da, gleichnamige Orte woanders bleiben", () => {
  const o = (name, zusatz, lon, lat) => ({ name, zusatz, lon, lat }), hbf = "Würzburg Hauptbahnhof";
  const l = K.ohneDoppelte([{ name: "Mein Standort", ich: true }, o(hbf, "Bahnhofplatz 4, 97070 Würzburg, Bayern", 9.9360, 49.8015), o(hbf, "Bahnhofplatz, 97070 Würzburg, Bayern", 9.9361, 49.8019), o("Fulda", "Hessen", 9.6762, 50.5515), o("Fulda", "Hessen", 9.7017, 50.8607), o("Fulda", "Minnesota, USA", -95.6, 43.87), o("Goethestraße 12", "34119 Kassel, Hessen", 9.4755, 51.3148), o("Goethestraße 12", "34225 Baunatal, Hessen", 9.4036, 51.2473)]);
  assert.deepEqual(l.map(x => x.name + (x.zusatz ? ", " + x.zusatz : "")), ["Mein Standort", hbf + ", Bahnhofplatz 4, 97070 Würzburg, Bayern", "Fulda, Hessen", "Fulda, Minnesota, USA", "Goethestraße 12, 34119 Kassel, Hessen", "Goethestraße 12, 34225 Baunatal, Hessen"]);
});
test("Vorheizen: Die Rechnung trifft veröffentlichte Messungen an ID. Buzz, ID.7, ID.4 und ID.3", () => {
  const nah = (ist, soll, plus, was) => assert.ok(Math.abs(ist - soll) <= plus, `${was}: ${ist.toFixed(1)} statt ${soll}`), gleichbleibend = t => (t - 12) / .7; // Außentemperatur, bei der die Batterie beim Fahren so warm bleibt
  for (const [t, min] of [[-1, 60], [10, 33], [12, 30], [14, 25], [16, 20], [19, 13]]) nah(K.heizplan(t, gleichbleibend(t), 120, 77).min, min, 3, `ID.7, Heizdauer ab ${t} °C`); // Anzeige im Auto (bevolt.com, elektroautofahrer.net)
  const buzz = K.heizplan(10, gleichbleibend(10), 120, 86); nah(buzz.min, 38, 3, "ID. Buzz, Heizdauer ab 10 °C"); nah(buzz.kwh, 2.6, .3, "ID. Buzz, Strom fürs Heizen");
  nah(K.gefahren(46, -1.5, 105), 18, 2, "Nach dem Schnellladen 105 Min. bei −1,5 °C"); nah(K.gefahren(47, 6.5, 90), 22, 2, "Nach dem Schnellladen 90 Min. bei 6,5 °C");
  for (const [was, von, bis, akku, t, mehr, plus] of [["ID. Buzz bei 10 °C", 10, 80, 86, 10, 3, 1.5], ["ID.7 bei 16,5 °C", 10, 80, 77, 16.5, .75, 1.5], ["ID.7 bei 12 °C", 25, 80, 77, 12, 5, 3], ["Mittel aus drei Autos nach einer Nacht bei 0 °C", 5, 95, 77, 2, 10.7, 3], ["ID.3 nach einer Nacht bei −7 °C", 10, 80, 77, -5, 16, 3]]) nah(K.kaltLaden(von, bis, 300, akku, null, t).mehr, mehr, plus, was + ", Minuten länger");
  assert.equal(Math.round(K.kaltLaden(10, 80, 300, 77, null, 25).mehr), 0); const an = K.kaltLaden(10, 65, 300, 77, null, 23).t; assert.ok(an > 35 && an <= 46, "nach dem Schnellladen " + an);
});
test("Vorheizen: beginnt so spät wie möglich, auf kurzen Strecken gleich beim Losfahren", () => {
  const h = K.heizplan(0, -5, 150, 77), warm = ab => K.gefahren(0, -5, ab) + (150 - ab) / (.03 * 77);
  assert.ok(h.ab > 60 && warm(h.ab) >= 23 && warm(h.ab + 5) < 24.5 && h.mit === 23, JSON.stringify(h));
  const kurz = K.heizplan(0, -5, 20, 77); assert.equal(kurz.ab, 0); assert.equal(kurz.min, 20); assert.ok(kurz.mit > 7 && kurz.mit < 10, kurz.mit);
  assert.equal(K.heizplan(24, 20, 60, 77).ab, null); assert.equal(K.heizplan(46, -5, 40, 77).ab, null); // im Sommer und kurz nach dem Schnellladen
});
const H = { ...O, batterie: -2, luft: -4, heizen: 1, lohnt: .5 }, dc = (kw, rang = .5) => ({ dc: kw, preis: { rang } });
test("Vorheizen: eingeplant, wenn es lohnt und der Strom reicht", () => {
  const f = (o, t = -2, min = 90, an = 25, st = dc(300)) => K.vorheizen({ ...H, ...o }, t, min, an, 65, st, 10), frost = f({});
  assert.ok(frost.plan && frost.spart > 4 && frost.kwh > 1.5 && frost.an < 25 - 1.9, JSON.stringify(frost)); assert.ok(frost.mehr < f({ heizen: 0 }).mehr);
  const mild = f({ luft: 8 }, 10, 100); assert.ok(!mild.plan && !mild.knapp && !mild.warm && mild.spart < 2, JSON.stringify(mild)); assert.equal(mild.an, 25); assert.ok(f({ luft: 8, heizen: 2 }, 10, 100).plan); // „Immer“
  assert.ok(!f({ heizen: 0 }).plan); assert.ok(!f({ lohnt: .15 }).plan); assert.ok(!f({}, -2, 90, 25, dc(300, .79)).plan); assert.ok(f({ lohnt: 1 }, -2, 90, 25, dc(300, .79)).plan); // Der Preis an der Säule zählt mit assert.ok(f({}, 46, 40).warm);
  const leer = f({}, -2, 90, 10); assert.ok(!leer.plan && leer.knapp && leer.spart > 2 && leer.an === 10); // sonst käme das Auto unter die Reserve
  assert.ok(f({}, -2, 90, 25, dc(50)).spart < 2); // an einer langsamen Säule bremst nicht die Batterie
});
test("Vorheizen im Plan: Uhrzeit, Ladung, Kosten und die Wärme für die nächste Etappe", () => {
  const p = K.plane([S(200, .5), S(380, .5)], { ...O, strecke: 520 }), los = new Date("2027-01-10T08:00"), e = [{ km: 200, min: 125 }, { km: 180, min: 112 }, { km: 140, min: 88 }];
  assert.equal(p.stopps.length, 2); const ohne = K.nachrechnen(p, e, O, los), nie = K.nachrechnen(p, e, { ...H, heizen: 0 }, los), mit = K.nachrechnen(p, e, H, los), [a, b] = mit.stopps;
  assert.ok(ohne.stopps.every(s => s.heizen === null) && ohne.heizen === null); // Ohne Temperatur rechnet alles wie immer
  const l = K.ladeKosten(ohne.stopps[0].st, ohne.stopps[0].von, ohne.stopps[0].bis, 77); assert.equal(ohne.stopps[0].min, l.min); assert.equal(ohne.stopps[0].euro, l.euro);
  assert.ok(a.heizen.plan && +a.heizen.um === +los + a.heizen.ab * 6e4 && a.heizen.um < a.ankunft); assert.ok(Math.abs(ohne.stopps[0].von - a.von - a.heizen.kwh / 77 * 100) < 1e-9);
  assert.ok(Math.abs(a.heizen.euro - a.heizen.kwh / .94 * .5) < 1e-9); assert.ok(mit.ankunft < nie.ankunft && nie.ankunft > ohne.ankunft); assert.ok(Math.abs(nie.stopps[0].min - a.min - a.heizen.spart) < 1e-6);
  assert.ok(!b.heizen.plan && b.heizen.ohne > 15 && nie.stopps[0].heizen.ohne < 7, JSON.stringify(b.heizen)); assert.equal(mit.heizen, null);
  const saeule = K.nachrechnen({ stopps: [] }, [{ km: 150, min: 95 }], { ...H, zielSt: dc(300), ziel: 10 }, los); assert.ok(saeule.heizen.plan && saeule.ankunftSoc < 80 - 150 * 25 / 77 - 2); // Ziel ist selbst eine Schnellladesäule
});
test("Vorheizen: Vor dem ersten Stopp bleibt genug Ladung dafür übrig", () => {
  const v = K.heizVorrat(H); assert.ok(v >= 3 && v <= 6, v); assert.equal(K.heizVorrat({ ...H, heizen: 0 }), 0); assert.equal(K.heizVorrat(O), 0); assert.equal(K.heizVorrat({ ...H, batterie: 22, luft: 22 }), 0);
  const s = [S(150, .47), S(208, .44)]; assert.deepEqual(K.plane(s, O).stopps.map(x => x.st.km), [208]); assert.deepEqual(K.plane(s, { ...O, vorrat: v }).stopps.map(x => x.st.km), [150]);
});
test("Vorheizen: Die Stelle auf der Route folgt dem echten Tempo", () => {
  const leg = { distance: 105000, duration: 3660, annotation: { duration: [300, 300, 1500, 1500], distance: [2500, 2500, 50000, 50000] } }; // 10 Min. Stadt, dann Autobahn, dazu eine Minute an Kreuzungen
  assert.ok(Math.abs(K.kmNach(leg, 30.5) - 45) < .1, K.kmNach(leg, 30.5)); assert.equal(K.kmNach(leg, 0), 0); assert.ok(Math.abs(K.kmNach(leg, 61) - 105) < 1e-6); assert.ok(Math.abs(K.kmNach(leg, 999) - 105) < 1e-6);
  assert.equal(K.kmNach({ distance: 105000, duration: 3600 }, 30), 52.5);
});
test("Wettervorhersage: Mittel über die Zeit, nichts jenseits der Vorhersage", () => {
  const t0 = 1798700400, h = { time: [0, 1, 2, 3].map(i => t0 + i * 3600), temperature_2m: [4, 2, 0, null] }, z = std => (t0 + std * 3600) * 1000;
  assert.equal(K.tempMittel(h, z(1.2)), 2); assert.equal(K.tempMittel(h, new Date(z(0)), new Date(z(2))), 2); assert.equal(K.tempMittel(h, z(3)), null); assert.equal(K.tempMittel(h, z(9)), null);
});
test("Home Assistant: Temperatur der Batterie und draußen", async () => {
  const { fahrzeug } = await import("../web/laden/ha.js"), w = (id, state, attributes = {}) => ({ entity_id: id, state: String(state), attributes, last_updated: new Date().toISOString() }), vor = std => new Date(Date.now() - std * 36e5).toISOString();
  const auto = (std, aussen = "-3.5") => [w("sensor.x_buzz_hv_batteriestand", 64), w("sensor.x_buzz_batterie_max_temperatur", 9), w("sensor.x_buzz_batterie_min_temperatur", 7), w("sensor.x_buzz_aussentemperatur", aussen), w("sensor.x_buzz_letztes_fahrzeug_update", vor(std))];
  const wetter = w("weather.zuhause", "cloudy", { temperature: 1.5, temperature_unit: "°C" }), f = (...a) => { const { batterie, luft } = fahrzeug(...a); return [batterie, luft]; };
  assert.deepEqual(f([...auto(1), wetter]), [7, -3.5]); assert.deepEqual(f([...auto(20), wetter]), [7, 1.5]); assert.deepEqual(f(auto(20)), [7, -3.5]); // Alte Werte vom Auto zählen nur ohne Wetter
  assert.deepEqual(f([...auto(1, "unavailable"), w("weather.f", "sunny", { temperature: 30, temperature_unit: "°F" })]), [7, null]); assert.deepEqual(f([w("sensor.x_buzz_hv_batteriestand", 64), w("sensor.x_buzz_batterie_min_temperatur", -99)]), [null, null]);
  assert.deepEqual(f([w("sensor.anderes_battery", 50), wetter], "sensor.anderes_battery", true), [null, 1.5]);
});
