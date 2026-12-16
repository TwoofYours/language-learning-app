// Offline-Speicher.
// App-Dateien: immer zuerst aus dem Netz (am Zwischenspeicher vorbei), ohne Netz aus dem Speicher.
// Audios liegen im eigenen Speicher "audio-v1" und bleiben bei App-Updates erhalten.
const C = 'language-learning-app-v17';
const APP = ['./', 'index.html', 'learn.js', 'grammar.js', 'lib-supabase.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(APP.map(u => new Request(u, {cache: 'no-cache'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C && k !== 'audio-v1').map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, {cache: 'no-cache'}).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; })
    .catch(() => caches.match(e.request, {ignoreSearch: true}).then(r => r || caches.match('index.html'))));
});
