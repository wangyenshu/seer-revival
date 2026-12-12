// Service worker. Copied to dist/sw.js.
//
// 1. Client.swf and its modules ask for absolute paths (/ip.txt, /resource/…,
//    /module/…) as they did on the original server root. On a project site
//    (https://<user>.github.io/<repo>/) those are answered from the site folder.
// 2. A game file the site does not carry (files.json lists what it does) is
//    fetched from the pinned Reseer commit, as kose's asset-cache.cjs did on
//    its server, and kept in Cache Storage.
// 3. The guide page's /api/guide/account is answered by the game page (in
//    单机模式 the account lives in that page's database).
'use strict';
const params = new URL(self.location.href).searchParams;
const SCOPE = new URL(self.registration.scope);
const BASE = SCOPE.pathname;                       // "/<repo>/" or "/"
const REMOTE = params.get('remote') || '';         // ".../Reseer/<commit>/gameres/root/"
const BUILD = params.get('v') || '';
const CACHE = 'seer-assets-' + (REMOTE.match(/[0-9a-f]{40}/)?.[0] || 'local');
const TYPES = { swf: 'application/x-shockwave-flash', xml: 'application/xml', txt: 'text/plain; charset=utf-8', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', html: 'text/html; charset=utf-8', js: 'text/javascript', wasm: 'application/wasm' };

let listed = null;
function index() {
  listed ??= fetch(BASE + 'files.json' + (BUILD ? '?v=' + encodeURIComponent(BUILD) : ''))
    .then(r => (r.ok ? r.json() : null))
    .then(l => (l ? new Set(l) : null))
    .catch(() => null);
  return listed;
}

self.addEventListener('install', e => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('seer-assets-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => {
  if (e.data === 'seer-claim') e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const inside = url.pathname.startsWith(BASE);
  const rel = decodeURIComponent(inside ? url.pathname.slice(BASE.length) : url.pathname.slice(1));
  if (rel === 'api/guide/account') { e.respondWith(guideAccount(url.searchParams.get('uid'))); return; }
  if (req.mode === 'navigate') return;
  if (!inside || REMOTE) e.respondWith(serve(rel, url.search, req));
});

const typed = (res, rel) => {
  const ext = rel.split('.').pop().toLowerCase();
  const headers = new Headers(res.headers);
  if (TYPES[ext]) headers.set('Content-Type', TYPES[ext]);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};

async function serve(rel, search, req) {
  const files = await index();
  const local = !files || files.has(rel) || rel === '';
  if (local) {
    const res = await fetch(BASE + rel.split('/').map(encodeURIComponent).join('/') + search, { headers: req.headers, cache: req.cache === 'only-if-cached' ? 'default' : req.cache });
    if (res.ok || res.status === 304 || !REMOTE || (files && files.has(rel))) return res;
  }
  if (!REMOTE || !rel || rel.includes('..')) return new Response('', { status: 404 });
  return remote(rel);
}

async function remote(rel) {
  const cache = await caches.open(CACHE);
  const key = new Request(REMOTE + rel);
  const hit = await cache.match(key);
  if (hit) return hit;
  let res;
  try {
    res = await fetch(REMOTE + rel.split('/').map(encodeURIComponent).join('/'), { mode: 'cors', credentials: 'omit' });
  } catch {
    return new Response('', { status: 502 });
  }
  if (!res.ok) return new Response('', { status: res.status === 404 ? 404 : 502 });
  const out = typed(res, rel);
  await cache.put(key, out.clone());
  return out;
}

async function guideAccount(uid) {
  const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (!/^\d{1,10}$/.test(uid || '')) return json({ error: 'invalid_uid' }, 400);
  for (const client of await self.clients.matchAll({ type: 'window' })) {
    const answer = await new Promise(resolve => {
      const ch = new MessageChannel();
      const timer = setTimeout(() => resolve(undefined), 3000);
      ch.port1.onmessage = m => { clearTimeout(timer); resolve(m.data); };
      client.postMessage({ type: 'seer-guide', uid: Number(uid) }, [ch.port2]);
    });
    if (answer) return json(answer, 200);
  }
  return json({ error: 'not_found' }, 404);
}
