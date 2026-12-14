// Cache only the public app shell. Authenticated data belongs to the
// signed-in user's IndexedDB workspace and never enters shared Cache Storage.
const CACHE = "mtcs-shell-v2";
const PUBLIC = ["/manifest.json", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];
const asset = path => /^\/assets\/[\w.-]+\.(?:js|css|woff2?)$/.test(path);

async function storeShell(response) {
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) throw new Error("App not available");
  const html = await response.clone().text();
  // Vite emits hashed script and stylesheet tags, including legacy data-src.
  const files = new Set();
  for (const tag of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
    const url = new URL(tag[1], self.location.origin);
    if (url.origin === self.location.origin && asset(url.pathname)) files.add(url.href);
  }
  if (!files.size) throw new Error("Missing production assets");
  const cache = await caches.open(CACHE);
  // Publish the new entry point last. A dropped connection during an update
  // must leave the previous bootable shell intact.
  await Promise.all([...files].map(async url => {
    if (await cache.match(url)) return;
    // Vite changes the URL whenever the contents change. Reuse the files
    // the browser just fetched on the first visit.
    const file = await fetch(url);
    if (!file.ok || file.headers.get("content-type")?.includes("text/html")) throw new Error("Missing asset");
    await cache.put(url, file);
  }));
  await cache.put("/", response);
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    await storeShell(await fetch("/", {cache:"reload"}));
    const cache = await caches.open(CACHE);
    // Refresh the manifest and icons even when their public URLs stay the same.
    await Promise.all(PUBLIC.map(url => cache.add(new Request(url, { cache: "reload" })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key === "mtcs-v1" || (key.startsWith("mtcs-shell-") && key !== CACHE)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate" && ["/", "/index.html"].includes(url.pathname)) {
    // Give fresh releases a head start. On slow links open the saved shell
    // while the complete update is prepared for the next launch.
    const saved = caches.open(CACHE).then(cache => cache.match("/")).catch(() => undefined);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const remote = fetch(request, {signal:controller.signal}).finally(() => clearTimeout(timer));
    const update = remote.then(response => {
      if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) return;
      const copy = response.clone();
      const tag = response.headers.get("etag");
      return saved.then(cached => {
        if (tag && tag === cached?.headers.get("etag")) return;
        return storeShell(copy);
      });
    });
    event.waitUntil(update.catch(() => {}));
    const online = remote.then(response =>
      response.ok && response.headers.get("content-type")?.includes("text/html") ? response : undefined
    ).catch(() => undefined);
    const fallback = new Promise(resolve => setTimeout(() => resolve(saved), 300));
    event.respondWith((async () =>
      await Promise.race([online, fallback]) || await saved || await online || Response.error()
    )());
  } else if (asset(url.pathname) || PUBLIC.includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && !response.headers.get("content-type")?.includes("text/html")) {
        await cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })());
  }
});
