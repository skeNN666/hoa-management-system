/*
 * 11. Мэдэгдэл · realtime · cron
 *   POST /api/notifications/read             { ids? } (ids өгөхгүй бол бүгдийг)
 *   GET  /api/sync?since=<notif id>&ver=<client ver>
 *                                            { ver, notifs, unread, parts } — parts: энэ хэрэглэгчид хамаатай
 *                                            өөрчлөгдсөн хэсгүүд (['all'] = бүтнээр) → GET /api/boot?parts=…
 *   GET  /api/cron/daily                     Cloudflare Cron Trigger (Authorization: Bearer CRON_SECRET):
 *                                            нэхэмжлэл, сануулга, SLA, зогсоол, SMS, цэвэрлэгээ
 */
const db = require('../db');
const C = require('../lib/core');
const B = require('../lib/billing');
const R = require('../lib/requests');
const Cam = require('../lib/cameras');
const P = require('../lib/parking');
const { flush, isProd } = require('../lib/notify');
const { HttpError, int, safeEq } = require('../lib/util');

/** Хотхон бүрт 15 сек тутам нэг удаа: SLA, зогсоолын хугацаа (instance дотор) */
const last = new Map();
async function housekeep(cx) {
  const t = last.get(cx) || 0;
  if (Date.now() - t < 15000) return;
  last.set(cx, Date.now());
  const row = await C.getComplex(db.query, cx);
  await R.checkSla(db.query, row);
  await db.tx((q) => P.expire(q, row));
}

/** scope (lib/core.js touch) энэ хэрэглэгчид хамаатай эсэх */
const hits = (me, s) =>
  !(s.r || s.u || s.c || s.a) ||
  (s.r || []).includes(me.role) ||
  (!!me.unit_id && (s.u || []).includes(me.unit_id)) ||
  (me.role === 'staff' && (s.c || []).some((c) => (me.cats || []).includes(c))) ||
  (s.a || []).includes(me.id);

/** client-ийн ver-ээс хойшхи өөрчлөлтүүдээс энэ хэрэглэгчид хамаатай хэсгүүд */
async function partsFor(me, from, to) {
  if (!from || from >= to) return from > to ? ['all'] : [];
  if (to - from > 300) return ['all'];
  const { rows } = await db.query(
    'select scope from changes where cx_id = $1 and ver > $2 and ver <= $3',
    [me.cx_id, from, to],
  );
  if (rows.length < to - from) return ['all']; // бүртгэл дутуу (устгагдсан / migration-оос өмнөх)
  const P = new Set();
  for (const r of rows) {
    if (r.scope == null) return ['all'];
    for (const s of typeof r.scope === 'string' ? JSON.parse(r.scope) : r.scope)
      if (hits(me, s)) for (const p of s.p || ['all']) P.add(p);
  }
  return P.has('all') ? ['all'] : [...P];
}

async function snapshot(me, since) {
  const [v, n, u] = await Promise.all([
    db.query('select ver from complexes where id = $1', [me.cx_id]),
    db.query(
      'select id, kind, title, body, link, unread, created_at from notifications where account_id = $1 and id > $2 order by id desc limit 50',
      [me.id, since],
    ),
    db.query('select count(*) as n from notifications where account_id = $1 and unread', [me.id]),
  ]);
  return { ver: v.rows[0] ? v.rows[0].ver : 0, notifs: n.rows, unread: u.rows[0].n };
}

module.exports = (on) => {
  on('POST', '/api/notifications/read', async (c) => {
    const me = await c.need();
    const x = await c.json();
    const ids = Array.isArray(x.ids) ? x.ids.map(Number).filter(Number.isInteger) : null;
    await db.query(
      `update notifications set unread = false where account_id = $1 and unread ${ids ? 'and id in (select value from json_each($2))' : ''}`,
      ids ? [me.id, ids] : [me.id],
    );
    return { ok: true };
  });

  on('GET', '/api/sync', async (c) => {
    const me = await c.need();
    await housekeep(me.cx_id);
    const s = await snapshot(me, int(c.query.since, 0) || 0);
    if (c.query.ver !== undefined) s.parts = await partsFor(me, int(c.query.ver, 0) || 0, s.ver);
    return s;
  });

  on('GET', '/api/cron/daily', async (c) => {
    const secret = process.env.CRON_SECRET;
    const h = String(c.req.headers.authorization || '');
    if (secret ? !safeEq(h, 'Bearer ' + secret) : isProd())
      throw new HttpError(401, 'Unauthorized');
    const out = {};
    const { rows } = await db.query('select * from complexes order by id');
    for (const cx of rows) {
      try {
        const r = await B.daily(cx);
        const sla = await R.checkSla(db.query, cx);
        const park = await db.tx((q) => P.expire(q, cx));
        out[cx.id] = { invoices: r.invoices, before: r.before, after: r.after, sla, park };
      } catch (e) {
        console.error('cron', cx.id, e);
        out[cx.id] = { error: String(e.message || e) };
      }
    }
    const sms = await flush({ limit: 500 });
    // Cloudflare: DB-д үлдсэн хуучин зургуудыг R2 руу (өдөрт 200 хүртэл)
    const files = await C.moveFilesToR2(db.query, 200).catch((e) => ({
      error: String(e.message || e),
    }));
    // камерын холболтын төлөв (өдөр бүр, хамгийн удаан шалгагдсан 50)
    const cams = await db
      .query('select * from cameras where enabled order by checked_at nulls first limit 50')
      .then(({ rows }) => Promise.all(rows.map((r) => Cam.check(db.query, r))))
      .then((l) => ({ checked: l.length, online: l.filter((r) => r.status === 'online').length }))
      .catch((e) => ({ error: String(e.message || e) }));
    await db.query('delete from sessions where expires_at < now()');
    await db.query('delete from rate_limits where reset_at < now()');
    await db.query("delete from otps where expires_at < now('-1 day')");
    await db.query("delete from notifications where not unread and created_at < now('-180 days')");
    await db.query("delete from changes where at < now('-2 days')");
    return { ok: true, sms, files, cameras: cams, complexes: out };
  });
};
