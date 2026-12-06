/*
 * Серверийн тестүүдийг (tests/server.test.js) ЖИНХЭНЭ D1 дээр ажиллуулна — wrangler-ийн
 * getPlatformProxy() нь workerd-ийн локал D1-ийг Node-д өгнө (Cloudflare-тэй ижил SQLite, ижил хязгаар:
 * BEGIN гүйлгээгүй, ?NNN параметр, blob нь массив г.м.).   node tests/d1.test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { getPlatformProxy } = require('wrangler');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sokh-d1-'));
  const proxy = await getPlatformProxy({ persist: { path: dir } });
  const D1 = proxy.env.DB;
  // migrations/*.sql → statement бүрээр (D1 exec нь олон мөрт statement-ийг хуваадаг)
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).sort()) {
    const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8').replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '');
    const stmts = sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
    await D1.batch(stmts.map((s) => D1.prepare(s)));
  }
  // server/db.js нь scope.getStore().d1-ийг ашиглана (R2/KV-гүй env → зураг D1-ийн blob-д)
  const store = { d1: D1, env: {}, dirty: null };
  globalThis.__SOKH_DB_SCOPE = { getStore: () => store, run: (_s, fn) => fn() };
  const db = require('../server/db');
  db.close = async () => {
    await proxy.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  };
  console.log('D1 (workerd) дээр:');
  require('./server.test.js');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
