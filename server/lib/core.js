/*
 * Хотхоны нийтлэг логик: тохиргоо, map → айл/зогсоол/гэрэл, хувилбар (ver), audit,
 * ажилтан сонгох, хийсэн ажил бүртгэх, файл хадгалах.
 */
const { derive, original } = require('./layout');
const { next, pad, local, rid, bad, notFound } = require('./util');
const E = require('./edge');

const DEFAULTS = {
  invoice: {
    auto: true,
    day: 1, // сар бүрийн хэдэнд нэхэмжлэх
    time: '09:00',
    due: 10, // сарын хэдний дотор төлөх
    remBefore: true, // хугацаанаас 3 хоногийн өмнө сануулах
    remAfter: true, // хугацаа хэтэрсний маргааш сануулах
    remSms: true,
    fee: 85000, // шинэ айлын анхны сарын хураамж
  },
  sla: 30, // хүсэлтийг хүлээн авах хугацаа (минут)
  fund: { opening: 0, since: '' }, // сангийн эхний үлдэгдэл, аль сараас
  leak: { autoClose: true },
  park: { holdMin: 10, offerMin: 5 },
  // ус · дулаан · цахилгаан: тариф (₮ / нэгж), «хэт их» босго (байрны дунджаас хэд дахин),
  // усны хэрэглээг дараа сарын нэхэмжлэлд оруулах эсэх, оршин суугч заалтаа өөрөө илгээх эсэх
  util: {
    tariffs: { cold: 1500, hot: 3000, gcal: 24000, kwh: 190 },
    high: 1.8,
    billWater: true,
    residentSubmit: true,
  },
};
function merge(a, b) {
  const o = Array.isArray(a) ? a.slice() : { ...a };
  for (const k in b || {})
    o[k] =
      b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a && typeof a[k] === 'object'
        ? merge(a[k], b[k])
        : b[k];
  return o;
}
const settingsOf = (cx) => merge(DEFAULTS, (cx && cx.settings) || {});

async function getComplex(q, id) {
  const { rows } = await q('select * from complexes where id = $1', [id]);
  if (!rows[0]) throw notFound('Хотхон олдсонгүй');
  return rows[0];
}
/** Хотхоны map: засварласан эсвэл кодонд байгаа анхных */
const layoutOf = (cx) => cx.layout || original(cx.id);

/**
 * Өөрчлөлт бүрийн дараа: client-ууд шинэчлэгдэх дохио. scope — юу өөрчлөгдсөн, хэнд хамаатай
 * (нэг эсвэл жагсаалт): { p: ['reqs', 'pay' …], r: ['admin'], u: [unit_id], c: [cat], a: [account_id] }.
 * r/u/c/a байхгүй бол бүх хэрэглэгчид. scope өгөхгүй бол бүх хэсэг, бүх хэрэглэгч (бүтэн boot).
 * /api/sync үүгээр хэрэглэгч бүрт хамаатай хэсгийг л хэлнэ (routes/notify.js → partsFor).
 */
const touch = async (q, cx, scope) => {
  E.changed(cx); // Cloudflare: хариуны дараа LiveHub (DO) → browser-ууд шууд шинэчлэгдэнэ
  // returning: D1-д гүйлгээ атомар биш — зэрэг бичилтэд select ver нь бусдын ver-ийг авч болно
  const { rows } = await q('update complexes set ver = ver + 1 where id = $1 returning ver', [cx]);
  if (!rows[0]) return;
  const S = scope ? [].concat(scope).filter(Boolean) : null;
  return q('insert or replace into changes (cx_id, ver, scope) values ($1, $2, $3)', [
    cx,
    rows[0].ver,
    S ? JSON.stringify(S) : null,
  ]);
};
/** Хүсэлттэй холбоотой өөрчлөлт: админ, тухайн айл, ангиллын ажилтнууд, гүйцэтгэгч(ид) */
const reqScope = (...rs) => ({
  p: ['reqs'],
  r: ['admin'],
  u: rs.map((r) => r.unit_id).filter(Boolean),
  c: rs.map((r) => r.cat).filter(Boolean),
  a: rs.map((r) => r.assignee_id).filter(Boolean),
});

/**
 * map-аас айл, зогсоол, гэрлийг DB-тэй тааруулна. Map-аас хасагдсан айл, зогсоолыг устгахгүй
 * (нэхэмжлэл, түрээсийн түүх үлдэнэ) — active=false болгоно.
 */
async function syncLayout(q, cx, L, fee) {
  const d = derive(L);
  // INSERT … SELECT … ON CONFLICT: SQLite-д SELECT-д заавал WHERE хэрэгтэй (parsing ambiguity)
  await q(
    `insert into units (cx_id, b, n, floor, fee)
     select $1, u.value ->> 'b', u.value ->> 'n', u.value ->> 'floor', $3
     from json_each($2) u where true
     on conflict (cx_id, b, n) do update set floor = excluded.floor, active = true`,
    [cx, JSON.stringify(d.units), fee],
  );
  await q(
    `update units set active = false where cx_id = $1 and active and (b, n) not in
     (select u.value ->> 'b', u.value ->> 'n' from json_each($2) u)`,
    [cx, JSON.stringify(d.units)],
  );
  await q(
    `insert into slots (cx_id, id, zone)
     select $1, s.value ->> 'id', s.value ->> 'zone' from json_each($2) s where true
     on conflict (cx_id, id) do update set zone = excluded.zone, active = true`,
    [cx, JSON.stringify(d.slots)],
  );
  await q(
    'update slots set active = false where cx_id = $1 and id not in (select value from json_each($2))',
    [cx, d.slots.map((s) => s.id)],
  );
  await q(
    `insert into lights (cx_id, id, loc, x, z)
     select $1, l.value ->> 'id', l.value ->> 'loc', l.value ->> 'x', l.value ->> 'z'
     from json_each($2) l where true
     on conflict (cx_id, id) do update set loc = excluded.loc, x = excluded.x, z = excluded.z`,
    [cx, JSON.stringify(d.lights)],
  );
  await q('delete from lights where cx_id = $1 and id not in (select value from json_each($2))', [
    cx,
    d.lights.map((l) => l.id),
  ]);
  return { units: d.units.length, slots: d.slots.length, lights: d.lights.length };
}

async function audit(q, c, action, entity, entityId, data) {
  const u = c && c.me;
  await q(
    `insert into audit_log (cx_id, account_id, action, entity, entity_id, data, ip)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      (u && u.cx_id) || (data && data.cx) || null,
      u ? u.id : null,
      action,
      entity || '',
      String(entityId == null ? '' : entityId),
      JSON.stringify(data || {}),
      (c && c.ip) || '',
    ],
  );
}

/** Айл (b, n) → units мөр */
async function unitByBN(q, cx, b, n) {
  const { rows } = await q(
    'select * from units where cx_id = $1 and b = $2 and n = $3 and active',
    [cx, b, n],
  );
  return rows[0] || null;
}

/** Тухайн ангиллын хамгийн бага ачаалалтай идэвхтэй ажилтан */
async function pickStaff(q, cx, cat) {
  const { rows } = await q(
    `select a.id, a.name, count(r.id) as busy from accounts a
     left join requests r on r.assignee_id = a.id and r.status between 1 and 3 and r.closed_at is null
     where a.cx_id = $1 and a.role = 'staff' and a.status = 'active' and exists (select 1 from json_each(a.cats) where value = $2)
     group by a.id order by busy, a.created_at limit 1`,
    [cx, cat],
  );
  return rows[0] || null;
}

/** Хийсэн ажлыг тухайн сарын тайланд бүртгэнэ */
async function logWork(q, cx, { cat, title, location, by, source = 'staff', request_id = null }) {
  const L = local();
  const code = 'WK-' + (await next(q, cx, 'work', 201));
  await q(
    `insert into works (cx_id, code, month, date, cat, title, location, by_name, source, request_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [cx, code, L.month, L.date, cat, title, location || '', by || '', source, request_id],
  );
  return code;
}

/* ---------- файл ---------- */
const MAX_FILE = 4 * 1024 * 1024;
function sniff(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG')
    return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (
    buf.length > 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  return null;
}
const r2Key = (cx, id) => 'files/' + cx + '/' + id;
/**
 * Зураг хадгална (PNG / JPEG / WebP, ≤ 4MB) → { id, url }
 * Cloudflare дээр (R2 binding байвал) зураг R2-д, DB-д зөвхөн мета (r2_key).
 * Локал Node дээр (R2 байхгүй) DB-ийн blob баганад.
 */
async function saveFile(q, cx, buf, by, isPublic) {
  if (!buf || !buf.length) throw bad('Зураг хоосон байна');
  if (buf.length > MAX_FILE) throw bad('Зураг 4MB-аас бага байна');
  const mime = sniff(buf);
  if (!mime) throw bad('Зөвхөн PNG, JPEG, WebP зураг');
  const id = rid(16);
  const R2 = E.r2();
  let key = null;
  if (R2) {
    key = r2Key(cx, id);
    await R2.put(key, buf, {
      httpMetadata: { contentType: mime },
      customMetadata: { cx, by: by || '' },
    });
  }
  await q(
    'insert into files (id, cx_id, mime, size, data, r2_key, public, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8)',
    [id, cx, mime, buf.length, key ? null : buf, key, !!isPublic, by || ''],
  );
  return { id, url: 'api/files/' + id, mime, size: buf.length };
}
/** Файлын агуулга (Buffer) — R2 эсвэл DB-ээс */
async function fileBody(f) {
  if (!f.r2_key) return Buffer.from(f.data);
  const R2 = E.r2();
  if (!R2) throw notFound('Файл R2-д байна (R2 binding алга)');
  const obj = await R2.get(f.r2_key);
  if (!obj) throw notFound('Файл олдсонгүй');
  return Buffer.from(await obj.arrayBuffer());
}
/** Cron: DB-д (blob) байгаа хуучин файлуудыг R2 руу зөөнө (нэг удаад limit ширхэг) */
async function moveFilesToR2(q, limit = 50) {
  const R2 = E.r2();
  if (!R2) return { moved: 0, left: null };
  const { rows } = await q(
    'select id, cx_id, mime, data, created_by from files where r2_key is null order by created_at limit $1',
    [limit],
  );
  let moved = 0;
  for (const f of rows) {
    const key = r2Key(f.cx_id, f.id);
    await R2.put(key, Buffer.from(f.data), {
      httpMetadata: { contentType: f.mime },
      customMetadata: { cx: f.cx_id, by: f.created_by || '' },
    });
    await q('update files set r2_key = $2, data = null where id = $1', [f.id, key]);
    moved++;
  }
  const left = (await q('select count(*) as n from files where r2_key is null')).rows[0].n;
  return { moved, left };
}

const unitLabel = (b, n) => b + '-р байр ' + n + ' тоот';

module.exports = {
  DEFAULTS,
  merge,
  settingsOf,
  getComplex,
  layoutOf,
  touch,
  reqScope,
  syncLayout,
  audit,
  unitByBN,
  pickStaff,
  logWork,
  saveFile,
  fileBody,
  moveFilesToR2,
  MAX_FILE,
  unitLabel,
  pad,
};
