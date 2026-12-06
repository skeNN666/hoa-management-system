/*
 * Neon Postgres → Cloudflare D1 өгөгдөл шилжүүлэх (нэг удаагийн).
 *
 *   node --env-file=.env.local scripts/neon-to-d1.js            → зөвхөн .wrangler/neon-to-d1.sql үүсгэнэ
 *   node --env-file=.env.local scripts/neon-to-d1.js --local    → + локал D1 (wrangler dev) руу оруулна
 *   node --env-file=.env.local scripts/neon-to-d1.js --remote   → + Cloudflare D1 руу оруулна
 *
 * DATABASE_URL (Neon) шаардлагатай. Эхлээд D1 схем байх ёстой: npm run d1:migrate[:local]
 * АНХААР: D1 дахь үндсэн системийн хүснэгтүүдийг ЦЭВЭРЛЭЭД (delete) Neon-оос дахин хуулна.
 * Хотхоны самбарын (posts) хүснэгтэд хүрэхгүй.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { Client, types } = require('pg');

types.setTypeParser(20, Number); // int8
types.setTypeParser(1700, Number); // numeric

// FK-ийн дарааллаар (эцэг хүснэгт эхэнд)
const TABLES = [
  'complexes', 'units', 'accounts', 'sessions', 'rate_limits', 'otps', 'counters', 'files',
  'invoices', 'payments', 'reminders', 'requests', 'request_events', 'request_photos',
  'devices', 'device_commands', 'leaks', 'lights', 'slots', 'slot_rentals', 'slot_reservations',
  'park_queue', 'meter_readings', 'ledger', 'obligations', 'works', 'reports',
  'notifications', 'outbox', 'audit_log',
];
const BATCH = 50;

function lit(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (v instanceof Date) return lit(v.toISOString());
  if (Buffer.isBuffer(v)) return "X'" + v.toString('hex') + "'";
  if (typeof v === 'object') return lit(JSON.stringify(v)); // jsonb, text[]
  return "'" + String(v).replace(/'/g, "''") + "'";
}

async function main() {
  const mode = process.argv.includes('--remote') ? 'remote' : process.argv.includes('--local') ? 'local' : null;
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL (Neon) алга — .env.local-д тохируулна уу');
  const pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();

  const out = ['-- Neon → D1  (' + new Date().toISOString() + ')', 'pragma defer_foreign_keys = on;'];
  for (const t of [...TABLES].reverse()) out.push(`delete from ${t};`);
  const counts = {};
  for (const t of TABLES) {
    const { rows, fields } = await pg.query(`select * from ${t} order by 1`);
    counts[t] = rows.length;
    if (!rows.length) continue;
    const cols = fields.map((f) => f.name);
    for (let i = 0; i < rows.length; i += BATCH) {
      const vals = rows.slice(i, i + BATCH).map((r) => '(' + cols.map((c) => lit(r[c])).join(', ') + ')');
      out.push(`insert into ${t} (${cols.join(', ')}) values\n${vals.join(',\n')};`);
    }
  }
  await pg.end();

  const file = path.join(__dirname, '..', '.wrangler', 'neon-to-d1.sql');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, out.join('\n') + '\n');
  console.table(counts);
  console.log('→', path.relative(process.cwd(), file));

  if (mode) {
    console.log(`D1 (${mode}) руу оруулж байна…`);
    execFileSync('npx', ['wrangler@4', 'd1', 'execute', 'DB', '--' + mode, '--yes', '--file', file], {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
  }
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
