/*
 * Build: зөвхөн browser-т хэрэгтэй файлуудыг dist/ руу хуулна (Cloudflare Workers Static Assets).
 * (server/, tests/, node_modules/ г.м. нийтэд харагдахгүй.)  node scripts/build.js
 *
 * Хурд:
 *   1. Minify — dist/ доторх JS, CSS-ийг esbuild-ээр багасгана (эх код өөрчлөгдөхгүй).
 *      esbuild (wrangler-тэй хамт суудаг) олдохгүй бол minify-г алгасаад үргэлжилнэ.
 *   2. Hash нэр — HTML-ээс шууд ачаалагддаг JS/CSS-ийг агуулгын hash-тай нэрээр хуулж
 *      (js/admin.js → js/admin.3f9a2c1d.js), HTML-ийн холбоосыг солино. Агуулга өөрчлөгдвөл нэр
 *      өөрчлөгдөх тул dist/_headers-т 1 жилийн «immutable» cache тавина → дахин зочлоход дахин татахгүй.
 *      Кодоор ачаалагддаг файлууд (vendor/three.min.js, js/scenes.js, css/components/*) нэрээ
 *      хадгална — тэдгээрийг browser ETag-аар шалгана (хуучин хувилбар гацахгүй).
 *   HTML өөрөө «no-cache» — шинэ deploy-ийн холбоосыг шууд авна.
 *   3. Аюулгүй байдлын толгой (CSP, HSTS, COOP, X-Frame-Options) — _headers-ийн «/*» дүрэмд.
 *      CSP: script зөвхөн өөрийн domain + HTML доторх inline <script>-ийн sha256 hash.
 *   4. sw.js (service worker) — BUILD-ийг энэ build-ийн hash-аар солино → deploy бүрт хуучин cache цэвэрлэгдэнэ.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist');
const DIRS = ['css', 'js', 'vendor', 'media'];
const FILES = ['sw.js', 'manifest.webmanifest', 'robots.txt']; // үндсэн хавтасны нэмэлт файлууд

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT);
for (const f of fs.readdirSync(ROOT)) if (f.endsWith('.html')) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
for (const f of FILES) if (fs.existsSync(path.join(ROOT, f))) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
for (const d of DIRS) if (fs.existsSync(path.join(ROOT, d))) fs.cpSync(path.join(ROOT, d), path.join(OUT, d), { recursive: true });

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
const rel = (p) => path.relative(OUT, p).split(path.sep).join('/');

/* ---------- 1. minify ---------- */
let esbuild = null;
try {
  esbuild = require('esbuild');
} catch (e) {
  console.warn('⚠ esbuild олдсонгүй — minify алгаслаа (npm i -D esbuild)');
}
let before = 0,
  after = 0;
if (esbuild) {
  for (const file of walk(OUT)) {
    const ext = path.extname(file);
    if (!['.js', '.css'].includes(ext) || /\.min\.(js|css)$/.test(file)) continue;
    if (rel(file) === 'sw.js') continue; // жижиг; BUILD-ийг доор солино (minify тогтмолыг нийлүүлчихдэг)
    const src = fs.readFileSync(file, 'utf8');
    try {
      // format-гүй transform: classic <script>-ийн дээд түвшний нэрсийг (window-оор хуваалцдаг) солихгүй
      const out = esbuild.transformSync(src, {
        loader: ext.slice(1),
        minify: true,
        legalComments: 'none',
        charset: 'utf8',
        target: ext === '.js' ? 'es2020' : undefined,
      }).code;
      fs.writeFileSync(file, out);
      before += Buffer.byteLength(src);
      after += Buffer.byteLength(out);
    } catch (e) {
      // нэг файл амжилтгүй бол эх хувилбараар нь үлдээнэ
      console.warn('⚠ minify алгаслаа: ' + rel(file) + ' — ' + e.message.split('\n')[0]);
    }
  }
  const kb = (n) => Math.round(n / 1024) + ' KB';
  console.log('minify: ' + kb(before) + ' → ' + kb(after) + ' (−' + Math.round((1 - after / before) * 100) + '%)');
}

/* ---------- 2. hash нэр + HTML холбоос ---------- */
const hashed = new Map(); // 'js/admin.js' → 'js/admin.3f9a2c1d.js'
const hashOf = (p) => {
  if (hashed.has(p)) return hashed.get(p);
  const abs = path.join(OUT, p);
  if (!fs.existsSync(abs)) return null;
  const h = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex').slice(0, 8);
  const ext = path.extname(p);
  const np = p.slice(0, -ext.length) + '.' + h + ext;
  fs.copyFileSync(abs, path.join(OUT, np)); // эх нэр нь ч үлдэнэ (кодоор нэрээр нь ачаалж болно)
  hashed.set(p, np);
  return np;
};
const REF = /(<script\b[^>]*\bsrc=|<link\b[^>]*\bhref=)(["'])((?:js|css)\/[^"'?#]+\.(?:js|css))\2/g;
for (const f of fs.readdirSync(OUT)) {
  if (!f.endsWith('.html')) continue;
  const file = path.join(OUT, f);
  let src = fs.readFileSync(file, 'utf8');
  // api.js-ийн дараах (type="text/x-sokh") script-уудыг HTML-тэй зэрэг татуулна (preload) —
  // эс бөгөөс defer script-ууд → api.js → тэдгээр гэсэн 2 шатлалт хүлээлт болдог (утсан дээр ~1 сек)
  const gated = [...src.matchAll(/<script type="text\/x-sokh" src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  if (gated.length)
    src = src.replace(
      '</head>',
      gated.map((g) => '  <link rel="preload" as="script" href="' + g + '" />\n').join('') + '</head>',
    );
  const out = src.replace(REF, (m, tag, q, p) => {
    // компонентын CSS-ийн preload: shadow DOM нэрээр нь (hash-гүй) ачаалдаг тул нэрийг нь солихгүй
    if (/\brel=["']preload["']/.test(tag) && p.startsWith('css/components/')) return m;
    const np = hashOf(p);
    return np ? tag + q + np + q : m;
  });
  fs.writeFileSync(file, out);
}

/* ---------- 3. service worker-ийн хувилбар ---------- */
const swFile = path.join(OUT, 'sw.js');
if (fs.existsSync(swFile)) {
  const build = crypto.createHash('sha256').update([...hashed.values()].sort().join('|')).digest('hex').slice(0, 10);
  const sw = fs.readFileSync(swFile, 'utf8');
  const out = sw.replace(/const BUILD\s*=\s*(['"])dev\1/, "const BUILD='" + build + "'");
  if (out === sw) throw new Error('sw.js: BUILD мөр олдсонгүй');
  fs.writeFileSync(swFile, out);
  console.log('sw.js: BUILD=' + build);
}

/* ---------- 4. _headers (Cloudflare Static Assets) ---------- */
// HTML: /admin.html болон /admin (Cloudflare .html-гүй хаяг руу чиглүүлдэг) хоёуланд нь
// inline <script> (theme, фонт, service worker бүртгэл) → CSP hash. Inline onclick/onload ашиглахгүй!
const inlineHashes = new Set();
for (const f of fs.readdirSync(OUT).filter((f) => f.endsWith('.html'))) {
  const src = fs.readFileSync(path.join(OUT, f), 'utf8');
  for (const m of src.matchAll(/<script>([\s\S]*?)<\/script>/g))
    inlineHashes.add("'sha256-" + crypto.createHash('sha256').update(m[1]).digest('base64') + "'");
  if (/\son[a-z]+=["']/i.test(src.replace(/<script[\s\S]*?<\/script>/g, '')))
    console.warn('⚠ ' + f + ': inline event handler (onclick=…) CSP-д хориглогдоно');
}
const CSP = [
  "default-src 'self'",
  "script-src 'self' " + [...inlineHashes].sort().join(' '),
  // Nar загварууд style="" атрибут ашигладаг. Фонт өөрийн сайтаас (media/fonts)
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  // камерын snapshot / урсгал (админ оруулсан гадны хаяг), хүсэлтийн зураг (blob, data)
  "img-src 'self' data: blob: https: http:",
  "media-src 'self' blob: https: http:",
  "frame-src 'self' https:",
  "connect-src 'self'", // fetch + WebSocket (ижил domain)
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');
const lines = [
  '# build: scripts/build.js — гараар бүү засна',
  '/*',
  '  Content-Security-Policy: ' + CSP,
  '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
  '  Cross-Origin-Opener-Policy: same-origin',
  '  X-Frame-Options: SAMEORIGIN',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: strict-origin-when-cross-origin',
  '  Permissions-Policy: geolocation=(), microphone=(), payment=()',
  '/',
  '  Cache-Control: no-cache',
];
for (const f of fs.readdirSync(OUT).filter((f) => f.endsWith('.html')).sort())
  for (const p of ['/' + f, '/' + f.slice(0, -5)]) lines.push(p, '  Cache-Control: no-cache');
for (const np of [...hashed.values()].sort())
  lines.push('/' + np, '  Cache-Control: public, max-age=31536000, immutable');
// service worker-ийг browser үргэлж шинээр шалгана; manifest 1 өдөр
lines.push('/sw.js', '  Cache-Control: no-cache', '/manifest.webmanifest', '  Cache-Control: public, max-age=86400');
// фонт: файлын нэр өөрчлөгдөхгүй тул шинэчлэх бол нэрийг нь солино (inter-latin-v2.woff2 г.м.)
lines.push('/media/fonts/*', '  Cache-Control: public, max-age=31536000, immutable');
fs.writeFileSync(path.join(OUT, '_headers'), lines.join('\n') + '\n');

console.log('hash: ' + hashed.size + ' файл · _headers бэлэн');
console.log('dist/ бэлэн:', fs.readdirSync(OUT).join(', '));
