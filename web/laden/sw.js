// Offline-Start: erst Netz, bei Funkloch der zuletzt gespeicherte Stand. Kartenbilder und Stationsdaten werden nicht gespeichert.
const C="laden-v20";
const FILES=["./","style.css","app.js","bord.js","tasten.js","sprache.js","kern.js","tarife.js","autos.js","umfeld.js","version.js","ha.js","leaflet/leaflet.js","leaflet/leaflet.css","manifest.webmanifest","icon.svg","icon-192.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)));self.skipWaiting();});
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith("laden-")&&k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=="GET"||u.origin!==location.origin||u.search) return; // Adressen mit Anmeldecode nie speichern
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));}return r;}).catch(()=>caches.match(e.request)));
});
