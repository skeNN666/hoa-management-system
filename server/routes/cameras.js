/*
 * Хотхоны камер — зөвхөн админ (server/lib/cameras.js)
 *   GET    /api/cameras                 → [{ id, name, location, kind, stream_url, image, status … }]
 *   POST   /api/cameras                 { name, location, kind, stream_url, image_url, image_file_id, enabled }
 *   PATCH  /api/cameras/:id             (дээрхийн аль нэг талбар)
 *   DELETE /api/cameras/:id
 *   POST   /api/cameras/:id/check       холболтыг одоо шалгах
 *   POST   /api/cameras/check           бүх идэвхтэй камерыг шалгах
 */
const db = require('../db');
const C = require('../lib/core');
const Cam = require('../lib/cameras');
const { bad, notFound, clean, int } = require('../lib/util');

const MAX_CAMERAS = 200;

/** Оруулсан өгөгдлийг шалгаж { багана: утга } болгоно */
async function fields(q, me, x, isNew) {
  const set = {};
  if (isNew || x.name !== undefined) {
    set.name = clean(x.name, 80);
    if (set.name.length < 2) throw bad('Камерын нэрийг бичнэ үү');
  }
  if (isNew || x.location !== undefined) set.location = clean(x.location, 80);
  if (isNew || x.kind !== undefined) {
    if (!Cam.KINDS.includes(x.kind || 'mjpeg')) throw bad('Урсгалын төрөл буруу');
    set.kind = x.kind || 'mjpeg';
  }
  if (isNew || x.stream_url !== undefined) set.stream_url = Cam.url(x.stream_url, 'Урсгалын хаяг');
  if (isNew || x.image_url !== undefined) set.image_url = Cam.url(x.image_url, 'Зургийн хаяг');
  if (x.image_file_id !== undefined) {
    if (x.image_file_id) {
      const f = (
        await q('select id from files where id = $1 and cx_id = $2', [
          String(x.image_file_id),
          me.cx_id,
        ])
      ).rows[0];
      if (!f) throw bad('Зураг олдсонгүй — дахин оруулна уу');
      set.image_file_id = f.id;
    } else set.image_file_id = null;
  }
  if (x.enabled !== undefined) set.enabled = !!x.enabled;
  if (x.sort !== undefined) set.sort = int(x.sort, 0, 100000) || 0;
  return set;
}
async function load(q, me, id) {
  const { rows } = await q('select * from cameras where id = $1 and cx_id = $2', [
    int(id, 1) || 0,
    me.cx_id,
  ]);
  if (!rows[0]) throw notFound('Камер олдсонгүй');
  return rows[0];
}
/** Урсгал эсвэл зургийн аль нэг нь заавал */
function needSource(c) {
  if (!c.stream_url && !c.image_url && !c.image_file_id)
    throw bad('Урсгалын хаяг, зургийн хаяг эсвэл зургийн аль нэгийг оруулна уу');
}

module.exports = (on) => {
  on('GET', '/api/cameras', async (c) => {
    const me = await c.need('admin');
    const { rows } = await db.query(
      'select * from cameras where cx_id = $1 order by location, sort, id',
      [me.cx_id],
    );
    return rows.map(Cam.pub);
  });

  on('POST', '/api/cameras/check', async (c) => {
    const me = await c.need('admin');
    const { rows } = await db.query(
      'select * from cameras where cx_id = $1 and enabled order by id limit 50',
      [me.cx_id],
    );
    // зэрэг шалгана (камер бүр ≤ 6 сек)
    const out = await Promise.all(rows.map((r) => Cam.check(db.query, r)));
    return {
      checked: out.length,
      online: out.filter((r) => r.status === 'online').length,
      items: out.map(Cam.pub),
    };
  });

  on('POST', '/api/cameras', async (c) => {
    const me = await c.need('admin');
    const x = await c.json();
    const n = (await db.query('select count(*) as n from cameras where cx_id = $1', [me.cx_id]))
      .rows[0].n;
    if (n >= MAX_CAMERAS) throw bad('Нэг хотхонд ' + MAX_CAMERAS + ' хүртэл камер');
    const set = await fields(db.query, me, x, true);
    needSource(set);
    const { rows } = await db.query(
      `insert into cameras (cx_id, name, location, kind, stream_url, image_url, image_file_id, enabled, sort)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
      [
        me.cx_id,
        set.name,
        set.location,
        set.kind,
        set.stream_url,
        set.image_url,
        set.image_file_id || null,
        set.enabled !== false,
        set.sort || 0,
      ],
    );
    await C.audit(db.query, c, 'camera.create', 'camera', rows[0].id, { name: set.name });
    const cam = rows[0].enabled ? await Cam.check(db.query, rows[0]) : rows[0];
    return Cam.pub(cam);
  });

  on('PATCH', '/api/cameras/:id', async (c) => {
    const me = await c.need('admin');
    const x = await c.json();
    const cur = await load(db.query, me, c.params.id);
    const set = await fields(db.query, me, x, false);
    const keys = Object.keys(set);
    if (!keys.length) throw bad('Өөрчлөх зүйл алга');
    needSource({ ...cur, ...set });
    const { rows } = await db.query(
      `update cameras set ${keys.map((k, i) => k + ' = $' + (i + 3)).join(', ')}, updated_at = now()
       where id = $1 and cx_id = $2 returning *`,
      [cur.id, me.cx_id, ...keys.map((k) => set[k])],
    );
    await C.audit(db.query, c, 'camera.update', 'camera', cur.id, { keys });
    let cam = rows[0];
    // хаяг өөрчлөгдсөн эсвэл идэвхжүүлсэн бол шууд шалгана
    if (cam.enabled && (set.stream_url !== undefined || set.image_url !== undefined || set.enabled))
      cam = await Cam.check(db.query, cam);
    return Cam.pub(cam);
  });

  on('DELETE', '/api/cameras/:id', async (c) => {
    const me = await c.need('admin');
    const cur = await load(db.query, me, c.params.id);
    await db.query('delete from cameras where id = $1 and cx_id = $2', [cur.id, me.cx_id]);
    await C.audit(db.query, c, 'camera.delete', 'camera', cur.id, { name: cur.name });
    return { ok: true };
  });

  on('POST', '/api/cameras/:id/check', async (c) => {
    const me = await c.need('admin');
    const cur = await load(db.query, me, c.params.id);
    return Cam.pub(await Cam.check(db.query, cur));
  });
};
