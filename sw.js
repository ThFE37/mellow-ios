// Mellow Service Worker: startet sofort aus dem Speicher (auch offline), prüft im Hintergrund auf eine neue Fassung.
// Wird die Barcode-Bibliothek in lib/ getauscht, unten die Zahl bei CACHE erhöhen.
// Neue index.html oder adressen.js hochladen genügt: Mellow merkt das selbst und bietet „Neu laden“ an.
const CACHE = 'mellowios-1';
const PAGE = './index.html';
const CORE = [PAGE, './adressen.js', './manifest.webmanifest', './lib/zxing.min.js', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon-180.png'];
const WATCH = [PAGE, './adressen.js'];
const full = (p) => new URL(p, self.registration.scope).href;
const good = (r) => r && r.ok && r.type === 'basic' && !r.redirected;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(CORE.map(async (p) => {
      const r = await fetch(full(p), { cache: 'reload' });
      if (good(r)) await c.put(full(p), r); else if (p === PAGE) throw new Error('index.html fehlt');
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // nur eigene alte Speicher aufräumen (auf github.io teilen sich alle Projekte eine Adresse)
    for (const k of await caches.keys()) if (k.startsWith('mellowios-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

let checking = null;
function check() {
  if (!checking) checking = (async () => {
    const c = await caches.open(CACHE); let neu = false;
    for (const p of WATCH) {
      try {
        const r = await fetch(full(p), { cache: 'no-cache' }); if (!good(r)) continue;
        const alt = await c.match(full(p)), [a, b] = await Promise.all([alt ? alt.text() : '', r.clone().text()]);
        // Schutz: nur vollständige App-Dateien übernehmen (keine Anmeldeseite eines WLANs, keine Fehlerseite)
        if (p === PAGE && !(b.includes('id="dc-template"') && b.trimEnd().endsWith('</html>'))) continue;
        if (p === './adressen.js' && !b.includes('window.MELLOW_ADRESSEN')) continue;
        // liefert GitHub kurz noch die alte Fassung, nicht zurückstufen
        const nr = (x) => Number((x.match(/name="mellow-build" content="(\d+)"/) || [])[1] || 0);
        if (p === PAGE && a && nr(b) < nr(a)) continue;
        if (a !== b) { await c.put(full(p), r); if (alt) neu = true; }
      } catch (err) { /* offline: später wieder */ }
    }
    // Dateien, die beim Installieren fehlten, nachholen
    for (const p of CORE) if (!(await c.match(full(p)))) { try { const r = await fetch(full(p), { cache: 'no-cache' }); if (good(r)) await c.put(full(p), r); } catch (err) { /* später */ } }
    if (neu) for (const w of await self.clients.matchAll({ type: 'window' })) w.postMessage('mellow-neu');
  })().finally(() => { checking = null; });
  return checking;
}
self.addEventListener('message', (e) => { if (e.data === 'mellow-pruefen') e.waitUntil(check()); });

self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url), scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return; // Sync, Kalender, Lebensmittel, YouTube: immer direkt ins Netz
  const path = url.pathname.slice(scope.pathname.length);
  const isPage = req.mode === 'navigate' ? path === '' || path === 'index.html' : path === '' || path === 'index.html';
  const key = isPage ? full(PAGE) : url.origin + url.pathname;
  e.respondWith((async () => {
    const hit = await (await caches.open(CACHE)).match(key);
    if (hit) { if (isPage) e.waitUntil(new Promise((r) => setTimeout(r, 3000)).then(check)); return hit; }
    return fetch(req);
  })());
});
