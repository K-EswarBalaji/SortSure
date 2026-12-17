// Keeps a copy of the page and the rules, so SortSure opens without internet after the first visit.
// The two large AI files are kept by src/engine/photoAI.ts.
const CACHE = "sortsure-1";

self.addEventListener("install", (e) => e.waitUntil((async () => {
  const page = await (await fetch("./")).text();
  const linked = [...page.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1]);
  const cache = await caches.open(CACHE);
  await cache.addAll([...new Set(["./", "./rules/spark.json", "./rules/india.json", "./rules/items.json", "./model/model.json",
    "./ort/ort-wasm-simd-threaded.mjs", ...linked])]);
  await self.skipWaiting();
})()));

self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// always try for the newest page and bin rules first; use the copy only when there is no internet
self.addEventListener("fetch", (e) => {
  const { url, method } = e.request;
  if (method !== "GET" || new URL(url).origin !== location.origin || /\.(onnx|wasm)$/.test(url)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(e.request);
      if (fresh.ok) e.waitUntil(cache.put(e.request, fresh.clone()));
      return fresh;
    } catch (err) {
      const saved = await cache.match(e.request);
      if (saved) return saved;
      throw err;
    }
  })());
});
