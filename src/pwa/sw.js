// Les deux constantes sont remplies au build (vite.config.ts).
const CACHE = 'wcards-__VERSION__';
const FILES = __FILES__;
const HOME = new URL(self.registration.scope).pathname;

self.addEventListener('install', (e) => {
  // « reload » : ne pas reprendre une vieille copie du cache HTTP.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('wcards-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Seul l'utilisateur déclenche le passage à la nouvelle version.
self.addEventListener('message', (e) => {
  if (e.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Les logos d'autres sites ne passent pas par ici.
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const key = url.pathname === `${HOME}index.html` ? HOME : url.pathname;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((hit) => hit ?? fetch(e.request)));
});
