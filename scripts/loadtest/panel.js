#!/usr/bin/env node
/*
 * Ачааллын тестийн удирдлагын самбар — ЗӨВХӨН энэ компьютер дээр (127.0.0.1:8099).
 *   npm run loadtest                  → http://localhost:8099 (production руу)
 *   npm run loadtest -- --url http://localhost:8095   → локал сервер руу
 *
 * Товч (10 · 100 · 1,000 · 2,500 · 5,000 · 10,000) дарахад run.js-ийн Test ажиллана.
 * Бодит цагийн хэмжилт Server-Sent Events-ээр (/events) хуудсанд очно.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { CFG, OUT, args, budget } = require('./lib');
const { Test } = require('./run');

const A = args();
const PORT = Number(A.port) || 8099;
const URL_ = (A.url || CFG.run.baseUrl).replace(/\/$/, '');
const STEPS = [10, 100, 1000, 2500, 5000, 10000];

let test = null;
const clients = new Set();
const history = []; // сүүлийн тестийн tick-үүд (хуудсыг дахин ачаалахад)
let logs = [];

function push(ev) {
  const s = 'data: ' + JSON.stringify(ev) + '\n\n';
  clients.forEach((res) => res.write(s));
}
function endpointsLive() {
  if (!test) return [];
  const pct = (a, p) => (a.length ? a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))] : 0);
  return Object.entries(test.ep)
    .map(([k, e]) => {
      const l = e.lat.slice(-3000).sort((a, b) => a - b);
      const db = e.db.slice(-3000).sort((a, b) => a - b);
      return { k, n: e.lat.length, p50: Math.round(pct(l, 50)), p95: Math.round(pct(l, 95)), p99: Math.round(pct(l, 99)), fail: e.fail, db95: Math.round(pct(db, 95)), rw: e.rw, codes: e.codes };
    })
    .sort((a, b) => b.n - a.n);
}
setInterval(() => test && push({ type: 'endpoints', rows: endpointsLive() }), 2000);

function results() {
  const dir = path.join(OUT, 'results');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()
    .slice(0, 30)
    .map((f) => {
      try {
        const o = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        return { name: f.replace(/\.json$/, ''), vus: o.config.vus, at: o.at, result: o.result, req: o.totals.req, fail: o.totals.fail, p95: o.totals.latency.p95, peakRps: o.peakRps, target: o.target };
      } catch (e) {
        return null;
      }
    })
    .filter(Boolean);
}

function start(vus) {
  if (test && !test.finished) return 'Тест аль хэдийн явж байна';
  history.length = 0;
  logs = [];
  test = new Test({ vus, url: URL_ });
  test.on((ev) => {
    if (ev.type === 'tick') history.push(ev.row);
    if (ev.type === 'log') logs.push(ev.line);
    if (ev.type === 'done') {
      test.finished = true;
      push({ type: 'done', file: ev.file, results: results() });
      return;
    }
    push(ev);
  });
  push({ type: 'start', vus });
  test.run().catch((e) => {
    test.finished = true;
    push({ type: 'log', line: '✖ ' + e.message });
  });
  return null;
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  // зөвхөн энэ компьютерээс (өөр төхөөрөмжөөс хандахыг хориглоно)
  if (!/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress)) return res.writeHead(403).end();
  if (u.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(__dirname, 'panel.html')));
  }
  if (u.pathname === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    clients.add(res);
    res.write('data: ' + JSON.stringify({ type: 'hello', target: URL_, remote: !/localhost|127\.0\.0\.1/.test(URL_), steps: STEPS, running: !!(test && !test.finished), history, logs, budget: budget(), caps: CFG.run.budget, results: results(), endpoints: endpointsLive() }) + '\n\n');
    req.on('close', () => clients.delete(res));
    return;
  }
  if (req.method === 'POST' && u.pathname === '/start') {
    const vus = Number(u.searchParams.get('vus'));
    if (!STEPS.includes(vus)) return res.writeHead(400).end('vus');
    const err = start(vus);
    res.writeHead(err ? 409 : 200, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end(err || 'ok');
  }
  if (req.method === 'POST' && u.pathname === '/stop') {
    if (test && !test.finished) test.stop('самбараас зогсоосон');
    return res.writeHead(200).end('ok');
  }
  if (u.pathname.startsWith('/results/')) {
    const f = path.join(OUT, 'results', path.basename(u.pathname) + '.md');
    if (!fs.existsSync(f)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' });
    return res.end(fs.readFileSync(f));
  }
  res.writeHead(404).end();
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('Ачааллын тестийн самбар: http://localhost:' + PORT + '  →  зорилт ' + URL_);
  console.log('Зогсоох: самбарын «Зогсоох» товч, эсвэл энд Ctrl+C');
});
process.on('SIGINT', () => {
  if (test && !test.finished) {
    test.stop('Ctrl+C');
    setTimeout(() => process.exit(0), 3000);
  } else process.exit(0);
});
