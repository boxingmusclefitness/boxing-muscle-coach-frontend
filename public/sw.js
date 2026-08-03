// Minimal service worker so the Client Manager can be installed to the home
// screen and opened offline. Strategy: network-first for same-origin requests
// (always fresh when online, falls back to cache when offline). Cross-origin
// requests — Firebase, Google sign-in, fonts, analytics — are never touched, so
// nothing about the public site or the login flow is affected.
const CACHE = "bm-clients-v2";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // leave cross-origin alone

  event.respondWith(
    fetch(req)
      .then(res => {
        // Cache a copy of successful basic responses for offline use.
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        // Offline fallback for page navigations.
        if (req.mode === "navigate") {
          const shell = await caches.match("/clients.html");
          if (shell) return shell;
        }
        return Response.error();
      })
  );
});
