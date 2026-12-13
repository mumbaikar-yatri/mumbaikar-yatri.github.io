const CACHE_NAME = "local-mitra-v9";
// App-shell files change often (features ship most days right now) - these
// go network-first so an online visitor always gets today's code, falling
// back to cache only when the network fails. Without this, a returning
// visitor whose shell was already cached under the old cache-first
// strategy could be stuck on stale app.js indefinitely, since CACHE_NAME
// never changed and the service worker file itself didn't either, so the
// browser had no way to detect a new version was available.
// The train/fare data JSON is fetched by app.js at runtime (not baked into
// the shell), so it needs the same network-first treatment: an online user
// always gets the latest schedule, and an offline user (the whole point of
// "offline-first" inside a tunnel with zero signal) still gets a working
// last-known copy instead of a failed fetch and a blank result screen.
const SHELL_ASSETS = [
  "./", "./index.html", "./style.css", "./app.js", "./manifest.json",
  "./native-bridge.js", "./suraksha-checkin.js",
  "./data/western.json", "./data/central.json", "./data/harbour.json",
  "./data/uran.json", "./data/transharbour.json", "./data/fares.json", "./data/alerts.json",
  "./data/station_coords.json", "./data/landmarks.json",
];
// Icons change rarely - cache-first keeps them fast and available offline
// without refetching on every load.
const CACHEABLE_ASSETS = ["./icons/icon-192.png", "./icons/icon-512.png", "./icons/banner.jpg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll([...SHELL_ASSETS, ...CACHEABLE_ASSETS]))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function isShellRequest(url) {
  return SHELL_ASSETS.some((path) => url.pathname.endsWith(path.replace("./", "/")) || (path === "./" && url.pathname.endsWith("/")));
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

  if (isShellRequest(url)) {
    event.respondWith(
      // "reload" forces an actual network round-trip instead of letting the
      // browser's own HTTP cache quietly answer this fetch() - found while
      // testing a data file edit that kept showing the old content even
      // though this handler is "network-first": a plain fetch() here can be
      // satisfied from the browser's heuristic HTTP cache without ever
      // reaching the network, which defeated the whole point of this
      // branch (always-fresh-when-online) for every shell/data file.
      fetch(event.request, { cache: "reload" })
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      });
    })
  );
});
