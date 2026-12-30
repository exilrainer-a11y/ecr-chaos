// Prüft die Android-App „Buzz lädt“ auf einem simulierten Handy mit zweitem Bildschirm, wie Android Auto ihn anlegt.
// Läuft auf GitHub über .github/workflows/laden-app-test.yml. Karten- und Säulendaten kommen von den echten Diensten,
// die Seite aus diesem Repo und Home Assistant ist nachgestellt. TEIL=uebergabe prüft statt der App selbst nur, wie sie die
// Route an Google Maps auf dem Handy übergibt, auch wenn es gesperrt ist.
import { execFileSync, execFile, spawn } from "node:child_process";
import http from "node:http"; import net from "node:net"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict";
import { WebSocket, WebSocketServer } from "ws";

const PAKET = "de.buzzlaedt.app", START = PAKET + "/.MainActivity", BILDER = process.env.BILDER || "bilder", WEB = new URL("../web", import.meta.url).pathname;
fs.mkdirSync(BILDER, { recursive: true });
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 5e7, timeout: 60000 }), sh = b => adb("shell", b).replace(/\r/g, "").trim();
const pause = ms => new Promise(f => setTimeout(f, ms));

/* ---------- Webserver für die Seite und ein nachgestelltes Home Assistant ---------- */
const ART = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/json", ".woff2": "font/woff2" };
http.createServer((q, r) => { let p = WEB + decodeURI(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; fs.readFile(p, (e, d) => { if (p.endsWith("index.html")) d = String(d).replace("connect-src 'self'", "connect-src 'self' http://localhost:8123 ws://localhost:8123"); /* das nachgestellte Home Assistant hat kein https */ r.writeHead(e ? 404 : 200, { "content-type": ART[path.extname(p)] || "x", "cache-control": "no-store" }); r.end(d); }); }).listen(8000);
const ha = http.createServer((q, r) => {
  const u = new URL(q.url, "http://localhost:8123"), h = { "access-control-allow-origin": "*", "content-type": "application/json" };
  if (u.pathname === "/auth/authorize") { r.writeHead(200, { "content-type": "text/html" }); return r.end(`<meta name=viewport content="width=device-width"><h1>Nachgestelltes Home Assistant</h1><button id="rein" style="font-size:24px;padding:20px" onclick="location.href='${u.searchParams.get("redirect_uri")}?code=abc&state=${u.searchParams.get("state")}'">Anmelden</button>`); }
  if (u.pathname === "/auth/token") { r.writeHead(200, h); return r.end(JSON.stringify({ access_token: "A", refresh_token: "R", expires_in: 1800 })); }
  r.writeHead(404, h); r.end("{}");
}).listen(8123);
const wert = (id, state, unit_of_measurement, x = {}) => ({ entity_id: "sensor." + id, state, last_updated: new Date().toISOString(), attributes: { unit_of_measurement, friendly_name: id, ...x } });
new WebSocketServer({ server: ha, path: "/api/websocket" }).on("connection", w => { w.on("message", m => { const d = JSON.parse(m); w.send(JSON.stringify(d.type === "auth" ? { type: "auth_ok" } : { id: d.id, type: "result", success: true,
  result: [wert("id_buzz_ladestand_letzter_wert", "71", "%", { device_class: "battery" }), wert("x_buzz_elektrische_reichweite", "196", "km"), wert("x_buzz_batterieenergie", "48.0", "kWh"), wert("x_buzz_batteriekapazitat", "76.5", "kWh")] })); }); w.send(JSON.stringify({ type: "auth_required" })); });

/* ---------- Fernsteuerung ---------- */
async function befehl(methode, params) { // Entwicklerschnittstelle der Webansicht, jedes Mal frisch verbunden
  const pid = sh(`pidof ${PAKET}`).split(" ")[0]; if (!pid) throw new Error("App läuft nicht");
  adb("forward", "tcp:9222", `localabstract:webview_devtools_remote_${pid}`);
  const seiten = await (await fetch("http://localhost:9222/json", { signal: AbortSignal.timeout(5000) })).json(), s = seiten.filter(x => x.type === "page" && !/"attached":false/.test(x.description || "")).at(-1); if (!s) throw new Error("keine Webansicht");
  return new Promise((ok, nein) => {
    const w = new WebSocket(s.webSocketDebuggerUrl, { perMessageDeflate: false }), uhr = setTimeout(() => { w.terminate(); nein(new Error("Webansicht antwortet nicht")); }, 15000);
    w.on("error", e => { clearTimeout(uhr); nein(e); }); w.on("open", () => w.send(JSON.stringify({ id: 1, method: methode, params })));
    w.on("message", m => { const d = JSON.parse(m); if (d.id !== 1) return; clearTimeout(uhr); w.close(); d.error ? nein(new Error(d.error.message)) : ok(d.result); });
  });
}
async function js(ausdruck) { const r = await befehl("Runtime.evaluate", { expression: ausdruck, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
async function warte(was, f, ms = 30000) { const ende = Date.now() + ms; let fehler = ""; while (Date.now() < ende) { try { const x = await f(); if (x) return x; fehler = ""; } catch (e) { fehler = e.message; } await pause(400); } throw new Error(`Zeit um: ${was} ${fehler}`); }
const bild = n => fs.writeFileSync(`${BILDER}/${n}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 5e7 }));
const seitenbild = async n => { // Die Aufnahme lässt gemalte Flächen weg (Route und Säulenpunkte), deshalb liegen sie so lange als Bild darüber
  await js("Promise.all([...document.querySelectorAll('canvas')].map(c=>{const i=new Image();i.src=c.toDataURL();i.className=c.className+' kopie';i.style.cssText=c.style.cssText+';max-width:none';c.after(i);return i.decode()})).then(()=>new Promise(f=>setTimeout(f,300)))");
  fs.writeFileSync(`${BILDER}/${n}.jpg`, Buffer.from((await befehl("Page.captureScreenshot", { format: "jpeg", quality: 72 })).data, "base64")); await js("document.querySelectorAll('.kopie').forEach(e=>e.remove())");
};
let anzeige = 0, tipp = "";
async function tippe(sel, warten = 700) { // echter Fingertipp auf der Anzeige, auf der die App gerade läuft
  const r = await warte(sel, () => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(), f = visualViewport.scale * devicePixelRatio; return r.width ? { x: (r.x + r.width / 2) * f, y: (r.y + r.height / 2) * f } : null; })()`));
  const m = sh(`dumpsys activity ${PAKET}`).match(/android\.webkit\.WebView\{[^}]*? (\d+),(\d+)-(\d+),(\d+)/); // Lage der Webansicht in der Anzeige
  tipp = `${sel} bei ${Math.round(r.x + +m[1])},${Math.round(r.y + +m[2])}, Webansicht ${m.slice(1)}`; sh(`input -d ${anzeige} tap ${Math.round(r.x + +m[1])} ${Math.round(r.y + +m[2])}`); await pause(warten);
}
const oben = d => { const t = sh("dumpsys activity activities"), a = t.split(/^Display #/m).find(x => x.startsWith(d + " ")) || ""; return a.match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)[:=]\s*ActivityRecord\{\S+ \S+ (\S+)/)?.[1] || ""; };
const starte = (d, art) => sh(`am start -W ${d ? "--display " + d : ""} -a android.intent.action.MAIN -c android.intent.category.${art} -n ${START}`);
async function autoAnzeige(groesse) { // zweiter Bildschirm wie im Auto
  sh(`settings put global overlay_display_devices ${groesse ? `"${groesse}"` : "none"}`); await pause(2500); if (!groesse) return anzeige = 0;
  return anzeige = +await warte("zweite Anzeige", () => [...sh("dumpsys display").matchAll(/mDisplayId=(\d+)/g)].map(m => +m[1]).filter(Boolean).sort((a, b) => b - a)[0]);
}
let n = 0, schlecht = 0, NUR = +process.env.NUR || 99;
async function pruefe(was, f) { n++; if (n > NUR) return; const t = Date.now(); try { const x = await f(); console.log(`ok ${n} ${was}${x ? ": " + x : ""} (${Math.round((Date.now() - t) / 1000)} s)`); } catch (e) { schlecht++; console.log(`FEHLER ${n} ${was}: ${e.message.slice(0, 6000)}`); try { bild("fehler-" + n); console.log("  App beendet: " + (ende().join(", ") || "nie") + "\n" + protokoll()); } catch {} } }

const ende = () => [...sh(`dumpsys activity exit-info ${PAKET}`).matchAll(/process=de\.buzzlaedt\.app reason=\d+ \(([^)]*)\)(?: subreason=\d+ \(([^)]*)\))?/g)].map(m => m[1] + (m[2] && m[2] !== "UNKNOWN" ? "/" + m[2] : "")); // warum Android die App beendet hat
const protokoll = () => sh("logcat -d -t 3000 -v time").split("\n").filter(z => /buzzlaedt|lowmemorykiller|Fatal signal|Renderer process/.test(z) && !/adbd|CompatChange|InputDispatcher|shared_image/.test(z)).slice(-14).map(z => "    " + z.slice(6, 230)).join("\n");

const fragen = () => (sh("logcat -d").match(/START u\d+ \{[^\n]*REQUEST_PERMISSIONS[^\n]*/g) || []).length; // wie oft Android bisher nach einem Recht gefragt hat
async function antworte(knopf) { // auf die Frage nach dem Standort. Zu frühe Tipps verwirft Android, deshalb so lange, bis sie weg ist
  await warte("Antwort " + knopf, async () => {
    sh("uiautomator dump /sdcard/x.xml"); const m = sh("cat /sdcard/x.xml").match(new RegExp(knopf + '"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]'));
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
const fokus = () => sh("dumpsys window displays").split(/mDisplayId=/).find(t => /^0\b/.test(t))?.match(/mCurrentFocus=Window\{\S+ \S+ ([^}\s]+)/)?.[1] || "";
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
async function navigiert(name) { // Führung läuft und ist zu sehen, der Bildschirm im Auto ist frei
  const t = Date.now(), nach = () => ((Date.now() - t) / 1000).toFixed(0) + " s", text = () => knoepfe().map(k => k.text); await warte("Google Maps leitet", fuehrt, 40000); const s = nach(); await warte("App im Auto geschlossen", () => !imAuto(), 15000);
  const da = await warte("Fahranweisung auf dem Handy", () => { const x = text(); return x.some(k => /^(?:toward|head|turn) |^\d+(?:[.,]\d+)? (?:m|km|ft|mi)$/i.test(k)) && x.find(k => /\d+ (?:min|hr)/.test(k)); }, 60000).catch(e => { throw new Error(`${e.message}, zu sehen ist: ${text().slice(0, 25).join(" | ")}`); }), z = nach();
  bild(name); assert.ok(!gesperrt()); assert.match(oben(0), /android\.apps\.maps/); assert.ok(fuehrt()); return `Google Maps leitet nach ${s}, Anweisung zu sehen nach ${z} (${da})`;
}
async function wechseltest() { // Zündung an, Zündung aus, weiter auf dem Handy
  for (const r of ["FINE", "COARSE"]) sh(`pm grant ${PAKET} android.permission.ACCESS_${r}_LOCATION`); sh("logcat -G 16M"); starte(0, "LAUNCHER"); await warte("Handy-Ansicht", () => js("window.BORD===false&&!!document.querySelector('#leiste button[aria-current]')"), 60000);
  for (let i = 1; i <= +(process.env.MAL || 30); i++) await pruefe("Wechsel " + i, async () => {
    const d = await autoAnzeige(["1280x720/160", "1036x482/160"][i % 2]); starte(d, "CAR_LAUNCHER"); await warte("Auto-Ansicht", () => js("!!window.BORD&&!!document.querySelector('#leiste button[aria-current]')"), 15000); const a = await js("innerWidth+' × '+innerHeight"); await pause([300, 2500][i % 2]);
    sh("settings put global overlay_display_devices none"); anzeige = 0; const w = [0, 700, 2500][i % 3]; await pause(w); const t = Date.now(); starte(0, "LAUNCHER");
    await warte("Handy-Ansicht", () => js("window.BORD===false&&innerWidth<500&&!!document.querySelector('#leiste button[aria-current]')"), 12000).catch(async e => { const l = await js("JSON.stringify({bord:window.BORD,breite:innerWidth,hoehe:innerHeight})").catch(x => x.message); console.log("  Protokoll:\n" + sh("logcat -d -v time -t 6000").split("\n").filter(z => /buzzlaedt/.test(z) && /relaunch|display|config|resum|START|moveTask|onDisplay/i.test(z)).slice(-45).map(z => "    " + z.slice(6, 260)).join("\n")); throw new Error(`${e.message} ${l} ${sh(`dumpsys activity ${PAKET}`).split("\n").filter(z => /mCurrentConfig|mDisplayId|displayId|mResumed/i.test(z)).slice(0, 8).join(" | ").slice(0, 900)}`); });
    return `${a}, ${w} ms nach dem Ausschalten geöffnet, richtig nach ${((Date.now() - t) / 1000).toFixed(1)} s`;
  });
}
const MITSCHNITT = "window.tipps||(()=>{window.tipps=[];for(const t of ['pointerdown','pointerup','pointercancel','touchstart','touchend','touchcancel','click','scroll','resize'])window.addEventListener(t,e=>{const f=e.changedTouches?e.changedTouches[0]:e;tipps.push([t,Math.round(performance.now()),Math.round(f.clientX),Math.round(f.clientY),e.target===window?'Fenster':e.target.id||e.target.className||e.target.nodeName].join(' '));if(tipps.length>60)tipps.shift()},true);new PerformanceObserver(l=>l.getEntries().forEach(e=>tipps.push('beschäftigt '+Math.round(e.startTime)+' bis '+Math.round(e.startTime+e.duration)))).observe({entryTypes:['longtask']})})()";
const lage = sel => js(`JSON.stringify({jetzt:Math.round(performance.now()),tipps:window.tipps,ziel:(e=>e&&(r=>[r.x,r.y,r.width,r.height].map(Math.round))(e.getBoundingClientRect()))(document.querySelector(${JSON.stringify(sel)})),fenster:[innerWidth,innerHeight,visualViewport.scale,devicePixelRatio],sicht:document.visibilityState,vorn:document.hasFocus()})`);
async function dauertest() {
  sh("logcat -G 16M"); let verloren = 0;
  const sicher = async (sel, was, f) => { // tippt, schreibt Verlorenes mit und versucht es dann wie ein Mensch noch einmal
    await js(MITSCHNITT); await tippe(sel, 0); const t1 = tipp;
    for (let v = 1; ; v++) { try { return [v, await warte(was, f, 7000)]; } catch (e) { verloren++; console.log(`  VERLOREN (Versuch ${v}): ${t1} ${await lage(sel)}`); console.log(sh("logcat -d -v time -t 5000").split("\n").filter(z => /InputDispatcher|InputReader|InputManager|ViewRootImpl|InputEventReceiver|ANR|Choreographer|not responding/.test(z)).slice(-25).map(z => "    " + z.slice(6, 260)).join("\n")); console.log((sh("dumpsys input").split(/^\s*Display(?:Id)?: /m).find(z => z.startsWith(String(anzeige))) || "").split("\n").filter(z => /name=|focus/i.test(z)).slice(0, 14).map(z => "    " + z.trim().slice(0, 300)).join("\n")); await seitenbild(`verloren-${n}-${v}`); if (v > 3) throw e; await tippe(sel, 0); } }
  };
  for (let i = 1; i <= +(process.env.MAL || 22) && sh("pidof system_server || true") === systemPid; i++) await pruefe("Runde " + i, async () => {
    sh(`am force-stop ${MAPS}`); const [a] = await sicher(ROUTE, "Übergabe", () => js("/übernimmt|startet auf dem Handy/.test(document.querySelector('#aufHandy').textContent)&&!document.querySelector('#aufHandy').hidden").catch(() => !imAuto()));
    await warte("Google Maps leitet", fuehrt, 40000); await warte("App im Auto geschlossen", () => !imAuto(), 15000); await pause([0, 3000, 12000][i % 3]);
    starte(anzeige, "CAR_LAUNCHER"); await warte("Auto-Ansicht mit der Fahrt von vorhin", () => js("window.BORD&&!!document.querySelector('#neuAb')"));
    const [b] = await sicher("#neuAb", "Knopf reagiert", () => js("!!document.querySelector('#neuFrage').innerText"));
    await planImAuto("#nf .knopf"); return `Route beim ${a}. Tipp, neu planen beim ${b}. Tipp`;
  });
  console.log(`Verlorene Tipps: ${verloren}`);
}
async function uebergabe() {
  await pruefe("Vorbereitung: Google Maps leitet zum ersten Mal, die Hinweise dabei sind bestätigt", async () => {
    for (const r of ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "POST_NOTIFICATIONS", "ACTIVITY_RECOGNITION"]) sh(`pm grant ${MAPS} android.permission.${r} || true`);
    for (const r of ["FINE", "COARSE"]) sh(`pm grant ${PAKET} android.permission.ACCESS_${r}_LOCATION`);
    sh(`monkey -p ${MAPS} -c android.intent.category.LAUNCHER 1`); await pause(6000); const t = await bestaetige(16000);
    sh(`am start -a android.intent.action.VIEW -d 'https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=50.55,9.70' ${MAPS}`); await pause(5000); t.push(...await bestaetige(14000)); await warte("Google Maps leitet", fuehrt); return sh(`dumpsys package ${MAPS} | grep -m1 versionName`).trim() + (t.length ? ", bestätigt: " + t.join(", ") : "");
  });
  await pruefe("Ladeplan auf einem Bildschirm wie bei Android Auto", async () => {
    sh(`am force-stop ${MAPS}`); sh("input keyevent 3"); starte(await bordAnzeige("1036x482/160"), "CAR_LAUNCHER"); await warte("Auto-Ansicht", () => js("window.BORD&&!!document.querySelector('#leiste button[aria-current]')"));
    await js("(()=>{const m=JSON.parse(localStorage.laden||'{}');m.strecken=[{von:{name:'Mein Standort',ich:true},nach:{name:'Würzburg',zusatz:'Bayern',lat:49.7939,lon:9.9333}}];m.plan={reserve:10,ziel:60,maxSoc:80,aufschlag:10,modus:10,minKw:100};localStorage.laden=JSON.stringify(m);location.reload()})()"); await pause(2500);
    await tippe("[data-seite=route]"); const ziel = await planImAuto(".strecke button"); assert.match(ziel, /dir_action=navigate/); return `Anzeige ${anzeige}, ${ziel.match(/waypoints=[^&]*/)?.[0].slice(0, 60) || "ohne Ladestopp"}`;
  });
  await pruefe("Handy entsperrt: Google Maps leitet sofort, danach macht die App im Auto Platz", async () => { assert.ok(!gesperrt()); await tippe(ROUTE, 1200); const h = await hinweis(); await seitenbild("u1-auto-offen"); assert.match(h, /startet auf dem Handy/); return await navigiert("u1-handy"); });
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
  await pruefe("Android hat die App nie wegen eines Fehlers beendet", async () => { const g = ende(); assert.ok(!g.some(x => /CRASH|ANR/.test(x)), g.join(", ")); return g.join(", ") || "nie beendet"; });
}

/* ---------- Ablauf ---------- */
setInterval(() => execFile("adb", ["emu", "geo", "fix", "9.4797", "51.3127"], () => {}), 1500).unref(); // laufend dieselbe Position, wie ein echtes GPS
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
if (/^wechsel/.test(process.env.TEIL || "")) { await wechseltest(); fazit(); }
if (/^neuplanen/.test(process.env.TEIL || "")) { NUR = 2; await uebergabe(); NUR = 99; n = 2; await dauertest(); fazit(); }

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
await pruefe("Für die Familie freigeben funktioniert auch ohne Teilen-Menü", async () => { await tippe("[data-seite=auto]"); await tippe("#teilen"); return warte("Rückmeldung", () => js("document.querySelector('#teilText').textContent")); });
await pruefe("Fremder Text in „Teilen“ öffnet nichts Fremdes", async () => { sh(`am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'https://example.com/laden/' -n ${START}`); await pause(1500); assert.equal(await js("location.port"), "8000"); });

await pruefe("Wechsel auf den Bildschirm im Auto: große Ansicht, Anmeldung bleibt", async () => {
  const d = await autoAnzeige("1280x720/160"); starte(d, "CAR_LAUNCHER"); await warte("Auto-Ansicht", () => js("document.documentElement.className==='bord'&&!!document.querySelector('#leiste button[aria-current]')"));
  await warte("Akkustand", () => js("/71 %/.test(document.querySelector('#leisteAuto').textContent)")); await warte("Säulen mit Kilometern", () => js("document.querySelectorAll('#inhalt .zeile .km').length"), 45000); await pause(3500); bild("10-auto"); await seitenbild("11-auto-karte");
  assert.match(oben(d), /de\.buzzlaedt/); return `Anzeige ${d}, Seite ${await js("innerWidth+' × '+innerHeight+', Faktor '+visualViewport.scale.toFixed(2)")}`;
});
const saeule = () => tippe("#inhalt .zeile", 1500).then(() => warte("Säule", () => js("!!document.querySelector('#planHin')")));
await pruefe("Zurück schließt erst die Säule", async () => { await saeule(); await seitenbild("12-auto-saeule"); sh(`input -d ${anzeige} keyevent 4`); await warte("Liste", () => js("!document.querySelector('#planHin')")); assert.match(oben(anzeige), /de\.buzzlaedt/); });
await pruefe("Säule in Google Maps öffnen: geht auf dem Handy auf, danach macht die App im Auto Platz und lässt sich wieder öffnen", async () => {
  await saeule(); const vorher = oben(0); await tippe(".paar a.knopf", 400); await seitenbild("13-auto-hinweis"); const wer = await warte("Karten-App auf dem Handy", () => { const x = oben(0); return x && x !== vorher && !/buzzlaedt/.test(x) && x; }, 20000);
  await warte("App im Auto geschlossen", () => !/de\.buzzlaedt/.test(oben(anzeige)), 15000); bild("14-handy-maps"); starte(anzeige, "CAR_LAUNCHER"); await warte("Liste", () => js("document.querySelectorAll('#inhalt .zeile .km').length"), 45000); return wer;
});
await pruefe("Ladeplan mit echten Daten auf dem Bildschirm im Auto", async () => {
  await js("(()=>{const m=JSON.parse(localStorage.laden||'{}');m.plan??={};m.strecken=[{von:{name:'Mein Standort',ich:true},nach:{name:'Würzburg',zusatz:'Bayern',lat:49.7939,lon:9.9333}}];m.plan.ziel=60;localStorage.laden=JSON.stringify(m);location.reload()})()"); await pause(2500);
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
await pruefe("Tastatur auf dem Bildschirm im Auto: Feld bleibt sichtbar, Größe unverändert", async () => {
  await tippe("[data-seite=karte]"); const f = await js("visualViewport.scale"); await tippe("#ort", 2500); bild("19-auto-tastatur"); const w = sh("dumpsys input_method | grep -m3 -E 'mInputShown|mCurTokenDisplayId|mImeDisplayId|displayId='").replace(/\s+/g, " ").slice(0, 60);
  assert.equal(await js("visualViewport.scale"), f); assert.ok(await js("document.activeElement.id==='ort'&&document.activeElement.getBoundingClientRect().bottom<=innerHeight")); sh(`input -d ${anzeige} text Kassel`); await pause(1500); assert.equal(await js("document.querySelector('#ort').value"), "Kassel"); bild("20-auto-suche"); sh(`input -d ${anzeige} keyevent 111`); return w;
});
await pruefe("Route im Auto eintippen und mit Enter suchen: Tastatur geht zu, die Strecke füllt die ganze Karte", async () => {
  const hoch = () => js("document.querySelector('#karte').clientHeight"), zoom = () => js("JSON.parse(localStorage.laden).blick[2]"), t = [];
  await tippe("[data-seite=route]", 2000); const h = await hoch(), z = await zoom(); await tippe("#nach", 3500);
  if (await hoch() < h * .8) { // Android 15 und 16 zeigen auf dem nachgestellten zweiten Bildschirm keine Tastatur
    t.push(`Zoom ${z}, mit Tastatur ${await zoom()}`); await js("document.activeElement.blur()"); await warte("Karte wieder groß", async () => await hoch() === h, 8000); await pause(1500); assert.equal(await zoom(), z, "Zoom nach dem Schließen der Tastatur");
  } else t.push("ohne Bildschirmtastatur");
  for (let v = 1; ; v++) {
    await js("document.querySelector('#nach').value=''"); await tippe("#nach", 2500); sh(`input -d ${anzeige} text Wuerzbu`); await warte("Vorschläge", () => js("/rzburg/.test(document.querySelector('#nach').closest('.feld').querySelector('.vorschlag:not([hidden])')?.innerText)"), 20000);
    sh(`input -d ${anzeige} keyevent 66`); await warte("Tastatur zu", async () => await hoch() === h, 8000); t.push("Tastatur zu " + (await js("!!document.querySelector('.plan')") ? "erst mit dem Plan" : "noch vor dem Plan"));
    await warte("Plan", () => js("!!document.querySelector('.plan')||!!document.querySelector('.fehler')"), 90000); await pause(2500); const f = await js("document.querySelector('.fehler')?.innerText"); if (!f) break; assert.ok(v < 3, f); await pause(4000);
  }
  await seitenbild("18-auto-route"); const nachher = await zoom(); await tippe("[data-seite=karte]", 1500); await tippe("[data-seite=route]", 2000); assert.equal(nachher, await zoom(), "Zoom nach der Suche"); t.push(`nach der Suche ${nachher}`); return t.join(", ");
});
await pruefe("Bildschirm im Auto weg (Zündung aus): kein Absturz, auf dem Handy geht es weiter", async () => { const pid = sh(`pidof ${PAKET}`); await autoAnzeige(null); starte(0, "LAUNCHER"); await warte("Handy-Ansicht", () => js("window.BORD===false&&!!document.querySelector('#leiste button[aria-current]')")); assert.equal(sh(`pidof ${PAKET}`), pid); bild("21-wieder-handy"); });
await pruefe("Handy: Kilometer stehen beim Öffnen gleich in der Liste, ohne Nachfrage", async () => {
  const vorher = fragen(); await js("(()=>{const m=JSON.parse(localStorage.laden);m.blick=[51.3127,9.4797,13];localStorage.laden=JSON.stringify(m);location.reload()})()"); await pause(2500);
  const km = await warte("Kilometer", () => js("[...document.querySelectorAll('#inhalt .zeile .km')].map(e=>e.innerText).slice(0,4).join(', ')"), 45000); assert.equal(fragen(), vorher); bild("22-handy-km"); return km;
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
await pruefe("Android hat die App nie wegen eines Fehlers beendet", async () => { const g = ende(); assert.ok(!g.some(x => /CRASH|ANR/.test(x)), g.join(", ")); return g.join(", ") || "nie beendet"; });
if (process.env.ECHT) await pruefe("Fertige App zeigt die veröffentlichte Seite, auf dem Handy und im Auto", async () => {
  adb("uninstall", PAKET); adb("install", process.env.ECHT); sh(`pm grant ${PAKET} android.permission.ACCESS_FINE_LOCATION`); sh(`pm grant ${PAKET} android.permission.ACCESS_COARSE_LOCATION`);
  starte(0, "LAUNCHER"); await pause(12000); bild("40-echt"); assert.match(oben(0), /de\.buzzlaedt/);
  const d = await autoAnzeige("1280x720/160"); starte(d, "CAR_LAUNCHER"); await pause(15000); bild("41-echt-auto"); assert.match(oben(d), /de\.buzzlaedt/); assert.ok(!ende().some(x => /CRASH|ANR/.test(x)), ende().join(", ")); await autoAnzeige(null);
});
fazit();
