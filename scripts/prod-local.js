/*
 * Production-той яг ижил орчинд локалаар турших:  npm run dev:prod
 *
 *   1. Production D1-ийн өгөгдлийг татна (зөвхөн УНШИНА — production-д юу ч бичихгүй)
 *        wrangler d1 export sokh-edge --remote  →  .wrangler/prod-copy.sql
 *   2. Локал D1-ийг (.wrangler/state) цэвэрлээд тэр хуулбарыг оруулна
 *   3. `wrangler dev` — production-той ижил Worker код, ижил runtime (workerd), ижил vars
 *      (NODE_ENV=production, SECURE_COOKIES=1), ижил build (dist/) → http://127.0.0.1:8787
 *
 * Локал хуулбар дээр юу ч хийсэн (төлбөр, хүсэлт, устгал) production-д нөлөөлөхгүй.
 * Шинэчилсэн өгөгдөл хэрэгтэй бол дахин ажиллуулна.
 *
 *   npm run dev:prod                 # татах + оруулах + асаах
 *   npm run dev:prod -- --no-pull    # өмнө татсан хуулбараар (интернэтгүй үед) асаах
 *   npm run dev:prod -- --pull-only  # зөвхөн хуулбарыг шинэчлэх
 *
 * Шаардлага: `npx wrangler login` (production D1 унших эрхтэй Cloudflare бүртгэл).
 * Анхаар: хуулбарт оршин суугчдын жинхэнэ мэдээлэл байна → .wrangler/ git-д орохгүй, бусдад бүү дамжуул.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DB = 'sokh-edge';
const DUMP = path.join(ROOT, '.wrangler', 'prod-copy.sql');
const D1_STATE = path.join(ROOT, '.wrangler', 'state', 'v3', 'd1');
const args = process.argv.slice(2);
const pull = !args.includes('--no-pull');
const serve = !args.includes('--pull-only');

function wrangler(...a) {
  console.log('\n› wrangler ' + a.join(' '));
  const r = spawnSync('npx', ['wrangler', ...a], { cwd: ROOT, stdio: 'inherit', shell: true });
  if (r.status !== 0) {
    console.error('\n✗ wrangler ' + a[0] + ' амжилтгүй (код ' + r.status + ')');
    process.exit(r.status || 1);
  }
}

if (pull) {
  fs.mkdirSync(path.dirname(DUMP), { recursive: true });
  // 1. production → файл (зөвхөн унших)
  wrangler('d1', 'export', DB, '--remote', '--output', JSON.stringify(DUMP));
  // 2. локал D1-ийг цэвэрлээд хуулбарыг оруулна (migration-ий түүх ч хамт ирнэ)
  fs.rmSync(D1_STATE, { recursive: true, force: true });
  wrangler('d1', 'execute', DB, '--local', '--yes', '--file', JSON.stringify(DUMP));
  console.log('\n✓ Локал D1 = production-ий хуулбар (' + new Date().toLocaleString() + ')');
} else if (!fs.existsSync(DUMP)) {
  console.error('✗ Хуулбар алга. Эхлээд: npm run dev:prod');
  process.exit(1);
}

if (serve) {
  // production дээр шинэ migration гараагүй ч локал код шинэ migration-тэй бол түүнийг нэмнэ
  wrangler('d1', 'migrations', 'apply', DB, '--local');
  console.log('\n→ http://127.0.0.1:8787  (production-ий нэвтрэх нэр, нууц үгээр нэвтэрнэ)\n');
  wrangler('dev');
}
