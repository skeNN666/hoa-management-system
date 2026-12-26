/*
 * Хотхоны камер — зөвхөн админ (server/lib/cameras.js)
 *   GET    /api/cameras                 → [{ id, name, location, kind, stream_url, image, status … }]
 *   POST   /api/cameras                 { name, location, kind, stream_url, image_url, image_file_id, enabled }
 *   PATCH  /api/cameras/:id             (дээрхийн аль нэг талбар)
 *   DELETE /api/cameras/:id
 *   POST   /api/cameras/:id/check       холболтыг одоо шалгах
 *   POST   /api/cameras/check           бүх идэвхтэй камерыг шалгах
 *
 * Утасны камер (kind = 'phone') — дүрс WebRTC-ээр утаснаас админы browser руу шууд, server зөвхөн
 * signaling хийнэ (offer/answer-ийг camera_rtc-д түр хадгална, ICE-г SDP дотор нь):
 *   POST   /api/cameras/:id/pair         шинэ холбох түлхүүр (хуучин утас салгагдана)
 *   GET    /api/cameras/ice              ICE server-ууд (STUN / TURN)
 *   POST   /api/cameras/:id/rtc          { sdp } админ үзэх хүсэлт → { sid } | { offline: true }
 *   GET    /api/cameras/:id/rtc/:sid     → { answer | null }
 *   DELETE /api/cameras/:id/rtc/:sid     үзэхээ болих
 * Утас (phone-cam.html) — нэвтрэлтгүй, зөвхөн pair_token-оор:
 *   POST   /api/phonecam/poll            { t, have: [sid] } → { cam, ice, offers, gone }
 *   POST   /api/phonecam/answer          { t, sid, sdp }
 *   POST   /api/phonecam/bye             { t } утасны хуудас хаагдлаа
 */
const db = require('../db');
const C = require('../lib/core');
const Cam = require('../lib/cameras');
const { bad, notFound, clean, int, rid } = require('../lib/util');

const MAX_CAMERAS = 200;
const MAX_SDP = 20000;
/** Админ нэг камерыг зэрэг үзэх дээд тоо (утас бүх үзэгч рүү тусад нь дамжуулна) */
const MAX_VIEWERS = 6;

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
/** Урсгал эсвэл зургийн аль нэг нь заавал (утасны камерт хэрэггүй) */
function needSource(c) {
  if (c.kind === 'phone') return;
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
      `insert into cameras (cx_id, name, location, kind, stream_url, image_url, image_file_id, enabled, sort, pair_token)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning *`,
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
        set.kind === 'phone' ? rid(24) : null,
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
    if (!Object.keys(set).length) throw bad('Өөрчлөх зүйл алга');
    needSource({ ...cur, ...set });
    // утасны камер болгосон → түлхүүр үүсгэнэ; өөр төрөл болгосон → утсыг салгана
    const kind = set.kind || cur.kind;
    if (kind === 'phone' && !cur.pair_token) set.pair_token = rid(24);
    if (kind !== 'phone' && cur.pair_token) Object.assign(set, { pair_token: null, seen_at: null });
    const keys = Object.keys(set);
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

  /* ---------- утасны камер: админ тал ---------- */
  const phoneCam = async (me, id) => {
    const cam = await load(db.query, me, id);
    if (cam.kind !== 'phone') throw bad('Энэ камер утасны камер биш');
    return cam;
  };
  const sdp = (v) => {
    const s = String(v == null ? '' : v);
    if (!/^v=0\r?\n/.test(s) || s.length > MAX_SDP) throw bad('WebRTC өгөгдөл буруу');
    return s;
  };

  on('GET', '/api/cameras/ice', async (c) => {
    await c.need('admin');
    return { ice: Cam.ice() };
  });

  on('POST', '/api/cameras/:id/pair', async (c) => {
    const me = await c.need('admin');
    const cur = await phoneCam(me, c.params.id);
    await db.query('delete from camera_rtc where cam_id = $1', [cur.id]);
    const { rows } = await db.query(
      `update cameras set pair_token = $2, seen_at = null, status = 'unknown', status_note = '',
         updated_at = now() where id = $1 returning *`,
      [cur.id, rid(24)],
    );
    await C.audit(db.query, c, 'camera.pair', 'camera', cur.id, { name: cur.name });
    return Cam.pub(rows[0]);
  });

  on('POST', '/api/cameras/:id/rtc', async (c) => {
    const me = await c.need('admin');
    const x = await c.json(64 * 1024);
    const cam = await phoneCam(me, c.params.id);
    if (!cam.enabled) throw bad('Камер идэвхгүй байна');
    // утас холбогдоогүй бол session үүсгэхгүй (админы хуудас хэдэн секунд тутам дахин асууна)
    if (!Cam.phoneOnline(cam)) return { offline: true };
    const offer = sdp(x.sdp);
    await db.query(`delete from camera_rtc where cam_id = $1 and created_at < now('-5 minutes')`, [
      cam.id,
    ]);
    const n = (
      await db.query(
        `select count(*) as n from camera_rtc where cam_id = $1 and created_at > now('-2 minutes')`,
        [cam.id],
      )
    ).rows[0].n;
    if (n >= MAX_VIEWERS) throw bad('Энэ камерыг хэт олон цонхноос зэрэг үзэж байна');
    const sid = rid(12);
    await db.query('insert into camera_rtc (id, cam_id, offer) values ($1, $2, $3)', [
      sid,
      cam.id,
      offer,
    ]);
    return { sid };
  });

  on('GET', '/api/cameras/:id/rtc/:sid', async (c) => {
    const me = await c.need('admin');
    const cam = await phoneCam(me, c.params.id);
    const r = (
      await db.query('select answer from camera_rtc where id = $1 and cam_id = $2', [
        String(c.params.sid),
        cam.id,
      ])
    ).rows[0];
    if (!r) throw notFound('Холболт дууссан');
    return { answer: r.answer || null, online: Cam.phoneOnline(cam) };
  });

  on('DELETE', '/api/cameras/:id/rtc/:sid', async (c) => {
    const me = await c.need('admin');
    const cam = await phoneCam(me, c.params.id);
    await db.query('delete from camera_rtc where id = $1 and cam_id = $2', [
      String(c.params.sid),
      cam.id,
    ]);
    return { ok: true };
  });

  /* ---------- утасны камер: утас тал (нэвтрэлтгүй, түлхүүрээр) ---------- */
  async function byToken(t) {
    t = String(t || '');
    if (t.length < 20 || t.length > 64) throw notFound('Холбоос хүчингүй — админаас шинэ QR авна уу');
    const cam = (
      await db.query(`select * from cameras where pair_token = $1 and kind = 'phone'`, [t])
    ).rows[0];
    if (!cam) throw notFound('Холбоос хүчингүй — админаас шинэ QR авна уу');
    return cam;
  }

  on('POST', '/api/phonecam/poll', async (c) => {
    const x = await c.json(16 * 1024);
    const cam = await byToken(x.t);
    const info = { name: cam.name, location: cam.location, enabled: !!cam.enabled };
    if (!cam.enabled) return { cam: info, ice: [], offers: [], gone: [] };
    // 15 сек тутам л бичнэ (D1-ийн бичилтийг хэмнэнэ); онлайн болсон анхны удаа last_ok_at
    await db.query(
      `update cameras set seen_at = now(), last_ok_at = now(), status = 'online',
         status_note = 'Утас холбогдсон', checked_at = now()
       where id = $1 and (seen_at is null or seen_at < now('-15 seconds'))`,
      [cam.id],
    );
    const { rows } = await db.query(
      `select id, offer, answer from camera_rtc where cam_id = $1 and created_at > now('-5 minutes')`,
      [cam.id],
    );
    const live = new Set(rows.map((r) => r.id));
    const have = Array.isArray(x.have) ? x.have.slice(0, 50).map(String) : [];
    return {
      cam: info,
      ice: Cam.ice(),
      offers: rows.filter((r) => !r.answer).map((r) => ({ sid: r.id, sdp: r.offer })),
      gone: have.filter((s) => !live.has(s)),
    };
  });

  on('POST', '/api/phonecam/answer', async (c) => {
    const x = await c.json(64 * 1024);
    const cam = await byToken(x.t);
    const ans = sdp(x.sdp);
    const r = await db.query(
      `update camera_rtc set answer = $3, answered_at = now()
       where id = $1 and cam_id = $2 and answer is null`,
      [String(x.sid || ''), cam.id, ans],
    );
    if (!r.rowCount) throw notFound('Үзэгч гарчээ');
    return { ok: true };
  });

  on('POST', '/api/phonecam/bye', async (c) => {
    const x = await c.json(16 * 1024);
    const cam = await byToken(x.t);
    await db.query(
      `update cameras set seen_at = null, status = 'offline', status_note = 'Утасны хуудас хаагдсан',
         checked_at = now() where id = $1`,
      [cam.id],
    );
    await db.query('delete from camera_rtc where cam_id = $1', [cam.id]);
    return { ok: true };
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
