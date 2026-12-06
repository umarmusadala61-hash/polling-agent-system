// Service worker: lets the agent pages open with no signal. Network first, so new deployments still arrive;
// the cache is only used when the network fails. Admin pages and Supabase calls are never cached.
const V = "pas-shell-v1";
const SHELL = ["/", "/login", "/register", "/reset", "/agent/profile", "/agent/report", "/agent/result",
  "/assets/css/style.css", "/assets/js/app.js", "/assets/js/config.js", "/assets/js/offline.js", "/assets/js/vendor/supabase.js"];
const OFFLINE_PAGE = '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><body style="font-family:system-ui;padding:24px"><h1>You are offline</h1><p>This page has not been saved on this phone yet. Open it once while you have a connection, then it will work offline.</p><p><a href="/agent/profile">Go to my profile</a></p>';

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(V).then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin !== self.location.origin || u.pathname.startsWith("/admin") || u.pathname === "/sw.js") return;
  e.respondWith(networkFirst(r));
});
function within(p, ms) { return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]); }
async function networkFirst(r) {
  const cache = await caches.open(V);
  try {
    const res = await within(fetch(r), 5000);
    if (res && res.ok && res.type === "basic") cache.put(r, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(r, { ignoreSearch: true });
    if (hit) return hit;
    if (r.mode === "navigate") return new Response(OFFLINE_PAGE, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
    throw err;
  }
}
