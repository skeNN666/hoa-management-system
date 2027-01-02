/*
 * СӨХ Platform — өгөгдлийн сан (SQLite).
 *   • Cloudflare Worker → D1 (env.DB). worker/index.js нь хүсэлт бүрт globalThis.__SOKH_DB_SCOPE
 *     (AsyncLocalStorage)-д { d1: env.DB } хийнэ. Migration-ыг wrangler хийнэ (npm run d1:migrate).
 *   • Локал Node, тест → node:sqlite (Node ≥ 22.13). Файл: server/data/sokh.db
 *       SQLITE_PATH=memory → санах ойд (тест).  migrations/*.sql-ийг автоматаар ажиллуулна
 *       (wrangler-тэй ижил d1_migrations хүснэгтээр бүртгэнэ).
 *
 *   await db.query(sql, params)          → { rows, rowCount }
 *   await db.tx(async (q) => q(sql, p))  → гүйлгээ
 *
 * SQL бичихдээ:
 *   • параметр: $1, $2 … (SQLite-ийн ?1, ?2 болгоно)
 *   • now()            → одоогийн цаг, ISO UTC текст ('2026-12-06T01:02:03.456Z')
 *     now('+10 minutes'), now(-$2 || ' minutes') → SQLite strftime-ийн modifier-тэй
 *   • массив параметр  → JSON текст болж ирнэ:  x in (select value from json_each($1))
 *   • Date параметр → ISO текст, boolean → 1/0, object/array → JSON
 *   • Үр дүнд: JSON баганууд (JSON_COLS) задлагдаж, boolean баганууд (BOOL_COLS) true/false болно
 *
 * Анхаар — гүйлгээ:
 *   • Локал: жинхэнэ BEGIN/COMMIT/ROLLBACK; бүх query нэг дараалалд (гүйлгээн дотор зөвхөн q-г ашигла,
 *     db.query түгжинэ).
 *   • D1: интерактив гүйлгээ (BEGIN) дэмждэггүй — tx доторх query-ууд дараалан ажиллана, алдаа гарвал
 *     өмнөх бичилт буцахгүй. Тиймээс бичихээс өмнө бүх шалгалтаа хий; давхардлыг unique index хамгаална.
 */
const fs = require('fs');
const path = require('path');

const { AsyncLocalStorage } = require('node:async_hooks');

const HERE = typeof __dirname === 'string' ? __dirname : '.';

/* ---------- хэмжилт: хүсэлт бүрийн DB query-ийн тоо, хугацаа, D1-ийн rows_read/rows_written ----------
   server/app.js нь хүсэлт бүрийг measure()-ээр ажиллуулж, lib/http.js send() нь Server-Timing header-т
   бичнэ (ачааллын тест scripts/loadtest/ үүнийг уншиж backend/DB-ийн хугацааг сүлжээнээс ялгана). */
const timing = new AsyncLocalStorage();
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
function note(t0, meta) {
  const st = timing.getStore();
  if (!st) return;
  st.n++;
  st.ms += now() - t0;
  if (meta) {
    st.rr += meta.rows_read || 0;
    st.rw += meta.rows_written || 0;
  }
}
const MIG = path.join(HERE, '..', 'migrations');
const NOW_FMT = "'%Y-%m-%dT%H:%M:%fZ'";

const JSON_COLS = new Set(['layout', 'settings', 'items', 'provider_data', 'ebarimt', 'payload', 'summary', 'cats', 'data', 'ids']);
const BOOL_COLS = new Set(['active', 'public', 'used', 'unread', 'sla_alerted', 'ok', 'enabled']);

const cache = new Map();
/** Postgres маягийн бичлэгийг SQLite руу: $n → ?n, now() → strftime(…) */
function translate(t) {
  let s = cache.get(t);
  if (s) return s;
  const sql = t
    .replace(/\$(\d+)/g, '?$1')
    .replace(/\bnow\(\s*\)/g, `strftime(${NOW_FMT}, 'now')`)
    .replace(/\bnow\(/g, `strftime(${NOW_FMT}, 'now', `);
  let max = 0;
  for (const m of sql.matchAll(/\?(\d+)/g)) max = Math.max(max, +m[1]);
  s = { sql, n: max, write: !/^\s*(select|with)\b/i.test(sql), returns: /\breturning\b/i.test(sql) };
  cache.set(t, s);
  return s;
}

function param(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.toISOString();
  if (v instanceof Uint8Array) return v;
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}
const params = (p, n) => (p || []).slice(0, n).map(param);

function row(r) {
  for (const k in r) {
    const v = r[k];
    if (v == null) continue;
    if (BOOL_COLS.has(k) && typeof v === 'number') r[k] = v !== 0;
    else if (JSON_COLS.has(k) && typeof v === 'string') {
      try {
        r[k] = JSON.parse(v);
      } catch {
        /* JSON биш текст — хэвээр */
      }
    }
  }
  return r;
}

/* ---------------- D1 (Cloudflare Worker) ---------------- */
function d1Impl(scope) {
  const get = () => {
    const st = scope.getStore();
    if (!st || !st.d1) throw new Error('D1 binding байхгүй (worker scope-оос гадуур)');
    return st.d1;
  };
  const query = async (t, p) => {
    const s = translate(t);
    const t0 = now();
    const r = await get()
      .prepare(s.sql)
      .bind(...params(p, s.n))
      .all();
    note(t0, r.meta);
    const rows = (r.results || []).map(row);
    return { rows, rowCount: s.write ? (r.meta && r.meta.changes) || 0 : rows.length };
  };
  const q = (t, p) => query(t, p);
  q.exec = (sql) => get().exec(sql);
  return {
    kind: 'd1',
    query,
    tx: (fn) => fn(q),
    close() {},
  };
}

/* ---------------- node:sqlite (локал, тест) ---------------- */
function localImpl() {
  const { DatabaseSync } = require('node:sqlite');
  const p = process.env.SQLITE_PATH || path.join(HERE, 'data', 'sokh.db');
  if (p !== 'memory') fs.mkdirSync(path.dirname(p), { recursive: true });
  const db = new DatabaseSync(p === 'memory' ? ':memory:' : p);
  db.exec('pragma foreign_keys = on; pragma journal_mode = wal; pragma busy_timeout = 5000;');

  const run = (t, p) => {
    const s = translate(t);
    const t0 = now();
    const st = db.prepare(s.sql);
    const args = params(p, s.n);
    if (s.write && !s.returns) {
      const r = st.run(...args);
      note(t0, { rows_written: Number(r.changes) });
      return { rows: [], rowCount: Number(r.changes) };
    }
    const rows = st.all(...args).map(row);
    note(t0, s.write ? { rows_written: rows.length } : null);
    return { rows, rowCount: rows.length };
  };
  // Нэг холболт тул бүх ажиллагааг дараалуулна (гүйлгээ дунд өөр хүсэлтийн query орохгүй)
  let tail = Promise.resolve();
  const lock = (fn) => {
    const r = tail.then(fn);
    tail = r.catch(() => {});
    return r;
  };
  const q = async (t, p) => run(t, p);
  q.exec = async (sql) => db.exec(sql);
  return {
    kind: 'sqlite',
    raw: db,
    query: (t, p) => lock(() => run(t, p)),
    tx: (fn) =>
      lock(async () => {
        db.exec('begin immediate');
        try {
          const r = await fn(q);
          db.exec('commit');
          return r;
        } catch (e) {
          if (db.isTransaction) db.exec('rollback');
          throw e;
        }
      }),
    close: () => lock(() => db.close()),
  };
}

/** migrations/*.sql — wrangler-тэй ижил d1_migrations хүснэгтээр (локалд л) */
async function migrate(d) {
  d.raw.exec(`create table if not exists d1_migrations (
    id integer primary key autoincrement, name text unique, applied_at timestamp not null default current_timestamp)`);
  const done = new Set(d.raw.prepare('select name from d1_migrations').all().map((r) => r.name));
  const files = fs
    .readdirSync(MIG)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const f of files) {
    if (done.has(f)) continue;
    await d.tx(async (q) => {
      await q.exec(fs.readFileSync(path.join(MIG, f), 'utf8'));
      await q('insert into d1_migrations (name) values ($1)', [f]);
    });
  }
}

let impl = null;
let readyP = null;
function ready() {
  if (!readyP)
    readyP = (async () => {
      const scope = globalThis.__SOKH_DB_SCOPE;
      if (scope) impl = d1Impl(scope);
      else {
        impl = localImpl();
        await migrate(impl);
      }
      return impl;
    })().catch((e) => {
      readyP = null; // дараагийн хүсэлт дахин оролдоно
      throw e;
    });
  return readyP;
}

module.exports = {
  ready,
  translate,
  /** fn-ийг хэмжилттэй ажиллуулна (server/app.js хүсэлт бүрт) */
  measure: (fn) => timing.run({ t0: now(), n: 0, ms: 0, rr: 0, rw: 0 }, fn),
  /** одоогийн хүсэлтийн хэмжилт → Server-Timing header-ийн утга | '' */
  serverTiming() {
    const st = timing.getStore();
    if (!st) return '';
    const f = (x) => Math.round(x * 10) / 10;
    return `app;dur=${f(now() - st.t0)}, db;dur=${f(st.ms)};desc="${st.n}", rr;desc="${st.rr}", rw;desc="${st.rw}"`;
  },
  async query(t, p) {
    return (await ready()).query(t, p);
  },
  async tx(fn) {
    return (await ready()).tx(fn);
  },
  async close() {
    if (!readyP) return;
    const d = await readyP.catch(() => null);
    readyP = null;
    impl = null;
    if (d) await d.close();
  },
  get kind() {
    return impl ? impl.kind : globalThis.__SOKH_DB_SCOPE ? 'd1' : 'sqlite';
  },
};
