#!/usr/bin/env node
/*
 * Ачааллын тестийн хэрэглэгчид үүсгэнэ (анхдагч: production D1).
 *
 *   Хотхон бүрт:  байр бүрт 1 админ
 *                 мэргэжил бүрээс (config.positions) ээлж бүрт (config.shifts) config.staffPerShift ажилтан
 *   Үлдсэнийг:    оршин суугч — бүх хотхоны айлуудад жигд хуваарилна (нэг айлд хэд хэдэн гишүүн)
 *   Нийт:         config.users.total
 *
 * Бүгд: id 'lt-…', created_by 'loadtest', status 'active', нууц үг config.users.password (нэг hash).
 * Дахин ажиллуулахад аюулгүй (insert or ignore). Устгах: node scripts/loadtest/cleanup-users.js
 *
 *   node scripts/loadtest/seed-users.js --dry           # SQL-ийг .loadtest/-д үүсгээд зогсоно
 *   node scripts/loadtest/seed-users.js                 # production D1-д бичнэ
 *   node scripts/loadtest/seed-users.js --only 1        # зөвхөн эхний 2000 (хэмжилт)
 *   node scripts/loadtest/seed-users.js --target sqlite # локал Node DB
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { CFG, OUT, args, query, execFile, target, q, spend } = require('./lib');

const A = args();
const T = target(A);
const U = CFG.users;

// server/lib/auth.js-тэй ижил формат: 's1$<salt>$<hash>' (scrypt N=16384, r=8, p=1)
function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString('base64url');
  return 's1$' + salt + '$' + crypto.scryptSync(String(pw), salt, 32).toString('base64url');
}
const loginKey = (role, login) =>
  role === 'resident' ? String(login).replace(/\D/g, '') : String(login).toLowerCase().replace(/\s+/g, '');

// бодитой харагдах нэрс (давтагдана — тест)
const INIT = 'АБВГДЖЗИЛМНОПРСТУХЦЧШЭЯ'.split('');
const GIVEN = [
  'Болд', 'Бат-Эрдэнэ', 'Сарнай', 'Мөнхбат', 'Оюунчимэг', 'Ганбаатар', 'Энхжаргал', 'Тэмүүлэн', 'Анужин',
  'Дорж', 'Цэцэгмаа', 'Баярсайхан', 'Наранцэцэг', 'Төмөрбаатар', 'Уянга', 'Эрдэнэбат', 'Хонгорзул', 'Билгүүн',
  'Номин', 'Ариунболд', 'Солонгоо', 'Мөнх-Очир', 'Золзаяа', 'Батбаяр', 'Гэрэлмаа', 'Отгонбаяр', 'Хулан',
  'Сүхбаатар', 'Марал', 'Пүрэвдорж', 'Нандин-Эрдэнэ', 'Ганзориг', 'Алтанцэцэг', 'Чингүүн', 'Энхтуяа', 'Баттулга',
];
const nameOf = (i) => INIT[(i * 7) % INIT.length] + '. ' + GIVEN[(i * 13) % GIVEN.length];

function main() {
  console.log('Орчин: ' + T + (A.dry ? ' (dry — бичихгүй)' : ''));
  const cxs = query(T, 'select id, name from complexes order by id');
  const units = query(T, 'select id, cx_id, b, n from units order by cx_id, b, n');
  if (!cxs.length || !units.length) throw new Error('Хотхон / айл олдсонгүй');
  const rows = [];
  const add = (r) => rows.push({ status: 'active', b: null, u: null, unit_id: null, fam: null, pos: '', cats: '[]', note: '', phone: '', ...r });

  for (const c of cxs) {
    const blds = [...new Set(units.filter((u) => u.cx_id === c.id).map((u) => u.b))].sort((a, b) => a - b);
    // админ: байр бүрт
    for (const b of blds)
      for (let k = 1; k <= U.adminPerBuilding; k++) {
        const login = 'lt-admin-b' + b + (U.adminPerBuilding > 1 ? '-' + k : '');
        add({ id: 'lt-' + c.id + '-' + login, cx_id: c.id, role: 'admin', login, name: nameOf(rows.length), b, pos: b + '-р байрны админ', phone: '9' + String(5000000 + rows.length).slice(-7) });
      }
    // ажилтан: мэргэжил × ээлж × N
    U.positions.forEach(([code, pos, cats]) =>
      U.shifts.forEach((shift, si) => {
        for (let k = 1; k <= U.staffPerShift; k++) {
          const login = 'LT-' + code + '-' + (si + 1) + '-' + String(k).padStart(2, '0');
          add({ id: 'lt-' + c.id + '-' + login.toLowerCase(), cx_id: c.id, role: 'staff', login, name: nameOf(rows.length), pos, cats: JSON.stringify(cats), note: shift, phone: '8' + String(8000000 + rows.length).slice(-7) });
        }
      }),
    );
  }
  // оршин суугч: үлдсэн бүгд
  const nRes = U.total - rows.length;
  if (nRes < 0) throw new Error('Админ/ажилтны тоо нийт тооноос их байна');
  for (let i = 0; i < nRes; i++) {
    const un = units[i % units.length];
    const phone = String(U.residentPhoneStart + i);
    add({ id: 'lt-' + un.cx_id + '-r' + phone, cx_id: un.cx_id, role: 'resident', login: phone, name: nameOf(i + 7), phone, unit_id: un.id, b: un.b, u: un.n, fam: 1 + (i % 5) });
  }

  const by = rows.reduce((m, r) => ((m[r.cx_id + ' ' + r.role] = (m[r.cx_id + ' ' + r.role] || 0) + 1), m), {});
  console.log('Хотхон: ' + cxs.map((c) => c.id + ' (' + c.name + ')').join(', ') + ' · айл ' + units.length);
  console.table(by);
  console.log('Нийт: ' + rows.length);

  // SQL файлууд
  const hash = hashPw(U.password);
  fs.mkdirSync(OUT, { recursive: true });
  const cols = 'id, cx_id, role, login, login_key, name, phone, pw, status, unit_id, b, u, fam, pos, cats, note, created_by';
  const val = (r) =>
    '(' + [r.id, r.cx_id, r.role, r.login, loginKey(r.role, r.login), r.name, r.phone, hash, r.status, r.unit_id, r.b, r.u, r.fam, r.pos, r.cats, r.note, 'loadtest'].map(q).join(', ') + ')';
  const files = [];
  for (let i = 0, part = 1; i < rows.length; i += CFG.d1.chunkRows, part++) {
    const chunk = rows.slice(i, i + CFG.d1.chunkRows);
    let sql = '';
    for (let j = 0; j < chunk.length; j += CFG.d1.rowsPerInsert)
      sql += 'insert or ignore into accounts (' + cols + ') values\n' + chunk.slice(j, j + CFG.d1.rowsPerInsert).map(val).join(',\n') + ';\n';
    const f = path.join(OUT, 'users-' + String(part).padStart(2, '0') + '.sql');
    fs.writeFileSync(f, sql);
    files.push([f, chunk.length]);
  }
  console.log(files.length + ' SQL файл → ' + OUT);
  // ачааллын тест (run.js) эндээс нэвтрэх хэрэглэгчээ сонгоно — нууц үг config.json-д
  fs.writeFileSync(
    path.join(OUT, 'users-' + T + '.json'),
    JSON.stringify(rows.map((r) => ({ id: r.id, cx: r.cx_id, role: r.role, login: r.login }))),
  );
  if (A.dry) return;

  let written = 0;
  // --only 1  → зөвхөн эхний файл (D1-ийн rows_written-ийг хэмжих)
  for (const [f, n] of A.only ? files.slice(0, Number(A.only)) : files) {
    const t0 = Date.now();
    const r = execFile(T, f);
    written += r.rowsWritten || 0;
    if (T === 'remote') spend(r.rowsWritten || 0, 0);
    console.log(path.basename(f) + ': ' + n + ' бүртгэл · rows_written ' + r.rowsWritten + ' · ' + (Date.now() - t0) + ' ms');
  }
  const after = query(T, "select role, count(*) n from accounts where created_by = 'loadtest' group by role");
  console.log('D1-д (loadtest): ' + after.map((x) => x.role + ' ' + x.n).join(', ') + ' · нийт rows_written ' + written);
}

try {
  main();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
