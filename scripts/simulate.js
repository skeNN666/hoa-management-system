#!/usr/bin/env node
/*
 * СӨХ Platform — хуурамч IoT төхөөрөмжийн симулятор.
 *
 * Жинхэнэ мэдрэгч (зогсоол, ус алдалт, хавхлага, гэрэл, тоолуур) байхгүй тул энэ скрипт тэдгээрийн
 * оронд ажиллаж, жинхэнэ төхөөрөмжтэй ЯГ ИЖИЛ API-аар (/api/iot/*, X-Device-Id/Key) хуурамч өгөгдөл илгээнэ:
 *
 *   simulate.js ──HTTP──▶ Worker /api/iot/* ──▶ D1 ──▶ LiveHub (Durable Object)
 *                                                        ══WebSocket══▶ admin / staff / resident хуудас
 *
 * Хуудас дахин ачаалахгүйгээр дэлгэц шууд шинэчлэгдэнэ. Хожим жинхэнэ төхөөрөмж (ESP32 г.м.) холбоход
 * зөвхөн энэ скриптийг солино — сервер, browser-ийн код өөрчлөгдөхгүй.
 *
 * Ажиллуулах:
 *   npm run sim                                         # локал: http://localhost:8080 (npm start)
 *   npm run sim -- --url http://127.0.0.1:8787          # локал Worker (npm run cf:dev) — WebSocket-тэй
 *   npm run sim -- --url https://sokh-platform.sokh-nar.workers.dev --pw <админы нууц үг>
 *
 * Сонголт:
 *   --url <хаяг>      сервер (анхдагч http://localhost:8080)
 *   --cx <id>         хотхон (анхдагч: эхний хотхон)
 *   --login <нэр>     админы нэвтрэх нэр (анхдагч admin)
 *   --pw <нууц үг>    (анхдагч admin2026 — демо)
 *   --every <сек>     үйл явдлын давтамж (анхдагч 3)
 *   --leak <сек>      ус алдалт хэдэн секунд тутам (анхдагч 45, 0 = унтраах)
 *   --reset           бүртгэсэн хуурамч төхөөрөмжүүдийг устгаад шинээр үүсгэнэ
 *   --minutes <мин>   хэдэн минутын дараа өөрөө зогсох (анхдагч 60, 0 = зогсохгүй)
 *                     — мартаж орхивол Cloudflare-ийн үнэгүй багцын өдрийн хязгаарыг дуусгахгүй
 *
 * Төхөөрөмжийн түлхүүрүүд .sim-devices.json-д хадгалагдана (.gitignore-д бий) — дахин ажиллуулахад
 * шинээр бүртгэхгүй.
 */
'use strict';
const fs = require('fs');
const path = require('path');

/* ---------- тохиргоо ---------- */
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i < 0 ? def : args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
};
const URL_ = String(opt('url', 'http://localhost:8080')).replace(/\/+$/, '');
const LOGIN = opt('login', 'admin');
const PW = opt('pw', 'admin2026');
const EVERY = Math.max(1, Number(opt('every', 3))) * 1000;
const LEAK_EVERY = Math.max(0, Number(opt('leak', 45))) * 1000;
const MINUTES = Math.max(0, Number(opt('minutes', 60))); // 0 = зогсохгүй
const FILE = path.join(__dirname, '..', '.sim-devices.json');

const ROOMS = ['Угаалгын өрөө', 'Гал тогоо', 'Бойлер'];
const LETTERS = 'АБВГДЕЖЗИКЛМНОӨПРСТУҮХ';
const rand = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rand(a.length)];
const plate = () => String(1000 + rand(9000)) + ' УБ' + pick(LETTERS) + pick(LETTERS);
const r3 = (x) => Math.round(x * 1000) / 1000;
const hm = () => new Date().toTimeString().slice(0, 8);

/* ---------- лог (өнгөтэй) ---------- */
const C = {
  dim: '\x1b[2m',
  red: '\x1b[31m',
  grn: '\x1b[32m',
  yel: '\x1b[33m',
  blu: '\x1b[34m',
  mag: '\x1b[35m',
  cyn: '\x1b[36m',
  off: '\x1b[0m',
};
const log = (color, tag, msg) =>
  console.log(C.dim + hm() + C.off + ' ' + color + tag.padEnd(8) + C.off + ' ' + msg);

/* ---------- HTTP ---------- */
let cookie = '';
async function call(method, p, body, headers = {}) {
  const r = await fetch(URL_ + p, {
    method,
    headers: { 'content-type': 'application/json', cookie, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = r.headers.get('set-cookie');
  if (set && /sokh_sid=/.test(set)) cookie = set.split(';')[0];
  const text = await r.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { error: text.slice(0, 200) };
  }
  if (!r.ok) {
    const e = new Error((data && (data.error || data.msg)) || 'HTTP ' + r.status);
    e.status = r.status;
    throw e;
  }
  return data;
}
/** Төхөөрөмжийн нэрээр (X-Device-Id/Key) — жинхэнэ мэдрэгч яг ингэж илгээнэ */
const dev = (d, method, p, body) =>
  call(method, p, body, { 'x-device-id': d.id, 'x-device-key': d.key, cookie: '' });

let persist = () => {}; // .sim-devices.json-д хадгалах (setup дотор тохируулна)

/** Шинэ хуурамч төхөөрөмж нэмж бүртгэнэ (мэдэгдэл үүсгэх боломжтой мэдрэгч дуусахад) */
async function addDevice(devs, kind, ref) {
  const r = await call('POST', '/api/devices', { kind, ref });
  const d = { id: r.device.id, key: r.key, kind, ref };
  devs.push(d);
  persist();
  return d;
}

/* ---------- 1. админаар нэвтэрч, хуурамч төхөөрөмжүүдийг бүртгэнэ ---------- */
async function setup() {
  const list = await call('GET', '/api/complexes');
  if (!list.length) throw new Error('Хотхон алга — эхлээд npm run seed эсвэл СӨХ бүртгүүлнэ үү');
  const cx = opt('cx', list[0].id);
  const C0 = list.find((x) => x.id === cx);
  if (!C0)
    throw new Error(
      'Хотхон олдсонгүй: ' + cx + ' (байгаа: ' + list.map((x) => x.id).join(', ') + ')',
    );
  await call('POST', '/api/accounts/login', { role: 'admin', cx, login: LOGIN, pw: PW });
  log(C.grn, 'нэвтрэв', C0.name + ' · ' + URL_);

  const key = URL_ + '|' + cx;
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {}
  let devs = saved[key];

  if (devs && opt('reset', false)) {
    for (const d of devs) await call('DELETE', '/api/devices/' + d.id).catch(() => {});
    devs = null;
    log(C.yel, 'reset', 'хуучин хуурамч төхөөрөмжүүдийг устгав');
  }
  if (devs) {
    // сервер дээр устгагдсан эсэхийг шалгана
    const live = new Set((await call('GET', '/api/devices')).map((d) => d.id));
    if (devs.every((d) => live.has(d.id))) {
      persist = () => {
        saved[key] = devs;
        fs.writeFileSync(FILE, JSON.stringify(saved, null, 2));
      };
      return { cx, devs };
    }
    log(C.yel, 'анхаар', 'хадгалсан төхөөрөмж серверт алга → шинээр бүртгэнэ');
  }

  const boot = await call('GET', '/api/boot');
  const S = boot.state || boot;
  const slots = (S.slots || []).filter((s) => !s.own && s.st !== 3);
  const lights = (S.lights || []).filter((l) => l.st === 'on');
  const units = (S.units || []).flat().filter((u) => u && u.b && u.n);
  if (!slots.length || !units.length)
    throw new Error('Зогсоол эсвэл айл олдсонгүй (map-аа шалгана уу)');

  // аль хэдийн бүртгэлтэй (жинхэнэ) төхөөрөмжтэй давхцахгүй
  const taken = new Set((await call('GET', '/api/devices')).map((d) => d.kind + ':' + d.ref));
  const want = [];
  const add = (kind, ref) =>
    !taken.has(kind + ':' + ref) && want.push({ kind, ref }) && taken.add(kind + ':' + ref);
  for (const s of shuffle(slots).slice(0, 10)) add('slot', s.id);
  for (const l of shuffle(lights).slice(0, 3)) add('light', l.id);
  const us = shuffle(units).slice(0, 6);
  for (const u of us.slice(0, 3)) {
    add('leak', u.b + '-' + u.n);
    add('valve', u.b + '-' + u.n); // ус алдвал хавхлагыг автоматаар хаана
  }
  for (const u of us.slice(3)) add('meter', u.b + '-' + u.n);

  devs = [];
  for (const w of want) {
    const r = await call('POST', '/api/devices', w);
    devs.push({ id: r.device.id, key: r.key, kind: w.kind, ref: w.ref });
  }
  saved[key] = devs;
  persist = () => {
    saved[key] = devs;
    fs.writeFileSync(FILE, JSON.stringify(saved, null, 2));
  };
  fs.writeFileSync(FILE, JSON.stringify(saved, null, 2));
  log(C.grn, 'бүртгэв', devs.length + ' хуурамч төхөөрөмж: ' + count(devs));
  return { cx, devs };
}
function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const count = (devs) =>
  Object.entries(devs.reduce((m, d) => ((m[d.kind] = (m[d.kind] || 0) + 1), m), {}))
    .map(([k, n]) => k + ' ' + n)
    .join(', ');

/* ---------- 2. мэдрэгч бүрийн «бодит» зан төлөв ---------- */
async function meterBase(devs) {
  // тоолуурын заалт өсөх ёстой → одоогийн хамгийн сүүлийн заалтаас эхэлнэ
  const base = {};
  const byB = {};
  for (const d of devs.filter((x) => x.kind === 'meter')) {
    const [b, n] = d.ref.split('-').map(Number);
    if (!byB[b])
      byB[b] = await call('GET', '/api/meters/building/' + b).catch(() => ({ units: [] }));
    const u = byB[b].units.find((x) => x.n === n);
    const last = (u && u.last) || {};
    base[d.id] = {
      cold: last.cold ? last.cold.v : 100 + rand(200),
      hot: last.hot ? last.hot.v : 50 + rand(100),
      kwh: last.kwh ? last.kwh.v : 2000 + rand(3000),
    };
  }
  return base;
}

const occupied = {}; // slot id → bool (симуляторын санах ой)

const EVENTS = [
  // [жин, төрөл] — зогсоол хамгийн олон, гэрэл ховор
  [6, 'slot'],
  [3, 'meter'],
  [1, 'light'],
];

async function tick(devs, meters) {
  const total = EVENTS.reduce((a, e) => a + e[0], 0);
  let x = rand(total),
    kind = EVENTS[0][1];
  for (const [w, k] of EVENTS) {
    if ((x -= w) < 0) {
      kind = k;
      break;
    }
  }
  const pool = devs.filter((d) => d.kind === kind);
  if (!pool.length) return;
  const d = pick(pool);

  if (kind === 'slot') {
    const on = !occupied[d.id];
    const p = on ? plate() : undefined;
    await dev(d, 'POST', '/api/iot/slot', { occupied: on, plate: p, battery: 60 + rand(40) });
    occupied[d.id] = on;
    log(C.blu, 'зогсоол', d.ref + (on ? ' ← машин орлоо · ' + p : ' → сул боллоо'));
  } else if (kind === 'meter') {
    const m = meters[d.id];
    m.cold = r3(m.cold + 0.05 + Math.random() * 0.2);
    m.hot = r3(m.hot + 0.02 + Math.random() * 0.1);
    m.kwh = r3(m.kwh + 0.5 + Math.random() * 2);
    await dev(d, 'POST', '/api/iot/meter', { cold: m.cold, hot: m.hot, kwh: m.kwh });
    log(
      C.cyn,
      'тоолуур',
      d.ref + ' · хүйтэн ' + m.cold + ' м³ · халуун ' + m.hot + ' м³ · ' + m.kwh + ' кВт·ц',
    );
  } else if (kind === 'light') {
    // унтарсан гэрэлд дахин «унтарлаа» гэвэл мэдэгдэл үүсэхгүй → одоо асаалттай гэрлийг сонгоно
    const S = await call('GET', '/api/boot').then((b) => b.state || b);
    const onIds = new Set((S.lights || []).filter((l) => l.st === 'on').map((l) => l.id));
    let L = pick(devs.filter((x) => x.kind === 'light' && onIds.has(x.ref)));
    if (!L) {
      const have = new Set(devs.filter((x) => x.kind === 'light').map((x) => x.ref));
      const free = [...onIds].filter((id) => !have.has(id));
      if (!free.length) return log(C.dim, 'гэрэл', 'бүх гэрэл унтарсан — засагдахыг хүлээж байна');
      L = await addDevice(devs, 'light', pick(free));
      log(C.dim, 'бүртгэв', 'шинэ гэрлийн мэдрэгч ' + L.ref);
    }
    await dev(L, 'POST', '/api/iot/light', { on: false });
    log(C.yel, 'гэрэл', L.ref + ' асахгүй байна (админд мэдэгдэл)');
  }
}

async function leak(devs) {
  // засвар нь дуусаагүй ус алдалттай айлд дахин «алдуулахгүй» (сервер ч давхардуулахгүй)
  const S = await call('GET', '/api/boot').then((b) => b.state || b);
  const open = new Set((S.leaks || []).filter((l) => l.st !== 'fixed').map((l) => l.b + '-' + l.u));
  let d = pick(devs.filter((x) => x.kind === 'leak' && !open.has(x.ref)));
  if (!d) {
    // мэдрэгчтэй бүх айлд алдалт нээлттэй (засвар дуусаагүй) → өөр айлд шинэ мэдрэгч + хавхлага суулгана
    const have = new Set(devs.filter((x) => x.kind === 'leak').map((x) => x.ref));
    const free = (S.units || [])
      .flat()
      .filter((u) => u && u.b && u.n && !open.has(u.b + '-' + u.n) && !have.has(u.b + '-' + u.n));
    if (!free.length) return log(C.dim, 'УС', 'сул айл алга — засвар дуусахыг хүлээж байна');
    const u = pick(free);
    d = await addDevice(devs, 'leak', u.b + '-' + u.n);
    await addDevice(devs, 'valve', u.b + '-' + u.n);
    log(C.dim, 'бүртгэв', 'шинэ ус алдалтын мэдрэгч + хавхлага ' + d.ref);
  }
  const room = pick(ROOMS);
  const r = await dev(d, 'POST', '/api/iot/leak', { room, battery: 80 + rand(20) });
  log(
    C.red,
    'УС',
    d.ref +
      ' · ' +
      room +
      ' · ' +
      r.leak +
      ' нээгдлээ' +
      (r.command ? ' → хавхлагад «хаа» команд' : ''),
  );
}

/** Хавхлагууд серверээс «хаа» гэсэн командыг 5 сек тутам татаж, гүйцэтгээд хариу илгээнэ */
async function valves(devs) {
  for (const d of devs.filter((x) => x.kind === 'valve')) {
    const cmds = await dev(d, 'GET', '/api/iot/commands');
    for (const c of cmds) {
      log(C.mag, 'хавхлага', d.ref + ' · команд «' + c.cmd + '» хүлээж авлаа… хааж байна');
      await new Promise((r) => setTimeout(r, 1500)); // мотор эргэх хугацаа
      await dev(d, 'POST', '/api/iot/commands/' + c.id + '/ack', { ok: true });
      log(C.grn, 'хавхлага', d.ref + ' · хаагдлаа ✓');
    }
  }
}

async function heartbeat(devs) {
  for (const d of devs)
    await dev(d, 'POST', '/api/iot/heartbeat', { battery: 70 + rand(30) }).catch(() => {});
}

/* ---------- 3. ажиллуулах ---------- */
const safe = (name, fn) => () =>
  fn().catch((e) =>
    log(
      C.red,
      'алдаа',
      name + ': ' + e.message + (e.status === 401 ? ' (төхөөрөмж устгагдсан бол --reset)' : ''),
    ),
  );

(async () => {
  try {
    const { devs } = await setup();
    const meters = await meterBase(devs);
    console.log(
      '\n  Хуурамч мэдрэгчүүд ажиллаж байна. Админ, ажилтан, оршин суугчийн хуудсаа нээгээд хараарай.\n' +
        '  ' +
        C.dim +
        'Зогсоох: Ctrl+C' +
        (MINUTES ? ' · ' + MINUTES + ' минутын дараа өөрөө зогсоно' : '') +
        C.off +
        '\n',
    );
    if (MINUTES)
      setTimeout(() => {
        log(C.yel, 'зогслоо', MINUTES + ' минут өнгөрлөө (--minutes 0 гэвэл зогсохгүй)');
        process.exit(0);
      }, MINUTES * 60000);
    setInterval(
      safe('event', () => tick(devs, meters)),
      EVERY,
    );
    setInterval(
      safe('valve', () => valves(devs)),
      2000,
    );
    setInterval(
      safe('heartbeat', () => heartbeat(devs)),
      60000,
    );
    if (LEAK_EVERY) {
      // эхний ус алдалт хурдан (≤10 сек), дараа нь LEAK_EVERY тутам
      setTimeout(
        () => {
          safe('leak', () => leak(devs))();
          setInterval(
            safe('leak', () => leak(devs)),
            LEAK_EVERY,
          );
        },
        Math.min(10000, LEAK_EVERY),
      );
    }
  } catch (e) {
    console.error(C.red + 'Симулятор эхэлсэнгүй: ' + e.message + C.off);
    if (/ECONNREFUSED|fetch failed/.test(String(e.cause || e.message)))
      console.error('Сервер ажиллаж байна уу? → npm start (эсвэл --url ...)');
    process.exit(1);
  }
})();
