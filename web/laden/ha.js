// Home Assistant: Anmeldung über die HA-eigene Login-Seite (OAuth) und Lesen der Fahrzeugwerte per WebSocket.
// Es wird nur gelesen. Die Zugangsdaten bleiben auf diesem Gerät.
const client = () => location.origin + "/", zurueck = () => location.origin + location.pathname;

export function saubereUrl(t) {
  t = t.trim().replace(/\/+$/, ""); if (!/^https?:\/\//i.test(t)) t = "https://" + t;
  const u = new URL(t); return u.origin;
}
export function anmelden(url) {
  const state = crypto.randomUUID(); sessionStorage.setItem("laden-ha", JSON.stringify({ url, state }));
  location.href = `${url}/auth/authorize?response_type=code&client_id=${encodeURIComponent(client())}&redirect_uri=${encodeURIComponent(zurueck())}&state=${state}`;
}
async function token(url, daten) {
  const r = await fetch(url + "/auth/token", { method: "POST", body: new URLSearchParams({ ...daten, client_id: client() }) });
  if (!r.ok) { const e = new Error(r.status === 400 || r.status === 403 ? "Die Anmeldung ist abgelaufen. Bitte neu verbinden." : "Home Assistant antwortet mit Fehler " + r.status); e.abgelaufen = r.status === 400 || r.status === 403; throw e; }
  return r.json();
}
// Nach der Rückkehr von der Login-Seite: Code gegen Zugang tauschen
export async function rueckkehr() {
  const q = new URLSearchParams(location.search), code = q.get("code"); if (!code) return null;
  const merk = JSON.parse(sessionStorage.getItem("laden-ha") || "null"); sessionStorage.removeItem("laden-ha");
  history.replaceState(null, "", location.pathname + location.hash);
  if (!merk || merk.state !== q.get("state")) throw new Error("Die Anmeldung passt nicht zu dieser Sitzung. Bitte noch einmal verbinden.");
  const t = await token(merk.url, { grant_type: "authorization_code", code });
  return { url: merk.url, refresh: t.refresh_token, access: t.access_token, bis: Date.now() + t.expires_in * 1000 };
}
export async function abmelden(ha) {
  try { await fetch(ha.url + "/auth/revoke", { method: "POST", body: new URLSearchParams({ token: ha.refresh }) }); } catch { /* offline: Eintrag wird trotzdem lokal gelöscht */ }
}
export async function lese(ha) {
  if (!ha.access || Date.now() > ha.bis - 60000) {
    const t = await token(ha.url, { grant_type: "refresh_token", refresh_token: ha.refresh });
    ha.access = t.access_token; ha.bis = Date.now() + t.expires_in * 1000;
  }
  return new Promise((ok, fehler) => {
    const ws = new WebSocket(ha.url.replace(/^http/, "ws") + "/api/websocket");
    const uhr = setTimeout(() => ende(new Error("Home Assistant antwortet nicht.")), 15000);
    const ende = (e, w) => { clearTimeout(uhr); ws.onclose = null; ws.close(); e ? fehler(e) : ok(w); };
    ws.onerror = ws.onclose = () => ende(new Error("Home Assistant ist nicht erreichbar. Stimmt die Adresse, und ist sie von unterwegs erreichbar?"));
    ws.onmessage = m => {
      const d = JSON.parse(m.data);
      if (d.type === "auth_required") ws.send(JSON.stringify({ type: "auth", access_token: ha.access }));
      else if (d.type === "auth_ok") ws.send(JSON.stringify({ id: 1, type: "get_states" }));
      else if (d.type === "auth_invalid") { ha.access = null; ende(new Error("Home Assistant hat den Zugang abgelehnt. Bitte neu verbinden.")); }
      else if (d.type === "result") d.success ? ende(null, d.result) : ende(new Error("Die Werte konnten nicht gelesen werden."));
    };
  });
}

const MUSTER = {
  soc: [/ladestand.*(letzter|geschatzt|geschaetzt)/, /hv_batteriestand$/, /(_batterie|_battery|_battery_level|_soc|state_of_charge)$/],
  reichweite: [/elektrische_reichweite$/, /reichweite$/, /range$/], energie: [/batterieenergie$/], akku: [/batteriekapazitat$/], zeit: [/letztes_fahrzeug_update$/],
  batterie: [/batterie_min_temperatur$/, /(batterie|battery).*temperature?$/], luft: [/aussentemperatur$/, /outside_temperature$/],
};
const grad = t => (t = parseFloat(t), t > -45 && t < 65 ? t : null);
// Außentemperatur aus dem Wetter von Home Assistant, falls das Auto keine frische meldet
const wetter = states => grad(states.find(s => s.entity_id.startsWith("weather.") && grad(s.attributes?.temperature) != null && s.attributes.temperature_unit !== "°F")?.attributes.temperature);
// Sucht die Fahrzeugwerte heraus. socEntity = von Hand gewählter Sensor (optional)
// nurSoc: anderes Auto als der Buzz, dann zählt allein der gewählte Sensor
export function fahrzeug(states, socEntity, nurSoc) {
  const auto = states.filter(s => s.entity_id.startsWith("sensor.") && /buzz/.test(s.entity_id));
  const zahl = s => { const n = s ? parseFloat(s.state) : NaN; return Number.isFinite(n) ? n : null; };
  const finde = art => { for (const m of MUSTER[art]) { const s = auto.find(s => m.test(s.entity_id) && !["unavailable", "unknown"].includes(s.state)); if (s) return s; } };
  const socS = states.find(s => s.entity_id === socEntity) || (nurSoc ? null : finde("soc")), soc = zahl(socS);
  if (soc == null) return null;
  if (nurSoc) return { soc: Math.round(soc), reichweite: null, akku: null, verbrauch: null, zeit: socS.last_updated, sensor: socS.entity_id, batterie: null, luft: wetter(states) };
  const reichweite = zahl(finde("reichweite")), energie = zahl(finde("energie")), akku = zahl(finde("akku"));
  const v = reichweite > 20 && energie ? energie / reichweite * 100 : null, zeit = finde("zeit")?.state || socS.last_updated;
  const aussen = grad(finde("luft")?.state), frisch = Date.now() - new Date(zeit) < 3 * 36e5;
  return { soc: Math.round(soc), reichweite, akku: akku > 20 ? akku : null, verbrauch: v > 12 && v < 60 ? Math.round(v * 10) / 10 : null, zeit, sensor: socS.entity_id,
    batterie: grad(finde("batterie")?.state), luft: frisch && aussen != null ? aussen : wetter(states) ?? aussen };
}
