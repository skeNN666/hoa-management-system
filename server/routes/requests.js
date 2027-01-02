/*
 * 6. Засварын хүсэлт · ажилтан
 *   POST /api/requests                 { title, cat, priority, descr, b?, n? } (оршин суугч → өөрийн айл)
 *   POST /api/requests/:id/take        (ажилтан) хүлээж авах
 *   POST /api/requests/:id/assign      (админ) { staff_id }
 *   POST /api/requests/:id/status      { status, note }
 *   POST /api/requests/:id/photos?kind=before|after   body = зураг
 *   GET  /api/requests?scope=closed|done|all&q=&page=&limit=   архив (хаагдсан / дууссан), эрхээр шүүгдэнэ
 *   GET  /api/requests/:id             дэлгэрэнгүй: үйл явдал, өмнө/дараах зураг, эрх (can)
 *   POST /api/requests/:id/close       { kind?: 'completed'|'cancelled', note } (админ, өөрийн айлын оршин суугч)
 *   POST /api/requests/:id/reopen      { note } (админ)
 *   POST /api/requests/:id/close-dups  (админ) нэг айлын ижил гарчигтай нээлттэй хүсэлтүүдийг «давхардсан» гэж хаана
 *   POST /api/requests  оршин суугч ижил ангиллаар нээлттэй хүсэлттэй бол 409 (force: true — тэгсэн ч илгээх)
 */
const db = require('../db');
const C = require('../lib/core');
const R = require('../lib/requests');
const { notify } = require('../lib/notify');
const { bad, notFound, forbid, conflict, clean, int } = require('../lib/util');

const CATS = [
  'Лифт',
  'Сантехник',
  'Цахилгаан',
  'Дулаан',
  'Засвар',
  'Ариун цэвэр',
  'Харуул',
  'Цэвэрлэгээ',
  'Тохижилт',
  'Бусад',
];
const PRI = ['LOW', 'MED', 'HIGH'];

/** Хүсэлтийг харах эрх */
function canSee(me, r) {
  if (me.role === 'admin') return true;
  if (me.role === 'resident') return r.unit_id && r.unit_id === me.unit_id;
  return (
    r.assignee_id === me.id ||
    (r.status === 0 && !r.closed_at && (!me.cats.length || me.cats.includes(r.cat)))
  );
}
async function load(q, me, id, lock) {
  const { rows } = await q('select * from requests where id = $1 and cx_id = $2', [
    int(id, 1) || 0,
    me.cx_id,
  ]);
  if (!rows[0] || !canSee(me, rows[0])) throw notFound('Хүсэлт олдсонгүй');
  return rows[0];
}

module.exports = (on) => {
  on('POST', '/api/requests', async (c) => {
    const me = await c.need();
    const x = await c.json();
    const title = clean(x.title, 140);
    if (title.length < 3) throw bad('Гарчгаа бичнэ үү');
    const cat = CATS.includes(x.cat) ? x.cat : 'Бусад';
    const priority = PRI.includes(x.priority || x.p) ? x.priority || x.p : 'MED';
    return db.tx(async (q) => {
      let unit = null;
      if (me.role === 'resident') {
        if (!me.unit_id) throw bad('Таны бүртгэл айлтай холбогдоогүй байна');
        unit = (await q('select * from units where id = $1', [me.unit_id])).rows[0];
        // давхардлаас сэргийлэх: ижил ангиллаар нээлттэй хүсэлт байвал анхааруулна (force — тэгсэн ч илгээх)
        if (!x.force) {
          const { rows } = await q(
            `select code, title from requests where unit_id = $1 and cat = $2
               and closed_at is null and status < 4 order by created_at desc limit 1`,
            [me.unit_id, cat],
          );
          if (rows[0])
            throw conflict(
              'Танд энэ асуудлаар нээлттэй хүсэлт байна: ' + rows[0].code + ' · ' + rows[0].title,
            );
        }
      } else if (x.b && x.n) {
        unit = await C.unitByBN(q, me.cx_id, int(x.b, 1), int(x.n, 1));
        if (!unit) throw bad('Ийм айл алга');
      }
      const r = await R.create(q, me.cx_id, {
        title,
        cat,
        priority,
        descr: clean(x.descr || x.desc, 2000),
        unit,
        source: me.role,
        by: me,
      });
      await C.audit(q, c, 'request.create', 'request', r.id, { code: r.code });
      return { ...r, photos: 0 };
    });
  });

  on('POST', '/api/requests/:id/take', async (c) => {
    const me = await c.need('staff');
    return db.tx(async (q) => {
      const r = await load(q, me, c.params.id, true);
      if (r.status !== 0) throw bad('Энэ хүсэлтийг аль хэдийн хүлээж авсан байна');
      return R.assign(q, r, me, me);
    });
  });

  on('POST', '/api/requests/:id/assign', async (c) => {
    const me = await c.need('admin');
    const x = await c.json();
    return db.tx(async (q) => {
      const r = await load(q, me, c.params.id, true);
      const { rows } = await q(
        "select * from accounts where id = $1 and cx_id = $2 and role = 'staff' and status = 'active'",
        [x.staff_id, me.cx_id],
      );
      if (!rows[0]) throw bad('Ажилтан олдсонгүй');
      const out = await R.assign(q, r, rows[0], me);
      await C.audit(q, c, 'request.assign', 'request', r.id, { staff: rows[0].login });
      return out;
    });
  });

  on('POST', '/api/requests/:id/status', async (c) => {
    const me = await c.need('admin', 'staff');
    const x = await c.json();
    return db.tx(async (q) => {
      const r = await load(q, me, c.params.id, true);
      const out = await R.setStatus(q, r, int(x.status, 0, 4), me, clean(x.note, 300));
      await C.audit(q, c, 'request.status', 'request', r.id, { status: out.status });
      return out;
    });
  });

  on('POST', '/api/requests/:id/photos', async (c) => {
    const me = await c.need();
    const kind = c.query.kind === 'after' ? 'after' : 'before';
    const buf = await c.raw(C.MAX_FILE + 1);
    return db.tx(async (q) => {
      const r = await load(q, me, c.params.id, true);
      const block = R.photoBlock(me, r, kind);
      if (block) throw (me.role === 'admin' || r.closed_at || r.status === 4 ? bad : forbid)(block);
      const { rows } = await q('select count(*) as n from request_photos where request_id = $1', [
        r.id,
      ]);
      if (rows[0].n >= R.MAX_PHOTOS) throw bad('Нэг хүсэлтэд ' + R.MAX_PHOTOS + ' хүртэл зураг');
      const f = await C.saveFile(q, me.cx_id, buf, me.login, false);
      await q(
        'insert into request_photos (request_id, file_id, kind, by_id) values ($1, $2, $3, $4)',
        [r.id, f.id, kind, me.id],
      );
      if (kind === 'after' && r.status === 4 && r.unit_id)
        await notify(
          q,
          me.cx_id,
          { unit: r.unit_id },
          {
            kind: 'acc',
            title: 'Засварын дараах зураг нэмэгдлээ',
            body: r.code + ' · ' + r.title,
          },
        );
      await C.touch(q, me.cx_id, C.reqScope(r));
      return { ok: true, url: f.url, kind };
    });
  });

  /* ---------- архив, дэлгэрэнгүй, хаах ---------- */
  on('GET', '/api/requests', async (c) => {
    const me = await c.need();
    const scope = ['closed', 'done', 'all'].includes(c.query.scope) ? c.query.scope : 'closed';
    const limit = int(c.query.limit, 1, 50) || 20;
    const page = int(c.query.page, 1, 10000) || 1;
    const p = [me.cx_id];
    let w = 'r.cx_id = $1';
    if (scope === 'closed') w += ' and r.closed_at is not null';
    if (scope === 'done') w += ' and (r.closed_at is not null or r.status = 4)';
    if (me.role === 'resident') w += ' and r.unit_id = $' + p.push(me.unit_id || 0);
    if (me.role === 'staff') w += ' and r.assignee_id = $' + p.push(me.id);
    // SQLite-ийн lower()/LIKE зөвхөн латин үсгийг ялгалгүй харьцуулдаг тул кирилл үсгийн
    // хувилбаруудыг (жижиг, Том эхтэй, ТОМ) тус тусад нь хайна
    const term = clean(c.query.q, 80).replace(/[%_]/g, '');
    if (term) {
      const lo = term.toLowerCase();
      const vars = [
        ...new Set([term, lo, lo.charAt(0).toUpperCase() + lo.slice(1), term.toUpperCase()]),
      ];
      const cols = ['r.code', 'r.title', 'r.cat', 'r.assignee_name', "(r.b || '-' || r.n)"];
      const ors = vars.map((v) => {
        const i = p.push('%' + v + '%');
        return cols.map((col) => col + ' like $' + i).join(' or ');
      });
      w += ' and (' + ors.join(' or ') + ')';
    }
    if (c.query.cat && CATS.includes(c.query.cat)) w += ' and r.cat = $' + p.push(c.query.cat);
    if (c.query.kind === 'completed' || c.query.kind === 'cancelled')
      w += ' and r.close_kind = $' + p.push(c.query.kind);
    const total = (await db.query('select count(*) as n from requests r where ' + w, p)).rows[0].n;
    const { rows } = await db.query(
      `select r.*, (select count(*) from request_photos x where x.request_id = r.id) as photos,
         (select count(*) from request_photos x where x.request_id = r.id and x.kind = 'after') as after_photos
       from requests r where ${w}
       order by coalesce(r.closed_at, r.resolved_at, r.status_at) desc, r.id desc
       limit ${limit} offset ${(page - 1) * limit}`,
      p,
    );
    return {
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      items: rows.map((r) => ({
        id: r.id,
        code: r.code,
        title: r.title,
        cat: r.cat,
        priority: r.priority,
        b: r.b,
        n: r.n,
        status: r.status,
        statusName: R.STATUS[r.status],
        assignee: r.assignee_name || '',
        created_at: r.created_at,
        resolved_at: r.resolved_at,
        closed_at: r.closed_at,
        closed_by: r.closed_by_name || '',
        close_kind: r.close_kind,
        photos: r.photos,
        after_photos: r.after_photos,
      })),
    };
  });

  on('GET', '/api/requests/:id', async (c) => {
    const me = await c.need();
    const r = await load(db.query, me, c.params.id);
    return R.detail(db.query, me, r);
  });

  on('POST', '/api/requests/:id/close', async (c) => {
    const me = await c.need('admin', 'resident');
    const x = await c.json();
    return db.tx(async (q) => {
      const r = await load(q, me, c.params.id, true);
      const out = await R.close(q, r, me, x.kind, clean(x.note, 300));
      await C.audit(q, c, 'request.close', 'request', r.id, {
        kind: out.close_kind,
        status: out.status,
      });
      return R.detail(q, me, out);
    });
  });

  on('POST', '/api/requests/:id/close-dups', async (c) => {
    const me = await c.need('admin');
    return db.tx(async (q) => {
      const r = await load(q, me, c.params.id, true);
      const n = await R.closeDups(q, r, me);
      await C.audit(q, c, 'request.close_dups', 'request', r.id, { n });
      return { ...(await R.detail(q, me, r)), closedDups: n };
    });
  });

  on('POST', '/api/requests/:id/reopen', async (c) => {
    const me = await c.need('admin');
    const x = await c.json();
    return db.tx(async (q) => {
      const r = await load(q, me, c.params.id, true);
      const out = await R.reopen(q, r, me, clean(x.note, 300));
      await C.audit(q, c, 'request.reopen', 'request', r.id, { status: out.status });
      return R.detail(q, me, out);
    });
  });
};
