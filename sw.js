const CACHE = "aqua-transit-209787c230c44328";
const ASSETS = ["./app.mjs","./icon-192.png","./icon-512.png","./index.html","./manifest.webmanifest","./map-data.html","./map.json","./map.mjs","./regional-map.json","./roads.json","./roads.mjs","./schedules.json","./search-worker.mjs","./status.json","./style.css","./transit.mjs"];
self.addEventListener("install",event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener("activate",event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys
    .filter(key=>key.startsWith("aqua-transit-") && key!==CACHE)
    .map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch",event=>{
  const req=event.request;
  const url=new URL(req.url);
  const scope=new URL(self.registration.scope);
  if (req.method!=="GET" || url.origin!==scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const name="./"+url.pathname.slice(scope.pathname.length);
  if (req.mode==="navigate") {
    event.respondWith(caches.match(new URL("./index.html",scope)).then(found=>found || fetch(req)));
  } else if (ASSETS.includes(name)) {
    event.respondWith(caches.match(new URL(name,scope)).then(found=>found || fetch(req)));
  }
});
