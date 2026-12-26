/*
 * Хотхоны камер: URL шалгалт, холболтын төлөв (probe).
 *
 * Browser RTSP тоглуулж чаддаггүй тул камерыг browser-т ойлгогдох хэлбэрээр бүртгэнэ:
 *   mjpeg — http(s) MJPEG урсгал (<img>)          image — snapshot зураг (N сек тутам шинэчилнэ)
 *   video — mp4 / webm шууд холбоос (<video>)      hls   — .m3u8 (Safari, iOS, Android Chrome шууд)
 *   embed — камерын / YouTube-ийн embed хуудас (<iframe>)
 * RTSP камерыг go2rtc, MediaMTX г.м. gateway-ээр HLS / MJPEG болгож холбоно.
 *   phone — утасны камер: админ QR / холбоосоор утсаа холбоно (phone-cam.html), дүрс WebRTC-ээр
 *           утаснаас админы browser руу шууд (server зөвхөн signaling). Төлөв = утас сүүлд холбогдсон цаг.
 *
 * Холболтын төлөвийг server өөрөө шалгана (GET, 6 сек, эхний хэдэн байт). Cloudflare дээрээс
 * дотоод сүлжээний (192.168.x.x г.м.) камерт хүрэхгүй тул ийм хаягийг анхдагчаар шалгахгүй —
 * локал server дээр CAMERA_ALLOW_PRIVATE=1 бол зөвшөөрнө (SSRF-ээс хамгаална).
 */
const { bad } = require('./util');

const KINDS = ['mjpeg', 'image', 'video', 'hls', 'embed', 'phone'];
const PROBE_MS = 6000;
/** Утас энэ хугацаанд холбогдсон бол онлайн (утас 2 сек тутам асууна, seen_at-ийг 15 сек тутам бичнэ) */
const PHONE_ONLINE_MS = 45000;

const phoneOnline = (c) =>
  !!c.seen_at && Date.now() - new Date(c.seen_at).getTime() < PHONE_ONLINE_MS;
function phoneState(c) {
  if (phoneOnline(c)) return { status: 'online', note: 'Утас холбогдсон · шууд дамжуулна' };
  if (!c.last_ok_at) return { status: 'unknown', note: 'Утас холбогдоогүй — QR-ыг утсаараа уншуулна уу' };
  return { status: 'offline', note: 'Утасны камерын хуудас хаалттай байна' };
}

/**
 * WebRTC ICE server-ууд. STUN үнэгүй; өөр сүлжээнээс (утасны дата ↔ байгууллагын Wi-Fi) холбогдоход
 * TURN хэрэгтэй байж болно: TURN_URL=turn:host:3478 TURN_USER=… TURN_PASS=… (env / wrangler secret)
 */
function ice() {
  const out = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
  const u = process.env.TURN_URL;
  if (u)
    out.push({
      urls: u.split(',').map((x) => x.trim()),
      username: process.env.TURN_USER || '',
      credential: process.env.TURN_PASS || '',
    });
  return out;
}

/** http(s) хаяг эсэх, буруу бол алдааны мессеж */
function checkUrl(u) {
  if (!u) return null;
  if (/^rtsps?:\/\//i.test(u))
    return 'RTSP-г browser шууд тоглуулдаггүй — go2rtc / MediaMTX-ээр HLS эсвэл MJPEG болгож холбоно уу';
  let x;
  try {
    x = new URL(u);
  } catch (e) {
    return 'Хаяг буруу байна (http:// эсвэл https://-ээр эхэлнэ)';
  }
  if (!['http:', 'https:'].includes(x.protocol)) return 'Зөвхөн http:// эсвэл https:// хаяг';
  if (x.username || x.password)
    return 'Нууц үгийг хаяг дотор бүү бичээрэй — камерын нийтийн / токентой холбоос ашиглана уу';
  return null;
}
/** URL-ыг цэвэрлэж шалгана → string ('' бол хоосон) */
function url(v, label) {
  const s = String(v == null ? '' : v)
    .trim()
    .slice(0, 1000);
  const err = checkUrl(s);
  if (err) throw bad(label + ': ' + err);
  return s;
}

/** Дотоод сүлжээний / localhost хаяг уу (hostname-ээр) */
function isPrivateHost(h) {
  h = String(h || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (
    !h ||
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  )
    return true;
  if (h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80'))
    return h.includes(':');
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** Камерын хаягийг шалгана → { status: 'online'|'offline'|'unknown', note } */
async function probe(cam) {
  if (cam.kind === 'phone') return phoneState(cam);
  const target = cam.stream_url || cam.image_url;
  if (!target)
    return {
      status: 'unknown',
      note: cam.image_file_id ? 'Зөвхөн зураг (урсгалгүй)' : 'Хаяг оруулаагүй',
    };
  if (checkUrl(target)) return { status: 'offline', note: checkUrl(target) };
  const host = new URL(target).hostname;
  if (isPrivateHost(host) && process.env.CAMERA_ALLOW_PRIVATE !== '1')
    return {
      status: 'unknown',
      note: 'Дотоод сүлжээний хаяг — server-ээс шалгах боломжгүй (browser-т шууд тоглоно)',
    };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), PROBE_MS);
  try {
    const r = await fetch(target, {
      method: 'GET',
      redirect: 'follow',
      signal: ctl.signal,
      headers: {
        'User-Agent': 'SokhPlatform-CameraCheck/1.0',
        Range: 'bytes=0-2047',
        Accept: '*/*',
      },
    });
    try {
      if (r.body && r.body.cancel) await r.body.cancel(); // MJPEG урсгал төгсгөлгүй тул шууд тасална
    } catch (e) {}
    if (r.status === 401 || r.status === 403)
      return { status: 'online', note: 'Хүрч байна · нэвтрэлт шаардсан (' + r.status + ')' };
    if (r.status >= 400) return { status: 'offline', note: 'Сервер ' + r.status + ' хариу өглөө' };
    const ct = String(r.headers.get('content-type') || '').split(';')[0];
    return { status: 'online', note: ct ? 'Хүрч байна · ' + ct : 'Хүрч байна' };
  } catch (e) {
    return {
      status: 'offline',
      note:
        e.name === 'AbortError'
          ? 'Хариу ирсэнгүй (' + PROBE_MS / 1000 + ' сек)'
          : 'Холбогдож чадсангүй',
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Шалгаж DB-д бичнэ → шинэчлэгдсэн мөр */
async function check(q, cam) {
  const r = await probe(cam);
  const { rows } = await q(
    `update cameras set status = $2, status_note = $3, checked_at = now(),
       last_ok_at = case when $2 = 'online' then now() else last_ok_at end
     where id = $1 returning *`,
    [cam.id, r.status, r.note.slice(0, 200)],
  );
  return rows[0] || cam;
}

/** API-ийн хариуны хэлбэр */
const pub = (c) => ({
  id: c.id,
  name: c.name,
  location: c.location,
  kind: c.kind,
  stream_url: c.stream_url,
  image_url: c.image_url,
  image_file_id: c.image_file_id || null,
  image: c.image_file_id ? 'api/files/' + c.image_file_id : c.image_url || '',
  enabled: !!c.enabled,
  status: c.status,
  status_note: c.status_note,
  checked_at: c.checked_at,
  last_ok_at: c.last_ok_at,
  sort: c.sort,
  created_at: c.created_at,
  updated_at: c.updated_at,
  // утасны камер: төлөв = утас сүүлд холбогдсон цаг; pair — утсанд нээх холбоосын түлхүүр (админд л)
  ...(c.kind === 'phone'
    ? { ...phoneState(c), checked_at: c.seen_at || null, pair: c.pair_token || '', seen_at: c.seen_at || null }
    : {}),
});

module.exports = { KINDS, PHONE_ONLINE_MS, phoneOnline, ice, url, checkUrl, isPrivateHost, probe, check, pub };
