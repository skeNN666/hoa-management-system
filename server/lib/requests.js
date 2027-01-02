/*
 * Засварын хүсэлтийн гол логик (оршин суугч, гэрэл, ус алдалт — бүгд үүгээр дамжина).
 * Төлөв: 0 Шинэ → 1 Хүлээн авсан → 2 Хийгдэж буй ⇄ 3 Хүлээгдэж буй → 4 Шийдэгдсэн
 * Шийдэгдсэн болгоход «дараах» зураг заавал. Шийдэгдвэл хийсэн ажлын тайланд бүртгэгдэнэ.
 *
 * Хаах (closed_at): төлөвөөс тусдаа. Хаагдсан хүсэлт зөвхөн уншигдана (архив).
 *   • админ — хэзээ ч хаана: 'completed' (шийдэгдээгүй бол шийдэгдсэн болгоно) эсвэл 'cancelled'
 *   • оршин суугч — зөвхөн өөрийн айлын: шийдэгдсэн (4) бол баталгаажуулж хаана, шинэ (0) бол цуцална
 *   • ажилтан — хаах эрхгүй
 *   • дахин нээх — зөвхөн админ
 *   • админ шийдэгдээгүйг «дууссан» гэж хаахад мөн «дараах» зураг заавал
 *   • давхардал (нэг айл, ижил гарчиг) — админ нэг дор «цуцалсан · давхардсан» болгоно
 */
const C = require('./core');
const { notify } = require('./notify');
const { next, bad, conflict, forbid } = require('./util');

const STATUS = ['Шинэ', 'Хүлээн авсан', 'Хийгдэж буй', 'Хүлээгдэж буй', 'Шийдэгдсэн'];
// staff (хариуцагч) хийж болох шилжилт; админ 0-оос бусад руу чөлөөтэй
const FLOW = { 1: [2, 3], 2: [3, 4], 3: [2, 4] };

const event = (q, id, status, by, note) =>
  q(
    'insert into request_events (request_id, status, note, by_id, by_name) values ($1, $2, $3, $4, $5)',
    [id, status, note || '', by ? by.id : null, by ? by.name : 'Систем'],
  );

/** Шинэ хүсэлт → мөр. x: { title, cat, priority, descr, unit, source, ref, by, assignee } */
async function create(q, cx, x) {
  const code = 'REQ-' + (await next(q, cx, 'req', 1052));
  const a = x.assignee || null;
  const { rows } = await q(
    `insert into requests (cx_id, code, unit_id, b, n, title, cat, priority, descr, source, ref,
       created_by, status, assignee_id, assignee_name)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) returning *`,
    [
      cx,
      code,
      x.unit ? x.unit.id : null,
      x.unit ? x.unit.b : x.b || null,
      x.unit ? x.unit.n : x.n || null,
      x.title,
      x.cat,
      x.priority || 'MED',
      x.descr || '',
      x.source || 'resident',
      x.ref || '',
      x.by ? x.by.id : null,
      a ? 1 : 0,
      a ? a.id : null,
      a ? a.name : '',
    ],
  );
  const r = rows[0];
  await event(q, r.id, 0, x.by, 'Үүсгэв');
  if (a) await event(q, r.id, 1, null, 'Автоматаар оноов · ' + a.name);
  const where = r.b ? C.unitLabel(r.b, r.n) : x.where || '';
  await notify(
    q,
    cx,
    { role: 'admin' },
    {
      kind: 'acc',
      title: 'Шинэ хүсэлт · ' + r.cat,
      body: code + ' · ' + r.title,
      link: 'requests',
    },
  );
  if (a)
    await notify(
      q,
      cx,
      { account: a.id },
      {
        kind: 'acc',
        title: 'Танд даалгавар оноогдлоо',
        body: code + ' · ' + r.title + (where ? ' · ' + where : ''),
        link: 'tasks',
      },
    );
  else
    await notify(
      q,
      cx,
      { role: 'staff', cat: r.cat },
      {
        kind: 'acc',
        title: 'Шинэ хүсэлт ирлээ · ' + r.cat,
        body: code + ' · ' + r.title + (where ? ' · ' + where : ''),
        link: 'pool',
      },
    );
  await C.touch(q, cx, C.reqScope(r));
  return r;
}

/** Ажилтан хүлээж авах / админ оноох (зэрэг дарвал зөвхөн нэг нь авна) */
async function assign(q, req, staff, by) {
  const { rows } = await q(
    `update requests set status = 1, assignee_id = $2, assignee_name = $3, status_at = now()
     where id = $1 and (status = 0 or $4) and status < 4 and closed_at is null returning *`,
    [req.id, staff.id, staff.name, by.role === 'admin'],
  );
  if (!rows[0]) throw conflict('Энэ хүсэлтийг өөр ажилтан аль хэдийн хүлээж авсан');
  const r = rows[0];
  await event(q, r.id, 1, by, by.id === staff.id ? 'Хүлээн авав' : 'Оноов · ' + staff.name);
  if (r.unit_id)
    await notify(
      q,
      r.cx_id,
      { unit: r.unit_id },
      { kind: 'acc', title: 'Хүсэлтийг хүлээн авлаа', body: r.code + ' · ' + staff.name },
    );
  if (by.id !== staff.id)
    await notify(
      q,
      r.cx_id,
      { account: staff.id },
      {
        kind: 'acc',
        title: 'Танд даалгавар оноогдлоо',
        body: r.code + ' · ' + r.title,
        link: 'tasks',
      },
    );
  await C.touch(q, r.cx_id, C.reqScope(r, req));
  return r;
}

/** Төлөв солих (шалгалт, мэдэгдэл, шийдэгдсэн үеийн үр дагавар) */
async function setStatus(q, req, status, by, note) {
  if (!(status >= 1 && status <= 4)) throw bad('Буруу төлөв');
  if (by.role === 'staff') {
    if (req.assignee_id !== by.id) throw bad('Энэ хүсэлт танд оноогдоогүй байна');
    if (!(FLOW[req.status] || []).includes(status))
      throw bad(STATUS[req.status] + ' → ' + STATUS[status] + ' шилжих боломжгүй');
  } else if (by.role !== 'admin') throw bad('Эрх хүрэхгүй');
  if (req.closed_at) throw bad('Хаагдсан хүсэлтийг өөрчлөхгүй');
  if (req.status === 4) throw bad('Шийдэгдсэн хүсэлтийг өөрчлөхгүй');
  if (status === 1 && !req.assignee_id) throw bad('Эхлээд ажилтан ононо уу');
  if (status === 4) {
    const { rows } = await q(
      "select count(*) as n from request_photos where request_id = $1 and kind = 'after'",
      [req.id],
    );
    if (!rows[0].n) throw bad('Шийдсэн ажлынхаа зургийг оруулсны дараа батална');
  }
  const { rows } = await q(
    `update requests set status = $2, status_at = now(),
       resolved_at = case when $2 = 4 then now() else null end
     where id = $1 and status = $3 and closed_at is null returning *`,
    [req.id, status, req.status],
  );
  if (!rows[0]) throw conflict('Хүсэлтийн төлөв өөрчлөгдсөн байна — дахин ачаална уу');
  const r = rows[0];
  await event(q, r.id, status, by, note);
  const who = r.assignee_name || by.name;
  if (status === 2)
    await notify(
      q,
      r.cx_id,
      { role: 'admin' },
      {
        kind: 'acc',
        title: 'Ажил эхэллээ · ' + r.cat,
        body: r.code + ' · ' + r.title + ' · ' + who,
      },
    );
  if (r.unit_id && status !== 4)
    await notify(
      q,
      r.cx_id,
      { unit: r.unit_id },
      {
        kind: 'acc',
        title: status === 2 ? 'Засвар эхэллээ' : 'Хүсэлтийн төлөв: ' + STATUS[status],
        body: r.code + ' · ' + who,
      },
    );
  const more = status === 4 ? await resolved(q, r, who) : [];
  await C.touch(q, r.cx_id, [C.reqScope(r, req), ...more]);
  return r;
}

/** Шийдэгдсэн: тайланд бүртгэх, гэрэл/ус алдалтыг хаах, мэдэгдэх */
async function resolved(q, r, who) {
  const where = r.b ? r.b + '-р байр' : '';
  let title = r.title,
    location = where;
  const [kind, refId] = r.ref.split(':');
  if (kind === 'light') {
    const { rows } = await q(
      "update lights set status = 'on', request_id = null, updated_at = now() where cx_id = $1 and id = $2 returning loc",
      [r.cx_id, refId],
    );
    title = 'Гадна гэрэл ' + refId + ' засав';
    location = rows[0] ? rows[0].loc : '';
  }
  if (kind === 'leak') {
    await q("update leaks set status = 'fixed', fixed_at = now() where id = $1 and cx_id = $2", [
      Number(refId),
      r.cx_id,
    ]);
    title = 'Ус алдалтыг засаж, хавхлагыг сэргээв · ' + r.n + ' тоот';
  }
  await C.logWork(q, r.cx_id, { cat: r.cat, title, location, by: who, request_id: r.id });
  await notify(
    q,
    r.cx_id,
    { role: 'admin' },
    { kind: 'ok', title: 'Ажил дууслаа · ' + r.cat, body: r.code + ' · ' + r.title + ' · ' + who },
  );
  if (r.unit_id)
    await notify(
      q,
      r.cx_id,
      { unit: r.unit_id },
      { kind: 'ok', title: 'Таны хүсэлт шийдэгдлээ', body: r.code + ' · ' + who },
    );
  else if (kind === 'light')
    await notify(
      q,
      r.cx_id,
      { role: 'resident' },
      {
        kind: 'ok',
        title: 'Хийгдсэн ажил · ' + r.cat,
        body: title + (location ? ' · ' + location : ''),
      },
    );
  // touch()-д: хийгдсэн ажил (works) бүгдэд; гэрэл бүгдэд; ус алдалт — админ, ажилтан, тухайн айл
  const more = [{ p: ['fin'] }];
  if (kind === 'light') more.push({ p: ['lights'] });
  if (kind === 'leak')
    more.push({ p: ['leaks'], r: ['admin', 'staff'], u: [r.unit_id].filter(Boolean) });
  return more;
}

/** SLA: хүлээн аваагүй хэвээр хугацаа хэтэрсэн хүсэлт → админд нэг удаа мэдэгдэнэ */
async function checkSla(q, cxRow) {
  const sla = C.settingsOf(cxRow).sla;
  const { rows } = await q(
    `update requests set sla_alerted = true
     where cx_id = $1 and status = 0 and closed_at is null and not sla_alerted and created_at < now(-$2 || ' minutes')
     returning code, title, created_at`,
    [cxRow.id, sla],
  );
  for (const r of rows) {
    const min = Math.round((Date.now() - new Date(r.created_at).getTime()) / 60000);
    await notify(
      q,
      cxRow.id,
      { role: 'admin' },
      {
        kind: 'warn',
        title: 'SLA хэтэрсэн хүсэлт',
        body: r.code + ' · ' + min + ' мин хүлээн аваагүй',
        link: 'requests',
      },
    );
  }
  if (rows.length) await C.touch(q, cxRow.id, { p: ['reqs'], r: ['admin'] });
  return rows.length;
}

/* ---------- хаах / дахин нээх ---------- */
const MAX_PHOTOS = 12;

/** Энэ хэрэглэгч хүсэлтийг хааж болох уу → 'completed' | 'cancelled' | null */
function closeKindFor(me, r) {
  if (r.closed_at) return null;
  if (me.role === 'admin') return r.status === 4 ? 'completed' : 'any';
  if (me.role === 'resident' && r.unit_id && r.unit_id === me.unit_id) {
    if (r.status === 4) return 'completed';
    if (r.status === 0) return 'cancelled';
  }
  return null;
}

/** Хүсэлт хаах. kind: 'completed' | 'cancelled' (админ сонгоно; бусдад төлвөөс хамаарна) */
async function close(q, req, by, kind, note) {
  const allowed = closeKindFor(by, req);
  if (req.closed_at) throw bad('Хүсэлт аль хэдийн хаагдсан');
  if (!allowed) {
    if (by.role === 'resident' && req.status > 0 && req.status < 4)
      throw bad('Ажил явагдаж байна — шийдэгдсэний дараа хаана уу');
    throw forbid('Энэ хүсэлтийг хаах эрх танд алга');
  }
  const k = allowed === 'any' ? (kind === 'cancelled' ? 'cancelled' : 'completed') : allowed;
  let r = req,
    more = [];
  // админ шийдэгдээгүй хүсэлтийг «дууссан» гэж хаавал шийдэгдсэн болгож, үр дагаврыг (тайлан, гэрэл…) хийнэ
  if (k === 'completed' && req.status !== 4) {
    const ph = await q(
      "select count(*) as n from request_photos where request_id = $1 and kind = 'after'",
      [req.id],
    );
    if (!ph.rows[0].n) throw bad('Засварын дараах зургийг оруулсны дараа «дууссан» гэж хаана');
    const { rows } = await q(
      `update requests set status = 4, status_at = now(), resolved_at = now()
       where id = $1 and status = $2 and closed_at is null returning *`,
      [req.id, req.status],
    );
    if (!rows[0]) throw conflict('Хүсэлтийн төлөв өөрчлөгдсөн байна — дахин ачаална уу');
    r = rows[0];
    await event(q, r.id, 4, by, 'Админ дууссан гэж батлав');
    more = await resolved(q, r, r.assignee_name || by.name);
  }
  const { rows } = await q(
    `update requests set closed_at = now(), closed_by_id = $2, closed_by_name = $3, close_note = $4, close_kind = $5
     where id = $1 and closed_at is null returning *`,
    [r.id, by.id, by.name, note || '', k],
  );
  if (!rows[0]) throw conflict('Хүсэлт аль хэдийн хаагдсан');
  r = rows[0];
  // цуцалсан гэрэл / ус алдалтын дуудлага → дахин дуудаж болохоор буцаана
  if (k === 'cancelled' && r.ref) {
    const [rk, refId] = r.ref.split(':');
    if (rk === 'light')
      await q(
        "update lights set status = 'off', request_id = null, updated_at = now() where cx_id = $1 and id = $2 and request_id = $3",
        [r.cx_id, refId, r.id],
      );
    if (rk === 'leak')
      await q(
        "update leaks set status = 'closed', request_id = null where cx_id = $1 and id = $2 and request_id = $3 and status = 'fixing'",
        [r.cx_id, Number(refId), r.id],
      );
  }
  await event(
    q,
    r.id,
    r.status,
    by,
    (k === 'completed' ? 'Хаав · дууссан' : 'Хаав · цуцалсан') + (note ? ' — ' + note : ''),
  );
  const label = k === 'completed' ? 'Хүсэлт хаагдлаа' : 'Хүсэлт цуцлагдлаа';
  if (by.role !== 'admin')
    await notify(
      q,
      r.cx_id,
      { role: 'admin' },
      {
        kind: 'acc',
        title: label + ' · ' + r.cat,
        body: r.code + ' · ' + r.title + ' · ' + by.name,
        link: 'requests',
      },
    );
  if (r.unit_id && by.role === 'admin')
    await notify(
      q,
      r.cx_id,
      { unit: r.unit_id },
      { kind: k === 'completed' ? 'ok' : 'acc', title: label, body: r.code + ' · ' + r.title },
    );
  if (r.assignee_id && r.assignee_id !== by.id)
    await notify(
      q,
      r.cx_id,
      { account: r.assignee_id },
      { kind: 'acc', title: label, body: r.code + ' · ' + r.title },
    );
  await C.touch(q, r.cx_id, [C.reqScope(r, req), ...more]);
  return r;
}

/**
 * Давхардал: нэг айлаас ижил гарчигтай, нээлттэй (шийдэгдээгүй, хаагдаагүй) бусад хүсэлт.
 * Гэрэл / ус алдалттай холбоотой (ref-тэй) хүсэлтийг оруулахгүй — тэдгээрийг өөрсдийн урсгалаар хаана.
 */
async function dupsOf(q, r) {
  const p = [r.cx_id, r.id, r.title];
  const where = r.unit_id
    ? 'unit_id = $' + p.push(r.unit_id)
    : r.b && r.n
      ? 'unit_id is null and b = $' + p.push(r.b) + ' and n = $' + p.push(r.n)
      : null;
  if (!where) return [];
  const { rows } = await q(
    `select * from requests where cx_id = $1 and id <> $2 and title = $3 and ${where}
       and closed_at is null and status < 4 and coalesce(ref, '') = '' order by created_at`,
    p,
  );
  return rows;
}

/** Давхардлыг нэг дор хаах (зөвхөн админ): бүгдийг «цуцалсан · давхардсан» болгоно → хаасан тоо */
async function closeDups(q, req, by) {
  if (by.role !== 'admin') throw forbid('Зөвхөн админ давхардлыг хаана');
  if (req.closed_at) throw bad('Хаагдсан хүсэлт');
  const dups = await dupsOf(q, req);
  if (!dups.length) throw bad('Давхардсан хүсэлт алга');
  const note = 'Давхардсан · ' + req.code;
  let n = 0;
  for (const d of dups) {
    const { rows } = await q(
      `update requests set closed_at = now(), closed_by_id = $2, closed_by_name = $3, close_note = $4,
         close_kind = 'cancelled' where id = $1 and closed_at is null returning id`,
      [d.id, by.id, by.name, note],
    );
    if (!rows[0]) continue;
    n++;
    await event(q, d.id, d.status, by, 'Хаав · ' + note);
    if (d.assignee_id && d.assignee_id !== by.id)
      await notify(
        q,
        d.cx_id,
        { account: d.assignee_id },
        { kind: 'acc', title: 'Давхардсан хүсэлт хаагдлаа', body: d.code + ' → ' + req.code },
      );
  }
  if (n) {
    await event(q, req.id, req.status, by, n + ' давхардсан хүсэлтийг энэ хүсэлтэд нэгтгэв');
    if (req.unit_id)
      await notify(
        q,
        req.cx_id,
        { unit: req.unit_id },
        {
          kind: 'acc',
          title: 'Давхардсан хүсэлтүүд нэгтгэгдлээ',
          body: n + ' ижил хүсэлтийг ' + req.code + '-д нэгтгэв · ' + req.title,
        },
      );
    await C.touch(q, req.cx_id, C.reqScope(req, ...dups));
  }
  return n;
}

/** Хаагдсан хүсэлтийг дахин нээх (зөвхөн админ). Шийдэгдсэн байсан бол засвар руу буцаана. */
async function reopen(q, req, by, note) {
  if (by.role !== 'admin') throw forbid('Зөвхөн админ дахин нээнэ');
  if (!req.closed_at) throw bad('Хүсэлт хаагдаагүй байна');
  const st = req.status === 4 ? (req.assignee_id ? 2 : 0) : req.status;
  const { rows } = await q(
    `update requests set closed_at = null, closed_by_id = null, closed_by_name = '', close_note = '', close_kind = null,
       status = $2, status_at = now(), resolved_at = case when $2 = 4 then resolved_at else null end
     where id = $1 and closed_at is not null returning *`,
    [req.id, st],
  );
  if (!rows[0]) throw conflict('Хүсэлтийн төлөв өөрчлөгдсөн байна — дахин ачаална уу');
  const r = rows[0];
  await event(q, r.id, st, by, 'Дахин нээв' + (note ? ' — ' + note : ''));
  if (r.unit_id)
    await notify(
      q,
      r.cx_id,
      { unit: r.unit_id },
      { kind: 'acc', title: 'Хүсэлт дахин нээгдлээ', body: r.code + ' · ' + r.title },
    );
  if (r.assignee_id)
    await notify(
      q,
      r.cx_id,
      { account: r.assignee_id },
      {
        kind: 'acc',
        title: 'Хүсэлт дахин нээгдлээ',
        body: r.code + ' · ' + r.title,
        link: 'tasks',
      },
    );
  await C.touch(q, r.cx_id, C.reqScope(r, req));
  return r;
}

/** Зураг нэмж болох эсэх → алдааны мессеж эсвэл null */
function photoBlock(me, r, kind) {
  if (r.closed_at) return 'Хаагдсан хүсэлтэд зураг нэмэхгүй';
  if (me.role === 'resident') {
    if (kind === 'after') return 'Дараах зургийг ажилтан оруулна';
    if (r.status === 4) return 'Шийдэгдсэн хүсэлтэд зураг нэмэхгүй';
  }
  if (me.role === 'staff' && r.assignee_id !== me.id) return 'Энэ хүсэлт танд оноогдоогүй байна';
  if (kind === 'before' && r.status === 4) return 'Шийдэгдсэн хүсэлтэд «өмнөх» зураг нэмэхгүй';
  return null;
}

/** Дэлгэрэнгүй: хүсэлт + үйл явдал + зураг + энэ хэрэглэгчийн эрх */
async function detail(q, me, r) {
  const [ev, ph, dups] = await Promise.all([
    q('select status, note, by_name, at from request_events where request_id = $1 order by id', [
      r.id,
    ]),
    q(
      `select p.id, p.file_id, p.kind, p.at, a.name as by_name
       from request_photos p left join accounts a on a.id = p.by_id where p.request_id = $1 order by p.id`,
      [r.id],
    ),
    me.role === 'admin' && !r.closed_at ? dupsOf(q, r) : [],
  ]);
  const ck = closeKindFor(me, r);
  return {
    id: r.id,
    code: r.code,
    title: r.title,
    cat: r.cat,
    priority: r.priority,
    descr: r.descr,
    b: r.b,
    n: r.n,
    source: r.source,
    status: r.status,
    statusName: STATUS[r.status],
    assignee: r.assignee_name || '',
    created_at: r.created_at,
    status_at: r.status_at,
    resolved_at: r.resolved_at,
    closed_at: r.closed_at || null,
    closed_by: r.closed_by_name || '',
    close_note: r.close_note || '',
    close_kind: r.close_kind || null,
    events: ev.rows.map((e) => ({
      status: e.status,
      name: STATUS[e.status],
      note: e.note,
      by: e.by_name,
      at: e.at,
    })),
    photos: ph.rows.map((p) => ({
      id: p.id,
      kind: p.kind,
      url: 'api/files/' + p.file_id,
      at: p.at,
      by: p.by_name || '',
    })),
    dups: dups.map((x) => ({ id: x.id, code: x.code, status: x.status })),
    can: {
      close: !!ck,
      closeKinds: ck === 'any' ? ['completed', 'cancelled'] : ck ? [ck] : [],
      reopen: me.role === 'admin' && !!r.closed_at,
      before: !photoBlock(me, r, 'before') && ph.rows.length < MAX_PHOTOS,
      after: me.role !== 'resident' && !photoBlock(me, r, 'after') && ph.rows.length < MAX_PHOTOS,
    },
  };
}

module.exports = {
  STATUS,
  MAX_PHOTOS,
  create,
  assign,
  setStatus,
  checkSla,
  event,
  close,
  closeDups,
  dupsOf,
  reopen,
  detail,
  photoBlock,
  closeKindFor,
};
