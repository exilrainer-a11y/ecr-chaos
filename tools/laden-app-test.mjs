// Prüft die Android-App „Buzz lädt“ auf einem simulierten Handy mit zweitem Bildschirm, wie Android Auto ihn anlegt.
// Läuft auf GitHub über .github/workflows/laden-app-test.yml. Karten- und Säulendaten kommen von den echten Diensten,
// die Seite aus diesem Repo und Home Assistant ist nachgestellt. TEIL=uebergabe prüft statt der App selbst nur, wie sie die
// Route an Google Maps auf dem Handy übergibt, auch wenn es gesperrt ist. TEIL=eingabe prüft Tastatur und Spracheingabe
// im Auto, TEIL=handy die Spracheingabe auf dem Handy, TEIL=hoeren beide mit der echten Erkennung von Google (nur von Hand gestartet, siehe Ablaufdatei),
// TEIL=browser die Spracheingabe der Browser-Version in Chrome (auch nur von Hand),
// TEIL=vorheizen die Erinnerung ans Vorheizen unterwegs. Was dabei zu hören ist, landet als Aufnahme im Ordner ton.
import { execFileSync, execFile, spawn } from "node:child_process";
import http from "node:http"; import net from "node:net"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict";
import { WebSocket, WebSocketServer } from "ws";

const PAKET = "de.buzzlaedt.app", START = PAKET + "/.MainActivity", BILDER = process.env.BILDER || "bilder", WEB = new URL("../web", import.meta.url).pathname;
fs.mkdirSync(BILDER, { recursive: true });
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 5e7, timeout: 60000 }), sh = b => adb("shell", b).replace(/\r/g, "").trim();
const pause = ms => new Promise(f => setTimeout(f, ms));

/* ---------- Webserver für die Seite und ein nachgestelltes Home Assistant ---------- */
const ART = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/json", ".woff2": "font/woff2" };
let satz = Buffer.alloc(0); // was die Spracherkennung gerade zu hören bekommt
http.createServer((q, r) => { if (q.url === "/satz") return r.end(satz); let p = WEB + decodeURI(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; fs.readFile(p, (e, d) => { if (p.endsWith("index.html")) d = String(d).replace("connect-src 'self'", "connect-src 'self' http://localhost:8123 ws://localhost:8123"); /* das nachgestellte Home Assistant hat kein https */ r.writeHead(e ? 404 : 200, { "content-type": ART[path.extname(p)] || "x", "cache-control": "no-store" }); r.end(d); }); }).listen(8000);
const ha = http.createServer((q, r) => {
  const u = new URL(q.url, "http://localhost:8123"), h = { "access-control-allow-origin": "*", "content-type": "application/json" };
  if (u.pathname === "/auth/authorize") { r.writeHead(200, { "content-type": "text/html" }); return r.end(`<meta name=viewport content="width=device-width"><h1>Nachgestelltes Home Assistant</h1><button id="rein" style="font-size:24px;padding:20px" onclick="location.href='${u.searchParams.get("redirect_uri")}?code=abc&state=${u.searchParams.get("state")}'">Anmelden</button>`); }
  if (u.pathname === "/auth/token") { r.writeHead(200, h); return r.end(JSON.stringify({ access_token: "A", refresh_token: "R", expires_in: 1800 })); }
  r.writeHead(404, h); r.end("{}");
}).listen(8123);
const wert = (id, state, unit_of_measurement, x = {}) => ({ entity_id: "sensor." + id, state, last_updated: new Date().toISOString(), attributes: { unit_of_measurement, friendly_name: id, ...x } });
new WebSocketServer({ server: ha, path: "/api/websocket" }).on("connection", w => { w.on("message", m => { const d = JSON.parse(m); w.send(JSON.stringify(d.type === "auth" ? { type: "auth_ok" } : { id: d.id, type: "result", success: true,
  result: [wert("id_buzz_ladestand_letzter_wert", "71", "%", { device_class: "battery" }), wert("x_buzz_elektrische_reichweite", "196", "km"), wert("x_buzz_batterieenergie", "48.0", "kWh"), wert("x_buzz_batteriekapazitat", "76.5", "kWh"), wert("x_buzz_batterie_min_temperatur", "6.0", "°C"), wert("x_buzz_aussentemperatur", "-3.0", "°C")] })); }); w.send(JSON.stringify({ type: "auth_required" })); });

/* ---------- Fernsteuerung ---------- */
let inChrome = false; // Die Prüfung der Browser-Version steuert Chrome statt der App
async function befehl(methode, params) { // Entwicklerschnittstelle der Webansicht, jedes Mal frisch verbunden
  const pid = inChrome || sh(`pidof ${PAKET}`).split(" ")[0]; if (!pid) throw new Error("App läuft nicht");
  adb("forward", "tcp:9222", "localabstract:" + (inChrome ? "chrome_devtools_remote" : "webview_devtools_remote_" + pid));
  const seiten = await (await fetch("http://localhost:9222/json", { signal: AbortSignal.timeout(5000) })).json(), s = seiten.filter(x => x.type === "page" && !/"attached":false/.test(x.description || "")).at(-1); if (!s) throw new Error("keine Webansicht");
  return new Promise((ok, nein) => {
    const w = new WebSocket(s.webSocketDebuggerUrl, { perMessageDeflate: false }), uhr = setTimeout(() => { w.terminate(); nein(new Error("Webansicht antwortet nicht")); }, 15000);
    w.on("error", e => { clearTimeout(uhr); nein(e); }); w.on("open", () => w.send(JSON.stringify({ id: 1, method: methode, params })));
    w.on("message", m => { const d = JSON.parse(m); if (d.id !== 1) return; clearTimeout(uhr); w.close(); d.error ? nein(new Error(d.error.message)) : ok(d.result); });
  });
}
async function js(ausdruck) { const r = await befehl("Runtime.evaluate", { expression: ausdruck, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
const setze = was => js(`(()=>{const m=JSON.parse(localStorage.laden||'{}');${was};localStorage.laden=JSON.stringify(m);Object.defineProperty(window,'localStorage',{value:{}});location.reload()})()`); // gespeicherte Daten ändern und neu laden. Bis dahin darf die Seite nichts mehr speichern, sonst wäre es wieder weg
async function warte(was, f, ms = 30000) { const ende = Date.now() + ms; let fehler = ""; while (Date.now() < ende) { try { const x = await f(); if (x) return x; fehler = ""; } catch (e) { fehler = e.message; } await pause(400); } throw new Error(`Zeit um: ${was} ${fehler}`); }
const bild = n => fs.writeFileSync(`${BILDER}/${n}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 5e7 }));
const seitenbild = async n => { // Die Aufnahme lässt gemalte Flächen weg (Route und Säulenpunkte), deshalb liegen sie so lange als Bild darüber
  await js("Promise.all([...document.querySelectorAll('canvas')].map(c=>{const i=new Image();i.src=c.toDataURL();i.className=c.className+' kopie';i.style.cssText=c.style.cssText+';max-width:none';c.after(i);return i.decode()})).then(()=>new Promise(f=>setTimeout(f,300)))");
  fs.writeFileSync(`${BILDER}/${n}.jpg`, Buffer.from((await befehl("Page.captureScreenshot", { format: "jpeg", quality: 72 })).data, "base64")); await js("document.querySelectorAll('.kopie').forEach(e=>e.remove())");
};
let anzeige = 0;
async function tippe(sel, warten = 700, ms = 0) { // echter Fingertipp auf der Anzeige, auf der die App gerade läuft. ms: so lange bleibt der Finger liegen
  const mitte = () => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(), f = visualViewport.scale * devicePixelRatio; return r.width ? { x: Math.round((r.x + r.width / 2) * f), y: Math.round((r.y + r.height / 2) * f) } : null; })()`);
  let r = await warte(sel, mitte); for (let v = 0; v < 12; v++) { await pause(200); const s = await warte(sel, mitte); if (s.x === r.x && s.y === r.y) break; r = s; } // erst tippen, wenn die Seite steht
  const m = sh(`dumpsys activity ${PAKET}`).match(/android\.webkit\.WebView\{[^}]*? (\d+),(\d+)-(\d+),(\d+)/); // Lage der Webansicht in der Anzeige
  const wo = `${r.x + +m[1]} ${r.y + +m[2]}`; sh(`input -d ${anzeige} ${ms ? `swipe ${wo} ${wo} ${ms}` : "tap " + wo}`); await pause(warten);
}
// Tastatur im Auto: Wort über die Tasten der Seite eintippen. Die vom Handy darf dabei nirgends aufgehen
const systemtastatur = () => sh("dumpsys window windows").split(/\n(?= {2}Window #\d+)/).filter(t => /^\s*Window #\d+ Window\{\S+ \S+ InputMethod\}/.test(t) && /isVisible=true/.test(t)).map(t => "Anzeige " + (t.match(/mDisplayId=(\d+)/)?.[1] || "?"));
const offen = () => js("!document.querySelector('#tasten').hidden"), zeile = () => js("document.querySelector('#tasten .text span').textContent");
async function tasten(wort) { for (const z of wort) await tippe(`#tasten [data-t="${z}"]`, 0); }
const vorschlaege = muster => warte("Vorschläge", () => js(`(l=>l.some(t=>${muster}.test(t))&&l.map(t=>t.replace(/\\n/g,', ')).join(' | '))([...document.querySelectorAll('#tasten .vorschlag:not([hidden]) button')].map(b=>b.innerText))`), 20000);
const oben = d => { const t = sh("dumpsys activity activities"), a = t.split(/^Display #/m).find(x => x.startsWith(d + " ")) || ""; return a.match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)[:=]\s*ActivityRecord\{\S+ \S+ (\S+)/)?.[1] || ""; };
const starte = (d, art) => sh(`am start -W ${d ? "--display " + d : ""} -a android.intent.action.MAIN -c android.intent.category.${art} -n ${START}`);
async function autoAnzeige(groesse) { // zweiter Bildschirm wie im Auto
  sh(`settings put global overlay_display_devices ${groesse ? `"${groesse}"` : "none"}`); await pause(2500); if (!groesse) return anzeige = 0;
  return anzeige = +await warte("zweite Anzeige", () => [...sh("dumpsys display").matchAll(/mDisplayId=(\d+)/g)].map(m => +m[1]).filter(Boolean).sort((a, b) => b - a)[0]);
}
let n = 0, schlecht = 0; const NUR = +process.env.NUR || 99;
async function pruefe(was, f) { n++; if (n > NUR) return; const t = Date.now(); try { const x = await f(); const h = haenger(); console.log(`ok ${n} ${was}${x ? ": " + x : ""} (${Math.round((Date.now() - t) / 1000)} s)`); if (h) { console.log(h); bild("haengt-" + n); } } catch (e) { schlecht++; console.log(`FEHLER ${n} ${was}: ${e.message.slice(0, 6000)}`); try { bild("fehler-" + n); console.log("  App beendet: " + (ende().join(", ") || "nie") + "\n" + protokoll()); console.log(haenger()); } catch {} } }

const ende = () => [...sh(`dumpsys activity exit-info ${PAKET}`).matchAll(/process=de\.buzzlaedt\.app reason=\d+ \(([^)]*)\)(?: subreason=\d+ \(([^)]*)\))?/g)].map(m => m[1] + (m[2] && m[2] !== "UNKNOWN" ? "/" + m[2] : "")); // warum Android die App beendet hat
const protokoll = () => sh("logcat -d -t 3000 -v time").split("\n").filter(z => /buzzlaedt|lowmemorykiller|Fatal signal|Renderer process/.test(z) && !/adbd|CompatChange|InputDispatcher|shared_image/.test(z)).slice(-14).map(z => "    " + z.slice(6, 230)).join("\n");

let gemeldet = 0, gehangen = 0; // „App reagiert nicht“: alle Meldungen von Android und die, an denen die App selbst schuld ist
function haenger() { // neue Meldungen: Anlass, Last und was die App in dem Moment tat
  const alle = sh("dumpsys dropbox --print data_app_anr").split(/^={20,}$/m).filter(x => /^Process: de\.buzzlaedt\.app$/m.test(x)), neu = alle.slice(gemeldet); gemeldet = alle.length;
  return neu.map(x => { const z = x.split("\n"), ab = (muster, n) => { const i = z.findIndex(y => muster.test(y)); return i < 0 ? [] : z.slice(i, i + n); }, malt = /DrawFrameTask::drawFrame/.test(ab(/^"main" prio/, 12).join()); if (!malt) gehangen++; // Ohne Grafikkarte zeichnet das simulierte Handy sekundenlang an der ersten Karte
    return [malt ? "APP WARTET AUF DAS ZEICHNEN" : "APP REAGIERT NICHT", ...z.slice(1, 3), ...ab(/^Subject:/, 1), ...ab(/proc\/pressure\/cpu/, 3), ...ab(/^Load:/, 1), ...ab(/^CPU usage from/, 14), ...ab(/^"main" prio/, 45), ...ab(/^"RenderThread" /, 26)].map(y => "    " + y.slice(0, 210)).join("\n"); }).join("\n");
}
const fragen = () => (sh("logcat -d").match(/START u\d+ \{[^\n]*REQUEST_PERMISSIONS[^\n]*/g) || []).length; // wie oft Android bisher nach einem Recht gefragt hat
async function antworte(knopf) { // auf die Frage nach dem Standort. Zu frühe Tipps verwirft Android, deshalb so lange, bis sie weg ist
  await warte("Antwort " + knopf, async () => {
    sh("uiautomator dump /sdcard/x.xml"); const m = sh("cat /sdcard/x.xml").match(new RegExp("(?:aerr_wait|" + knopf + ')"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]'));
    if (m) sh(`input tap ${(+m[1] + +m[3]) / 2 | 0} ${(+m[2] + +m[4]) / 2 | 0}`); await pause(1500); return !/GrantPermissions/.test(oben(0));
  });
}
async function ortLage() { // warum der Standort fehlt: Rechte, Anmeldung beim System und ein eigener Versuch der Seite
  const rechte = [...sh(`dumpsys package ${PAKET}`).matchAll(/ACCESS_(FINE|COARSE)_LOCATION: granted=(\w+)/g)].map(m => m[1] + " " + m[2]).join(", "), system = sh("dumpsys location").split("\n").filter(z => /buzzlaedt|last location=|location mode|GMS|enabled=/.test(z)).slice(0, 40).map(z => "    " + z.trim().slice(0, 220)).join("\n");
  const seite = await js("(async()=>{const t=performance.now(),s=()=>((performance.now()-t)/1000).toFixed(1)+' s',r=(await navigator.permissions.query({name:'geolocation'})).state,v=o=>new Promise(f=>navigator.geolocation.getCurrentPosition(p=>f('ok '+s()+' ±'+Math.round(p.coords.accuracy)),e=>f('Fehler '+e.code+' '+e.message+' '+s()),o));return r+'; genau: '+await v({enableHighAccuracy:true,timeout:6000,maximumAge:0})+'; grob: '+await v({enableHighAccuracy:false,timeout:6000,maximumAge:0})})()").catch(e => e.message);
  return `Rechte: ${rechte}; Seite: ${seite}\n${system}`;
}
async function tagNacht(name) { // wie am Abend: hell und dunkel wechseln, ohne dass die Seite neu lädt
  await js("window.marke=7");
  try {
    for (const nacht of [true, false]) {
      sh("cmd uimode night " + (nacht ? "yes" : "no"));
      await warte(nacht ? "dunkel" : "hell", () => js(`matchMedia('(prefers-color-scheme: dark)').matches===${nacht}`), 12000).catch(e => { throw new Error(e.message + " Aktivität: " + (sh(`dumpsys activity ${PAKET}`).match(/mCurrentConfig=\{[^\n]*/)?.[0].slice(0, 160) || "?") + " Gerät: " + sh("cmd uimode night")); });
      assert.equal(await js("window.marke"), 7, "Seite wurde neu geladen"); if (nacht) { await pause(1200); await seitenbild(name); }
    }
  } finally { sh("cmd uimode night no"); await pause(800); }
}

/* ---------- Übergabe an Google Maps auf dem Handy ---------- */
const MAPS = "com.google.android.apps.maps", PIN = "1234", ROUTE = "#erg > a.knopf[href*='/maps/dir']";
const gesperrt = () => /(?:mShowingLockscreen|isKeyguardShowing|mKeyguardShowing|showing)=true/.test(sh("dumpsys window policy; dumpsys activity activities | grep -i keyguard"));
const fuehrt = () => { const d = sh(`dumpsys activity services ${MAPS}`); return /navcore\.service\.base\.NavigationService/.test(d) && /isForeground=true/.test(d); }; // Google Maps leitet gerade
const fokus = (d = 0) => sh("dumpsys window displays").split(/mDisplayId=/).find(t => parseInt(t) === d)?.match(/mCurrentFocus=Window\{\S+ \S+ ([^}\s]+)/)?.[1] || "";
const hinweis = () => js("(e=>e&&!e.hidden?e.textContent:'')(document.querySelector('#aufHandy'))"), imAuto = () => /de\.buzzlaedt/.test(oben(anzeige));
function knoepfe() { // was auf dem Handy zu sehen ist, ohne den Bildschirm im Auto
  sh("uiautomator dump --windows /sdcard/x.xml || uiautomator dump /sdcard/x.xml"); const x = sh("cat /sdcard/x.xml"), t = x.split(/<display id="/).find(z => z.startsWith("0")) || x;
  return [...t.matchAll(/<node[^>]*? text="([^"]*)"[^>]*? content-desc="([^"]*)"[^>]*? bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].filter(m => m[1] || m[2]).map(m => ({ text: m[1] || m[2], x: (+m[3] + +m[5]) >> 1, y: (+m[4] + +m[6]) >> 1 }));
}
async function drueckeAufHandy(muster) { const k = knoepfe(), z = k.find(q => muster.test(q.text.trim())); if (z) sh(`input -d 0 tap ${z.x} ${z.y}`); return z && z.text; }
const EINMAL = /^(skip|got it|no thanks|not now|ok|okay|continue|accept|agree|dismiss|close|i agree|not interested)$/i; // Hinweise beim ersten Start von Google Maps
async function bestaetige(ms) { const bis = Date.now() + ms, t = []; while (Date.now() < bis) { const z = await drueckeAufHandy(EINMAL); if (z) t.push(z); await pause(1500); } return t; }
// Android Auto zeigt Apps auf einem eigenen Bildschirm, der auch bei gesperrtem Handy weiterläuft. Einen solchen legt der Server von scrcpy an.
async function bordAnzeige(groesse) {
  adb("push", process.env.SCRCPY, "/data/local/tmp/scrcpy.jar"); let text = "";
  const p = spawn("adb", ["shell", `CLASSPATH=/data/local/tmp/scrcpy.jar app_process / com.genymobile.scrcpy.Server 4.0 tunnel_forward=true audio=false control=false cleanup=false raw_stream=true max_fps=4 vd_system_decorations=false new_display=${groesse}`]);
  p.stdout.on("data", x => { text += x; }); p.stderr.on("data", x => { text += x; }); p.unref(); await pause(1500); adb("forward", "tcp:1234", "localabstract:scrcpy");
  const id = await warte("Bildschirm wie im Auto", async () => { const z = text.match(/New display:[^\n]*id=(\d+)/); if (z) return z[1]; const s = net.connect(1234, "127.0.0.1"); s.on("data", () => {}).on("error", () => {}); await pause(1500); }, 30000).catch(e => { throw new Error(e.message + " " + text.slice(-1500)); });
  return anzeige = +id;
}
async function planImAuto(knopf) { // Ladeplan mit den echten Diensten, wie vor der Abfahrt
  await tippe(knopf);
  for (let v = 1; ; v++) {
    await warte("Plan", () => js(`!!document.querySelector(${JSON.stringify(ROUTE)})||!!document.querySelector('.fehler')`), 90000); await pause(1500); const f = await js("document.querySelector('.fehler')?.innerText"); if (!f) return js(`document.querySelector(${JSON.stringify(ROUTE)}).href`);
    console.log(`  Versuch ${v}: ${f}`); assert.ok(v < 3, f); await pause(5000); await tippe("#los");
  }
}
async function wiederAuf() { // „Ab hier neu planen“, wie nach einer Pause
  starte(anzeige, "CAR_LAUNCHER"); await warte("Auto-Ansicht mit der Fahrt von vorhin", () => js("window.BORD&&!!document.querySelector('#neuAb')")); await tippe("#neuAb");
  await warte("Frage nach dem Akkustand", () => js("!!document.querySelector('#nf .knopf')"), 25000).catch(async e => { const was = await js("(e=>(document.querySelector('#neuAb')?.disabled?'Knopf wartet':'Knopf frei')+', darunter: '+(e?.innerText||'nichts'))(document.querySelector('#neuFrage'))"); await seitenbild("fehler-neu-planen-" + n); throw new Error(`${e.message}, ${was} ${await ortLage()}`); });
  return planImAuto("#nf .knopf");
}
let gebeten = ""; // Die Sperrseite sieht von außen aus wie die PIN-Eingabe. Deshalb zählt erst, was nach einer neuen Bitte der App kommt
const bitte = () => sh("logcat -d -v time -s ActivityTaskManager:I").split("\n").filter(z => /requesting to dismiss Keyguard.*Uebergabe/.test(z)).at(-1) || "";
async function sperre(pin) { // so liegt das Handy während der Fahrt da: dunkel und gesperrt
  sh(`am force-stop ${MAPS}`); sh("input -d 0 keyevent 3"); if (pin) sh(`locksettings set-pin ${PIN}`); sh("input -d 0 keyevent 223"); await warte("Handy gesperrt", gesperrt, 15000); await pause(3000);
  assert.ok(imAuto(), "Die App im Auto läuft bei gesperrtem Handy weiter"); assert.ok(await js("document.visibilityState==='visible'"), "Seite im Auto sichtbar"); assert.ok(!fuehrt()); gebeten = bitte();
}
async function frageNachPin() { // Das Handy ist aufgewacht und fragt von selbst nach der PIN. Android macht davon kein Bild
  const t = Date.now(), nach = () => ((Date.now() - t) / 1000).toFixed(1) + " s"; await warte("Übergabe auf dem Handy", () => /Uebergabe/.test(oben(0)), 10000);
  await warte("Bitte um das Entsperren", () => bitte() !== gebeten, 12000); await warte("PIN-Eingabe", () => /NotificationShade/.test(fokus()), 12000).catch(e => { throw new Error(`${e.message}, vorn ist ${fokus()}`); }); const z = nach();
  await pause(1500); assert.match(fokus(), /NotificationShade/, "PIN-Eingabe bleibt stehen"); assert.ok(!/android\.apps\.maps/.test(oben(0))); assert.ok(!fuehrt()); gebeten = bitte(); return "PIN-Eingabe nach " + z;
}
const pinEingeben = async () => { sh(`input -d 0 text ${PIN}`); sh("input -d 0 keyevent 66"); await pause(1000); };
const anleitung = () => sh("dumpsys notification --noredact").split(/\n\s*NotificationRecord\(/).filter(x => /pkg=com\.google\.android\.apps\.maps/.test(x.split("\n")[0])) // was Google Maps in seiner Mitteilung ansagt
  .map(x => [...x.matchAll(/android\.(?:title|text|subText|infoText|shortCriticalText)=\w+ \((.+)\)/g)].map(m => m[1]).join(", ")).find(x => /toward|turn|head|continue|\d+ (?:min|hr|km|m)\b/i.test(x));
async function navigiert(name) { // Führung läuft und ist zu sehen, der Bildschirm im Auto ist frei
  const t = Date.now(), nach = () => ((Date.now() - t) / 1000).toFixed(0) + " s", text = () => knoepfe().map(k => k.text); await warte("Google Maps leitet", fuehrt, 40000); const s = nach(); await warte("App im Auto geschlossen", () => !imAuto(), 15000);
  const zeigt = x => x.some(k => /^(?:toward|head|turn) |^\d+(?:[.,]\d+)? (?:m|km|ft|mi)$/i.test(k)) && x.find(k => /\d+ (?:min|hr)/.test(k));
  const da = await warte("Fahranweisung auf dem Handy", () => zeigt(text()), 100000).catch(e => { const x = text(), z = zeigt(x); if (z) return z; /* Android liest den Bildschirm nur aus, wenn sich gerade nichts bewegt. Manchmal gelingt das gar nicht */ const m = anleitung(); if (m && /android\.apps\.maps/.test(oben(0))) return "laut Mitteilung von Google Maps: " + m; throw new Error(`${e.message}, zu sehen ist: ${x.slice(0, 25).join(" | ")}`); }), z = nach();
  bild(name); assert.ok(!gesperrt()); assert.match(oben(0), /android\.apps\.maps/); await warte("Google Maps leitet noch", fuehrt, 10000); return `Google Maps leitet nach ${s}, Anweisung zu sehen nach ${z} (${da})`;
}
async function mapsBereit() {
  for (const r of ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "POST_NOTIFICATIONS", "ACTIVITY_RECOGNITION"]) sh(`pm grant ${MAPS} android.permission.${r} || true`);
  for (const r of ["FINE", "COARSE"]) sh(`pm grant ${PAKET} android.permission.ACCESS_${r}_LOCATION`);
  sh(`monkey -p ${MAPS} -c android.intent.category.LAUNCHER 1`); await pause(6000); const t = await bestaetige(16000);
  sh(`am start -a android.intent.action.VIEW -d 'https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=50.55,9.70' ${MAPS}`); await pause(5000); t.push(...await bestaetige(14000)); await warte("Google Maps leitet", fuehrt); return sh(`dumpsys package ${MAPS} | grep -m1 versionName`).trim() + (t.length ? ", bestätigt: " + t.join(", ") : "");
}
async function uebergabe() {
  await pruefe("Vorbereitung: Google Maps leitet zum ersten Mal, die Hinweise dabei sind bestätigt", mapsBereit);
  await pruefe("Ladeplan auf einem Bildschirm wie bei Android Auto", async () => {
    sh(`am force-stop ${MAPS}`); sh("input keyevent 3"); starte(await bordAnzeige("1036x482/160"), "CAR_LAUNCHER"); await warte("Auto-Ansicht", () => js("window.BORD&&!!document.querySelector('#leiste button[aria-current]')"));
    await setze("m.strecken=[{von:{name:'Mein Standort',ich:true},nach:{name:'Würzburg',zusatz:'Bayern',lat:49.7939,lon:9.9333}}];m.plan={reserve:10,ziel:60,maxSoc:80,aufschlag:10,modus:10,minKw:100}"); await pause(2500);
    await tippe("[data-seite=route]"); const ziel = await planImAuto(".strecke button"); assert.match(ziel, /dir_action=navigate/); return `Anzeige ${anzeige}, ${ziel.match(/waypoints=[^&]*/)?.[0].slice(0, 60) || "ohne Ladestopp"}`;
  });
  await pruefe("Handy entsperrt: Google Maps leitet sofort, danach macht die App im Auto Platz", async () => { assert.ok(!gesperrt()); await tippe(ROUTE, 1200, 800); /* der Finger liegt etwas länger */ const h = await hinweis(); await seitenbild("u1-auto-offen").catch(e => console.log("  ohne Bild: " + e.message)); /* die App macht nach sechs Sekunden Platz, manchmal vor der Aufnahme */ assert.match(h, /startet auf dem Handy/); return await navigiert("u1-handy"); });
  await pruefe("Handy dunkel und mit PIN gesperrt: Es wacht auf und fragt danach, erst dann startet Google Maps", async () => {
    await wiederAuf(); await sperre(true); await tippe(ROUTE, 300); const z = await frageNachPin(), h = await hinweis(); await seitenbild("u2-auto-gesperrt");
    assert.match(h, /Entsperre jetzt dein Handy/); assert.ok(gesperrt()); await pause(4000); assert.ok(imAuto(), "wartet im Auto"); await pinEingeben(); return z + ", " + await navigiert("u2-handy-navigation");
  });
  await pruefe("Handy geht zwischendurch wieder aus: Beim Einschalten fragt es noch einmal", async () => {
    await wiederAuf(); await sperre(); await tippe(ROUTE, 300); await frageNachPin(); sh("input -d 0 keyevent 223"); await pause(4000); assert.ok(gesperrt()); assert.ok(!fuehrt()); assert.match(await hinweis(), /Entsperre jetzt/);
    gebeten = bitte(); sh("input -d 0 keyevent 224"); const z = await frageNachPin(); await pinEingeben(); return z + ", " + await navigiert("u3-handy-navigation");
  });
  await pruefe("Auf dem Handy abgebrochen: Hinweis im Auto, der zweite Versuch klappt", async () => {
    await wiederAuf(); await sperre(); await tippe(ROUTE, 300); await frageNachPin(); await pause(1500); sh("input -d 0 keyevent 4"); await pause(5000); bild("u4-handy-abbrechen"); assert.match(fokus(), /Uebergabe/, "Weggewischte PIN-Eingabe kommt nicht von selbst wieder"); // Zurück schließt nur die PIN-Eingabe
    await drueckeAufHandy(/^Entsperren$/); await frageNachPin(); await pause(1500); sh("input -d 0 keyevent 4"); await pause(1500); await warte("Abbrechen", () => drueckeAufHandy(/^Abbrechen$/), 12000); const h = await warte("Hinweis", async () => /noch gesperrt/.test(await hinweis()) && await hinweis(), 8000); await seitenbild("u4-auto-abgebrochen"); assert.ok(imAuto()); assert.ok(!fuehrt());
    await tippe(ROUTE, 300); await frageNachPin(); assert.match(await hinweis(), /Entsperre jetzt/); await pinEingeben(); return h + " Danach: " + await navigiert("u4-handy-navigation");
  });
  await pruefe("Sperre ohne PIN, so wie „Extend Unlock“ das Handy offen hält: Google Maps startet ganz ohne Zutun", async () => { await wiederAuf(); sh(`locksettings clear --old ${PIN}`); sh("locksettings set-disabled false"); await sperre(); await tippe(ROUTE, 300); return await navigiert("u5-handy-navigation"); });
  await pruefe("Handy dunkel, ganz ohne Sperre: Es wacht auf und Google Maps startet", async () => { await wiederAuf(); sh("locksettings set-disabled true"); sh(`am force-stop ${MAPS}`); sh("input -d 0 keyevent 3"); sh("input -d 0 keyevent 223"); await pause(4000); assert.ok(!gesperrt()); await tippe(ROUTE, 300); const t = await navigiert("u7-handy-navigation"); sh("locksettings set-disabled false"); return t; });
  await pruefe("Andere Seite bei gesperrtem Handy: öffnet sich nach dem Entsperren, die App bleibt im Auto", async () => {
    await wiederAuf(); await sperre(true); await js("document.body.insertAdjacentHTML('beforeend','<a id=fremd target=_blank rel=noopener href=https://example.com/ style=\"position:fixed;z-index:9999;top:0;left:0;padding:24px;background:#fff\">Seite</a>')"); await tippe("#fremd", 300); await frageNachPin(); assert.match(await hinweis(), /öffnet sich die Seite/); await pinEingeben();
    const wer = await warte("Seite auf dem Handy", () => { const x = oben(0); return x && !/buzzlaedt|launcher/i.test(x) && x; }, 20000); await pause(6000); bild("u6-handy-seite"); assert.ok(imAuto()); sh(`locksettings clear --old ${PIN}`); return wer;
  });
  await pruefe("Android hat die App nie wegen eines Fehlers beendet", async () => { const g = ende(); assert.ok(!g.some(x => /CRASH|ANR/.test(x)), g.join(", ")); assert.equal(gehangen, 0, `${gehangen} Mal „reagiert nicht“`); return g.join(", ") || "nie beendet"; });
}

/* ---------- Tastatur und Spracheingabe im Auto ---------- */
const NACH = "#nach", hoertZu = () => js("document.querySelector('#tasten').classList.contains('hoert')"), hinweisHier = () => js("(e=>e.offsetParent?e.textContent:'')(document.querySelector('#tasten [role=status]'))");
const ohr = was => sh(`settings put global testohr '${was}'`), ohrBuch = () => sh("logcat -d -v time -s Testohr:I").split("\n").filter(z => /Testohr/.test(z));
async function autoNeu() { // Ansicht im Auto frisch öffnen, Reiter „Route“, kein altes Ziel
  sh("am force-stop " + PAKET); await pause(800); starte(anzeige, "CAR_LAUNCHER"); await warte("Auto-Ansicht", () => js("!!window.BORD&&!!document.querySelector('#leiste button[aria-current]')&&!!document.querySelector('#tasten')"));
  await setze("m.strecken=[];m.fahrt=null;m.plan={reserve:10,ziel:15,maxSoc:80,aufschlag:10,modus:10,minKw:100}"); await pause(2000); if (process.env.TEIL === "eingabe") await testohr(); await tippe("[data-seite=route]");
}
const testohr = () => warte("nachgestellte Spracherkennung", () => { // Beendet der Test die App, stellt Android wieder die echte ein
  const o = PAKET + "/.Testohr"; if (sh("settings get secure voice_recognition_service") === o) return true; sh("settings put secure voice_recognition_service " + o);
});
async function erlaubnis(knopf) { // Frage nach dem Mikrofon, die auf dem Handy steht
  await warte("Frage auf dem Handy", () => /GrantPermissions/.test(oben(0)), 15000); assert.ok(!/GrantPermissions/.test(oben(anzeige)), "nicht im Auto"); await pause(1000);
  const frage = knoepfe().map(k => k.text).filter(t => /audio|record|mikro/i.test(t))[0] || "?"; bild("e-frage-" + n); await antworte(knopf); return frage;
}
async function eingabe() {
  await pruefe("Zum Vergleich: Auf dem Handy geht die normale Tastatur auf", async () => {
    for (const r of ["FINE", "COARSE"]) sh(`pm grant ${PAKET} android.permission.ACCESS_${r}_LOCATION`); ohr("still"); sh("settings put global testohnefokus 0"); const echt = sh("settings get secure voice_recognition_service");
    starte(0, "LAUNCHER"); await warte("Seite", () => js("!!document.querySelector('#leiste button[aria-current]')")); await tippe("[data-seite=route]"); await tippe(NACH, 2500); const t = systemtastatur(); assert.equal(t.length, 1); assert.equal(await js("document.querySelectorAll('#tasten').length"), 0); sh("input -d 0 keyevent 4"); await pause(800); sh("input -d 0 keyevent 3"); return `${t[0]}, Spracherkennung des Handys: ${echt}`;
  });
  await pruefe("Ziel im Auto eintippen: eigene Tastatur, die vom Handy bleibt zu, der Vorschlag startet den Plan", async () => {
    await bordAnzeige("1036x482/160"); await autoNeu(); await tippe(NACH, 1500); assert.ok(await offen(), "Tastatur ist da"); assert.deepEqual(systemtastatur(), []); await seitenbild("e1-tastatur"); const t = Date.now(); await tasten("WÜRZ"); const je = Math.round((Date.now() - t) / 4);
    assert.equal(await zeile(), "Würz"); assert.equal(await js("document.querySelector('#nach').value"), "Würz"); const v = await vorschlaege("/Würzburg/"); assert.deepEqual(systemtastatur(), []); await seitenbild("e2-vorschlaege"); bild("e2-handy");
    await tippe("#tasten .vorschlag button", 500); assert.ok(!await offen(), "Tastatur ist zu"); await warte("Plan", () => js("!!document.querySelector('.plan')||!!document.querySelector('.fehler')"), 90000); await pause(1500); await seitenbild("e3-plan"); return `${v} (${je} ms je Taste), danach: ${(await js("(document.querySelector('.summe')||document.querySelector('.fehler')).innerText")).replace(/\n/g, " ")}`;
  });
  await pruefe("Länger gedrückt: Feld öffnet, Löschtaste löscht weiter, Schließen und Zurück schließen nur die Tastatur", async () => {
    await autoNeu(); await tippe(NACH, 900, 900); assert.ok(await offen(), "nach 900 ms Druck auf das Feld"); assert.deepEqual(systemtastatur(), []); await tasten("KASSELHAUPT"); await tippe('#tasten [data-t="⌫"]', 300, 1500); const rest = await zeile(); assert.ok(rest.length < 9, rest);
    await tippe("#tasten .zu", 500, 700); assert.ok(!await offen()); assert.equal(await js("document.querySelector('#nach').value"), rest); await tippe(NACH, 900); assert.ok(await offen()); sh(`input -d ${anzeige} keyevent 4`); await pause(900); assert.ok(!await offen()); assert.ok(imAuto()); assert.equal(await js("document.querySelector('[aria-current]').dataset.seite"), "route"); return `übrig: ${rest}`;
  });
  await pruefe("Bekommt das Fenster im Auto keinen Fokus, geht die Tastatur trotzdem", async () => {
    assert.match(fokus(anzeige), /MainActivity/, "sonst hat es ihn"); sh("settings put global testohnefokus 1"); await autoNeu(); assert.equal(fokus(anzeige), ""); await js("(()=>{window.mit=[];for(const a of ['focus','blur','click'])addEventListener(a,e=>mit.push((e.isTrusted?'':'eigen ')+a+' '+(e.target.id||e.target.tagName||'Fenster')),true)})()"); const f = await js("document.hasFocus()"); // Die Webansicht meldet der Seite trotzdem einen Fokus, nur bekommt sie keine Tastatur
    await tippe(NACH, 1200); assert.ok(await offen(), "Tastatur ist da"); await tasten("FULDA"); assert.equal(await js("document.querySelector('#nach').value"), "Fulda"); const v = await vorschlaege("/Fulda/"); await tippe("#tasten .vorschlag button", 500); assert.ok(!await offen()); const m = await js("mit.slice(0,4).join(', ')"); sh("settings put global testohnefokus 0"); return `Fokus in der Seite: ${f}, ${m}, ${v.slice(0, 60)}`;
  });
  await pruefe("Mikrofon noch nicht erlaubt und abgelehnt: Das Handy fragt, im Auto steht, wie es weitergeht", async () => {
    await autoNeu(); ohr("navigiere nach Würzburg Hauptbahnhof"); await tippe(NACH + " ~ .mikro", 1500); assert.ok(await hoertZu()); const h = await warte("Hinweis im Auto", async () => /Dein Handy fragt/.test(await hinweisHier()) && hinweisHier(), 8000); await seitenbild("e4-auto-fragt"); const f = await erlaubnis("permission_deny(?:_and_dont_ask_again)?_button");
    const d = await warte("Absage im Auto", async () => /nicht erlaubt/.test(await hinweisHier()) && hinweisHier(), 8000); assert.ok(imAuto()); await seitenbild("e5-auto-abgelehnt"); return `„${f}“ – ${h} – ${d}`;
  });
  await pruefe("Mikrofon erlaubt: Danach hört es von selbst zu, das Gesprochene landet im Feld", async () => {
    sh("logcat -c"); await tippe("#tasten .mikro", 1200); const f = await erlaubnis("permission_allow_foreground_only_button"); await warte("hört zu", async () => /hört zu/.test(await hinweisHier()), 10000); const teil = await warte("Zwischenstand", async () => /navigiere/.test(await zeile()) && zeile(), 6000); await seitenbild("e6-auto-hoert");
    await warte("Ergebnis", async () => await zeile() === "Würzburg Hauptbahnhof", 8000); assert.ok(!await hoertZu()); const v = await vorschlaege("/Würzburg/"); await seitenbild("e7-auto-verstanden"); await tippe("#tasten .vorschlag button", 500); assert.ok(!await offen()); return `„${f}“, Zwischenstand „${teil}“, ${v.slice(0, 70)}, ${ohrBuch().map(z => z.replace(/.*?: /, "")).join("; ")}`;
  });
  await pruefe("Handy dunkel und mit PIN gesperrt: Spracheingabe geht trotzdem, das Handy bleibt gesperrt", async () => {
    await autoNeu(); await sperre(true); ohr("Kassel Wilhelmshöhe"); await tippe(NACH + " ~ .mikro", 300); await warte("hört zu", async () => /hört zu/.test(await hinweisHier()), 8000).catch(async e => { throw new Error(`${e.message} ${await hinweisHier()}`); }); await warte("Ergebnis", async () => await zeile() === "Kassel Wilhelmshöhe" && !await hoertZu(), 8000); assert.ok(gesperrt()); assert.deepEqual(systemtastatur(), []); return vorschlaege("/Kassel/");
  });
  await pruefe("Gesperrt und noch nicht erlaubt: Das Handy wacht auf, fragt nach der PIN und dann nach dem Mikrofon", async () => {
    sh("input -d 0 keyevent 224"); sh(`pm revoke ${PAKET} android.permission.RECORD_AUDIO`); await pause(2500); sh("input -d 0 keyevent 223"); await autoNeu(); await warte("gesperrt", gesperrt, 15000); gebeten = bitte(); ohr("Fulda"); await tippe(NACH + " ~ .mikro", 300);
    const h = await warte("Hinweis im Auto", async () => /Entsperre dein Handy/.test(await hinweisHier()) && hinweisHier(), 8000), z = await frageNachPin(); await seitenbild("e8-auto-gesperrt"); await pinEingeben(); await erlaubnis("permission_allow_foreground_only_button"); await warte("Ergebnis", async () => await zeile() === "Fulda" && !await hoertZu(), 15000); sh(`locksettings clear --old ${PIN}`); return `${h} ${z}`;
  });
  await pruefe("Fehler, Stopp und Schließen: klare Hinweise, danach hört nichts mehr zu", async () => {
    const t = []; ohr("7"); await tippe("#tasten .mikro", 2500); t.push(await hinweisHier()); assert.match(t[0], /nichts verstanden/); ohr("2"); await tippe("#tasten .mikro", 2500); t.push(await hinweisHier()); assert.match(t[1], /keine Verbindung/); await seitenbild("e9-auto-fehler");
    ohr("still"); const schluss = []; for (let runde = 0; runde < 4; runde++) for (const [sel, wo] of [["#tasten .mikro", "Stopp"], ["#tasten .zu", "Schließen"]]) {
      if (await js("document.querySelector('#tasten').hidden")) await tippe(NACH, 700); sh("logcat -c"); await tippe("#tasten .mikro", 1200); assert.ok(await hoertZu()); await tippe(sel, 900); assert.ok(!await hoertZu(), wo);
      schluss.push(await warte(wo + " beendet das Zuhören", () => { const b = ohrBuch(); return b.at(-1)?.match(/abgebrochen|beendet/)?.[0] || Promise.reject(new Error(b.slice(-6).join(" | ") || "kein Eintrag")); }, 8000));
    } return t.join(" ") + " " + schluss.join(", ");
  });
  await pruefe("Android hat die App nie wegen eines Fehlers beendet", async () => { const g = ende(); assert.ok(!g.some(x => /CRASH|ANR/.test(x)), g.join(", ")); assert.equal(gehangen, 0, `${gehangen} Mal „reagiert nicht“`); return g.join(", ") || "nie beendet"; });
}

/* ---------- Spracheingabe auf dem Handy: das Mikrofon neben den Ortsfeldern ---------- */
const lauscht = () => js("!!document.querySelector('.feld.hoert')"), meldung = () => js("document.querySelector('.mikroinfo')?.textContent||''"), ziel = () => js("document.querySelector('#nach').value");
const amFeld = (feld, muster) => warte("Vorschläge", () => js(`(l=>l.some(t=>${muster}.test(t))&&l.map(t=>t.replace(/\\n/g,', ')).join(' | '))([...document.querySelectorAll('${feld} ~ .vorschlag:not([hidden]) button')].map(b=>b.innerText))`), 20000);
async function alsFassung(v) { // Die Seite sieht danach eine andere Fassung der App, bis sie neu lädt
  const ua = (await js("navigator.userAgent")).replace(/BuzzLaedtApp\/\d+/, "BuzzLaedtApp/" + v), w = new WebSocket((await (await fetch("http://localhost:9222/json")).json()).filter(x => x.type === "page").at(-1).webSocketDebuggerUrl, { perMessageDeflate: false }); await new Promise((ok, nein) => { w.on("open", ok); w.on("error", nein); });
  w.send(JSON.stringify({ id: 1, method: "Emulation.setUserAgentOverride", params: { userAgent: ua } })); w.send(JSON.stringify({ id: 2, method: "Page.reload" })); await pause(6000); w.close(); await warte("Seite", () => js("!!document.querySelector('#leiste button[aria-current]')"));
}
async function handy() {
  for (const r of ["FINE", "COARSE"]) sh(`pm grant ${PAKET} android.permission.ACCESS_${r}_LOCATION`); sh("settings put global testohnefokus 0"); starte(0, "LAUNCHER"); await warte("Seite", () => js("!!document.querySelector('#leiste button[aria-current]')"));
  const nein = "permission_deny(?:_and_dont_ask_again)?_button", frage = async knopf => { await warte("Frage nach dem Mikrofon", () => /GrantPermissions/.test(oben(0)), 15000); await pause(1000); bild("p-frage-" + n); await antworte(knopf); };
  await pruefe("Auf dem Handy: Das Mikrofon neben „Ziel“ fragt beim ersten Mal, nach einem Nein steht da, wie es doch geht", async () => {
    sh(`pm revoke ${PAKET} android.permission.RECORD_AUDIO`); sh(`pm clear-permission-flags ${PAKET} android.permission.RECORD_AUDIO user-set user-fixed`); ohr("plane die Route nach Würzburg Hauptbahnhof"); let m = "";
    await amHandy(async () => { await testohr(); await tippe("[data-seite=route]"); bild("p1-route"); await tippe(NACH + " ~ .mikro", 500); await frage(nein); m = await warte("Absage", async () => /nicht erlaubt/.test(await meldung()) && meldung(), 8000); assert.ok(!await lauscht()); bild("p2-abgelehnt"); }); return m;
  });
  await pruefe("Nach der Erlaubnis bleibt die Tastatur zu, auch beim dritten Mal", async () => {
    ohr("still"); const t = []; for (let v = 1; v <= 3; v++) {
      sh(`pm revoke ${PAKET} android.permission.RECORD_AUDIO`); sh(`pm clear-permission-flags ${PAKET} android.permission.RECORD_AUDIO user-set user-fixed`);
      await amHandy(async () => { await testohr(); await tippe("[data-seite=route]"); await tippe(NACH + " ~ .mikro", 300); await frage("permission_allow_foreground_only_button"); await warte("Zuhören", async () => /höre zu/.test(await meldung()), 10000); await pause(2500); t.push(systemtastatur().length); await tippe(NACH + " ~ .mikro", 500); });
    } sh(`pm revoke ${PAKET} android.permission.RECORD_AUDIO`); sh(`pm clear-permission-flags ${PAKET} android.permission.RECORD_AUDIO user-set user-fixed`); assert.deepEqual(t, [0, 0, 0]); return "dreimal gefragt, dreimal zu";
  });
  await pruefe("Auf dem Handy erlaubt: hört ohne Tastatur zu, der Satz wird zum Ort. Ein Tipp in das Feld öffnet die Tastatur wieder", async () => {
    ohr("plane die Route nach Würzburg Hauptbahnhof"); let was = ""; await amHandy(async () => {
      await testohr(); await tippe("[data-seite=route]"); await tippe(NACH + " ~ .mikro", 300); await frage("permission_allow_foreground_only_button"); const teil = await warte("Zwischenstand", async () => /plane/.test(await ziel()) && ziel(), 10000); assert.match(await meldung(), /höre zu/); assert.deepEqual(systemtastatur(), []); bild("p3-hoert");
      await warte("Ergebnis", async () => await ziel() === "Würzburg Hauptbahnhof" && !await lauscht(), 8000); const v = await amFeld(NACH, "/Würzburg/"); await pause(800); assert.ok(await js(`!!document.querySelector('${NACH} ~ .vorschlag:not([hidden])')`), "Vorschläge bleiben stehen"); assert.deepEqual(systemtastatur(), []); bild("p4-verstanden");
      await tippe(NACH + " ~ .vorschlag button", 500); assert.match(await ziel(), /Würzburg/); await tippe(NACH, 2500); assert.equal(systemtastatur().length, 1, "Tastatur"); bild("p5-tastatur"); sh("input -d 0 keyevent 4"); await pause(1000); was = `Zwischenstand „${teil}“, ${v.slice(0, 80)}`;
    }); return was;
  });
  await pruefe("Auf dem Handy mit offener Tastatur auf das Mikrofon tippen: Die Tastatur geht zu, das Handy hört zu", async () => {
    let v = ""; ohr("Bad Hersfeld"); await amHandy(async () => {
      await testohr(); await tippe("[data-seite=route]"); await tippe(NACH, 2500); assert.equal(systemtastatur().length, 1, "Tastatur ist offen"); bild("p6-tastatur-offen"); await tippe(NACH + " ~ .mikro", 700); assert.ok(await lauscht()); await warte("Tastatur ist zu", () => !systemtastatur().length, 5000);
      await warte("Ergebnis", async () => await ziel() === "Bad Hersfeld" && !await lauscht(), 8000); v = await amFeld(NACH, "/Hersfeld/"); await pause(800); assert.deepEqual(systemtastatur(), []); bild("p7-danach");
    }); return v.slice(0, 80);
  });
  await pruefe("Auf dem Handy: noch einmal antippen, Zurück oder eine andere App beenden das Zuhören", async () => {
    ohr("still"); const t = []; await amHandy(async () => {
      await testohr(); await tippe("[data-seite=route]"); for (const [wie, tu] of [["noch einmal antippen", () => tippe(NACH + " ~ .mikro", 900)], ["Zurück", () => sh("input -d 0 keyevent 4")], ["andere App", () => sh("input -d 0 keyevent 3")]]) {
        sh("logcat -c"); await tippe(NACH + " ~ .mikro", 1200); assert.ok(await lauscht(), wie); await tu(); t.push(wie + ": " + await warte(wie + " beendet das Zuhören", () => ohrBuch().at(-1)?.match(/abgebrochen|beendet/)?.[0], 8000)); if (/andere/.test(wie)) { await pause(1500); starte(0, "LAUNCHER"); await pause(1500); }
        assert.ok(!await lauscht(), wie); assert.match(oben(0), /de\.buzzlaedt/); assert.equal(await js("document.querySelector('[aria-current]').dataset.seite"), "route");
      }
    }); return t.join(", ");
  });
  await pruefe("Auf dem Handy: Ort auf der Karte suchen, gesprochen", async () => {
    ohr("Zeig mir Fulda"); let v = ""; await amHandy(async () => { await testohr(); await tippe("[data-seite=karte]"); await tippe("#ort ~ .mikro", 300); await warte("Ergebnis", () => js("document.querySelector('#ort').value==='Fulda'&&!document.querySelector('.feld.hoert')"), 10000); v = await amFeld("#ort", "/Fulda/"); bild("p8-karte"); await tippe("#ort ~ .vorschlag button", 500); await warte("Karte bei Fulda", () => js("Math.abs(JSON.parse(localStorage.laden).blick[0]-50.55)<.1"), 10000); }); return v.slice(0, 80);
  });
  await pruefe("Ältere App-Fassung mit dieser Seite: Das Mikrofon öffnet die Tastatur und verweist auf das Mikrofon darin", async () => {
    let m = ""; await amHandy(async () => {
      await alsFassung(5); await tippe("[data-seite=route]"); assert.deepEqual(systemtastatur(), []); await tippe(NACH + " ~ .mikro", 2500); m = await meldung(); bild("p9-alte-fassung"); assert.match(m, /Mikrofon in deiner Tastatur/); assert.equal(systemtastatur().length, 1, "Tastatur");
      sh("input -d 0 text 'Route%snach%sFulda'"); await amFeld(NACH, "/Fulda/"); assert.equal(await meldung(), ""); sh("input -d 0 keyevent 4"); await pause(800);
    }); return m;
  });
  await pruefe("Android hat die App nie wegen eines Fehlers beendet", async () => { const g = ende(); assert.ok(!g.some(x => /CRASH|ANR/.test(x)), g.join(", ")); assert.equal(gehangen, 0, `${gehangen} Mal „reagiert nicht“`); return g.join(", ") || "nie beendet"; });
}

/* ---------- Echte Spracherkennung: Die Sätze spricht eine Computerstimme (Ablaufdatei) ---------- */
function ton(datei) { // 16 kHz, davor eine halbe Sekunde Stille, danach zwei
  const w = fs.readFileSync(datei), rate = w.readUInt32LE(24), d = w.subarray(w.indexOf("data") + 8), n = d.length >> 1, f = 16000 / rate, aus = Buffer.alloc(Math.floor(n * f) * 2), B = 24;
  for (let i = 0; i < aus.length / 2; i++) { const t = i / f; let s = 0; for (let k = Math.max(0, Math.ceil(t - B)); k <= Math.min(n - 1, t + B); k++) { const z = Math.PI * (t - k) * f * .95; s += d.readInt16LE(k * 2) * (z ? Math.sin(z) / z : 1) * f * .95 * (.5 + .5 * Math.cos(Math.PI * (t - k) / B)); } aus.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(s))), i * 2); }
  return Buffer.concat([Buffer.alloc(16000), aus, Buffer.alloc(64000)]);
}
async function mund() { // spricht über den Emulator in das Mikrofon des simulierten Handys
  const { default: grpc } = await import("@grpc/grpc-js"), { default: lader } = await import("@grpc/proto-loader"), wo = process.env.ANDROID_HOME + "/emulator/lib"; let strom;
  const emu = new (grpc.loadPackageDefinition(lader.loadSync("emulator_controller.proto", { includeDirs: [wo] })).android.emulation.control.EmulatorController)("127.0.0.1:8554", grpc.credentials.createInsecure());
  return async datei => { if (strom) { strom.cancel(); await pause(500); } return new Promise((ok, nein) => {
    const t = ton(datei); strom = emu.injectAudio(e => e ? nein(e) : ok(Math.round(t.length / 3200) / 10 + " s Ton")); strom.on("error", () => {});
    for (let i = 0; i < t.length; i += 3200) strom.write({ format: { samplingRate: 16000, channels: 0, format: 1 }, audio: t.subarray(i, i + 3200) });
    strom.end();
  }); };
}
async function hoeren() {
  for (const r of ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "RECORD_AUDIO"]) sh(`pm grant ${PAKET} android.permission.${r}`); const wer = sh("settings get secure voice_recognition_service");
  console.log(`Spracherkennung: ${wer} ${sh(`dumpsys package ${wer.split("/")[0]}`).match(/versionName=\S+/)?.[0]}`); await bordAnzeige("1036x482/160"); const dateien = o => fs.readdirSync(o).filter(f => f.endsWith(".wav")).sort();
  const mitschrift = () => js("(()=>{const s=window.sprache;window.roh=[];window.sprache=(a,b)=>{if(b&&(a==='teil'||a==='text'||a==='fehler'))window.roh.push(b);return s(a,b)}})()"), roh = async () => [...new Set(await js("window.roh"))];
  const worte = t => t.toLowerCase().replace(/str(aße|\.|asse)/g, "str").replace(/[^a-zäöüß0-9 ]/g, " ").split(/\s+/).filter(x => x && !["in", "nach", "am", "navigiere", "bitte"].includes(x));
  await pruefe("Adressen mit klarem Ton: verstanden, und der erste Vorschlag liegt im richtigen Ort", async () => {
    await autoNeu(); await mitschrift(); await tippe(NACH, 900); sh("settings put global testmodell web_search"); let n = 0, verstanden = 0, gefunden = 0; // free_form versteht Adressen genauso gut
    for (const f of dateien("adressen")) {
      n++; satz = ton("adressen/" + f); await js("window.roh=[];document.querySelector('#tasten .mikro').click()"); await warte("Ergebnis", async () => !await hoertZu(), 30000);
      const g = (await roh()).filter(x => /\D/.test(x)).at(-1) || "", da = worte(g), gut = worte(f.slice(2, -4).replace(/ \([^)]*\)$/, "")).every(x => da.includes(x)); if (gut) verstanden++;
      const v = await warte("Vorschlag", () => js("document.querySelector('#tasten:not(.meldet) .vorschlag:not([hidden]) button')?.innerText.replace(/\\n/g,', ')"), 8000).catch(() => "kein Vorschlag"), trifft = v.includes(f.match(/Kassel|Fulda|Melsungen|Lohfelden|Frankfurt|Hersfeld|Erfurt/)[0]); if (trifft) gefunden++;
      console.log(`  ${gut ? "richtig" : "ANDERS "} ${f.slice(2, -4)}: „${g}“ → Feld „${await zeile()}“ → ${trifft ? "" : "WOANDERS: "}${v}`);
    }
    sh("settings delete global testmodell"); await seitenbild("h-adressen"); const was = `von ${n} verstanden ${verstanden}, richtiger Ort ${gefunden}`; assert.ok(verstanden >= n * .8 && gefunden >= n * .8, was); return was;
  });
  await pruefe("Auf dem Handy mit klarem Ton: Der Satz wird zum Ziel, der erste Vorschlag liegt im richtigen Ort", async () => {
    const l = dateien("adressen").filter(f => /Kassel|Fulda|Erfurt|Flughafen/.test(f) && /Thorsten/.test(f)); let gut = 0; sh("settings put global testmodell web_search");
    await amHandy(async () => {
      await tippe("[data-seite=route]"); for (const f of l) {
        satz = ton("adressen/" + f); await tippe(NACH + " ~ .mikro", 300); await warte("Ergebnis", async () => !await lauscht(), 30000); const v = await amFeld(NACH, "/./").catch(() => "kein Vorschlag"), trifft = v.split(" | ")[0].includes(f.match(/Kassel|Fulda|Frankfurt|Erfurt/)[0]); if (trifft) gut++;
        console.log(`  ${f.slice(2, -4)} → Feld „${await ziel()}“ ${await meldung()} → ${trifft ? "" : "WOANDERS: "}${v.slice(0, 90)}`);
      } bild("h-handy");
    }); sh("settings delete global testmodell"); const was = `${gut} von ${l.length} am richtigen Ort`; assert.ok(gut >= l.length * .7, was); return was;
  });
  const saetze = dateien("saetze"), sprich = await mund();
  // Das Handy bleibt dabei dunkel wie im Auto. Ist sein Bildschirm an, stockt das Mikrofon des simulierten Handys: Dann kam nur etwa jeder fünfte Satz an, mit und ohne Sperre,
  // einmal erst der vom Versuch davor. Dunkel waren es 54 von 56. Android schaltet das Mikrofon in keinem Fall stumm, das liegt also an der Simulation
  for (const [i, f] of saetze.entries()) await pruefe(`In das Mikrofon gesprochen: „${f.slice(2, -4)}“, Handy dunkel, ${i ? "ganz ohne Sperre" : "mit PIN gesperrt"}`, async () => {
    if (i) { sh(`locksettings clear --old ${PIN}`); sh("locksettings set-disabled false"); sh("input -d 0 keyevent 224"); sh("wm dismiss-keyguard || true"); sh("input -d 0 keyevent 3"); await pause(1500); }
    await autoNeu(); await mitschrift(); if (!i) await sperre(true); // zuerst mit PIN: Android 17 geht erst ohne Sperre, wenn es schon einmal gesperrt war
    else { sh("locksettings set-disabled true"); sh("input -d 0 keyevent 223"); await pause(4000); assert.ok(!gesperrt(), "keine Sperre"); assert.ok(imAuto(), "App läuft im Auto"); }
    let versuch = 0, letztes = ""; do { // Das simulierte Mikrofon verschluckt manchmal etwas. Dann wie ein Mensch: noch einmal antippen und sprechen
      await tippe(versuch++ ? "#tasten .mikro" : NACH + " ~ .mikro", 300); await warte("hört zu", async () => /hört zu/.test(await hinweisHier()), 12000);
      sprich("saetze/" + f).then(x => console.log("  gesprochen: " + x), e => console.log("  Mikrofon: " + e.message)); await warte("Ergebnis", async () => !await hoertZu(), 28000); letztes = await zeile();
    } while (versuch < 4 && !worte(f.slice(2, -4)).every(x => worte(letztes).includes(x)));
    const z = await zeile(), h = await hinweisHier(), gehoert = (await roh()).join(" → "); await pause(2500); await seitenbild(`h${i}-auto`);
    const v = await js("[...document.querySelectorAll('#tasten .vorschlag:not([hidden]) button')].map(b=>b.innerText.replace(/\\n/g,', ')).slice(0,3).join(' | ')"), was = `${versuch}. Versuch, gehört: ${gehoert || "nichts"}, Feld „${z}“ ${h} ${v}`; assert.ok(z, was); return was;
  });
}

/* ---------- Browser-Version in Chrome ---------- */
async function browser() {
  const CHROME = "com.android.chrome", ERLAUBE = /^(allow while visiting the site|while using the app|allow)$/i; for (const r of ["RECORD_AUDIO", "ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "POST_NOTIFICATIONS"]) sh(`pm grant ${CHROME} android.permission.${r} || true`);
  sh("echo '_ --disable-fre --no-default-browser-check --no-first-run --disable-features=Translate' > /data/local/tmp/chrome-command-line; chmod 644 /data/local/tmp/chrome-command-line"); sh(`am set-debug-app --persistent ${CHROME}`); inChrome = true;
  const wer = () => sh("settings get secure voice_recognition_service"), punkt = async (sel, warten = 700) => { const r = await warte(sel, () => js(`(e=>{if(!e)return null;const r=e.getBoundingClientRect();return r.width?{x:r.x+r.width/2,y:r.y+r.height/2}:null})(document.querySelector(${JSON.stringify(sel)}))`)); await befehl("Input.synthesizeTapGesture", { x: r.x, y: r.y }); await pause(warten); };
  const oeffne = async () => { // frisch, damit Chrome die Spracherkennung neu sucht. Was es dabei meldet, steht in window.mit
    sh(`am force-stop ${CHROME}`); sh(`am start -W -a android.intent.action.VIEW -d http://localhost:8000/laden/ ${CHROME}`); await warte("Seite", () => js("!!document.querySelector('#leiste button[aria-current]')"), 60000); await pause(3000); await drueckeAufHandy(ERLAUBE); await pause(1500); await punkt("[data-seite=route]");
    await js("(()=>{window.mit=[];const O=window.SpeechRecognition||window.webkitSpeechRecognition,s=O?.prototype.start;if(O)O.prototype.start=function(){for(const a of ['start','audiostart','soundstart','speechstart','speechend','audioend','result','nomatch','error','end'])this.addEventListener(a,e=>mit.push(a+(e.error?' '+e.error:'')+(e.results?' '+[...e.results].map(r=>r[0].transcript+(r.isFinal?'.':'…')).join('+'):'')));return s.call(this)}})()");
  };
  const versuche = async (soll, zahl, sag = () => {}) => { for (let v = 1; v <= zahl; v++) {
    await punkt(NACH + " ~ .mikro", 1200); if (await drueckeAufHandy(ERLAUBE)) { console.log("  " + await meldung()); await pause(1000); } const m = await warte("Zuhören", async () => /höre zu/.test(await meldung()) && meldung(), 15000).catch(meldung); bild(`b3-hoert-${n}-${v}`); sag();
    await warte("Ende", async () => !await lauscht(), 40000); await pause(1500); bild(`b4-ende-${n}-${v}`); const z = await ziel(); console.log(`  ${v}. ${m} | ${await js("mit.splice(0).join(', ')")} → „${z}“ ${await meldung()}`); if (z === soll) return `${v}. Versuch, ${await amFeld(NACH, "/./")}`.slice(0, 200);
  } throw new Error("nicht verstanden, Spracherkennung " + wer()); };
  await pruefe("Chrome zeigt das Mikrofon in den Ortsfeldern", async () => {
    await oeffne(); assert.equal(await js("document.querySelectorAll('#nach ~ .mikro').length"), 1); bild("b2-route"); return `${sh(`dumpsys package ${CHROME} | grep -m1 versionName`).trim()}, Spracherkennung ${wer()}`;
  });
  await pruefe("Chrome fragt nach dem Mikrofon, die echte Erkennung versteht „Navigiere bitte nach Bad Hersfeld“", async () => { const sprich = await mund(); return versuche("Bad Hersfeld", 6, () => sprich("saetze/0 Navigiere bitte nach Bad Hersfeld.wav").catch(e => console.log("  Mikrofon: " + e.message))); });
  await pruefe("Chrome mit offener Tastatur: Sie geht zu, sobald das Handy zuhört", async () => {
    await oeffne(); await punkt(NACH, 2500); assert.equal(systemtastatur().length, 1, "Tastatur ist offen"); bild("b5-tastatur"); await punkt(NACH + " ~ .mikro", 700); await warte("Zuhören", async () => /höre zu/.test(await meldung()), 15000); await warte("Tastatur ist zu", () => !systemtastatur().length, 5000); bild("b6-hoert"); await punkt(NACH + " ~ .mikro"); assert.ok(!await lauscht());
  });
}

/* ---------- Erinnerung ans Vorheizen ---------- */
const SATZ = "Hinweis vom Ladeplan. Jetzt die Batterie vorheizen. Im Buzz auf Laden, dann auf Optimieren, dann auf Batterieheizung starten.";
const dienst = () => { const d = sh(`dumpsys activity services ${PAKET}/.Vorheizen`); return /isForeground=true/.test(d) ? d.match(/isForeground=true[^\n]*types=(\w+)/)?.[1] || "läuft" : ""; };
const mitteilungen = () => sh("dumpsys notification --noredact").split(/\n\s*NotificationRecord\(/).slice(1).filter(x => /pkg=de\.buzzlaedt\.app/.test(x.split("\n")[0])).map(x => ({ id: +x.match(/ id=(\d+)/)?.[1], wann: x.match(/mUpdateTimeMs=(\d+)/)?.[1], titel: x.match(/android\.title=String \((.*)\)/)?.[1], text: x.match(/android\.text=String \((.*)\)/)?.[1] })).filter(m => m.id < 100); // ohne die Klammer, mit der Android mehrere zusammenfasst
const erinnert = () => mitteilungen().find(m => m.id === 2), vorrang = () => sh("dumpsys audio").split("\n").filter(z => /(?:request|abandon)AudioFocus\(\)/.test(z) && /buzzlaedt/.test(z)).map(z => z.trim().slice(0, 260));
const seit = alt => { const l = vorrang(); return l.slice(l.lastIndexOf(alt.at(-1)) + 1); }; // was seitdem dazukam. Android hebt nur die letzten 50 Zeilen auf
const tondienst = () => sh("pidof audioserver || true");
const anruf = () => Math.max(0, ...[...sh("dumpsys telephony.registry").matchAll(/mCallState=(\d)/g)].map(m => +m[1])); // 1 klingelt, 2 abgehoben
const auflegen = () => { try { adb("emu", "gsm", "cancel", "5551234"); } catch { /* gerade kein Anruf */ } };
async function klingeln() { auflegen(); await pause(1500); adb("emu", "gsm", "call", "5551234"); await warte("es klingelt", () => anruf() === 1, 15000); await warte("Klingelton", () => /mode ?= ?MODE_RINGTONE/i.test(sh("dumpsys audio | grep -i 'mode' | head -40 || true")), 6000).catch(() => {}); } // der Ton kommt manchmal erst Sekunden nach dem Anruf
async function abheben() { // nur drücken, solange es klingelt, sonst legt die Taste gleich wieder auf
  for (let v = 0; v < 4 && anruf() === 1; v++) { sh("input keyevent 5"); await warte("Antwort", () => anruf() !== 1, 5000).catch(() => {}); }
  if (anruf() !== 2) throw new Error("nicht abgehoben: " + sh("dumpsys telecom | grep -E 'SET_|REQUEST_|DISCONNECT|MISSED|FILTER' | tail -14 || true").replace(/\s+/g, " ").slice(0, 1500));
}
const stimme = () => sh("logcat -d -v time -s Ansage").trim().split("\n").slice(-4).map(z => z.slice(0, 420)).join("\n    ");
let aufnahmen = 0;
async function horche(name) { // nimmt auf, was aus dem simulierten Handy zu hören ist. Zurück kommt eine Funktion, die die Aufnahme beendet
  fs.mkdirSync("ton", { recursive: true }); adb("push", process.env.SCRCPY, "/data/local/tmp/scrcpy.jar"); const nr = String(++aufnahmen).padStart(8, "0"), tor = 1300 + aufnahmen, stuecke = []; let text = "";
  const p = spawn("adb", ["shell", `CLASSPATH=/data/local/tmp/scrcpy.jar app_process / com.genymobile.scrcpy.Server 4.0 scid=${nr} tunnel_forward=true video=false control=false cleanup=false raw_stream=true audio_codec=raw audio_source=output`]);
  p.stdout.on("data", x => { text += x; }); p.stderr.on("data", x => { text += x; }); await pause(1500); adb("forward", "tcp:" + tor, "localabstract:scrcpy_" + nr);
  const s = await warte("Tonaufnahme", () => new Promise((ok, nein) => { const s = net.connect(tor, "127.0.0.1"); s.once("data", d => { stuecke.push(d); s.on("data", x => stuecke.push(x)); ok(s); }); s.once("error", nein); s.once("close", () => nein(new Error(text.slice(-400)))); }), 25000);
  return () => { // 48 kHz, zwei Kanäle, 16 Bit
    s.destroy(); p.kill(); const d = Buffer.concat(stuecke), kopf = Buffer.alloc(44), toene = []; for (let i = 0; i + 3840 <= d.length; i += 3840) { let q = 0; for (let k = i; k < i + 3840; k += 8) q += d.readInt16LE(k) ** 2; if (Math.sqrt(q / 480) > 60) toene.push(q / 480); }
    kopf.write("RIFF", 0); kopf.writeUInt32LE(36 + d.length, 4); kopf.write("WAVEfmt ", 8); [16, 0x20001, 48000, 192000, 0x100004].forEach((x, i) => kopf.writeUInt32LE(x, 16 + 4 * i)); kopf.write("data", 36); kopf.writeUInt32LE(d.length, 40);
    fs.writeFileSync(`ton/${name}.wav`, Buffer.concat([kopf, d])); const laut = Math.round(10 * Math.log10(toene.reduce((a, x) => a + x, 0) / (toene.length || 1) / 2 ** 30)), wie = `${Math.round(toene.length * .2) / 10} s Ton mit ${laut} dB in ${Math.round(d.length / 192000)} s`;
    assert.ok(toene.length > 200, "nicht ganz zu hören: " + wie); assert.ok(laut > -45, "ohne die Verstärkung, also zu leise: " + wie); return wie;
  };
}
const verweis = url => js(`(()=>{document.querySelector('#v')?.remove();document.body.insertAdjacentHTML('beforeend','<a id=v target=_blank rel=noopener style="position:fixed;z-index:9999;top:0;left:0;padding:24px;background:#fff">Los</a>');document.querySelector('#v').href=${JSON.stringify(url)}})()`);
const NAVI = "https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=50.55,9.70", mitStopps = (stopps, text = SATZ) => NAVI + "#vorheizen=" + encodeURIComponent(JSON.stringify({ text, stopps }));
async function amHandy(was) { // Link in der Ansicht auf dem Handy antippen, oder was sonst dort zu tun ist
  if (anzeige && imAuto()) sh("am force-stop " + PAKET); sh(`am force-stop ${MAPS}`); sh("input keyevent 3"); await pause(1500); starte(0, "LAUNCHER"); await warte("Ansicht auf dem Handy", () => js("!window.BORD&&!!document.querySelector('#leiste button[aria-current]')"));
  const auto = anzeige; anzeige = 0; try { if (typeof was === "string") { await verweis(was); await tippe("#v", 300); } else await was(); } finally { anzeige = auto; } // getippt wird auf dem Handy
}
const beiKaelte = async () => { // Außentemperatur von Hand auf −8 °C stellen
  await js("(()=>{const e=document.querySelector('#p-luft');e.value=-8;for(const a of ['input','change'])e.dispatchEvent(new Event(a,{bubbles:true}))})()"); await pause(1500);
  await warte("neuer Plan", () => js("!document.querySelector('#los').disabled&&!!document.querySelector('.plan>li.heizen')"), 30000).catch(async e => { throw new Error(e.message + " " + await js("document.querySelector('#erg').innerText.slice(0,1500)")); });
};
async function angesagt(ms = 60000, vor = erinnert()?.wann) { // wartet auf die nächste Erinnerung und bis sie zu Ende gesprochen ist
  const t = Date.now(), n = vorrang(); await warte("Erinnerung", () => { const m = erinnert(); return m && m.wann !== vor; }, ms); const nach = Math.round((Date.now() - t) / 1000); assert.equal(erinnert().titel, "Hinweis vom Ladeplan"); assert.match(erinnert().text, /^Jetzt die Batterie vorheizen\. Im Buzz auf Laden/);
  const f = await warte("zu Ende gesprochen", () => { const l = seit(n); return l.some(z => /abandon/.test(z)) && l; }, 60000).catch(e => { throw new Error(e.message + " " + vorrang().slice(-5).join(" | ")); }); assert.ok(f.some(z => /request/.test(z) && /NAVIGATION_GUIDANCE/.test(z)), f.join(" | ")); await pause(700); return nach;
}
const TONHARSCH = () => sh("dumpsys audio").split("\n").filter(z => /hardening/i.test(z) && /buzzlaedt|android\.tts/.test(z)).map(z => z.trim().slice(0, 250)); // Android 17 hat den Ton unterdrückt
async function vorheizen() {
  hier = [9.4797, 51.3127]; const A = { lat: 50.55, lon: 9.70 }, B = { lat: 49.98, lon: 9.95 };
  await pruefe("Vorbereitung: Google Maps leitet zum ersten Mal", mapsBereit);
  await pruefe("„Ansage testen“ auf dem Handy: fragt einmal nach den Mitteilungen, spricht und meldet sich in der Seite", async () => {
    sh("cmd media_session volume --stream 3 --set 15 || true"); sh(`am force-stop ${MAPS}`); sh("input keyevent 3"); await pause(1500); starte(0, "LAUNCHER"); await tippe("[data-seite=auto]"); await warte("Knopf", () => js("!!document.querySelector('#ansage')")); const zu = await horche("test-handy"); await tippe("#ansage", 300);
    await warte("Frage nach den Mitteilungen", () => /GrantPermissions/.test(oben(0)), 10000); await pause(800); const frage = knoepfe().map(k => k.text).find(x => /notif|mitteil/i.test(x)); bild("v1-frage"); await antworte("permission_allow_button");
    const stand = () => js("document.querySelector('#ansageStand').textContent"); await warte("spricht", async () => /spricht jetzt/.test(await stand()), 60000).catch(async e => { throw new Error(`${e.message} ${await stand()}\n${stimme()}\n${sh("logcat -d -v time | grep -iE 'tts|TextToSpeech' | tail -30 || true").slice(0, 6000)}`); }); const t = Date.now(); await warte("fertig", async () => /Hast du es gehört/.test(await stand()), 30000).catch(async e => { throw new Error(`${e.message} ${await stand()} ${vorrang().slice(-4).join(" | ")} ${stimme()}`); });
    const s = ((Date.now() - t) / 1000).toFixed(1); await pause(700); await seitenbild("v1-handy"); return `„${frage}“, gesprochen ${s} s, ${zu()}\n    ${stimme()}`;
  });
  const ersterOrt = async () => { // wie lange der Dienst auf den ersten Standort wartet
    const zahl = () => Math.max(0, ...[...sh("dumpsys location").matchAll(/de\.buzzlaedt\.app[^\n]*locations = (\d+)/g)].map(m => +m[1])), n = zahl(); return async () => { const t = Date.now(); return warte("Standort", () => zahl() > n, 50000).then(() => `erster Standort nach ${((Date.now() - t) / 1000).toFixed(1)} s`, () => "kein Standort in 50 s"); };
  };
  const anhang = async () => { // Den Anhang bekommt der Link erst beim Antippen
    const l = await js(`(()=>{const a=document.querySelector(${JSON.stringify(ROUTE)});addEventListener('click',e=>e.preventDefault(),{once:true});a.click();return a.href})()`), d = JSON.parse(decodeURIComponent(l.split("#vorheizen=")[1])); assert.equal(d.text, SATZ); assert.ok(d.stopps.length); return d.stopps;
  };
  await pruefe("Vom Handy aus mit dem Link, wie er im Ladeplan steht, Vorheizen gleich beim Losfahren: Google Maps zeigt erst die Übersicht, erinnert wird erst nach der Abfahrt", async () => {
    await setze("m.auto=Object.assign(m.auto||{},{soc:62});m.strecken=[{von:{name:'Mein Standort',ich:true},nach:{name:'Würzburg',zusatz:'Bayern',lat:49.7939,lon:9.9333}}];m.plan={reserve:10,ziel:25,maxSoc:80,aufschlag:10,modus:10,minKw:100,heizen:2}"); await pause(2500);
    await tippe("[data-seite=route]"); await planImAuto(".strecke button"); await beiKaelte(); const plan = await js("document.querySelector('.plan>li.heizen').innerText.replace(/\\s*\\n\\s*/g,' | ')"), stopps = await anhang(); assert.match(plan, /Gleich beim Losfahren/); await seitenbild("v2-handy-plan");
    const vor = erinnert()?.wann, orte = await ersterOrt(); await tippe(ROUTE, 300); await warte("Google Maps offen", () => oben(0).startsWith(MAPS), 20000); assert.ok(dienst(), "läuft mit"); const da = await orte(); await warte("Knopf Start", () => drueckeAufHandy(/^Start( driving)?( navigation)?$/i), 40000);
    await warte("Google Maps leitet", async () => { if (fuehrt()) return true; await drueckeAufHandy(EINMAL); await pause(1500); }, 60000).catch(e => { throw new Error(e.message + " " + knoepfe().map(k => k.text).slice(0, 40).join(" | ")); }); await pause(25000); assert.equal(erinnert()?.wann, vor, "steht noch, keine Erinnerung");
    const zu = await horche("losfahren"); hier = [9.4797, 51.3075]; const nach = await angesagt(40000, vor); bild("v2-losfahren"); if (stopps.length < 2) await warte("Dienst beendet", () => !dienst(), 15000);
    return `${da}, ${nach} s nach der Abfahrt, ${zu()} | ${plan} | ${JSON.stringify(stopps)}`;
  });
  await pruefe("Ladeplan im Auto bei Kälte: Vorheizen steht im Plan und hängt am Link, die Vorhersage kommt an", async () => {
    hier = [9.4797, 51.3127]; sh("am force-stop " + PAKET); sh("am force-stop " + MAPS); assert.ok(!dienst(), "die Erinnerung von vorhin ist aus"); sh("input keyevent 3"); starte(await bordAnzeige("1036x482/160"), "CAR_LAUNCHER"); await warte("Auto-Ansicht", () => js("window.BORD&&!!document.querySelector('#leiste button[aria-current]')"));
    await tippe("[data-seite=route]"); await planImAuto(".strecke button");
    const luft = await js("document.querySelector('#luftwert').textContent+', '+document.querySelector('#luftText').textContent"); assert.match(luft, /Vorhersage für unterwegs von Open-Meteo/);
    await beiKaelte();
    const li = await js("document.querySelector('.plan>li.heizen').innerText.replace(/\\s*\\n\\s*/g,' | ')"), stopps = await anhang(); await tippe(".plan>li.heizen", 300); await pause(9500); await seitenbild("v2-auto-plan"); return `${luft} | ${li} | ${JSON.stringify(stopps)}`;
  });
  await pruefe("„Ansage testen“ im Auto: spricht ohne Frage", async () => {
    await tippe("[data-seite=auto]"); const zu = await horche("test-auto"); await tippe("#ansage", 300); await warte("fertig", () => js("/Hast du es gehört/.test(document.querySelector('#ansageStand').textContent)"), 45000); assert.ok(!/GrantPermissions/.test(oben(0))); assert.ok(imAuto()); await pause(700); await seitenbild("v3-auto-ansage"); return zu();
  });
  await pruefe("Route im Auto gestartet, Handy vorher und danach gesperrt: Erinnerung kommt erst in der Nähe, für beide Säulen, dann hört der Dienst auf", async () => {
    const streng = sh("cmd audio set-enable-hardening enable 2>&1 || true").slice(0, 120); // Android 17: Ton aus dem Hintergrund nur mit sichtbarem Dienst, hier für alle Apps
    await tippe("[data-seite=route]"); await js(`(()=>{const a=document.querySelector(${JSON.stringify(ROUTE)});delete a.dataset.halt;a.href=a.href.split('#')[0]+'#vorheizen='+encodeURIComponent(${JSON.stringify(JSON.stringify({ text: SATZ, stopps: [{ ...A, m: 15000, ab: 1, bis: 40 }, { ...B, m: 15000, ab: 1, bis: 40 }] }))})})()`); await sperre(true); const orte = await ersterOrt(); await tippe(ROUTE, 300); await frageNachPin(); assert.ok(!dienst(), "erst nach dem Entsperren"); await pinEingeben();
    await warte("Google Maps leitet", fuehrt, 40000); const art = await warte("Dienst", dienst, 5000); assert.match(art, /8$/, "Art Standort"); const an = sh("dumpsys activity activities").match(/dat=https:\/\/www\.google\.com\S*/)?.[0] || "?"; assert.ok(!/vorheizen/.test(an), an); await warte("App im Auto geschlossen", () => !imAuto(), 15000); assert.equal(mitteilungen().map(m => m.id).join(), "1", "die alte Erinnerung ist weg");
    sh("cmd statusbar expand-notifications"); await pause(1500); bild("v4-laeuft"); sh("cmd statusbar collapse"); sh("input -d 0 keyevent 223"); await warte("gesperrt", gesperrt, 15000); const vor = erinnert()?.wann, t = Date.now(), e = [await orte()]; await pause(Math.max(0, 65000 - Date.now() + t)); assert.equal(erinnert()?.wann, vor, "zu weit weg, noch keine Erinnerung, " + e[0]);
    for (const [k, s] of [A, B].entries()) { const zu = await horche("unterwegs-" + (k + 1)); hier = [s.lon + .05, s.lat + .03]; e.push(`nach ${await angesagt()} s, ${zu()}`); if (!k) { assert.ok(dienst(), "wartet auf die zweite Säule"); sh("input -d 0 keyevent 224"); await pause(1500); bild("v5-gesperrt"); sh("input -d 0 keyevent 223"); } }
    await warte("Dienst beendet", () => !dienst(), 15000); assert.equal(mitteilungen().map(m => m.id).join(), "2"); if (+sh("getprop ro.build.version.sdk") > 36) assert.deepEqual(TONHARSCH(), []); /* Android 16 schreibt es nur auf */ return `${streng ? "strenge Regeln: " + streng + ", " : ""}Art ${art}, ${e.join("; ")}`;
  });
  await pruefe("Ein neuer Ladeplan und eine neue Navigation lösen die alte Erinnerung ab, Fußweg und Nachsehen nicht. „Beenden“ in der Mitteilung hört auf", async () => {
    sh("input -d 0 keyevent 224"); await pause(800); if (gesperrt()) { sh("wm dismiss-keyguard"); await pause(1200); await pinEingeben(); await warte("entsperrt", () => !gesperrt(), 10000); } sh(`locksettings clear --old ${PIN} || true`); hier = [9.4797, 51.3127];
    const fern = [{ ...A, m: 15000, ab: 10, bis: 60 }], fuss = "https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=51.32,9.49", schau = NAVI.replace("&dir_action=navigate", ""); await amHandy(mitStopps(fern)); await warte("Dienst", dienst, 8000); await amHandy(fuss); await pause(3000); assert.ok(dienst(), "Fußweg lässt sie laufen");
    await amHandy(schau); await pause(3000); assert.ok(dienst(), "eine andere Säule nachsehen auch"); await amHandy(schau + "#vorheizen="); await warte("Dienst beendet, neuer Plan ohne Vorheizen", () => !dienst(), 8000);
    await amHandy(mitStopps(fern)); await warte("Dienst", dienst, 8000); await amHandy(NAVI); await warte("Dienst beendet, neue Navigation", () => !dienst(), 8000); await amHandy(mitStopps(fern)); await warte("Dienst wieder an", dienst, 8000); sh("input keyevent 3"); sh("cmd statusbar expand-notifications"); await pause(1500);
    const weg = await warte("Knopf Beenden", async () => { const z = await drueckeAufHandy(/^Beenden$/); if (z) return z; const k = knoepfe().find(q => /Erinnerung ans Vorheizen/.test(q.text)); if (k) sh(`input swipe ${k.x} ${k.y} ${k.x} ${k.y + 400} 500`); await pause(1200); }, 25000).catch(e => { bild("v7-mitteilung"); throw new Error(e.message + " " + knoepfe().map(q => q.text).join(" | ")); }); await warte("Dienst beendet", () => !dienst(), 8000); sh("cmd statusbar collapse"); return weg;
  });
  await pruefe("Es klingelt, dann läuft ein Telefonat: Mitteilung sofort, gesprochen wird nach dem Auflegen", async () => {
    for (let v = 1; ; v++) { // Beim Auflegen stürzt im simulierten Handy manchmal der Tondienst von Android ab, und manchmal verliert es den Anruf beim Annehmen. Beides kommt auch ganz ohne die App vor
      const lebt = tondienst(); try {
        hier = [9.4797, 51.3127]; await amHandy(mitStopps([{ ...A, m: 15000, ab: 1, bis: 60 }])); await warte("Dienst", dienst, 8000); await pause(62000); await klingeln(); const vor = erinnert()?.wann, n = vorrang(); hier = [A.lon, A.lat];
        await warte("Mitteilung", () => { const m = erinnert(); return m && m.wann !== vor; }, 40000); await pause(4000); const klingelt = anruf() === 1, dabei = seit(n).length; if (klingelt) assert.equal(dabei, 0, "spricht nicht ins Klingeln");
        await abheben(); await pause(7000); const versuche = seit(n); assert.ok(!versuche.some(z => /abandon/.test(z)), "noch nicht gesprochen: " + versuche.join(" | ")); const zu = await horche("nach-telefonat"); assert.equal(anruf(), 2, "telefoniert noch"); auflegen();
        await warte("danach gesprochen", () => seit(n).some(z => /abandon/.test(z)), 60000); await pause(700); await warte("Dienst beendet", () => !dienst(), 15000);
        return `${klingelt ? "schweigt beim Klingeln" : "Klingeln verpasst"}, ${versuche.length} Versuche im Gespräch, ${zu()}`;
      } catch (e) {
        if (v === 3 || tondienst() === lebt && !/^nicht abgehoben.*MISSED/.test(e.message)) throw e;
        console.log(`  Versuch ${v}, das simulierte Telefon war gestört: ${e.message.slice(0, 200)}`); auflegen(); await warte("Dienst beendet", () => !dienst(), 60000).catch(() => {}); await pause(2000);
      }
    }
  });

  await pruefe("Ohne Standort: Google Maps leitet trotzdem, keine Erinnerung und kein Absturz", async () => {
    hier = [9.4797, 51.3127]; sh(`am force-stop ${PAKET}`); for (const r of ["FINE", "COARSE"]) sh(`pm revoke ${PAKET} android.permission.ACCESS_${r}_LOCATION`); await pause(1000);
    await amHandy(async () => { await warte("Frage nach dem Standort", () => /GrantPermissions/.test(oben(0)), 15000); await antworte("permission_deny(?:_and_dont_ask_again)?_button"); await verweis(mitStopps([{ ...A, m: 1e7, ab: 0, bis: 60 }])); await tippe("#v", 300); }); await warte("Google Maps leitet", fuehrt, 40000); await pause(2000); assert.ok(!dienst());
    for (const r of ["FINE", "COARSE"]) sh(`pm grant ${PAKET} android.permission.ACCESS_${r}_LOCATION`);
  });
  await pruefe("Android hat die App nie wegen eines Fehlers beendet", async () => { const g = ende(); assert.ok(!g.some(x => /CRASH|ANR/.test(x)), g.join(", ")); assert.equal(gehangen, 0, `${gehangen} Mal „reagiert nicht“`); return g.join(", ") || "nie beendet"; });
}

/* ---------- Ablauf ---------- */
let hier = [9.4797, 51.3127]; // Länge, Breite
setInterval(() => execFile("adb", ["emu", "geo", "fix", ...hier.map(String)], () => {}), 1500).unref(); // laufend die Position, wie ein echtes GPS
adb("reverse", "tcp:8000", "tcp:8000"); adb("reverse", "tcp:8123", "tcp:8123");
console.log("Gerät: Android", sh("getprop ro.build.version.release"), "API", sh("getprop ro.build.version.sdk"), "Webansicht", sh("dumpsys webviewupdate | grep -m1 -o 'com[^)]*'"));
sh("logcat -c");

const systemPid = sh("pidof system_server"); // Startet Android selbst neu, hat system_server danach eine andere Nummer
function systemabsturz() { // schreibt auf, warum
  let jetzt = ""; try { jetzt = sh("pidof system_server"); } catch {} if (jetzt === systemPid) return false;
  console.log(`ANDROID IST NEU GESTARTET (system_server ${systemPid} → ${jetzt || "weg"})`);
  for (const b of ["logcat -d -b crash -v time -t 400", "logcat -d -b system,main -v time | grep -E 'WATCHDOG|Watchdog|FATAL EXCEPTION IN SYSTEM|JavaCrash|system_server.*(died|crash|Fatal)|Zygote|Blocked in|held by|!@Sync' | tail -60", "dumpsys dropbox | grep -E 'system_server|SYSTEM_RESTART|tombstone|TOMBSTONE' | tail -20", "dumpsys dropbox --print system_server_watchdog | head -260", "dumpsys dropbox --print system_server_crash | head -90", "dumpsys dropbox --print system_server_native_crash | head -90"])
    try { console.log("  --- " + b.slice(0, 70) + "\n" + sh(b).split("\n").map(z => "    " + z.slice(0, 260)).join("\n")); } catch (e) { console.log("  --- " + b.slice(0, 70) + ": " + e.message.slice(0, 200)); }
  return true;
}
const fazit = () => { if (systemabsturz()) schlecht++; console.log(schlecht ? `${schlecht} von ${n} Prüfungen fehlgeschlagen` : `Alle ${n} Prüfungen bestanden`); process.exit(schlecht ? 1 : 0); };
if (process.env.TEIL === "uebergabe") { await uebergabe(); fazit(); }
if (process.env.TEIL === "eingabe") { await eingabe(); fazit(); }
if (process.env.TEIL === "handy") { await handy(); fazit(); }
if (process.env.TEIL === "hoeren") { await hoeren(); fazit(); }
if (process.env.TEIL === "browser") { await browser(); fazit(); }
if (process.env.TEIL === "vorheizen") { await vorheizen(); fazit(); }

await pruefe("Funkloch beim ersten Start: Fehlerseite, danach geht es weiter", async () => {
  adb("reverse", "--remove", "tcp:8000"); starte(0, "LAUNCHER"); await warte("Fehlerseite", () => js("/Keine Verbindung/.test(document.body.innerText)")); await pause(1500); bild("01-funkloch");
  sh("input keyevent 4"); await warte("Zurück verlässt die Fehlerseite", () => !/de\.buzzlaedt/.test(oben(0)), 10000); starte(0, "LAUNCHER");
  adb("reverse", "tcp:8000", "tcp:8000"); await tippe("a"); await warte("Seite", () => js("!!document.querySelector('#leiste button[aria-current]')"));
});
await pruefe("Standort abgelehnt: Android fragt nicht von selbst noch einmal, danach hilft ein Hinweis", async () => {
  const nein = "permission_deny(?:_and_dont_ask_again)?_button"; await warte("Nachfrage", () => /GrantPermissions/.test(oben(0))); await antworte(nein); await pause(5000);
  assert.match(oben(0), /de\.buzzlaedt/); const a = fragen(); assert.equal(a, 1, `Android hat ${a} Mal gefragt`);
  await tippe("#orten"); await warte("zweite Nachfrage", () => /GrantPermissions/.test(oben(0))); await antworte(nein); const hinweis = () => js("document.querySelector('#hinweis').textContent.match(/.*nicht freigegeben.*/)?.[0]"), h = await warte("Hinweis", hinweis);
  await pause(13000); await tippe("#orten"); await warte("Hinweis auch beim dritten Mal", hinweis); await pause(4000); bild("09-abgelehnt"); assert.match(oben(0), /de\.buzzlaedt/); const b = fragen(); assert.ok(b <= 3, `Android hat ${b} Mal gefragt`); return h;
});
await pruefe("Im Auto ohne freigegebenen Standort: Hinweis auf das Handy statt einer Frage", async () => {
  const vorher = fragen(), d = await autoAnzeige("1280x720/160"); starte(d, "CAR_LAUNCHER"); await warte("Auto-Ansicht", () => js("document.documentElement.className==='bord'&&!!document.querySelector('#leiste button[aria-current]')"));
  await tippe("#orten"); // der Hinweis vom Start kann schon wieder weg sein
  const h = await warte("Hinweis", () => js("document.querySelector('#hinweis').textContent.match(/.*nicht freigegeben.*Handy.*/)?.[0]")); await seitenbild("09-auto-ohne-ort"); assert.equal(fragen(), vorher); return h;
});
await autoAnzeige(null); sh("pm clear " + PAKET); starte(0, "LAUNCHER"); // weiter wie beim ersten Start
await pruefe("Standort: Android fragt auf dem Handy nach, danach steht er auf der Karte", async () => {
  await warte("Nachfrage", () => /GrantPermissions/.test(oben(0)));
  await pause(16000); bild("02-standortfrage"); // die Frage in Ruhe lesen: Der Standort muss danach trotzdem noch ankommen
  await antworte("permission_allow_foreground_only_button");
  const t = Date.now(); await warte("Karte am Standort", () => js("Math.abs((JSON.parse(localStorage.laden||'{}').blick||[0])[0]-51.3127)<.05")).catch(async e => { throw new Error(e.message + " " + await ortLage()); }); const s = ((Date.now() - t) / 1000).toFixed(1), z = await warte("Säulen mit Preis", () => js("document.querySelectorAll('.pin').length"), 45000); await pause(2500); bild("03-handy"); return s + " s nach der Freigabe, " + z + " Säulen auf der Karte, Ortung: " + (sh("dumpsys location").match(/\S+ provider \+registration[^\n]*buzzlaedt[^\n]*/)?.[0].slice(0, 130) || "?");
});
await pruefe("Auf dem Handy sieht die Seite aus wie im Browser", async () => { const r = await js("({bord:window.BORD,klasse:document.documentElement.className,breite:innerWidth,app:/BuzzLaedtApp/.test(navigator.userAgent)})"); assert.equal(r.bord, false); assert.equal(r.klasse, ""); assert.ok(r.app && r.breite < 500); return `Breite ${r.breite}`; });
await pruefe("Nachtansicht auf dem Handy schaltet um", () => tagNacht("08-handy-nacht"));
await pruefe("Geteilter Link trägt Home Assistant ein, Anmeldung läuft in der App", async () => {
  sh(`am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'Unsere Lade-App. http://localhost:8000/laden/#ha=http%3A%2F%2Flocalhost%3A8123' -n ${START}`);
  await warte("Adresse eingetragen", () => js("document.querySelector('#haUrl')?.value==='http://localhost:8123'")); bild("04-geteilt"); await tippe("#hf .knopf");
  await warte("Anmeldeseite in der App", () => js("location.port==='8123'")); bild("05-anmeldung"); await tippe("#rein"); await warte("Akkustand", () => js("/71 %/.test(document.querySelector('#leisteAuto')?.textContent)")); bild("06-verbunden");
});
await pruefe("Handy: Ziel eintippen, Feld und Vorschläge bleiben über der Tastatur", async () => {
  await tippe("[data-seite=route]"); await tippe("#nach", 2500); sh("input text Wuerzbu"); await warte("Vorschläge", () => js("/rzburg/.test(document.querySelector('#nach').closest('.feld').querySelector('.vorschlag:not([hidden])')?.innerText)"), 20000); await pause(1000); bild("07-handy-tastatur");
  const r = await js("(()=>{const f=document.querySelector('#nach').getBoundingClientRect(),v=document.querySelector('#nach').closest('.feld').querySelector('.vorschlag').getBoundingClientRect();return [f.top,v.top,innerHeight].map(Math.round)})()"); sh("input keyevent 4"); await pause(1000); assert.ok(r[0] >= 0 && r[1] + 40 < r[2], r.join()); return `Feld bei ${r[0]}, Vorschläge ab ${r[1]} von ${r[2]}`;
});
// Erst danach: Die Vorschau von Android zur Zwischenablage liegt nach dem Kopieren einige Sekunden über der Leiste unten
await pruefe("Für die Familie freigeben funktioniert auch ohne Teilen-Menü", async () => { await tippe("[data-seite=auto]"); assert.match(await js("document.querySelector('#inhalt').innerText"), /Akku 6\s°C, draußen −3\s°C/); await tippe("#teilen"); return warte("Rückmeldung", () => js("document.querySelector('#teilText').textContent")); });
await pruefe("Fremder Text in „Teilen“ öffnet nichts Fremdes", async () => { sh(`am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'https://example.com/laden/' -n ${START}`); await pause(1500); assert.equal(await js("location.port"), "8000"); });

await pruefe("Wechsel auf den Bildschirm im Auto: große Ansicht, Anmeldung bleibt", async () => {
  const d = await autoAnzeige("1280x720/160"); starte(d, "CAR_LAUNCHER"); await warte("Auto-Ansicht", () => js("document.documentElement.className==='bord'&&!!document.querySelector('#leiste button[aria-current]')"));
  await warte("Akkustand", () => js("/71 %/.test(document.querySelector('#leisteAuto').textContent)")); await warte("Säulen mit Kilometern", () => js("document.querySelectorAll('#inhalt .zeile .km').length"), 45000); await pause(3500); bild("10-auto"); await seitenbild("11-auto-karte");
  assert.match(oben(d), /de\.buzzlaedt/); return `Anzeige ${d}, Seite ${await js("innerWidth+' × '+innerHeight+', Faktor '+visualViewport.scale.toFixed(2)")}`;
});
await pruefe("Im Auto zählt ein Knopf auch, wenn der Finger länger liegen bleibt, und zwar genau einmal", async () => {
  await js("(()=>{let t=0;window.mit=[];for(const a of ['pointerdown','pointerup','pointercancel','contextmenu','dragstart','selectstart','click'])addEventListener(a,e=>{if(a==='pointerdown')t=performance.now();mit.push(a+(a==='click'?(e.isTrusted?' echt':' eigen'):'')+' '+Math.round(performance.now()-t))},true)})()");
  const t = [], druecke = async (sel, ms, ist) => { const vor = await js(ist); await js("mit.length=0"); await tippe(sel, 900, ms); const nach = await js(ist), m = await js("mit.join(', ')"); assert.notEqual(nach, vor, `${sel} ${ms} ms: ${m}`); assert.equal(m.match(/click/g).length, 1, `${sel} ${ms} ms: ${m}`); t.push(`${ms} ms ${m.match(/click (\w+)/)[1]}`); };
  const frei = "document.querySelector('#nurFrei').getAttribute('aria-pressed')", route = "!!document.querySelector('#rf')", detail = "!!document.querySelector('#planHin')";
  for (const ms of [300, 700, 1500]) { await druecke("#nurFrei", ms, frei); await druecke("#nurFrei", ms, frei); await druecke("[data-seite=route]", ms, route); await druecke("#heim summary", ms, "document.querySelector('#heim').open"); await druecke("[data-seite=karte]", ms, route); }
  await warte("Liste", () => js("document.querySelectorAll('#inhalt .zeile .km').length"), 45000); await druecke("#inhalt .zeile", 900, detail); await druecke("#zu", 900, detail); await druecke(".leaflet-marker-icon .pin", 900, detail); await druecke("#zu", 900, detail);
  await js("addEventListener('pointerdown',()=>setTimeout(()=>{window.alte=document.querySelector('.leaflet-marker-icon');const b=document.querySelector('#nurFrei');b.click();b.click()},300),{once:true,capture:true})"); // zeichnet die Karte mitten im Druck neu, wie bei frischer Belegung
  await tippe(".leaflet-marker-icon .pin", 900, 900); assert.ok(await js("!!window.alte&&!alte.isConnected&&" + detail), "Säule mitten im Druck neu gezeichnet: " + await js("mit.join(', ')")); await druecke("#zu", 900, detail); return t.join(", ") + ", auch neu gezeichnet";
});
const saeule = () => tippe("#inhalt .zeile", 1500).then(() => warte("Säule", () => js("!!document.querySelector('#planHin')")));
await pruefe("Zurück schließt erst die Säule", async () => { await saeule(); await seitenbild("12-auto-saeule"); sh(`input -d ${anzeige} keyevent 4`); await warte("Liste", () => js("!document.querySelector('#planHin')")); assert.match(oben(anzeige), /de\.buzzlaedt/); });
await pruefe("Säule in Google Maps öffnen: geht auf dem Handy auf, danach macht die App im Auto Platz und lässt sich wieder öffnen", async () => {
  await saeule(); const vorher = oben(0); await tippe(".paar a.knopf", 400); await seitenbild("13-auto-hinweis"); const wer = await warte("Karten-App auf dem Handy", () => { const x = oben(0); return x && x !== vorher && !/buzzlaedt/.test(x) && x; }, 20000);
  await warte("App im Auto geschlossen", () => !/de\.buzzlaedt/.test(oben(anzeige)), 15000); bild("14-handy-maps"); starte(anzeige, "CAR_LAUNCHER"); await warte("Liste", () => js("document.querySelectorAll('#inhalt .zeile .km').length"), 45000); return wer;
});
await pruefe("Ladeplan mit echten Daten auf dem Bildschirm im Auto", async () => {
  await setze("m.plan??={};m.strecken=[{von:{name:'Mein Standort',ich:true},nach:{name:'Würzburg',zusatz:'Bayern',lat:49.7939,lon:9.9333}}];m.plan.ziel=60"); await pause(2500);
  // Verlauf mitschreiben: Was steht wann im Ergebnis, wo steht die Liste, welcher Dienst hat nicht geantwortet
  const verlauf = () => js("window.verlauf.slice(-16).concat(performance.getEntriesByType('resource').filter(e=>e.responseStatus!==200&&!/tile|localhost/.test(e.name)).map(e=>new URL(e.name).host+' '+e.responseStatus)).join(' | ')");
  await tippe("[data-seite=route]"); await js("(()=>{const i=document.querySelector('#inhalt'),z=window.verlauf=[],m=t=>z.push((performance.now()/1000).toFixed(1)+' '+t);let a='';new MutationObserver(()=>{const e=document.querySelector('#erg'),s=!e?'-':e.querySelector('.plan')?'Plan '+e.className:e.innerText.slice(0,70);if(s!==a)m(a=s)}).observe(i,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});i.addEventListener('scroll',()=>m('Liste bei '+Math.round(i.scrollTop)))})()");
  await tippe(".strecke button");
  for (let v = 1; ; v++) {
    await warte("Plan", () => js("!!document.querySelector('.plan')||!!document.querySelector('.fehler')"), 90000); await pause(4000); const f = await js("document.querySelector('.fehler')?.innerText"); if (!f) break;
    const sicht = await js("(()=>{const f=document.querySelector('.fehler').getBoundingClientRect(),i=document.querySelector('#inhalt').getBoundingClientRect();return f.top>=i.top&&f.bottom<=i.bottom+1})()"); assert.ok(sicht, "Fehlermeldung ist nicht zu sehen: " + await verlauf());
    console.log(`  Versuch ${v}: ${f} ${await verlauf()}`); assert.ok(v < 3, f); await pause(5000); await tippe("#los"); // wie jemand, der es gleich noch einmal versucht
  }
  const wo = await js("Math.round(document.querySelector('#erg').getBoundingClientRect().top)"); assert.ok(wo >= 0 && wo < 40, `Ergebnis steht nicht oben, sondern bei ${wo}: ${await verlauf()}`); await seitenbild("15-auto-plan"); bild("16-auto-plan"); return (await js("document.querySelector('.summe').innerText")).replace(/\n/g, " ");
});
await pruefe("WC, Essen und Hunderunde kommen von OpenStreetMap", async () => {
  for (let v = 1; ; v++) { // Antwortet der Dienst nicht, sagt die App das und fragt frühestens nach einer Minute wieder
    const t = await warte("Umgebung", async () => await js("[...document.querySelectorAll('.plan .umfeld summary')].map(e=>e.innerText).join(' | ')") || await js("/gerade nicht abrufbar/.test(document.querySelector('.plan')?.innerText)&&'aus'"), 40000);
    if (t !== "aus") return t; console.log(`  Versuch ${v}: Dienst antwortet nicht`); assert.ok(v < 3, "OpenStreetMap antwortet auch nach drei Versuchen nicht"); await pause(62000); await tippe("#los"); await warte("Plan", () => js("!!document.querySelector('.plan')"), 90000);
  }
});
await pruefe("Nachtansicht im Auto schaltet um, der Ladeplan bleibt stehen", async () => { await tagNacht("17-auto-nacht"); assert.ok(await js("!!document.querySelector('.plan')")); });
await pruefe("Tastatur auf dem Bildschirm im Auto: deckt alles ab, Größe unverändert, eine angesteckte Tastatur geht auch", async () => {
  await tippe("[data-seite=karte]"); const f = await js("visualViewport.scale"); await tippe("#ort", 2000); assert.ok(await offen()); assert.deepEqual(systemtastatur(), []); assert.equal(await js("visualViewport.scale"), f); bild("19-auto-tastatur");
  sh(`input -d ${anzeige} text Kass`); await pause(1200); assert.equal(await zeile(), "Kass"); await tasten("EL"); assert.equal(await js("document.querySelector('#ort').value"), "Kassel"); const v = await vorschlaege("/Kassel/"); await seitenbild("20-auto-suche"); await tippe("#tasten .los", 1500); assert.ok(!await offen()); return v.slice(0, 120);
});
await pruefe("Route im Auto eintippen und suchen: Die Strecke füllt die ganze Karte", async () => {
  const hoch = () => js("document.querySelector('#karte').clientHeight"), zoom = () => js("JSON.parse(localStorage.laden).blick[2]"); await tippe("[data-seite=route]", 2000); const h = await hoch(), z = await zoom();
  for (let v = 1; ; v++) {
    await js("document.querySelector('#nach').value=''"); await tippe("#nach", 1200); await tasten("WÜRZBU"); await vorschlaege("/rzburg/"); await tippe("#tasten .los", 500); assert.ok(!await offen()); assert.equal(await hoch(), h, "Die Karte behält ihre Größe");
    await warte("Plan", () => js("!!document.querySelector('.plan')||!!document.querySelector('.fehler')"), 90000); await pause(2500); const f = await js("document.querySelector('.fehler')?.innerText"); if (!f) break; assert.ok(v < 3, f); await pause(4000);
  }
  await seitenbild("18-auto-route"); const nachher = await zoom(); await tippe("[data-seite=karte]", 1500); await tippe("[data-seite=route]", 2000); assert.equal(nachher, await zoom(), "Zoom nach der Suche"); return `Zoom ${z}, nach der Suche ${nachher}`;
});
await pruefe("Bildschirm im Auto weg (Zündung aus): kein Absturz, auf dem Handy geht es in der richtigen Ansicht weiter", async () => {
  const pid = sh(`pidof ${PAKET}`), t = [];
  for (const w of [2500, 0, 700]) { // so viele Millisekunden danach öffnet jemand die App auf dem Handy
    if (t.length) { starte(await autoAnzeige("1036x482/160"), "CAR_LAUNCHER"); await warte("Auto-Ansicht", () => js("!!window.BORD&&!!document.querySelector('#leiste button[aria-current]')"), 60000); }
    sh("settings put global overlay_display_devices none"); anzeige = 0; await pause(w); starte(0, "LAUNCHER"); const s = Date.now();
    await warte("Handy-Ansicht", () => js("window.BORD===false&&innerWidth<500&&!!document.querySelector('#leiste button[aria-current]')"), 60000); t.push(`${w} ms danach geöffnet, richtig nach ${((Date.now() - s) / 1000).toFixed(1)} s`);
  }
  assert.equal(sh(`pidof ${PAKET}`), pid); bild("21-wieder-handy"); return t.join("; ");
});
await pruefe("Handy: Kilometer stehen beim Öffnen gleich in der Liste, ohne Nachfrage", async () => {
  const vorher = fragen(); await setze("m.blick=[51.3127,9.4797,13]"); await pause(2500);
  const km = await warte("Kilometer", () => js("[...document.querySelectorAll('#inhalt .zeile .km')].map(e=>e.innerText).slice(0,4).join(', ')"), 100000).catch(async e => { throw new Error(e.message + " " + await ortLage()); }); assert.equal(fragen(), vorher); bild("22-handy-km"); return km;
});
for (const [g, name] of [["1036x482/160", "buzz"], ["800x480/160", "klein"], ["1920x1080/160", "gross"], ["1042x1080/160", "hoch"]]) // buzz: so viel Platz ist im ID. Buzz
  await pruefe("Bildschirm im Auto " + g, async () => {
  const d = await autoAnzeige(g); starte(d, "CAR_LAUNCHER"); await warte("Auto-Ansicht", () => js("window.BORD&&!!document.querySelector('#leiste button[aria-current]')")); await js("document.querySelector('[data-seite=karte]').click()"); await warte("Liste", () => js("document.querySelectorAll('#inhalt .zeile').length"), 45000); await pause(2500); await seitenbild("30-" + name);
  assert.equal(await js("[...document.querySelectorAll('#oben *, #leiste *')].filter(e=>e.offsetParent&&e.getBoundingClientRect().right>innerWidth+1).length"), 0);
  if (name === "buzz") assert.equal(await js("new Set([...document.querySelectorAll('.suche,#orten,#filter,#nurFrei,#nahe')].map(e=>Math.round(e.getBoundingClientRect().top))).size"), 2, "Suche und Filter in zwei Zeilen"); return await js("innerWidth+' × '+innerHeight+', Faktor '+visualViewport.scale.toFixed(2)");
});
await autoAnzeige(null);
await pruefe("Android beendet die Webansicht bei Speichermangel: die App baut sie neu auf", async () => {
  starte(0, "LAUNCHER"); await warte("Seite", () => js("!!document.querySelector('#leiste button[aria-current]')")); await pause(10500); const pid = sh(`pidof ${PAKET}`); await js("window.marke=9"); adb("root"); await pause(2500); adb("wait-for-device"); adb("reverse", "tcp:8000", "tcp:8000"); adb("reverse", "tcp:8123", "tcp:8123");
  const r = sh("ps -A -o PID,NAME | grep sandboxed_process"); for (const z of r.split("\n")) if (/webview/.test(z)) sh("kill -9 " + z.trim().split(/\s+/)[0]); await warte("neu aufgebaut", () => js("window.marke===undefined&&!!document.querySelector('#leiste button[aria-current]')")); assert.equal(sh(`pidof ${PAKET}`), pid);
});
await pruefe("Zurück auf der Karte legt die App in den Hintergrund", async () => { await js("document.querySelector('[data-seite=karte]').click()"); await pause(800); sh("input keyevent 4"); await warte("Startbildschirm", () => !/de\.buzzlaedt/.test(oben(0)), 10000); return oben(0); });
await pruefe("Android hat die App nie wegen eines Fehlers beendet", async () => { const g = ende(); assert.ok(!g.some(x => /CRASH|ANR/.test(x)), g.join(", ")); assert.equal(gehangen, 0, `${gehangen} Mal „reagiert nicht“`); return g.join(", ") || "nie beendet"; });
if (process.env.ECHT) await pruefe("Fertige App zeigt die veröffentlichte Seite, auf dem Handy und im Auto", async () => {
  adb("uninstall", PAKET); adb("install", process.env.ECHT); sh(`pm grant ${PAKET} android.permission.ACCESS_FINE_LOCATION`); sh(`pm grant ${PAKET} android.permission.ACCESS_COARSE_LOCATION`);
  starte(0, "LAUNCHER"); await pause(12000); bild("40-echt"); assert.match(oben(0), /de\.buzzlaedt/);
  const d = await autoAnzeige("1280x720/160"); starte(d, "CAR_LAUNCHER"); await pause(15000); bild("41-echt-auto"); assert.match(oben(d), /de\.buzzlaedt/); assert.ok(!ende().some(x => /CRASH|ANR/.test(x)), ende().join(", ")); await autoAnzeige(null);
});
fazit();
