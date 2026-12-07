/*
 * Туршилтын горим (IoT симулятор) — server дотор ажилладаг хуурамч мэдрэгчүүд.
 *
 * Терминал хэрэггүй: админ «Хянах самбар → Туршилтын горим → Нээх» дармагц
 *   • Cloudflare дээр  — LiveHub (Durable Object)-ийн alarm 3 сек тутам tick() дуудна
 *   • Локал Node дээр  — server/routes/sim.js-ийн setInterval
 * Өөрчлөлт бүр C.touch() → LiveHub → WebSocket {type:'sync'} → бүх browser шууд шинэчлэгдэнэ.
 *
 * Жинхэнэ мэдрэгчтэй ижил server логикийг (P.sensor, openLeak, markClosed, M.save) ашиглана.
 * Ялгаа: SMS хэзээ ч илгээхгүй (outbox-ыг цэвэрлэнэ), мэдэгдэлд «(туршилт)» гэж бичигдэнэ.
 *
 *   tick(cx, st) → st   (st: { n, count, last, pending: [{ id, at }] } — дараагийн tick-д дамжина)
 */
const db = require('../db');
const C = require('./core');
const P = require('./parking');
const M = require('./meters');
const { notify } = require('./notify');
const { month } = require('./util');

let iotMod = null;
const iot = () => iotMod || (iotMod = require('../routes/iot')); // openLeak, markClosed

const TICK_MS = 3000;
const LEAK_EVERY = 15; // 15 tick ≈ 45 сек тутам ус алдалт
const ROOMS = ['Угаалгын өрөө', 'Гал тогоо', 'Бойлер'];
const LETTERS = 'АБВГДЕЖЗИКЛМНОӨПРСТУҮХ';
const rand = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rand(a.length)];
const plate = () => String(1000 + rand(9000)) + ' УБ' + pick(LETTERS) + pick(LETTERS);
const r3 = (x) => Math.round(x * 1000) / 1000;

/** Туршилтын үйл явдал SMS илгээхгүй: энэ гүйлгээнд outbox-д нэмэгдсэнийг устгана */
async function noSms(q, cx, fn) {
  const before = (await q('select coalesce(max(id), 0) as m from outbox')).rows[0].m;
  const r = await fn();
  await q('delete from outbox where cx_id = $1 and id > $2', [cx, before]);
  return r;
}

async function slotEvent(q, cxRow) {
  const { rows } = await q(
    `select s.id, s.state from slots s
     where s.cx_id = $1 and s.active and s.state in (0, 1, 2) and s.sensor <> 'off'
       and not exists (select 1 from slot_rentals r where r.cx_id = s.cx_id and r.slot_id = s.id and r.end_at is null)
     order by random() limit 1`,
    [cxRow.id],
  );
  const s = rows[0];
  if (!s) return null;
  const occupied = s.state === 0;
  await P.sensor(q, cxRow, s.id, {
    occupied,
    plate: occupied ? plate() : undefined,
    battery: 60 + rand(40),
  });
  return 'Зогсоол ' + s.id + (occupied ? ': машин орлоо' : ': сул боллоо');
}

async function meterEvent(q, cx) {
  const u = (
    await q('select * from units where cx_id = $1 and active order by random() limit 1', [cx])
  ).rows[0];
  if (!u) return null;
  const last = async (part, base) => {
    const r = await q(
      'select value from meter_readings where unit_id = $1 and part = $2 order by month desc, id desc limit 1',
      [u.id, part],
    );
    return r.rows[0] ? Number(r.rows[0].value) : base;
  };
  const vals = {
    cold: r3((await last('cold', 100 + rand(200))) + 0.05 + Math.random() * 0.2),
    hot: r3((await last('hot', 50 + rand(100))) + 0.02 + Math.random() * 0.1),
    kwh: r3((await last('kwh', 2000 + rand(3000))) + 0.5 + Math.random() * 2),
  };
  await M.save(q, cx, u, month(), vals, {
    source: 'device',
    by: { id: null, name: 'Туршилтын тоолуур' },
  });
  await C.touch(q, cx);
  return 'Тоолуур ' + u.b + '-' + u.n + ': заалт шинэчлэгдлээ';
}

async function lightEvent(q, cx) {
  const on = (
    await q(
      "select id, loc from lights where cx_id = $1 and status = 'on' order by random() limit 1",
      [cx],
    )
  ).rows[0];
  if (!on) {
    // бүх гэрэл унтарсан → нэгийг нь «засагдсан» болгоод дараагийн удаа дахин унтраана
    await q(
      "update lights set status = 'on', updated_at = now() where cx_id = $1 and id = (select id from lights where cx_id = $1 and status = 'off' order by random() limit 1)",
      [cx],
    );
    await C.touch(q, cx);
    return 'Гэрэл засагдлаа';
  }
  await q("update lights set status = 'off', updated_at = now() where cx_id = $1 and id = $2", [
    cx,
    on.id,
  ]);
  await notify(
    q,
    cx,
    { role: 'admin' },
    {
      kind: 'warn',
      title: 'Гэрэл асахгүй байна · ' + on.id,
      body: on.loc + ' · мэдрэгч илрүүлэв (туршилт)',
      link: 'map',
    },
  );
  await C.touch(q, cx);
  return 'Гэрэл ' + on.id + ' унтарлаа';
}

async function leakEvent(q, cxRow, st) {
  const cx = cxRow.id;
  const u = (
    await q(
      `select b, n from units u where u.cx_id = $1 and u.active
         and not exists (select 1 from leaks l where l.unit_id = u.id and l.status <> 'fixed')
       order by random() limit 1`,
      [cx],
    )
  ).rows[0];
  if (!u) return null;
  const r = await noSms(q, cx, () =>
    iot().openLeak(q, cxRow, { b: u.b, n: u.n, room: pick(ROOMS), by: { name: 'мэдрэгч (туршилт)' } }),
  );
  if (!r.dup) st.pending.push({ id: r.leak.id, at: st.n + 1 }); // дараагийн tick-д хавхлага хаагдана
  return 'Ус алдалт: ' + u.b + '-р байр ' + u.n + ' тоот';
}

/** Нэг алхам. Алдаа гарвал дараагийн tick-д үргэлжилнэ. */
async function tick(cx, st) {
  st = st || {};
  st.n = (st.n || 0) + 1;
  st.pending = st.pending || [];
  const log = [];
  await db.tx(async (q) => {
    const cxRow = await C.getComplex(q, cx);
    if (!cxRow) throw new Error('Хотхон олдсонгүй: ' + cx);
    // 1) хүлээгдэж буй ус алдалтын хавхлагыг хаана (жинхэнэ хавхлага ~3 сек)
    const due = st.pending.filter((p) => p.at <= st.n);
    st.pending = st.pending.filter((p) => p.at > st.n);
    for (const p of due)
      if (await iot().markClosed(q, cx, p.id, 'автоматаар (туршилт)')) log.push('Хавхлага хаагдлаа');
    // 2) ус алдалт
    if (st.n % LEAK_EVERY === 2) log.push(await leakEvent(q, cxRow, st));
    // 3) жирийн үйл явдал: зогсоол 6 · тоолуур 3 · гэрэл 1
    const x = rand(10);
    log.push(
      x < 6 ? await slotEvent(q, cxRow) : x < 9 ? await meterEvent(q, cx) : await lightEvent(q, cx),
    );
  });
  st.last = log.filter(Boolean).join(' · ');
  st.count = (st.count || 0) + log.filter(Boolean).length;
  return st;
}

module.exports = { tick, TICK_MS };
