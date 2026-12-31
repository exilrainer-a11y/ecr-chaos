// Spracheingabe für Orte. gesprochen() macht aus dem Satz den Ort. mikrofone() setzt auf dem Handy und im Browser ein Mikrofon
// in jedes Ortsfeld. Auf dem Bildschirm im Auto gehört es zur eigenen Tastatur, siehe tasten.js.

// So sagt jemand ein Ziel an. Die Wörter fallen erst weg, wenn danach „nach“ oder „zu“ kommt, hinter „suche“ oder „Ziel“ auch gleich der Ort. Sonst gehören sie zum Namen: „Weg zum Wasserwerk“ und „Neue Fahrt“ sind Straßen
const HOEFLICH = /^(?:bitte|mal|doch|jetzt|ok|okay|also|hey|hallo)$/i, SUCHT = /^(?:navigiere?n?|suche?n?|finde?n?|zeige?n?|ziel|zielort|reiseziel|adresse|zieladresse)$/i, DANACH = /^(?:mich|mir|uns|ist|lautet|heißt)$/i;
const ANSAGE = /^(?:google|buzz|nun|dann|heute|gerne?|wo|wie|weit|komme?n?|ich|wir|du|es|bin|sind|will|wollen|möchten?|würden?|würdest|muss|müssen|soll|sollen|kann|können|kannst|könntest|lasst?|fahre?n?|bringe?n?|führe?n?|leite?n?|plane?n?|berechnen?|starten?|start|gehe?n?|geht|geht'?s|route|routenplanung|navigation|strecke|fahrt|reise|ladeplan|ladestopps?|ladesäulen?|ladestationen?|schnelllader)$/i;
const DAZWISCHEN = /^(?:den|die|das|eine?n?|meine?|unsere?|neue[sn]?|nächste[sn]?|weg|auf|los)$/i, HIN = /^(?:nach|zu[mr]?|ins?|ans?|auf|bei)$/i;
// Wer gleich nach dem Antippen losspricht, dem fehlt der Anfang: „regiere bitte nach Bad Hersfeld“, „Planet die Route nach Erfurt“
const DAVOR = /^.* (?:bitte|mich|uns|route|strecke|navigation) (?=nach \S)/i;
/** Macht aus dem Gesprochenen den Ort: „Plane bitte die Route nach Würzburg.“ wird zu „Würzburg“ */
export function gesprochen(t) {
  t = String(t).trim().replace(/[.!?]+$/, "").replace(/ in der nähe vo[nm] /i, " in ").replace(/(?: (?:[Bb]itte|[Dd]anke|fahren|bringen|führen|leiten|navigieren|planen|berechnen|starten|suchen|finden|zeigen|anzeigen|laden|gehen|auf der Karte))+$/, "").replace(DAVOR, "");
  if (/(^| )(nach hause|zu ?hause|daheim)$/i.test(t)) return "Zu Hause"; if (/^(?:(?:von|ab|start|ist|meine?m?|aktuelle[rmn]?) )*(?:hier|standort)$/i.test(t)) return "Mein Standort";
  const w = t.split(/\s+/); let i = 0, ab = 0, klar = false; // ab: Hier fängt der Ort an, wenn kein „nach“ mehr kommt
  for (; i < w.length; i++) {
    const x = w[i].replace(/[,:]$/, ""), dran = ab === i;
    if (SUCHT.test(x)) ab = i + 1; else if (HOEFLICH.test(x)) { if (dran) ab++; } else if (DANACH.test(x)) { if (dran && i) ab++; } else if (DAZWISCHEN.test(x)) { if (dran && i && /^d/.test(x)) ab++; continue; } else if (!ANSAGE.test(x)) break;
    klar = true;
  }
  if (i === w.length && !/^(?:fahr(?:en)?|meine|müssen|leiten?|plan|neue fahrt)$/i.test(w.slice(ab).join(" "))) return ""; // „Navigiere bitte“ ist noch kein Ort, Meine und Müssen schon
  if (klar && i === w.length - 1 && /^heim$/i.test(w[i])) return "Zu Hause";
  const hin = (w[i] || "").toLowerCase(), strasse = !i && hin === "nach" && /^de[rmn]$/i.test(w[1]); // „Nach der Heide 5“
  if (!strasse && (hin === "nach" || klar && HIN.test(hin) && !(ab === i && /^[A-ZÄÖÜ]/.test(w[i])))) { i++; if (hin !== "nach" && /^(?:de[rmn]|die|das)$/.test(w[i])) i++; } else i = ab;
  let ort = w.slice(i).join(" ").replace(/(\d ?[a-z]?) in (?=\S)/i, "$1, "); // „Königsplatz 5 in Kassel“ findet die Ortssuche sonst in Osterode
  if (!i && !/\d/.test(ort)) ort = ort.replace(/^(?:zu[mr]|ins|ans|(?:in|an|auf|zu) (?:die|den|das)|in|zu|bei|von|ab) (?!(?:de[rmn]?|die|das|d\.) |.* nach )/i, ""); // Bei „Zum Bahnhof in Fulda“ kommt sonst eine Straße in der Oberpfalz. Straßen, die so anfangen, sagt man mit Hausnummer
  return HIN.test(ort) ? "" : ort && ort[0].toUpperCase() + ort.slice(1);
}

/** Getippt oder über das Mikrofon der Tastatur diktiert: Auch dort versteht das Feld „Plane die Route nach Erfurt“. Alles andere bleibt, wie es dasteht */
export const getippt = t => /^(?:(?:bitte|hallo|hey|ok|navigier|navigation|route|plan|fahr|bring|führ|leite|zeig|such|berechne|starte|ich|wir|kannst|könntest|lass|wie|auf geht)\S*,? (?:.* )?)?nach \S/i.test(t) || DAVOR.test(t) ? gesprochen(t) : t;

export const MIKRO = `<svg viewBox="0 0 24 24"><rect x="9" y="2.500" width="6" height="11.500" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3.500M8.500 21.500h7"/></svg>`;
const NOCHMAL = "Ich habe nichts verstanden. Tippe noch einmal auf das Mikrofon und sprich etwas lauter.", TASTATUR = "Tippe auf das Mikrofon in deiner Tastatur und sprich den Ort.";
const NETZ = "Die Spracherkennung hat gerade keine Verbindung. Versuch es gleich noch einmal oder tippe den Ort ein.", NICHT = "Das Mikrofon ist hier gerade nicht bereit. Nimm das Mikrofon in deiner Tastatur oder tippe den Ort ein.";
// Nummern aus android.speech.SpeechRecognizer, Wörter aus der Spracherkennung der Browser
const FEHLER = { 1: NETZ, 2: NETZ, 4: NETZ, 11: NETZ, network: NETZ, 6: NOCHMAL, 7: NOCHMAL, "no-speech": NOCHMAL };

/** fassung: die der Android-App, im Browser 0. Zurück kommt, was die Zurück-Taste schließt. Es antwortet mit true, wenn etwas offen war */
export function mikrofone(fassung) {
  // Die App hört ab Fassung 6 auch auf dem Handy zu (MainActivity.java). Davor und in Browsern ohne Spracherkennung bleibt das Mikrofon der Tastatur
  const Ohr = window.SpeechRecognition || window.webkitSpeechRecognition, art = fassung > 5 ? "app" : !fassung && Ohr ? "browser" : "tastatur";
  if (art === "tastatur" && !fassung && !matchMedia("(any-pointer:coarse)").matches) return () => false; // Am Rechner gibt es keine Tastatur mit Mikrofon. „any“, weil sich Handys mit Stift wie eine Maus melden
  const NEIN = fassung ? "Das Mikrofon ist nicht erlaubt. Das geht in den Einstellungen deines Handys: Apps, Buzz lädt Auto, Berechtigungen, Mikrofon." : "Das Mikrofon ist für diese Seite nicht erlaubt. Das geht in den Einstellungen deines Browsers.";
  const info = document.createElement("p"), app = was => { location.href = "buzzlaedt:" + was; }; info.className = "mikroinfo"; info.setAttribute("role", "status");
  let feld = null, hoert = false, bereit = false, ohr = null, vorher = "", bisher = "", uhr; // vorher: stand schon im Feld, bisher: Zwischenstand der Spracherkennung

  function zeige(f) { // Der Hinweis steht da, wo sonst die Vorschläge sind
    feld = f; f.parentElement.append(info); f.parentElement.classList.add("spricht"); f.parentElement.classList.toggle("hoert", hoert);
    const war = document.activeElement; if (war.matches("input,textarea")) war.blur(); // Beim Zuhören hat kein Feld den Fokus. Sonst bleibt die Tastatur offen oder geht nach der Frage von Android von selbst auf
    if (!hoert) { f.inputMode = ""; f.focus({ preventScroll: true }); }
    info.scrollIntoView({ block: "nearest" });
  }
  function weg() { feld?.parentElement.classList.remove("spricht", "hoert"); info.remove(); feld = null; }
  const laengstens = (sek, t) => { clearTimeout(uhr); uhr = setTimeout(() => { still(); ende("", t); }, sek * 1000); };
  function still() { if (art === "app") app("still"); const o = ohr; ohr = null; o?.abort(); }
  function ende(satz, sonst, weiter = true) { // Am Ende kommt manchmal nichts oder ein Fehler, obwohl der Zwischenstand stimmt. Dann zählt der
    const f = feld, ort = gesprochen(satz || bisher); hoert = bereit = false; clearTimeout(uhr); f.parentElement.classList.remove("hoert"); f.value = ort || vorher;
    if (!ort && sonst) { info.textContent = sonst; return info.scrollIntoView({ block: "nearest" }); }
    weg(); if (!ort || !weiter) return;
    f.inputMode = "none"; f.focus({ preventScroll: true }); f.dispatchEvent(new Event("input", { bubbles: true })); // als hätte es jemand getippt, dann kommen die Vorschläge. Nur die Tastatur bleibt zu
  }
  function stopp(weiter = false) { if (!feld) return false; if (hoert) { still(); ende("", "", weiter); } else weg(); return true; } // Was schon verstanden ist, bleibt stehen
  function melde(was, wert = "") {
    if (!hoert) { if (was === "bereit") still(); return; }
    if (was === "frage") { info.textContent = fassung ? "Dein Handy fragt nach dem Mikrofon. Tippe auf „Bei Nutzung der App“." : "Dein Browser fragt nach dem Mikrofon. Erlaube es."; laengstens(120, NEIN); }
    else if (was === "bereit") { bereit = true; info.textContent = "Ich höre zu. Nenne den Ort oder die Adresse."; laengstens(25, NOCHMAL); }
    else if (was === "teil") { if (wert) { feld.value = bisher = wert; feld.scrollLeft = 1e4; } } // Bei langen Sätzen sind die letzten Wörter zu sehen
    else if (was !== "pegel") ende(was === "text" ? wert : "", was === "text" ? NOCHMAL : was === "nein" || /^(?:9|not-allowed)$/.test(wert) ? NEIN : FEHLER[wert] || NICHT);
  }
  function hoere(f) {
    stopp(); vorher = f.value; bisher = ""; hoert = art !== "tastatur"; info.textContent = hoert ? "Das Mikrofon geht an …" : TASTATUR + (fassung ? " Mit der neuen App-Fassung geht es ohne Tastatur." : ""); zeige(f); if (!hoert) return;
    laengstens(12, NICHT); if (art === "app") return app("hoeren");
    const o = ohr = new Ohr(), nur = g => e => { if (ohr === o) g(e); }; o.lang = "de-DE"; o.interimResults = true;
    o.onaudiostart = nur(() => melde("bereit")); o.onend = nur(() => melde("text")); o.onerror = nur(e => melde("fehler", e.error)); o.onresult = nur(e => melde("teil", [...e.results].map(r => r[0].transcript.trim()).join(" ")));
    navigator.permissions?.query({ name: "microphone" }).then(nur(r => { if (r.state === "prompt" && !bereit) melde("frage"); })).catch(() => {});
    try { o.start(); } catch { melde("fehler"); }
  }

  function neu() { // Baut die Seite ihr Formular neu auf, während jemand spricht, geht es im neuen Feld weiter
    document.querySelectorAll(".feld > input[type=search]").forEach(i => { if (!i.nextElementSibling?.matches(".mikro")) i.insertAdjacentHTML("afterend", `<button type="button" class="mikro" aria-label="Ort sprechen">${MIKRO}</button>`); });
    if (!feld || feld.isConnected) return; const n = hoert && document.getElementById(feld.id); if (!n) return stopp(); vorher = n.value; if (bisher) n.value = bisher; zeige(n);
  }
  new MutationObserver(neu).observe(document.querySelector("#inhalt"), { childList: true }); neu();
  addEventListener("pointerdown", e => { if (e.target.matches?.(".feld > input[type=search]")) e.target.inputMode = ""; }, true); // Ein Tipp in das Feld öffnet wieder die Tastatur
  addEventListener("mousedown", e => { if (e.target.closest?.(".feld > .mikro")) e.preventDefault(); }); // Der Knopf nimmt dem Feld nicht den Fokus. Darum kümmert sich zeige()
  document.addEventListener("click", e => { const m = e.target.closest?.(".feld > .mikro"), f = m?.parentElement.querySelector("input"); if (m && !(hoert && f === feld)) hoere(f); else stopp(!!m); });
  document.addEventListener("input", e => { if (e.target !== feld || !e.isTrusted) return; if (hoert) { still(); hoert = bereit = false; clearTimeout(uhr); } weg(); }); // Wer tippt, will nicht mehr sprechen
  document.addEventListener("visibilitychange", () => { if (document.hidden && bereit) stopp(); }); // Die App hört dann auch nicht mehr zu
  if (art === "app") window.sprache = melde; return () => { const f = feld; if (stopp()) f.blur(); return !!f; };
}
