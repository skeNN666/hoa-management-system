/*
 * Service worker — хурд ба offline.  (бүртгэл: HTML бүрийн төгсгөлд)
 *
 *   • hash нэртэй JS/CSS (js/admin.3f9a2c1d.js) — cache-first: агуулга нь хэзээ ч өөрчлөгдөхгүй
 *   • HTML ба бусад статик файл — network-first: шинэ хувилбарыг үргэлж авна, сүлжээ тасарвал
 *     сүүлд үзсэн хувилбарыг cache-ээс (offline-д ч сүүлд нээсэн хуудас нээгдэнэ)
 *   • /api/* (өгөгдөл, хувийн зураг), өөр domain, GET-ээс бусад — огт оролцохгүй
 *
 * Зөвхөн хэрэглэгчийн нээсэн файл cache-д орно (бүх апп-ыг урьдчилж татахгүй).
 * BUILD-ийг scripts/build.js deploy бүрт солино → хуучин cache-ийг activate үед устгана.
 */
const BUILD = 'dev';
const CACHE = 'sokh-' + BUILD;
const HASHED = /\.[0-9a-f]{8}\.(?:js|css)$/;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('sokh-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Зөвхөн бүтэн (200), өөрийн domain-ий хариуг хадгална (видеоны 206 хэсгийг биш) */
function keep(req, res) {
  if (res && res.status === 200 && res.type === 'basic') {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
  }
  return res;
}

async function cacheFirst(req) {
  const hit = await caches.match(req);
  return hit || fetch(req).then((res) => keep(req, res));
}

async function networkFirst(req) {
  try {
    return keep(req, await fetch(req));
  } catch (err) {
    const hit = (await caches.match(req)) || (await caches.match(req, { ignoreSearch: true }));
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (p.startsWith('/api/') || p === '/sw.js') return;
  if (req.headers.has('range')) return; // видео (media/cams)
  e.respondWith(HASHED.test(p) ? cacheFirst(req) : networkFirst(req));
});
