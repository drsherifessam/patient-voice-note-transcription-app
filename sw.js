// Rounds service worker: offline app shell, "Share to Rounds" target, and
// cross-origin isolation headers so speech recognition can use several CPU threads.
const VERSION = 'rounds-v5';
const SHELL = [
  './', './index.html', './css/app.css', './js/app.js', './js/db.js', './js/asr.js',
  './js/asr-worker.js', './js/ocr.js', './js/inbox.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './vendor/transformers/transformers.min.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('rounds-') && k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

function isolate(res) {
  if (!res || res.type === 'opaque' || res.status === 0) return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

// Files shared from WhatsApp etc. wait in their own small database until filed.
function inboxDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('rounds-inbox', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll('audio').filter(f => f && f.size);
    const db = await inboxDB();
    const tx = db.transaction('items', 'readwrite');
    files.forEach((f, i) => tx.objectStore('items').put({
      id: Date.now().toString(36) + i + Math.random().toString(36).slice(2, 6),
      blob: f, name: f.name || 'Voice note', type: f.type, size: f.size,
      receivedAt: Date.now(), fileDate: f.lastModified || Date.now(),
      text: form.get('text') || form.get('title') || '',
    }));
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  } catch (e) { /* fall through to the app; it will show an empty inbox */ }
  return Response.redirect(new URL('./#inbox', self.registration.scope).href, 303);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // models from Hugging Face are cached by the app itself

  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET') return;

  const vendor = url.pathname.includes('/vendor/') && !url.pathname.endsWith('transformers.min.js');
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (vendor) {
      // Big libraries: cache on first use, then always from the cache.
      const hit = await cache.match(req);
      if (hit) return isolate(hit);
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return isolate(res);
    }
    // App files: network first so updates arrive, cache when offline.
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return isolate(res);
    } catch {
      const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' && await cache.match('./index.html'));
      return hit ? isolate(hit) : new Response('Offline', { status: 503 });
    }
  })());
});
