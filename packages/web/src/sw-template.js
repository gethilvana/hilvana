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
  // The browser fetches this file to install and update the worker. Handling that request here
  // makes WebKit abort it ("access control checks") when a navigation starts mid-registration.
  if (url.pathname.endsWith('/sw.js')) return;
  // cache.addAll uses cache mode "reload" so the new version stores what the server has now,
  // not the copy this worker already cached.
  if (req.cache === 'reload') return;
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
      // An empty 404 (no Content-Type, nosniff) makes Chromium download the navigation once this
      // worker controls the tab. A missing address has to be an HTML page (QA, 15 December 2026, HIL-02).
      // Always answer a failed navigation ourselves. Passing the server's empty 404 through is what
      // Chromium saves as a download, and a non-HTML error page is the same problem.
      if (req.mode === 'navigate' && !res.ok) return notFoundPage(new URL('./', self.location.href).pathname);
      return res;
    } catch {
      if (req.mode === 'navigate') {
        // The app answers for its own address only. Another page of the site (the product page) is not
        // the app: serving the app's page there loads nothing (its files resolve under that folder).
        const root = new URL('./', self.location.href).pathname;
        if (url.pathname === root || url.pathname === `${root}index.html`) {
          const index = (await (await caches.open(SHELL_CACHE)).match('./', opts)) ?? (await caches.match('./', opts));
          if (index) return index;
        }
        return offlinePage(url.pathname.startsWith(`${root}en/`) ? 'en' : 'es', root);
      }
      // Offline and not cached: answer like a server would, instead of an error the browser reports.
      return new Response('', { status: 503, statusText: 'Offline' });
    }
  })());
});

/** A page for an address this site does not have, in Spanish and English, with a way back to the tools. */
function notFoundPage(root) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Página no encontrada · Page not found · Hilvana</title><link rel="icon" href="${root}icon.svg" type="image/svg+xml"><link rel="stylesheet" href="${root}legal/legal.css"></head>`
    + `<body><header class="top"><a class="brand" href="${root}">Hilvana</a></header><main id="main">`
    + `<h1>Página no encontrada</h1><p>Esa dirección no existe. Las herramientas siguen en la página de inicio.</p><p><a class="cta" href="${root}">Volver a las herramientas</a></p>`
    + `<h2 lang="en">Page not found</h2><p lang="en">That address does not exist. The tools are still on the home page.</p><p lang="en"><a class="cta" href="${root}?lang=en">Back to the tools</a></p>`
    + `</main></body></html>`;
  return new Response(html, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

/** A page that says this page needs a connection, with a way back to the tools, in the page's language. */
function offlinePage(lang, root) {
  const t = lang === 'en'
    ? { title: 'Not available offline', body: 'This page needs an internet connection. The tools work without one.', back: 'Back to the tools' }
    : { title: 'No disponible sin conexión', body: 'Esta página necesita conexión a internet. Las herramientas sí funcionan sin conexión.', back: 'Volver a las herramientas' };
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${t.title} · Hilvana</title><link rel="icon" href="${root}icon.svg" type="image/svg+xml">`
    + '<style>body{font:16px/1.5 system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1.25rem;color:#1a1a18;background:#fafaf8}'
    + 'a{color:#0f7d74}@media (prefers-color-scheme:dark){body{color:#e8e8e4;background:#0e0f0e}a{color:#4fb8ae}}</style></head>'
    + `<body><h1>${t.title}</h1><p>${t.body}</p><p><a href="${root}${lang === 'en' ? '?lang=en' : ''}">${t.back}</a></p></body></html>`;
  return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
