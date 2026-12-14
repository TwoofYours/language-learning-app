// Service Worker: App-Hülle offline verfügbar, neue Version wird beim nächsten Start geladen.
const SHELL = "shell-v1";
const FILES = ["./", "index.html", "learn.js", "manifest.json", "icon.svg", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith("shell-") && k !== SHELL).map((k) => caches.delete(k))
  )).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  // Supabase-Daten nie aus dem Cache – die App lädt sie live.
  if (url.hostname.endsWith("supabase.co")) return;
  // Eigene Dateien: erst Netz (damit Updates ankommen), bei Offline aus dem Cache.
  if (url.origin === location.origin) {
    e.respondWith(fetch(e.request).then((r) => {
      const copy = r.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); return r;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match("index.html"))));
    return;
  }
  // Bibliothek vom CDN: einmal laden, dann aus dem Cache.
  if (url.hostname === "cdn.jsdelivr.net") {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
      const copy = res.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); return res;
    })));
  }
});
