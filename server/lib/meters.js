/*
 * Ус · дулаан · цахилгааны тоолуур: заалт хадгалах, сарын хэрэглээ тооцох.
 *   Заалт (value) — хуримтлагдсан тоо. Сарын хэрэглээ = тухайн сарын заалт − түүнээс өмнөх хамгийн
 *   сүүлийн заалт. Өмнө нь заалт байхгүй бол (анхны заалт) хэрэглээ тооцохгүй.
 *
 *   series(q, cx, months, unitIds?)  → Map(unit_id → { val, use, last })  (months дахь сар бүрээр)
 *   save(q, cx, unit, month, values, { source, by })  → [{ part, value, use }]
 *   usage(q, cx, month, parts)       → Map(unit_id → { <part>: хэрэглээ })   (нэхэмжлэлд)
 *   summary(q, cx, cur, buildings)   → байр бүрийн сар бүрийн нийт хэрэглээ
 */
const { bad, addMonths, isMonth } = require('./util');

const PARTS = ['cold', 'hot', 'gcal', 'kwh'];
const KINDS = { water: ['cold', 'hot'], heat: ['gcal'], elec: ['kwh'] };
const LABEL = { cold: 'Хүйтэн ус', hot: 'Халуун ус', gcal: 'Дулаан', kwh: 'Цахилгаан' };
const MAX = 1e9;
const r3 = (x) => Math.round(x * 1000) / 1000;

/** cur-ээр төгссөн сүүлийн n сар */
const windowOf = (cur, n = 6) => Array.from({ length: n }, (_, i) => addMonths(cur, i - n + 1));

const blank = (len) => Object.fromEntries(PARTS.map((p) => [p, Array(len).fill(null)]));

async function series(q, cx, months, unitIds) {
  const first = months[0],
    lastM = months[months.length - 1];
  const p = [cx, first];
  const uw = unitIds ? ' and unit_id in (select value from json_each($' + p.push(unitIds) + '))' : '';
  const [cur, base] = await Promise.all([
    q(
      `select unit_id, part, month, value as v from meter_readings
       where cx_id = $1 and month >= $2 and month <= $${p.length + 1}${uw}`,
      [...p, lastM],
    ),
    q(
      `select unit_id, part, month, v from (
         select unit_id, part, month, value as v,
           row_number() over (partition by unit_id, part order by month desc) as rn
         from meter_readings where cx_id = $1 and month < $2${uw}) where rn = 1`,
      p,
    ),
  ]);
  const idx = new Map(months.map((m, i) => [m, i]));
  const out = new Map();
  const get = (id) => {
    let o = out.get(id);
    if (!o) out.set(id, (o = { val: blank(months.length), base: {}, use: null, last: {} }));
    return o;
  };
  for (const r of base.rows) get(r.unit_id).base[r.part] = { v: r.v, m: r.month };
  for (const r of cur.rows) get(r.unit_id).val[r.part][idx.get(r.month)] = r.v;
  for (const o of out.values()) {
    o.use = blank(months.length);
    for (const part of PARTS) {
      let prev = o.base[part] || null;
      o.val[part].forEach((v, i) => {
        if (v == null) return;
        if (prev) o.use[part][i] = r3(v - prev.v);
        prev = { v, m: months[i] };
      });
      if (prev) o.last[part] = prev;
    }
    delete o.base;
  }
  return out;
}

/** Нэг айлын нэг сарын заалт(ууд)-ыг хадгална. Өмнөх сарынхаас бага, дараагийн сарынхаас их байж болохгүй. */
async function save(q, cx, unit, month, values, { source = 'manual', by = null } = {}) {
  if (!isMonth(month)) throw bad('Сар буруу (YYYY-MM)');
  const parts = PARTS.filter((k) => values[k] !== undefined && values[k] !== null && values[k] !== '');
  if (!parts.length) throw bad('Дор хаяж нэг заалт оруулна уу');
  const where = unit.b + '-р байр ' + unit.n + ' тоот';
  const out = [];
  for (const part of parts) {
    const v = Number(String(values[part]).replace(',', '.').replace(/\s/g, ''));
    if (!Number.isFinite(v) || v < 0 || v > MAX) throw bad(where + ' · ' + LABEL[part] + ': заалт буруу');
    const [prev, nxt] = await Promise.all([
      q(
        'select month, value as v from meter_readings where unit_id = $1 and part = $2 and month < $3 order by month desc limit 1',
        [unit.id, part, month],
      ),
      q(
        'select month, value as v from meter_readings where unit_id = $1 and part = $2 and month > $3 order by month limit 1',
        [unit.id, part, month],
      ),
    ]);
    const pv = prev.rows[0],
      nx = nxt.rows[0];
    if (pv && v < pv.v)
      throw bad(where + ' · ' + LABEL[part] + ': ' + v + ' нь өмнөх заалтаас (' + pv.month + ' · ' + pv.v + ') бага байна');
    if (nx && v > nx.v)
      throw bad(where + ' · ' + LABEL[part] + ': ' + v + ' нь дараагийн заалтаас (' + nx.month + ' · ' + nx.v + ') их байна');
    await q(
      `insert into meter_readings (cx_id, unit_id, part, month, value, source, by_id, by_name)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (unit_id, part, month) do update set value = excluded.value, source = excluded.source,
         by_id = excluded.by_id, by_name = excluded.by_name, read_at = now()`,
      [cx, unit.id, part, month, v, source, by ? by.id : null, by ? by.name : ''],
    );
    out.push({ part, value: v, use: pv ? r3(v - pv.v) : null });
  }
  return out;
}

/** Тухайн сарын айл бүрийн хэрэглээ (өмнөх заалттай айлууд л) */
async function usage(q, cx, month, parts = PARTS) {
  const { rows } = await q(
    `select unit_id, part, use from (
       select r.unit_id, r.part, r.value - (select x.value from meter_readings x
           where x.unit_id = r.unit_id and x.part = r.part and x.month < r.month
           order by x.month desc limit 1) as use
       from meter_readings r
       where r.cx_id = $1 and r.month = $2 and r.part in (select value from json_each($3)))
     where use is not null`,
    [cx, month, parts],
  );
  const out = new Map();
  for (const r of rows) {
    const o = out.get(r.unit_id) || {};
    o[r.part] = r3(r.use);
    out.set(r.unit_id, o);
  }
  return out;
}

/** Байр бүрийн сар бүрийн нийт хэрэглээ, заалт өгсөн айлын тоо */
async function summary(q, cx, months, buildings) {
  const { rows: units } = await q('select id, b from units where cx_id = $1 and active', [cx]);
  const S = await series(q, cx, months);
  const by = new Map(
    buildings.map((B) => [B.n, { b: B.n, units: 0, read: Array(months.length).fill(0), use: blank(months.length) }]),
  );
  for (const u of units) {
    const o = by.get(u.b);
    if (!o) continue;
    o.units++;
    const s = S.get(u.id);
    if (!s) continue;
    months.forEach((_, i) => {
      let any = false;
      for (const part of PARTS) {
        if (s.val[part][i] != null) any = true; // заалт өгсөн (анхных ч байсан)
        const x = s.use[part][i];
        if (x != null) o.use[part][i] = r3((o.use[part][i] || 0) + x);
      }
      if (any) o.read[i]++;
    });
  }
  return [...by.values()];
}

module.exports = { PARTS, KINDS, LABEL, windowOf, series, save, usage, summary };
