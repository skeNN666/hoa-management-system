#!/usr/bin/env node
/*
 * Ачааллын тестийн өгөгдлийг устгана (анхдагч: production D1). Эхлээд юу устахыг тоолж харуулна;
 * жинхэнээр устгахад --yes хэрэгтэй.
 *
 *   node scripts/loadtest/cleanup.js                 # зөвхөн тоолно
 *   node scripts/loadtest/cleanup.js --yes           # устгана (хүсэлт, төлбөр, session, мэдэгдэл, бүртгэл)
 *   node scripts/loadtest/cleanup.js --keep-users --yes   # хэрэглэгчдийг үлдээж, тестийн үйлдлийг л устгана
 *   node scripts/loadtest/cleanup.js --target sqlite --yes
 *
 * Зөвхөн туршилтын бүртгэлийнх: accounts.created_by = 'loadtest' (id 'lt-…'). Бодит хэрэглэгчийн мөрөнд
 * хүрэхгүй. Анхаар: устгал ч D1-ийн rows_written-д тоологдоно (нэг бүртгэл ~5 мөр) — өдрийн төсвийг харгалз.
 */
const fs = require('fs');
const path = require('path');
const { OUT, args, query, execFile, target, spend } = require('./lib');

const A = args();
const T = target(A);
const LT = "(select id from accounts where created_by = 'loadtest')";

const steps = [
  ['хүсэлтийн зураг/түүх (requests-ээр cascade)', null],
  ['хүсэлт', `requests where created_by in ${LT}`],
  ['төлбөр', `payments where created_by in ${LT}`],
  ['audit_log', `audit_log where account_id in ${LT}`],
  ['мэдэгдэл', `notifications where account_id in ${LT}`],
  ['session', `sessions where account_id in ${LT}`],
  ...(A['keep-users'] ? [] : [['бүртгэл', "accounts where created_by = 'loadtest'"]]),
].filter((s) => s[1]);

console.log('Орчин: ' + T);
let total = 0;
for (const [label, from] of steps) {
  const n = query(T, 'select count(*) n from ' + from)[0].n;
  total += n;
  console.log('  ' + label.padEnd(12) + n);
}
if (!A.yes) {
  console.log('Нийт ' + total + ' мөр устах болно. Устгахын тулд --yes нэм.');
  process.exit(0);
}
fs.mkdirSync(OUT, { recursive: true });
const f = path.join(OUT, 'cleanup.sql');
fs.writeFileSync(f, steps.map(([, from]) => 'delete from ' + from + ';').join('\n') + '\n');
const r = execFile(T, f);
if (T === 'remote') spend(r.rowsWritten || 0, 0);
console.log('Устгалаа · rows_written ' + r.rowsWritten);
