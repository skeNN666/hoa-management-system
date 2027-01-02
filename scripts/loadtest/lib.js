/*
 * Ачааллын тестийн туслах: SQL-ийг сонгосон орчинд ажиллуулна.
 *   --target remote  → production D1 (wrangler d1 execute --remote) — АНХДАГЧ
 *   --target local   → локал Worker-ийн D1 (wrangler dev, .wrangler/state)
 *   --target sqlite  → локал Node сервер (server/data/sokh.db)
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const OUT = path.join(ROOT, '.loadtest');
const WRANGLER = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

function args(argv = process.argv.slice(2)) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const k = argv[i].slice(2);
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    a[k] = v;
  }
  return a;
}

function wrangler(target, extra) {
  const r = spawnSync(
    process.execPath,
    [WRANGLER, 'd1', 'execute', CFG.d1.database, target === 'remote' ? '--remote' : '--local', '--json', '-y', ...extra],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  const txt = (r.stdout || '').trim();
  const at = txt.indexOf('[');
  if (r.status !== 0 || at < 0) throw new Error('wrangler алдаа:\n' + (r.stderr || '') + txt.slice(0, 2000));
  return JSON.parse(txt.slice(at));
}

let sqliteDb = null;
function sqlite() {
  if (!sqliteDb) {
    const { DatabaseSync } = require('node:sqlite');
    sqliteDb = new DatabaseSync(process.env.SQLITE_PATH || path.join(ROOT, 'server', 'data', 'sokh.db'));
  }
  return sqliteDb;
}

/** SELECT → мөрүүд */
function query(target, sql) {
  if (target === 'sqlite') return sqlite().prepare(sql).all();
  const res = wrangler(target, ['--command', sql]);
  return res[0].results || [];
}

/** Бичих SQL файл → { rowsWritten } */
function execFile(target, file) {
  if (target === 'sqlite') {
    const db = sqlite();
    const before = db.prepare('select total_changes() n').get().n;
    db.exec(fs.readFileSync(file, 'utf8'));
    return { rowsWritten: db.prepare('select total_changes() n').get().n - before };
  }
  const res = wrangler(target, ['--file', file]);
  const meta = (res[0] && res[0].meta) || {};
  return { rowsWritten: meta.rows_written != null ? meta.rows_written : meta.changes };
}

function target(a) {
  const t = a.target || 'remote'; // анхдагч: production D1 (хэрэглэгчийн шийдвэр)
  if (!['remote', 'local', 'sqlite'].includes(t)) throw new Error('--target remote | local | sqlite');
  return t;
}

/* ---------- өдрийн төсөв (UTC өдрөөр — Cloudflare-ийн хязгаар UTC 00:00-д шинэчлэгдэнэ) ---------- */
const BUDGET = path.join(OUT, 'budget.json');
const today = () => new Date().toISOString().slice(0, 10);
function budget() {
  let b = {};
  try {
    b = JSON.parse(fs.readFileSync(BUDGET, 'utf8'));
  } catch (e) {}
  const d = today();
  return { day: d, rw: (b[d] && b[d].rw) || 0, req: (b[d] && b[d].req) || 0, rr: (b[d] && b[d].rr) || 0, all: b };
}
/** зарцуулалт нэмнэ (target remote үед л — локал орчин хязгааргүй) */
function spend(rw, req, rr) {
  const b = budget();
  fs.mkdirSync(OUT, { recursive: true });
  b.all[b.day] = { rw: b.rw + (rw || 0), req: b.req + (req || 0), rr: b.rr + (rr || 0) };
  fs.writeFileSync(BUDGET, JSON.stringify(b.all, null, 1));
  return b.all[b.day];
}

const q = (v) => (v == null ? 'null' : typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'");

module.exports = { ROOT, CFG, OUT, args, query, execFile, target, q, budget, spend };
