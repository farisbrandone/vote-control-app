// Service worker : ouvre l'appli sans réseau et vide la file d'envoi. Les données de l'API ne passent jamais par ce cache.
importScripts('/file-envoi.js');
const CACHE = 'coquille-v2';
const PAGES = ['/espace', '/saisie', '/incident', '/connexion'];
const FIXES = ['/file-envoi.js'];

/** Enregistre une page seulement une fois tous ses fichiers présents : la version en cache est toujours complète. */
async function garder(chemin, reponse) {
  const html = await reponse.clone().text();
  const c = await caches.open(CACHE);
  const fichiers = [...new Set([...html.matchAll(/static\/(?:chunks|css|media)\/[\w./()%\-[\]]+?\.(?:js|css|woff2)/g)].map((m) => '/_next/' + m[0]))];
  await Promise.all(fichiers.map(async (f) => { if (!(await c.match(f))) await c.add(f); }));
  await c.put(chemin, reponse);
}
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await c.addAll(FIXES);
  for (const p of PAGES) { const r = await fetch(p, { cache: 'reload' }); if (!r.ok) throw new Error(p); await garder(p, r); }
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (u.pathname.startsWith('/_next/static/')) {
    e.respondWith(caches.match(e.request).then((r) => r ?? fetch(e.request)));
  } else if (FIXES.includes(u.pathname)) {
    e.respondWith(fetch(e.request).catch(() => caches.match(u.pathname)));
  } else if (e.request.mode === 'navigate') {
    const page = PAGES.includes(u.pathname) ? u.pathname : null;
    const reseau = fetch(e.request).then((r) => { if (page && r.ok && !r.redirected) e.waitUntil(garder(page, r.clone()).catch(() => {})); return r; });
    if (!page) { e.respondWith(reseau.catch(() => caches.match('/espace').then((r) => r ?? Response.error()))); return; }
    // Réseau très lent : la page gardée s'affiche au bout de 4 secondes.
    e.respondWith((async () => {
      const gardee = await caches.match(page);
      if (!gardee) return reseau;
      const lent = new Promise((ok) => setTimeout(() => ok(gardee), 4000));
      return Promise.race([reseau.then((r) => (r.status >= 500 ? gardee : r)), lent]).catch(() => gardee);
    })());
  }
});
self.addEventListener('sync', (e) => {
  if (e.tag === 'vider') e.waitUntil(FileEnvoi.vider().then((r) => { if (r === 'attente') throw new Error('à réessayer'); }));
});
