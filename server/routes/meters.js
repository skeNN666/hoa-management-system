/*
 * Ус · дулаан · цахилгааны тоолуур
 *   GET  /api/meters/summary            бүх эрх · хотхоны байр бүрийн сар бүрийн нийт хэрэглээ, тариф
 *   GET  /api/meters/building/:b        админ, ажилтан · байрны айл бүрийн заалт, хэрэглээ
 *   GET  /api/meters/unit?b=&n=         оршин суугч — өөрийн айл; админ, ажилтан — дурын айл
 *   POST /api/meters { b, n, month?, cold?, hot?, gcal?, kwh? }
 *        админ, ажилтан — дурын айл, дурын сар (ирээдүйгээс бусад)
 *        оршин суугч — зөвхөн өөрийн айл, энэ сар (тохиргоо residentSubmit)
 *   POST /api/meters/import { month, rows: [{ b, n, cold?, hot?, gcal?, kwh? }] }  админ · олноор (CSV)
 * Ухаалаг тоолуур: POST /api/iot/meter (routes/iot.js)
 */
const db = require('../db');
const C = require('../lib/core');
const M = require('../lib/meters');
const { bad, forbid, notFound, int, month, isMonth } = require('../lib/util');

const pick = (x) => Object.fromEntries(M.PARTS.filter((k) => x[k] !== undefined).map((k) => [k, x[k]]));

async function unitOf(q, me, b, n) {
  if (me.role === 'resident') {
    if (!me.unit_id) throw bad('Таны бүртгэл айлтай холбогдоогүй байна');
    return (await q('select * from units where id = $1', [me.unit_id])).rows[0];
  }
  b = int(b, 1);
  n = int(n, 1);
  if (!b || !n) throw bad('Байр, тоот оруулна уу');
  const u = await C.unitByBN(q, me.cx_id, b, n);
  if (!u) throw notFound('Ийм айл алга');
  return u;
}

/** Айлын сүүлийн заалтууд (хэн, хэзээ, хаанаас) */
async function recent(q, unitId) {
  const { rows } = await q(
    `select part, month, value::float8 as value, source, by_name, read_at from meter_readings
     where unit_id = $1 order by month desc, part limit 24`,
    [unitId],
  );
  return rows;
}

const pub = (s) => ({ tariffs: s.tariffs, high: s.high, billWater: s.billWater, residentSubmit: s.residentSubmit });

module.exports = (on) => {
  on('GET', '/api/meters/summary', async (c) => {
    const me = await c.need();
    const cxRow = await C.getComplex(db.query, me.cx_id);
    const months = M.windowOf(month());
    const { buildings } = C.layoutOf(cxRow);
    return {
      month: month(),
      months,
      ...pub(C.settingsOf(cxRow).util),
      buildings: await M.summary(db.query, me.cx_id, months, buildings),
    };
  });

  on('GET', '/api/meters/building/:b', async (c) => {
    const me = await c.need('admin', 'staff');
    const b = int(c.params.b, 1);
    if (!b) throw bad('Байр буруу');
    const months = M.windowOf(month());
    const { rows: units } = await db.query(
      'select id, n, owner, tenant from units where cx_id = $1 and b = $2 and active order by n',
      [me.cx_id, b],
    );
    const S = await M.series(db.query, me.cx_id, months, units.map((u) => u.id));
    return {
      b,
      months,
      units: units.map((u) => {
        const s = S.get(u.id) || { val: {}, use: {}, last: {} };
        return { n: u.n, owner: me.role === 'admin' ? u.owner || u.tenant : '', val: s.val, use: s.use, last: s.last };
      }),
    };
  });

  on('GET', '/api/meters/unit', async (c) => {
    const me = await c.need();
    const u = await unitOf(db.query, me, c.query.b, c.query.n);
    const months = M.windowOf(month());
    const s = (await M.series(db.query, me.cx_id, months, [u.id])).get(u.id) || { val: {}, use: {}, last: {} };
    return { b: u.b, n: u.n, months, ...s, readings: await recent(db.query, u.id) };
  });

  on('POST', '/api/meters', async (c) => {
    const me = await c.need();
    const x = await c.json();
    const cur = month();
    const mon = x.month || cur;
    if (!isMonth(mon)) throw bad('Сар буруу (YYYY-MM)');
    if (mon > cur) throw bad('Ирээдүйн сарын заалт оруулахгүй');
    return db.tx(async (q) => {
      const cxRow = await C.getComplex(q, me.cx_id);
      if (me.role === 'resident') {
        if (!C.settingsOf(cxRow).util.residentSubmit) throw forbid('Заалтыг СӨХ бүртгэнэ');
        if (mon !== cur) throw forbid('Зөвхөн энэ сарын заалт илгээнэ');
      }
      const u = await unitOf(q, me, x.b, x.n);
      const saved = await M.save(q, me.cx_id, u, mon, pick(x), {
        source: me.role === 'resident' ? 'resident' : 'manual',
        by: me,
      });
      await C.audit(q, c, 'meter.save', 'unit', u.id, { month: mon, saved });
      await C.touch(q, me.cx_id);
      return { ok: true, msg: 'Заалт хадгалагдлаа', b: u.b, n: u.n, month: mon, saved };
    });
  });

  on('POST', '/api/meters/import', async (c) => {
    const me = await c.need('admin');
    const x = await c.json(4 * 1024 * 1024);
    const mon = x.month;
    if (!isMonth(mon)) throw bad('Сар буруу (YYYY-MM)');
    if (mon > month()) throw bad('Ирээдүйн сарын заалт оруулахгүй');
    if (!Array.isArray(x.rows) || !x.rows.length) throw bad('Мөр алга');
    if (x.rows.length > 5000) throw bad('Нэг удаад 5000 мөрөөс ихгүй');
    return db.tx(async (q) => {
      const { rows: units } = await q('select * from units where cx_id = $1 and active', [me.cx_id]);
      const by = new Map(units.map((u) => [u.b + '-' + u.n, u]));
      let saved = 0;
      const errors = [];
      for (const [i, r] of x.rows.entries()) {
        const u = by.get(int(r.b, 1) + '-' + int(r.n, 1));
        if (!u) {
          errors.push({ row: i + 1, msg: (r.b || '?') + '-р байр ' + (r.n || '?') + ' тоот олдсонгүй' });
          continue;
        }
        try {
          saved += (await M.save(q, me.cx_id, u, mon, pick(r), { source: 'import', by: me })).length;
        } catch (e) {
          if (!e.status) throw e; // SQL алдаа → бүгд буцна
          errors.push({ row: i + 1, msg: e.message });
        }
      }
      if (saved) {
        await C.audit(q, c, 'meter.import', 'complex', me.cx_id, { month: mon, saved, errors: errors.length });
        await C.touch(q, me.cx_id);
      }
      return { ok: true, saved, errors, msg: saved + ' заалт хадгалагдлаа' + (errors.length ? ' · ' + errors.length + ' алдаатай мөр' : '') };
    });
  });
};
