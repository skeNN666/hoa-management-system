/*
 * 10. Санхүү ба ил тод тайлан (хотхоны бүх гишүүн харна, админ өөрчилнө)
 *   POST /api/finance/ledger             зарлага (админ) { cat, title, amount, vendor }
 *   POST /api/finance/obligations        төлөвлөсөн зардал (админ) { cat, title, amount, due }
 *   POST /api/finance/obligations/:id/pay   (админ) сангийн үлдэгдэл хүрэлцвэл
 *   POST /api/works                      хийсэн ажил (админ) { cat, title, location }
 *   POST /api/reports/:month/publish     (админ) сарын тайлан нийтлэх
 *   GET  /api/reports/:month             (админ, оршин суугч) сарын тайлангийн бүрэн өгөгдөл — PDF-д
 */
const db = require('../db');
const C = require('../lib/core');
const { notify } = require('../lib/notify');
const { bad, conflict, notFound, clean, int, amount, local, month, isMonth, monthLabel, money, next } = require('../lib/util');
const { summary } = require('./billing');

const EXP_CATS = ['Цалин', 'Цахилгаан', 'Ус', 'Засвар', 'Лифт', 'Харуул', 'Цэвэрлэгээ', 'Бусад'];
const WORK_CATS = ['Засвар', 'Лифт', 'Сантехник', 'Цахилгаан', 'Дулаан', 'Тохижилт', 'Бусад'];

/** Сангийн тооцоо (тухайн сар) */
async function fund(q, cxRow, mon) {
  const cx = cxRow.id;
  const s = C.settingsOf(cxRow).fund;
  const since = s.since || '0000-00';
  const prior = await q(
    `select
       (select coalesce(sum(amount), 0) from payments where cx_id = $1 and status = 'paid' and month >= $2 and month < $3) as inflow,
       (select coalesce(sum(amount), 0) from ledger where cx_id = $1 and month >= $2 and month < $3) as outflow`,
    [cx, since, mon],
  );
  const opening = Number(s.opening || 0) + prior.rows[0].inflow - prior.rows[0].outflow;
  const b = await summary(q, cx, mon);
  const spent = (await q('select coalesce(sum(amount), 0) as s from ledger where cx_id = $1 and month = $2', [cx, mon])).rows[0].s;
  const due = (await q('select coalesce(sum(amount), 0) as s from obligations where cx_id = $1 and paid_at is null', [cx])).rows[0].s;
  const balance = opening + b.collected - spent;
  return {
    month: mon,
    opening,
    collected: b.collected,
    billed: b.billed,
    rate: b.rate,
    spent,
    due,
    balance,
    short: Math.max(0, due - balance),
    cover: due ? Math.min(1, Math.max(0, balance / due)) : 1,
    debt: b.debt,
    debtors: b.debtors,
  };
}

module.exports = (on) => {
  on('POST', '/api/finance/ledger', async (c) => {
    const me = await c.need('admin');
    const x = await c.json();
    const title = clean(x.title || x.t, 200),
      amt = amount(x.amount || x.amt);
    if (!title || !(amt > 0)) throw bad('Юунд зарцуулсан, дүнгээ оруулна уу');
    if (amt > 2e9) throw bad('Дүн хэт их байна');
    const cat = EXP_CATS.includes(x.cat) ? x.cat : 'Бусад';
    return db.tx(async (q) => {
      const L = local();
      const code = 'EX-' + (await next(q, me.cx_id, 'exp', 301));
      const { rows } = await q(
        `insert into ledger (cx_id, code, month, date, cat, title, amount, vendor, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
        [me.cx_id, code, L.month, L.date, cat, title, amt, clean(x.vendor, 120) || '—', me.login],
      );
      await notify(q, me.cx_id, { role: 'resident' }, { kind: 'acc', title: 'СӨХ шинэ зарлага нийтэллээ', body: title + ' · ' + money(amt), link: 'report' });
      await C.audit(q, c, 'ledger.add', 'ledger', rows[0].id, { amt, title });
      await C.touch(q, me.cx_id);
      return { ok: true, msg: 'Зарлага нийтлэгдлээ', item: rows[0] };
    });
  });

  on('POST', '/api/finance/obligations', async (c) => {
    const me = await c.need('admin');
    const x = await c.json();
    const title = clean(x.title, 200),
      amt = amount(x.amount);
    if (!title || !(amt > 0)) throw bad('Нэр, дүнгээ оруулна уу');
    if (x.due && !/^\d{4}-\d{2}-\d{2}$/.test(x.due)) throw bad('Огноо буруу (YYYY-MM-DD)');
    const { rows } = await db.query(
      'insert into obligations (cx_id, cat, title, amount, due_date, created_by) values ($1, $2, $3, $4, $5, $6) returning *',
      [me.cx_id, EXP_CATS.includes(x.cat) ? x.cat : 'Бусад', title, amt, x.due || '', me.login],
    );
    await C.audit(db.query, c, 'obligation.add', 'obligation', rows[0].id, { amt });
    await C.touch(db.query, me.cx_id);
    return { ok: true, item: rows[0] };
  });
  on('POST', '/api/finance/obligations/:id/pay', async (c) => {
    const me = await c.need('admin');
    return db.tx(async (q) => {
      const cxRow = await C.getComplex(q, me.cx_id, true); // хотхоны мөрийг түгжинэ → зэрэг төлөхгүй
      const o = (await q('select * from obligations where id = $1 and cx_id = $2', [int(c.params.id, 1) || 0, me.cx_id])).rows[0];
      if (!o) throw notFound();
      if (o.paid_at) throw bad('Аль хэдийн төлөгдсөн');
      const f = await fund(q, cxRow, month());
      if (f.balance < o.amount) throw conflict('Сангийн үлдэгдэл хүрэлцэхгүй · өр барагдуулж байж төлөх боломжтой');
      const L = local();
      await q('update obligations set paid_at = now() where id = $1', [o.id]);
      const code = 'EX-' + (await next(q, me.cx_id, 'exp', 301));
      await q(
        `insert into ledger (cx_id, code, month, date, cat, title, amount, vendor, obligation_id, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, 'Төлөвлөсөн зардал', $8, $9)`,
        [me.cx_id, code, L.month, L.date, o.cat, o.title, o.amount, o.id, me.login],
      );
      await notify(q, me.cx_id, { role: 'resident' }, { kind: 'acc', title: 'СӨХ шинэ зарлага нийтэллээ', body: o.title + ' · ' + money(o.amount), link: 'report' });
      await C.audit(q, c, 'obligation.pay', 'obligation', o.id, { amt: o.amount });
      await C.touch(q, me.cx_id);
      return { ok: true, msg: 'Зардал төлөгдлөө' };
    });
  });

  on('POST', '/api/works', async (c) => {
    const me = await c.need('admin');
    const x = await c.json();
    const title = clean(x.title || x.t, 200);
    if (!title) throw bad('Юу хийснээ бичнэ үү');
    const cat = WORK_CATS.includes(x.cat) ? x.cat : 'Бусад';
    const location = clean(x.location || x.where, 120);
    return db.tx(async (q) => {
      const code = await C.logWork(q, me.cx_id, { cat, title, location, by: 'Удирдлага', source: 'admin' });
      await notify(q, me.cx_id, { role: 'resident' }, { kind: 'ok', title: 'Хийгдсэн ажил · ' + cat, body: title + (location ? ' · ' + location : ''), link: 'report' });
      await C.audit(q, c, 'work.add', 'work', code);
      await C.touch(q, me.cx_id);
      return { ok: true, code, msg: 'Ажил тайланд нэмэгдлээ' };
    });
  });

  on('POST', '/api/reports/:month/publish', async (c) => {
    const me = await c.need('admin');
    const mon = c.params.month;
    if (!isMonth(mon)) throw bad('Сар буруу');
    return db.tx(async (q) => {
      const f = await fund(q, await C.getComplex(q, me.cx_id, true), mon);
      const works = (await q('select count(*) as n from works where cx_id = $1 and month = $2', [me.cx_id, mon])).rows[0].n;
      const s = { ...f, works };
      await q(
        `insert into reports (cx_id, month, summary, published_by) values ($1, $2, $3, $4)
         on conflict (cx_id, month) do update set summary = excluded.summary, published_at = now(), published_by = excluded.published_by`,
        [me.cx_id, mon, JSON.stringify(s), me.login],
      );
      const n = await notify(q, me.cx_id, { role: 'resident' }, {
        kind: 'acc',
        title: monthLabel(mon) + 'ын тайлан нийтлэгдлээ',
        body: 'Зарлага ' + money(f.spent) + ' · хийсэн ажил ' + works,
        link: 'report',
      });
      await C.audit(q, c, 'report.publish', 'report', mon);
      await C.touch(q, me.cx_id);
      return { ok: true, msg: 'Тайлан нийтлэгдлээ · ' + n + ' оршин суугчид мэдэгдэл очлоо', summary: s };
    });
  });

  /* Сарын тайлангийн бүрэн өгөгдөл (PDF-д) — сан, зарлага, ажил, байр бүрийн төлөлт, хүсэлт, ус алдалт.
     Хувь хүний мэдээлэл (айл бүрийн өр, нэр) орохгүй тул оршин суугч ч татна. */
  on('GET', '/api/reports/:month', async (c) => {
    const me = await c.need('admin', 'resident');
    const mon = c.params.month;
    if (!isMonth(mon)) throw bad('Сар буруу');
    const q = db.query;
    const cx = me.cx_id;
    const cxRow = await C.getComplex(q, cx, true);
    const [f, lg, wk, bld, rq, rqCat, lk, pub] = await Promise.all([
      fund(q, cxRow, mon),
      q('select * from ledger where cx_id = $1 and month = $2 order by date, id', [cx, mon]),
      q('select * from works where cx_id = $1 and month = $2 order by date, id', [cx, mon]),
      q(
        `select u.b, count(*) as units, sum(case when i.status = 'paid' then 1 else 0 end) as paid,
           coalesce(sum(i.amount), 0) as billed, coalesce(sum(i.paid), 0) as collected
         from invoices i join units u on u.id = i.unit_id
         where i.cx_id = $1 and i.month = $2 and i.status <> 'void' group by u.b order by u.b`,
        [cx, mon],
      ),
      q(
        `select
           (select count(*) from requests where cx_id = $1 and substr(created_at, 1, 7) = $2) as created,
           (select count(*) from requests where cx_id = $1 and substr(resolved_at, 1, 7) = $2) as resolved,
           (select avg((julianday(resolved_at) - julianday(created_at)) * 24) from requests
              where cx_id = $1 and substr(resolved_at, 1, 7) = $2) as avg_h,
           (select count(*) from requests where cx_id = $1 and closed_at is null and status < 4
              and substr(created_at, 1, 7) <= $2) as open`,
        [cx, mon],
      ),
      q(
        `select cat, count(*) as n from requests where cx_id = $1 and substr(created_at, 1, 7) = $2
         group by cat order by n desc limit 6`,
        [cx, mon],
      ),
      q(
        `select count(*) as n, sum(case when status = 'fixed' then 1 else 0 end) as fixed
         from leaks where cx_id = $1 and substr(detected_at, 1, 7) = $2`,
        [cx, mon],
      ),
      q('select published_at, published_by from reports where cx_id = $1 and month = $2', [cx, mon]),
    ]);
    const r = rq.rows[0];
    return {
      month: mon,
      label: monthLabel(mon),
      complex: cxRow.name,
      published_at: pub.rows[0] ? pub.rows[0].published_at : null,
      fund: f,
      ledger: lg.rows.map((x) => ({ date: x.date, cat: x.cat, t: x.title, amt: x.amount, vendor: x.vendor })),
      works: wk.rows.map((x) => ({ date: x.date, cat: x.cat, t: x.title, where: x.location, by: x.by_name })),
      buildings: bld.rows.map((x) => ({
        b: x.b,
        units: x.units,
        paid: x.paid,
        billed: x.billed,
        collected: x.collected,
        rate: x.units ? x.paid / x.units : 0,
      })),
      requests: {
        created: r.created,
        resolved: r.resolved,
        open: r.open,
        avg_h: r.avg_h == null ? null : Math.round(r.avg_h * 10) / 10,
        cats: rqCat.rows.map((x) => [x.cat, x.n]),
      },
      leaks: { n: lk.rows[0].n || 0, fixed: lk.rows[0].fixed || 0 },
    };
  });
};

module.exports.fund = fund;
