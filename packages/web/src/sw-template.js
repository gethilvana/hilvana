// Generated into dist/sw.js at build time. Caches the app so it works without a connection.
// It never sees your documents: they are read from your disk by the page and never requested over the network.
const VERSION = '__VERSION__';
const BUILT = '__BUILT__'; // build time, sortable: tells which older shell is the previous one
const SHELL = __SHELL__;
const SHELL_CACHE = `hilvana-shell-${BUILT}-${VERSION}`;
const ASSET_CACHE = 'hilvana-assets-v1'; // fonts and pdf.js data: versioned by file name, safe to keep

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

// Keeps the previous version's files besides this one: a tab opened before a deploy still runs
// the old page, which loads its engine (worker) only when the first file is added. Deleting the old
// files would leave that tab asking for a script the site no longer has.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => {
        const older = keys.filter((k) => k.startsWith('hilvana-shell-') && k !== SHELL_CACHE).sort().reverse();
        // Caches from before build times were in the name have no time to sort by: drop them.
        const previous = older.find((k) => /^hilvana-shell-\d{14}-/.test(k) && k < SHELL_CACHE);
        return Promise.all(older.filter((k) => k !== previous).map((k) => caches.delete(k)));
      })
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const lazy = /\/(fonts|pdfjs|ocr)\//.test(url.pathname);
  event.respondWith((async () => {
    // ignoreVary: some servers send "Vary: Origin" for module scripts, which would make every lookup miss.
    // This version's files first; then the previous version's, for a tab still running it.
    const opts = { ignoreSearch: true, ignoreVary: true };
    const hit = (await (await caches.open(SHELL_CACHE)).match(req, opts)) ?? (await caches.match(req, opts));
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && lazy) (await caches.open(ASSET_CACHE)).put(req, res.clone());
      return res;
    } catch {
      if (req.mode === 'navigate') {
        const index = (await (await caches.open(SHELL_CACHE)).match('./', opts)) ?? (await caches.match('./', opts));
        if (index) return index;
      }
      // Offline and not cached: answer like a server would, instead of an error the browser reports.
      return new Response('', { status: 503, statusText: 'Offline' });
    }
  })());
});
