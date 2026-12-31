// Eigene Tastatur und Spracheingabe für den Bildschirm im Auto. app.js lädt diese Datei nur dort.
// Die Tastatur vom Handy erscheint auf dem Autobildschirm nicht verlässlich. Diese hier liegt über der ganzen Seite: oben der
// Text, darunter die Vorschläge der Ortssuche, dann die Tasten. Das Feld der Seite behält den Fokus und bekommt jeden Buchstaben
// sofort. Ortssuche und Formulare arbeiten deshalb genauso wie auf dem Handy.

/** Hängt ein Zeichen an, am Wortanfang groß: Aus „Bad H“ und „E“ wird „Bad He“ */
export const dazu = (text, z) => text + (/(^|[\s-])$/.test(text) ? z : z.toLowerCase());
// So sagt jemand ein Ziel an. Die Wörter fallen erst weg, wenn danach „nach“ oder „zu“ kommt, hinter „suche“ oder „Ziel“ auch gleich der Ort. Sonst gehören sie zum Namen: „Weg zum Wasserwerk“ und „Neue Fahrt“ sind Straßen
const HOEFLICH = /^(?:bitte|mal|doch|jetzt|ok|okay|also|hey|hallo)$/i, SUCHT = /^(?:navigiere?n?|suche?n?|finde?n?|zeige?n?|ziel|zielort|reiseziel|adresse|zieladresse)$/i, DANACH = /^(?:mich|mir|uns|ist|lautet|heißt)$/i;
const ANSAGE = /^(?:google|buzz|nun|dann|heute|gerne?|wo|wie|weit|komme?n?|ich|wir|du|es|bin|sind|will|wollen|möchten?|würden?|würdest|muss|müssen|soll|sollen|kann|können|kannst|könntest|lasst?|fahre?n?|bringe?n?|führe?n?|leite?n?|plane?n?|berechnen?|starten?|start|gehe?n?|geht|geht'?s|route|routenplanung|navigation|strecke|fahrt|reise|ladeplan|ladestopps?|ladesäulen?|ladestationen?|schnelllader)$/i;
const DAZWISCHEN = /^(?:den|die|das|eine?n?|meine?|unsere?|neue[sn]?|nächste[sn]?|weg|auf|los)$/i, HIN = /^(?:nach|zu[mr]?|ins?|ans?|auf|bei)$/i;
/** Macht aus dem Gesprochenen den Ort: „Plane bitte die Route nach Würzburg.“ wird zu „Würzburg“ */
export function gesprochen(t) {
  t = String(t).trim().replace(/[.!?]+$/, "").replace(/ in der nähe vo[nm] /i, " in ").replace(/(?: (?:[Bb]itte|[Dd]anke|fahren|bringen|führen|leiten|navigieren|planen|berechnen|starten|suchen|finden|zeigen|anzeigen|laden|gehen|auf der Karte))+$/, "");
  if (/(^| )(nach hause|zu ?hause|daheim)$/i.test(t)) return "Zu Hause"; if (/^(?:(?:von|ab|start|ist|meine?m?|aktuelle[rmn]?) )*(?:hier|standort)$/i.test(t)) return "Mein Standort";
  const w = t.split(/\s+/); let i = 0, ab = 0, klar = false; // ab: Hier fängt der Ort an, wenn kein „nach“ mehr kommt
  for (; i < w.length; i++) {
    const x = w[i].replace(/[,:]$/, ""), dran = ab === i;
    if (SUCHT.test(x)) ab = i + 1; else if (HOEFLICH.test(x)) { if (dran) ab++; } else if (DANACH.test(x)) { if (dran && i) ab++; } else if (DAZWISCHEN.test(x)) { if (dran && i && /^d/.test(x)) ab++; continue; } else if (!ANSAGE.test(x)) break;
    klar = true;
  }
  if (i === w.length && !/^(?:fahr(?:en)?|meine|müssen|leiten?|plan|neue fahrt)$/i.test(w.slice(ab).join(" "))) return ""; // „Navigiere bitte“ ist noch kein Ort, Meine und Müssen schon
  if (klar && i === w.length - 1 && /^heim$/i.test(w[i])) return "Zu Hause";
  const hin = (w[i] || "").toLowerCase();
  if (hin === "nach" || klar && HIN.test(hin) && !(ab === i && /^[A-ZÄÖÜ]/.test(w[i]))) { i++; if (hin !== "nach" && /^(?:de[rmn]|die|das)$/.test(w[i])) i++; } else i = ab;
  let ort = w.slice(i).join(" ").replace(/(\d ?[a-z]?) in (?=\S)/i, "$1, "); // „Königsplatz 5 in Kassel“ findet die Ortssuche sonst in Osterode
  if (!i && !/\d/.test(ort)) ort = ort.replace(/^(?:zu[mr]|ins|ans|(?:in|an|auf|zu) (?:die|den|das)|in|zu|bei|von|ab) (?!(?:de[rmn]?|die|das|d\.) |.* nach )/i, ""); // Bei „Zum Bahnhof in Fulda“ kommt sonst eine Straße in der Oberpfalz. Straßen, die so anfangen, sagt man mit Hausnummer
  return HIN.test(ort) ? "" : ort && ort[0].toUpperCase() + ort.slice(1);
}

const MIKRO = `<svg viewBox="0 0 24 24"><rect x="9" y="2.500" width="6" height="11.500" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3.500M8.500 21.500h7"/></svg>`;
const NAMEN = { "⌫": "Zeichen löschen", " ": "Leerzeichen" };
const taste = (z, text = z, breit = 1) => `<button type="button" data-t="${z}" style="grid-column:span ${breit}" ${NAMEN[z] ? `aria-label="${NAMEN[z]}"` : ""}>${text}</button>`, tasten = z => [...z].map(x => taste(x)).join("");
const ABC = tasten("1234567890ßQWERTZUIOPÜASDFGHJKLÖÄYXCVBNM,.-⌫") + taste("leer", "Leeren", 2) + taste(" ", "Leerzeichen", 6) + `<button type="button" class="los" style="grid-column:span 3"></button>`;
const ZAHLEN = tasten("123⌫456") + taste("leer", "Leeren") + tasten("789") + `<button type="button" class="los" style="grid-row:span 2"></button>` + taste(",") + taste("0", "0", 2);

const NEIN = "Das Mikrofon ist nicht erlaubt. Das geht auf dem Handy: Einstellungen, Apps, Buzz lädt Auto, Berechtigungen, Mikrofon.", STILL = "Ich habe nichts verstanden. Tippe noch einmal auf das Mikrofon und sprich näher am Handy.";
const NETZ = "Die Spracherkennung hat gerade keine Verbindung. Versuch es gleich noch einmal oder tippe die Adresse ein.", DEUTSCH = "In der Spracherkennung deines Handys fehlt Deutsch. Tippe die Adresse bitte ein.";
const FEHLER = { 0: "Dein Handy hat keine Spracherkennung. Dort fehlt die Google-App. Tippe die Adresse bitte ein.", 1: NETZ, 2: NETZ, 4: NETZ, 6: STILL, 7: STILL, 9: NEIN, 11: NETZ, 12: DEUTSCH, 13: DEUTSCH }; // Nummern aus android.speech.SpeechRecognizer

export function starte({ sprache }) { // sprache: Die Android-App kann zuhören (ab Fassung 3)
  document.body.insertAdjacentHTML("beforeend", `<div id="tasten" role="dialog" aria-label="Eingabe" hidden><div class="oben"><b></b><p class="text"><span></span></p><button type="button" class="mikro">${MIKRO}<span>Sprechen</span></button><button type="button" class="zu">Schließen</button></div>
    <div class="mitte"><p role="status"></p><div class="pegel" hidden><i></i></div></div><div class="reihen"></div></div>`);
  const brett = document.querySelector("#tasten"), $ = s => brett.querySelector(s), mitte = $(".mitte"), zeile = $(".text"), reihen = $(".reihen"), pegel = $(".pegel");
  let feld = null, liste = null, text = "", frisch = false, zahl = false, vorher = "", wdh, hoert = false, bereit = false, bisher = "", hoerUhr; // bisher: Zwischenstand der Spracherkennung
  const passt = i => i.matches("input") && ["search", "text", "number"].includes(i.type) && !i.disabled && !i.readOnly;

  /* ---------- Anzeige ---------- */
  const sage = t => { mitte.firstElementChild.textContent = t; };
  function male() { // frisch: Der alte Text ist markiert, das erste Zeichen ersetzt ihn
    zeile.firstElementChild.textContent = text; zeile.dataset.leer = text ? "" : feld.placeholder; zeile.classList.toggle("frisch", frisch && !!text); zeile.scrollLeft = 1e6; brett.classList.toggle("meldet", hoert); // meldet: Der Hinweis steht da, wo sonst die Vorschläge sind
    if (!hoert) sage(feld.type !== "search" ? "" : text.trim().length > 2 && !frisch ? "Wird gesucht …" : `Ab drei Buchstaben kommen Vorschläge.${sprache ? " Oder tippe auf das Mikrofon und sprich." : ""}`);
  }
  function schreibe() { // in das Feld der Seite, als hätte es dort jemand getippt
    feld.value = zahl ? text.replace(",", ".").replace(/\.$/, "") : text; feld.dispatchEvent(new Event("input", { bubbles: true })); male(); auswahl();
  }
  function auswahl() { // Felder mit fester Auswahl, zum Beispiel die Betreiber unter „Ladekarten“
    if (!feld.auswahl) return; const passend = feld.auswahl.filter(o => frisch || o !== text && o.toLowerCase().includes(text.toLowerCase())).slice(0, 6);
    liste.replaceChildren(...passend.map(o => Object.assign(document.createElement("button"), { type: "button", textContent: o, onclick() { text = o; schreibe(); } }))); liste.hidden = !passend.length;
  }

  /* ---------- Öffnen und schließen ---------- */
  function oeffne(input) {
    if (feld === input) return; zu(); feld = input; feld.inputMode = "none"; zahl = feld.type === "number"; text = vorher = zahl ? feld.value.replace(".", ",") : feld.value; frisch = true;
    if (document.activeElement !== feld) feld.focus({ preventScroll: true });
    if (feld.list) { feld.auswahl = [...feld.list.options].map(o => o.value); feld.removeAttribute("list"); }
    liste = feld.auswahl ? Object.assign(document.createElement("div"), { className: "vorschlag" }) : feld.parentElement.querySelector(".vorschlag");
    if (liste?.hidden) feld.dispatchEvent(new FocusEvent("focus")); // Hat das Fenster im Auto keinen Fokus, meldet die Webansicht auch das Feld nicht
    if (liste) mitte.append(liste);
    const suche = feld.type === "search", art = zahl ? "zahl" : "abc"; if (reihen.dataset.art !== art) { reihen.dataset.art = art; reihen.innerHTML = zahl ? ZAHLEN : ABC; }
    $(".los").textContent = suche ? "Suchen" : "Fertig"; $(".mikro").hidden = !sprache || !suche; $("b").textContent = (feld.labels[0]?.textContent || feld.getAttribute("aria-label") || "").trim();
    (feld.closest("dialog") || document.body).append(brett); brett.hidden = false; auswahl(); male();
  }
  function zu() { // true: Es war etwas offen
    if (!feld) return false; abbruch(); clearTimeout(wdh); const f = feld, l = liste; let gemeldet = false; feld = liste = null; brett.hidden = true; document.body.append(brett);
    if (l) { l.hidden = true; if (f.auswahl) l.remove(); else f.after(l); }
    if (zahl && f.value.replace(".", ",") !== vorher) f.dispatchEvent(new Event("change", { bubbles: true }));
    f.addEventListener("blur", () => { gemeldet = true; }, { once: true }); f.blur(); if (!gemeldet) f.dispatchEvent(new FocusEvent("blur"));
    return true;
  }
  function fertig() { // wie die Eingabetaste: nimmt den ersten Vorschlag, sonst schickt es das Formular ab
    const f = feld; if (f.type !== "search") return zu(); if (!text.trim()) return; if (hoert) { stopp(); if (frisch || !text) return; } if (frisch && !f.form) { frisch = false; schreibe(); }
    const weiter = f.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); // Kommen die Vorschläge erst noch, bleibt die Tastatur so lange offen
    if (feld === f && f.form && weiter) { zu(); f.form.requestSubmit(); }
  }
  let waehlt = null; // Feld, für das gerade ein Vorschlag angetippt wird
  function neu() { // Baut die Seite ihr Formular neu auf, während jemand tippt, geht es im neuen Feld weiter
    if (sprache) document.querySelectorAll(".feld > input[type=search]").forEach(i => { if (!i.parentElement.querySelector(".mikro")) i.insertAdjacentHTML("afterend", `<button type="button" class="mikro" aria-label="Adresse sprechen">${MIKRO}</button>`); });
    if (!feld || feld.isConnected || waehlt) return; const n = feld.id && document.getElementById(feld.id), t = text, war = frisch; if (!n) return zu();
    liste?.remove(); feld = null; oeffne(n); if (!war) { frisch = false; text = t; schreibe(); }
  }

  /* ---------- Tippen ---------- */
  function druecke(z) {
    stopp(); const t = frisch ? "" : text;
    if (z === "leer") text = ""; else if (z === "⌫") text = [...t].slice(0, -1).join("");
    else if (feld.maxLength > 0 && t.length >= feld.maxLength || z === " " && !t || z === "," && zahl && (!t || t.includes(","))) return; else text = zahl ? t + z : dazu(t, z);
    frisch = false; schreibe();
  }
  const halt = () => clearTimeout(wdh);
  brett.addEventListener("pointerdown", e => { // schon beim Berühren, damit schnelles Tippen klappt
    const z = e.target.closest("[data-t]")?.dataset.t; if (!z) { if (frisch && e.target.closest(".text")) { frisch = false; male(); } return; }
    druecke(z); halt(); if (z === "⌫") wdh = setTimeout(function nochmal() { druecke(z); wdh = setTimeout(nochmal, 90); }, 500); // gedrückt halten löscht weiter
  });
  for (const e of ["pointerup", "pointercancel", "pointerleave"]) brett.addEventListener(e, halt);
  brett.addEventListener("mousedown", e => e.preventDefault()); // Das Feld der Seite behält den Fokus
  brett.addEventListener("click", e => { waehlt = e.target.closest(".vorschlag button") && feld; }, true);
  brett.addEventListener("click", e => { // erst beim Loslassen, sonst trifft der Finger noch, was darunter zum Vorschein kommt
    const w = waehlt; waehlt = null; if (w) { if (feld === w) zu(); } else if (e.target.closest(".zu")) zu(); else if (e.target.closest(".los")) fertig(); else if (e.target.closest(".mikro")) hoert ? stopp() : hoere();
  });
  for (const e of ["pointerdown", "focusin"]) addEventListener(e, x => { if (x.target.matches?.("input") && passt(x.target)) x.target.inputMode = "none"; }, true); // Die Tastatur vom Handy bleibt zu
  document.addEventListener("click", e => {
    const m = e.target.closest(".feld > .mikro"); if (m) { oeffne(m.parentElement.querySelector("input")); hoere(); } else if (passt(e.target)) oeffne(e.target);
  });
  document.addEventListener("input", e => { if (e.target === feld && e.isTrusted) { abbruch(); text = zahl ? feld.value.replace(".", ",") : feld.value; frisch = false; male(); auswahl(); } }); // angesteckte Tastatur
  new MutationObserver(neu).observe(document.querySelector("#inhalt"), { childList: true }); neu();

  /* ---------- Sprechen: Zuhören und Verstehen übernimmt die Spracherkennung des Handys, siehe MainActivity.java ---------- */
  const app = was => { location.href = "buzzlaedt:" + was; }, laengstens = (sek, t) => { clearTimeout(hoerUhr); hoerUhr = setTimeout(() => { app("still"); nimm("", t); }, sek * 1000); };
  function hoere() {
    hoert = true; bisher = ""; brett.classList.add("hoert", "meldet"); $(".mikro span").textContent = "Stopp"; sage("Das Mikrofon geht an …"); laengstens(12, "Die Spracherkennung meldet sich nicht. Tippe die Adresse bitte ein."); app("hoeren");
  }
  function aus(warum) { hoert = bereit = false; clearTimeout(hoerUhr); brett.classList.remove("hoert"); $(".mikro span").textContent = "Sprechen"; pegel.hidden = true; if (feld) { if (text !== feld.value) { text = feld.value; frisch = !!text; } male(); } if (warum) { sage(warum); brett.classList.add("meldet"); } }
  function nimm(satz, sonst) { // Am Ende kommt manchmal nichts oder ein Fehler, obwohl der Zwischenstand stimmt. Dann zählt der
    const ort = gesprochen(satz || bisher); aus(ort ? "" : sonst); if (ort) { text = ort; frisch = false; schreibe(); }
  }
  function stopp() { if (hoert) { app("still"); nimm(); } } // Was schon verstanden ist, bleibt stehen
  function abbruch() { if (hoert) { app("still"); aus(); } }
  window.sprache = (was, wert = "") => { // meldet die App
    if (!hoert) { if (was === "bereit") app("still"); return; }
    if (was === "frage") { sage("Dein Handy fragt gerade nach dem Mikrofon. Tippe dort auf „Bei Nutzung der App“."); laengstens(120, NEIN); }
    else if (was === "gesperrt") sage("Entsperre dein Handy. Es fragt dann nach dem Mikrofon. Tippe dort auf „Bei Nutzung der App“.");
    else if (was === "bereit") { sage("Dein Handy hört zu. Nenne den Ort oder die Adresse."); pegel.hidden = false; bereit = true; laengstens(25, STILL); }
    else if (was === "pegel") pegel.firstElementChild.style.width = Math.max(4, Math.min(100, (+wert + 2) * 8)) + "%";
    else if (was === "teil") { if (wert) { text = bisher = wert; frisch = false; male(); } }
    else nimm(was === "text" ? wert : "", was === "text" ? STILL : was === "nein" ? NEIN : was === "abgebrochen" ? "Das Handy ist noch gesperrt. Tippe noch einmal auf das Mikrofon und entsperre es dann." : FEHLER[wert] || `Das Mikrofon ist gerade nicht bereit (Fehler ${wert}). Versuch es gleich noch einmal.`);
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden && bereit) abbruch(); }); // Die App hört dann auch nicht mehr zu
  window.BORD.zu = zu; // für die Zurück-Taste
}
