/*
 * Backend API-ийн тест (SQLite санах ойд, демо өгөгдөлтэй):  node tests/server.test.js
 * Нэвтрэлт, эрх, хотхоны тусгаарлалт, бүртгэл, map, хүсэлт, гэрэл, ус алдалт (IoT), төлбөр,
 * зогсоол, санхүү, мэдэгдэл, cron, CSRF, статик файлын хамгаалалт.
 */
const assert = require('assert');
const path = require('path');

process.env.SQLITE_PATH = 'memory';
process.env.QUIET = '1';
process.env.CRON_SECRET = 'test-cron';
const server = require(path.join(__dirname, '..', 'server', 'server.js'));
const db = require(path.join(__dirname, '..', 'server', 'db.js'));
const { seed } = require(path.join(__dirname, '..', 'server', 'seed.js'));
const Legacy = require(path.join(__dirname, '..', 'js', 'accounts.js'));

const PNG = Buffer.concat([
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
  Buffer.alloc(64),
]);
let base = '';
let passed = 0,
  failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    failed++;
    console.log(
      '  ✗ ' + name + '\n    ' + (e.stack || e.message).split('\n').slice(0, 3).join('\n    '),
    );
  }
}

/** Cookie хадгалдаг жижиг client */
class Client {
  constructor() {
    this.cookie = '';
  }
  async req(method, url, body, headers = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    let b;
    if (Buffer.isBuffer(body)) {
      b = body;
      h['content-type'] = h['content-type'] || 'image/png';
    } else if (body !== undefined) {
      b = JSON.stringify(body);
      h['content-type'] = h['content-type'] || 'application/json';
    }
    const r = await fetch(base + url, { method, headers: h, body: b });
    for (const c of r.headers.getSetCookie()) {
      const [k, v] = c.split(';')[0].split('=');
      if (k === 'sokh_sid') this.cookie = v ? 'sokh_sid=' + v : '';
    }
    const text = await r.text();
    let j = null;
    try {
      j = JSON.parse(text);
    } catch (e) {
      j = text;
    }
    return { status: r.status, j, headers: r.headers };
  }
  get(u, h) {
    return this.req('GET', u, undefined, h);
  }
  post(u, b = {}, h) {
    return this.req('POST', u, b, h);
  }
  async login(role, cx, login, pw) {
    const r = await this.post('/api/accounts/login', { role, cx, login, pw });
    assert.strictEqual(r.status, 200, JSON.stringify(r.j));
    return this;
  }
}
const as = (role, cx = 'narny') =>
  new Client().login(
    role,
    cx,
    ...{
      admin: ['admin', 'admin2026'],
      staff: ['EMP-001', 'staff2026'],
      resident: ['9911 2233', 'bat2026'],
    }[role],
  );
const one = async (sql, p) => (await db.query(sql, p)).rows[0];
/** /api/boot — хуудас ачаалахад UI-ийн татдаг бүх өгөгдөл */
const boot = async (c) => (await c.get('/api/boot')).j;
const notifs = async (c) => {
  const b = await boot(c);
  return b.notifs[b.role];
};
const ok = (r) => assert.ok(r.status === 200, r.status + ' ' + JSON.stringify(r.j));

server.listen(0, async () => {
  base = 'http://127.0.0.1:' + server.address().port;
  await db.ready();
  await seed();
  const admin = await as('admin');
  const resident = await as('resident');
  const lift = await as('staff'); // Ж. Нарантуяа · Лифт, Засвар

  console.log('Статик файл, CSRF');
  await test('index.html өгнө, server/ node_modules/ .git нууцлагдана', async () => {
    const c = new Client();
    assert.strictEqual((await c.get('/')).status, 200);
    for (const u of [
      '/server/server.js',
      '/node_modules/pg/package.json',
      '/.git/config',
      '/package.json',
    ])
      assert.strictEqual((await c.get(u)).status, 403, u);
  });
  await test('form төрлийн POST-ыг хүлээж авахгүй (CSRF)', async () => {
    const r = await admin.req('POST', '/api/auth/logout', '{}', { 'content-type': 'text/plain' });
    assert.strictEqual(r.status, 415);
  });

  console.log('1. Нэвтрэлт');
  await test('нууц үг буруу → 400, cookie-гүй', async () => {
    const c = new Client();
    const r = await c.post('/api/accounts/login', {
      role: 'admin',
      cx: 'narny',
      login: 'admin',
      pw: 'xxxxxx',
    });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(c.cookie, '');
  });
  await test('X-Sokh-Role header-ээр админ болж чадахгүй', async () => {
    const r = await new Client().get('/api/accounts', {
      'X-Sokh-Role': 'admin',
      'X-Sokh-Cx': 'narny',
    });
    assert.strictEqual(r.status, 401);
  });
  await test('оршин суугч админы endpoint руу орж чадахгүй', async () => {
    assert.strictEqual((await resident.get('/api/accounts')).status, 403);
  });
  await test('/me: оршин суугч өөрийн айлтай', async () => {
    const r = await resident.get('/api/boot');
    ok(r);
    assert.strictEqual(r.j.me.name, 'Бат');
    assert.deepStrictEqual([r.j.me.b, r.j.me.n], [5, 34]);
    assert.strictEqual(r.j.me.pw, undefined);
  });
  await test('8 удаа буруу оролдвол 429', async () => {
    const c = new Client();
    let r;
    for (let i = 0; i < 9; i++)
      r = await c.post('/api/accounts/login', {
        role: 'staff',
        cx: 'od',
        login: 'EMP-002',
        pw: 'bad' + i,
      });
    assert.strictEqual(r.status, 429);
  });
  await test('хуучин (cyrb53) hash-тай бүртгэл нэвтрэхэд scrypt болно', async () => {
    await db.query(
      "insert into accounts (id, cx_id, role, login, login_key, name, pw) values ('old1', 'narny', 'admin', 'old', 'old', 'Хуучин', $1)",
      [Legacy.hash('oldpass1', 'old1')],
    );
    await new Client().login('admin', 'narny', 'old', 'oldpass1');
    assert.ok((await one("select pw from accounts where id = 'old1'")).pw.startsWith('s1$'));
  });
  await test('нууц үг солих → бусад session хаагдана', async () => {
    const a = await new Client().login('staff', 'narny', 'EMP-012', 'staff2026');
    const b = await new Client().login('staff', 'narny', 'EMP-012', 'staff2026');
    ok(await a.post('/api/auth/password', { old: 'staff2026', pw: 'newpass1', pw2: 'newpass1' }));
    assert.strictEqual((await b.get('/api/boot')).status, 401);
    ok(await a.get('/api/boot'));
  });
  await test('SMS OTP-оор нууц үг сэргээх', async () => {
    const c = new Client();
    ok(await c.post('/api/auth/otp/request', { role: 'staff', cx: 'narny', login: 'EMP-007' }));
    const m = await one(
      "select body from outbox where body like '%сэргээх код%' order by id desc limit 1",
    );
    const code = /(\d{6})/.exec(m.body)[1];
    const bad = await c.post('/api/auth/otp/reset', {
      role: 'staff',
      cx: 'narny',
      login: 'EMP-007',
      code: '000000',
      pw: 'reset123',
      pw2: 'reset123',
    });
    assert.strictEqual(bad.status, 400);
    ok(
      await c.post('/api/auth/otp/reset', {
        role: 'staff',
        cx: 'narny',
        login: 'EMP-007',
        code,
        pw: 'reset123',
        pw2: 'reset123',
      }),
    );
    await c.login('staff', 'narny', 'EMP-007', 'reset123');
    // байхгүй хэрэглэгчид ч ижил хариу
    ok(
      await new Client().post('/api/auth/otp/request', {
        role: 'staff',
        cx: 'narny',
        login: 'EMP-999',
      }),
    );
  });
  await test('гарах → session устна', async () => {
    const c = await as('resident');
    ok(await c.post('/api/auth/logout'));
    assert.strictEqual((await c.get('/api/boot')).status, 401);
  });

  console.log('Бүртгэл');
  let regId;
  await test('оршин суугчийн хүсэлт → pending → админ батална → нэвтэрнэ', async () => {
    const c = new Client();
    const r = await c.post('/api/accounts/register', {
      role: 'resident',
      cx: 'narny',
      name: 'Д. Цэцэг',
      phone: '99001122',
      pw: 'tsetseg1',
      pw2: 'tsetseg1',
      b: 1,
      u: 7,
    });
    ok(r);
    regId = r.j.acc.id;
    const l = await c.post('/api/accounts/login', {
      role: 'resident',
      cx: 'narny',
      login: '99001122',
      pw: 'tsetseg1',
    });
    assert.strictEqual(l.j.status, 'pending');
    assert.ok((await notifs(admin)).some((x) => x.t === 'Шинэ бүртгэлийн хүсэлт'));
    ok(await admin.req('PATCH', '/api/accounts/' + regId, { status: 'active' }));
    await c.login('resident', 'narny', '99001122', 'tsetseg1');
    const me = (await boot(c)).me;
    assert.deepStrictEqual([me.b, me.n], [1, 7]);
  });
  await test('байхгүй тоотоор бүртгүүлэхгүй', async () => {
    const r = await new Client().post('/api/accounts/register', {
      role: 'resident',
      cx: 'narny',
      name: 'Х. Тест',
      phone: '99001133',
      pw: 'abcdef',
      pw2: 'abcdef',
      b: 1,
      u: 9999,
    });
    assert.strictEqual(r.status, 400);
  });
  await test('өөр хотхоны админ бүртгэлийг өөрчилж чадахгүй', async () => {
    const other = await as('admin', 'altan');
    assert.strictEqual(
      (await other.req('PATCH', '/api/accounts/' + regId, { status: 'disabled' })).status,
      404,
    );
  });
  await test('идэвхгүй болговол session нь хаагдана', async () => {
    const c = await new Client().login('resident', 'narny', '99001122', 'tsetseg1');
    ok(await admin.req('PATCH', '/api/accounts/' + regId, { status: 'disabled' }));
    assert.strictEqual((await c.get('/api/boot')).status, 401);
  });
  await test('ажилтан үүсгэх → EMP-101, ангилал албан тушаалаас', async () => {
    const r = await admin.post('/api/accounts/staff', {
      name: 'Б. Шинэ',
      pos: 'Сантехникч',
      phone: '88112233',
      pw: 'staff123',
    });
    ok(r);
    assert.strictEqual(r.j.acc.login, 'EMP-101');
    assert.deepStrictEqual(r.j.acc.cats, ['Сантехник']);
  });

  console.log('2–3. Хотхон, map');
  let sokh;
  await test('шинэ СӨХ: хотхон + map + айл + админ нэг гүйлгээнд', async () => {
    sokh = new Client();
    const r = await sokh.post('/api/accounts/register', {
      role: 'admin',
      sokh: 'Шинэ СӨХ',
      n: 'Шинэ хотхон',
      d: 'Баянгол',
      nb: 2,
      fl: 9,
      login: 'shine',
      name: 'Г. Бат',
      phone: '99887766',
      pw: 'shine123',
      pw2: 'shine123',
    });
    ok(r);
    const cx = r.j.acc.cx;
    const u = await one('select count(*) n from units where cx_id = $1', [cx]);
    assert.strictEqual(
      u.n,
      r.j.layout.buildings.reduce((a, b) => a + b.units, 0),
    );
    ok(await sokh.get('/api/boot'));
    const L = r.j.layout;
    L.buildings = L.buildings.slice(0, 1);
    ok(await sokh.req('PUT', '/api/layouts/' + cx, L));
    assert.strictEqual(
      (await one('select count(*) n from units where cx_id = $1 and active', [cx])).n,
      L.buildings[0].units,
    );
    assert.strictEqual((await admin.req('PUT', '/api/layouts/' + cx, L)).status, 403);
    const list = await new Client().get('/api/layouts');
    assert.ok(list.j.some((x) => x.id === cx));
  });
  await test('ижил нэртэй хотхон давхар бүртгэгдэхгүй', async () => {
    const r = await new Client().post('/api/accounts/register', {
      role: 'admin',
      sokh: 'X',
      n: 'Нарны хотхон',
      nb: 1,
      fl: 5,
      login: 'dup',
      name: 'Д. Д',
      phone: '99887755',
      pw: 'abcdef',
      pw2: 'abcdef',
    });
    assert.strictEqual(r.status, 400);
  });
  await test('хотхоны нийтийн жагсаалт, тохиргоо', async () => {
    const r = await new Client().get('/api/complexes');
    assert.ok(r.j.find((x) => x.id === 'narny').units > 1000);
    const s = await admin.req('PUT', '/api/settings', { sla: 45, invoice: { day: 5 } });
    ok(s);
    assert.strictEqual(s.j.sla, 45);
    assert.strictEqual(s.j.invoice.day, 5);
    assert.strictEqual(
      (await admin.req('PUT', '/api/settings', { invoice: { day: 40 } })).status,
      400,
    );
  });
  await test('зураг upload: зөвхөн зураг, нийтийн/хувийн', async () => {
    const up = await admin.post('/api/files?public=1', PNG);
    ok(up);
    assert.strictEqual((await new Client().get('/' + up.j.url)).status, 200);
    assert.strictEqual(
      (await admin.post('/api/files', Buffer.from('not an image'), { 'content-type': 'image/png' }))
        .status,
      400,
    );
    const priv = await resident.post('/api/files', PNG);
    assert.strictEqual((await new Client().get('/' + priv.j.url)).status, 401);
    assert.strictEqual((await (await as('admin', 'altan')).get('/' + priv.j.url)).status, 404);
  });

  console.log('4. Айл');
  await test('айлын жагсаалт өр, төлөвтэй; хайлт; засах', async () => {
    const u = (await boot(admin)).units.flat().find((x) => x.b === 5 && x.n === 34);
    assert.strictEqual(u.owner, 'Бат');
    assert.strictEqual(u.st, 2); // энэ сарын төлбөр төлөөгүй
    ok(await admin.req('PATCH', '/api/units/' + u.id, { tenant: 'Т. Түрээс', fee: 97000 }));
    assert.strictEqual(
      (await one('select tenant from units where id = $1', [u.id])).tenant,
      'Т. Түрээс',
    );
    const s = (await boot(lift)).units.flat().find((x) => x.b === 5 && x.n === 34);
    assert.strictEqual(s.owner, undefined); // ажилтан эзэн, өр харахгүй
    assert.strictEqual(s.amt, 0);
  });

  console.log('6. Засварын хүсэлт');
  let req;
  await test('оршин суугч хүсэлт → ангиллын ажилтанд очно', async () => {
    const r = await resident.post('/api/requests', {
      title: 'Лифтний товч ажиллахгүй',
      cat: 'Лифт',
      priority: 'HIGH',
      descr: '7 давхар',
      force: true,
    });
    ok(r);
    req = r.j;
    assert.ok(/^REQ-\d+$/.test(req.code));
    assert.ok((await boot(lift)).reqs.some((x) => x.rid === req.id));
    const plumber = await new Client().login('staff', 'narny', 'EMP-003', 'staff2026');
    assert.ok(!(await boot(plumber)).reqs.some((x) => x.rid === req.id));
  });
  await test('хүлээж авах → зэрэг дарвал хоёр дахь нь авахгүй', async () => {
    ok(await lift.post('/api/requests/' + req.id + '/take'));
    const other = await new Client().login('staff', 'narny', 'EMP-010', 'staff2026');
    assert.ok(
      [400, 404, 409].includes((await other.post('/api/requests/' + req.id + '/take')).status),
    );
    assert.ok((await notifs(resident)).some((x) => x.t === 'Хүсэлтийг хүлээн авлаа'));
  });
  await test('зураггүй шийдэгдсэн болгохгүй; зурагтай бол тайланд бүртгэгдэнэ', async () => {
    ok(await lift.post('/api/requests/' + req.id + '/status', { status: 2 }));
    assert.strictEqual(
      (await lift.post('/api/requests/' + req.id + '/status', { status: 4 })).status,
      400,
    );
    assert.strictEqual(
      (await resident.post('/api/requests/' + req.id + '/photos?kind=after', PNG)).status,
      403,
    );
    ok(await lift.post('/api/requests/' + req.id + '/photos?kind=after', PNG));
    ok(await lift.post('/api/requests/' + req.id + '/status', { status: 4 }));
    const w = await one('select * from works where request_id = $1', [req.id]);
    assert.ok(w && w.by_name === 'Ж. Нарантуяа');
    assert.strictEqual((await boot(resident)).reqs.find((x) => x.rid === req.id).photos, 1);
    const ev = await db.query(
      'select status from request_events where request_id = $1 order by id',
      [req.id],
    );
    assert.deepStrictEqual(
      ev.rows.map((e) => e.status),
      [0, 1, 2, 4],
    );
  });
  await test('буруу шилжилт (0 → 4) болон бусдын хүсэлтийг өөрчлөхгүй', async () => {
    const r = await resident.post('/api/requests', { title: 'Цонх хагарсан', cat: 'Засвар', force: true });
    assert.strictEqual(
      (await lift.post('/api/requests/' + r.j.id + '/status', { status: 4 })).status,
      400,
    );
  });
  await test('SLA хэтэрвэл админд нэг удаа мэдэгдэнэ', async () => {
    const r = await resident.post('/api/requests', { title: 'Хаалга түгжигдэхгүй', cat: 'Засвар', force: true });
    await db.query("update requests set created_at = now('-2 hours') where id = $1", [r.j.id]);
    await admin.get('/api/boot');
    await admin.get('/api/boot');
    const n = await db.query(
      "select count(*) n from notifications where account_id = 'narny-admin' and title = 'SLA хэтэрсэн хүсэлт' and body like $1",
      [r.j.code + '%'],
    );
    assert.strictEqual(n.rows[0].n, 1);
  });

  console.log('6б. Хүсэлт хаах, архив, зураг');
  await test('дэлгэрэнгүй: үйл явдал, өмнө/дараах зураг, эрх', async () => {
    const d = (await resident.get('/api/requests/' + req.id)).j;
    assert.strictEqual(d.code, req.code);
    assert.deepStrictEqual(
      d.events.map((e) => e.status),
      [0, 1, 2, 4],
    );
    assert.strictEqual(d.photos.length, 1);
    assert.strictEqual(d.photos[0].kind, 'after');
    assert.strictEqual((await resident.get('/' + d.photos[0].url)).status, 200);
    assert.deepStrictEqual(d.can.closeKinds, ['completed']); // шийдэгдсэн → оршин суугч баталгаажуулж хаана
    assert.strictEqual(d.can.after, false);
    const s = (await lift.get('/api/requests/' + req.id)).j;
    assert.strictEqual(s.can.close, false); // ажилтан хаахгүй
    assert.strictEqual(s.can.after, true); // засварын дараа нэмэлт зураг оруулж болно
  });
  await test('шийдэгдсэний дараа ажилтан нэмэлт «дараах» зураг оруулна; «өмнөх» зураг болохгүй', async () => {
    ok(await lift.post('/api/requests/' + req.id + '/photos?kind=after', PNG));
    assert.strictEqual(
      (await resident.post('/api/requests/' + req.id + '/photos?kind=before', PNG)).status,
      400,
    );
    assert.strictEqual((await resident.get('/api/requests/' + req.id)).j.photos.length, 2);
  });
  await test('ажилтан хаахгүй; өөр айлын оршин суугч хаахгүй; эзэн нь хаана', async () => {
    assert.strictEqual((await lift.post('/api/requests/' + req.id + '/close', {})).status, 403);
    const d = (await resident.post('/api/requests/' + req.id + '/close', { note: 'Сайн засчээ' }))
      .j;
    assert.ok(d.closed_at);
    assert.strictEqual(d.close_kind, 'completed');
    assert.ok(d.closed_by);
    assert.strictEqual((await resident.post('/api/requests/' + req.id + '/close', {})).status, 400); // давхар хаахгүй
    assert.strictEqual(
      (await lift.post('/api/requests/' + req.id + '/photos?kind=after', PNG)).status,
      400,
    ); // хаагдсан
    assert.ok((await notifs(admin)).some((n) => n.t.startsWith('Хүсэлт хаагдлаа')));
  });
  await test('архив: хаагдсан хүсэлт эрхээр шүүгдэж, хайлтаар олдоно', async () => {
    const a = (await admin.get('/api/requests?scope=closed&q=' + encodeURIComponent('лифтний'))).j;
    assert.ok(
      a.items.some((x) => x.id === req.id && x.close_kind === 'completed' && x.photos === 2),
    );
    assert.ok(
      (await resident.get('/api/requests?scope=closed')).j.items.some((x) => x.id === req.id),
    );
    assert.ok((await lift.get('/api/requests?scope=closed')).j.items.some((x) => x.id === req.id));
    const plumber = await new Client().login('staff', 'narny', 'EMP-003', 'staff2026');
    assert.ok(
      !(await plumber.get('/api/requests?scope=closed')).j.items.some((x) => x.id === req.id),
    );
    const other = await as('admin', 'altan');
    assert.ok(
      !(await other.get('/api/requests?scope=closed')).j.items.some((x) => x.id === req.id),
    );
    assert.strictEqual((await other.get('/api/requests/' + req.id)).status, 404);
  });
  await test('оршин суугч ажил явагдаж буй хүсэлтийг хаахгүй, шинэ хүсэлтээ цуцална', async () => {
    const r = (
      await resident.post('/api/requests', { title: 'Хонх дуугарахгүй', cat: 'Цахилгаан', force: true })
    ).j;
    const d = (await resident.post('/api/requests/' + r.id + '/close', {})).j;
    assert.strictEqual(d.close_kind, 'cancelled');
    assert.ok(!(await boot(admin)).reqs.some((x) => x.rid === r.id)); // цуцалсан нь идэвхтэй жагсаалтад орохгүй
    const r2 = (
      await resident.post('/api/requests', { title: 'Шүршүүр гоожиж байна', cat: 'Засвар', force: true })
    ).j;
    ok(await lift.post('/api/requests/' + r2.id + '/take'));
    assert.strictEqual((await resident.post('/api/requests/' + r2.id + '/close', {})).status, 400);
  });
  await test('админ шийдэгдээгүйг «дууссан» гэж хаана (тайланд бүртгэгдэнэ), дахин нээнэ', async () => {
    // «Шүршүүр» (Засвар) нээлттэй хэвээр → давхардлын анхааруулгыг force-оор алгасна
    const r = (
      await resident.post('/api/requests', {
        title: 'Коридорын хаалга',
        cat: 'Засвар',
        force: true,
      })
    ).j;
    assert.strictEqual((await resident.post('/api/requests/' + r.id + '/reopen', {})).status, 403);
    // дараах зураггүй «дууссан» гэж хаахгүй; цуцалж болно
    assert.strictEqual(
      (await admin.post('/api/requests/' + r.id + '/close', { kind: 'completed' })).status,
      400,
    );
    ok(await admin.post('/api/requests/' + r.id + '/photos?kind=after', PNG));
    const d = (
      await admin.post('/api/requests/' + r.id + '/close', { kind: 'completed', note: 'Шалгав' })
    ).j;
    assert.strictEqual(d.status, 4);
    assert.ok(await one('select id from works where request_id = $1', [r.id]));
    assert.strictEqual(
      (await admin.post('/api/requests/' + r.id + '/status', { status: 2 })).status,
      400,
    );
    const o = (await admin.post('/api/requests/' + r.id + '/reopen', { note: 'Дахин эвдэрсэн' })).j;
    assert.strictEqual(o.closed_at, null);
    assert.strictEqual(o.status, 0);
    assert.ok((await boot(admin)).reqs.some((x) => x.rid === r.id && x.st === 0));
    const row = await one('select * from audit_log where action = $1 order by id desc limit 1', [
      'request.reopen',
    ]);
    assert.ok(row);
  });
  await test('оршин суугч ижил ангиллаар нээлттэй хүсэлттэй бол 409; force-оор илгээнэ', async () => {
    const a = await resident.post('/api/requests', { title: 'Хогийн сав дүүрсэн', cat: 'Тохижилт' });
    ok(a);
    const b = await resident.post('/api/requests', { title: 'Хогийн сав дүүрсэн', cat: 'Тохижилт' });
    assert.strictEqual(b.status, 409);
    assert.ok(b.j.error.includes(a.j.code));
    ok(
      await resident.post('/api/requests', {
        title: 'Хогийн сав дүүрсэн',
        cat: 'Тохижилт',
        force: true,
      }),
    );
  });
  await test('админ нэг айлын давхардсан хүсэлтүүдийг нэг дор хаана', async () => {
    const mine = (await boot(admin)).reqs.filter(
      (x) => x.title === 'Хогийн сав дүүрсэн' && !x.closed,
    );
    assert.strictEqual(mine.length, 2);
    const keep = mine.sort((a, b) => a.createdAt - b.createdAt)[0];
    const d = (await admin.get('/api/requests/' + keep.rid)).j;
    assert.strictEqual(d.dups.length, 1);
    assert.strictEqual((await resident.get('/api/requests/' + keep.rid)).j.dups.length, 0); // зөвхөн админд
    assert.strictEqual(
      (await resident.post('/api/requests/' + keep.rid + '/close-dups', {})).status,
      403,
    );
    const out = (await admin.post('/api/requests/' + keep.rid + '/close-dups', {})).j;
    assert.strictEqual(out.closedDups, 1);
    assert.strictEqual(out.dups.length, 0);
    assert.strictEqual(out.closed_at, null); // үндсэн хүсэлт нээлттэй үлдэнэ
    const gone = (await admin.get('/api/requests/' + d.dups[0].id)).j;
    assert.strictEqual(gone.close_kind, 'cancelled');
    assert.ok(gone.close_note.startsWith('Давхардсан'));
    assert.strictEqual(
      (await admin.post('/api/requests/' + keep.rid + '/close-dups', {})).status,
      400,
    );
  });

  console.log('6г. Машин бүртгэл, зочин, харуул');
  // хоёр харуулын нууц үгийг дээрх тестүүд сольсон: EMP-007 (OTP → reset123), EMP-012 (→ newpass1)
  const guard = await new Client().login('staff', 'narny', 'EMP-012', 'newpass1'); // П. Хишигээ · Харуул
  let car;
  await test('оршин суугч машинаа бүртгүүлнэ (хүлээгдэнэ); дугаарыг хэвийн болгоно; давхардуулахгүй', async () => {
    const r = await resident.post('/api/vehicles', { plate: '9876 уба', make: 'Prius', color: 'Цагаан' });
    ok(r);
    car = r.j;
    assert.strictEqual(car.plate, '9876 УБА');
    assert.strictEqual(car.status, 'pending');
    assert.strictEqual((await resident.post('/api/vehicles', { plate: '9876-УБА' })).status, 409);
    assert.strictEqual((await resident.post('/api/vehicles', { plate: '!!' })).status, 400);
    assert.ok((await notifs(admin)).some((n) => n.t === 'Машин бүртгүүлэх хүсэлт'));
    const mine = (await resident.get('/api/vehicles')).j;
    assert.ok(mine.items.some((x) => x.id === car.id));
  });
  await test('харуул: хүлээгдэж буй → батлагдсаны дараа оршин суугч; бүртгэлгүй; эрхгүй ажилтан шалгахгүй', async () => {
    assert.strictEqual((await guard.get('/api/gate/check?plate=9876УБА')).j.result, 'pending');
    assert.strictEqual((await lift.get('/api/gate/check?plate=9876УБА')).status, 403);
    assert.strictEqual((await resident.req('PATCH', '/api/vehicles/' + car.id, { status: 'active' })).status, 403);
    const a = (await admin.req('PATCH', '/api/vehicles/' + car.id, { status: 'active' })).j;
    assert.strictEqual(a.status, 'active');
    const g = (await guard.get('/api/gate/check?plate=' + encodeURIComponent('9876 уба'))).j;
    assert.strictEqual(g.result, 'resident');
    assert.ok(g.unit);
    assert.strictEqual((await guard.get('/api/gate/check?plate=0000ААА')).j.result, 'unknown');
    const log = (await admin.get('/api/gate/log')).j.items;
    assert.ok(log.length >= 3 && log[0].by);
    // units.plate (Орон сууц хуудас) батлагдсан машинтай таарна
    assert.strictEqual((await boot(resident)).me.plate, '9876 УБА');
  });
  await test('зочны түр эрх: харуул «зочин» гэж харна; цуцалбал бүртгэлгүй болно', async () => {
    const p = (await resident.post('/api/guest-passes', { plate: '5678 УНА', guest: 'Болд', hours: 3 })).j;
    assert.strictEqual(p.plate, '5678 УНА');
    const g = (await guard.get('/api/gate/check?plate=5678УНА')).j;
    assert.strictEqual(g.result, 'guest');
    assert.strictEqual(g.guest, 'Болд');
    ok(await resident.req('DELETE', '/api/guest-passes/' + p.id));
    assert.strictEqual((await guard.get('/api/gate/check?plate=5678УНА')).j.result, 'unknown');
  });
  await test('админ тоотоор шууд бүртгэнэ; өөр айлын дугаарыг давхардуулахгүй; айлд 3 хүртэл', async () => {
    const a = (await admin.post('/api/vehicles', { unit: '1-1', plate: '1111 УБА' })).j;
    assert.strictEqual(a.status, 'active');
    assert.strictEqual((await resident.post('/api/vehicles', { plate: '1111 УБА' })).status, 409);
    ok(await resident.post('/api/vehicles', { plate: '2222 УБА' }));
    ok(await resident.post('/api/vehicles', { plate: '3333 УБА' }));
    assert.strictEqual((await resident.post('/api/vehicles', { plate: '4444 УБА' })).status, 400);
    const other = await as('admin', 'altan');
    assert.ok(!(await other.get('/api/vehicles')).j.items.some((x) => x.plate === '9876 УБА'));
    ok(await resident.req('DELETE', '/api/vehicles/' + car.id));
    assert.strictEqual((await boot(resident)).me.plate, '');
  });

  console.log('6в. Камер');
  await test('камер: зөвхөн админ; RTSP, нууц үгтэй хаяг, эх үүсвэргүйг хүлээж авахгүй', async () => {
    assert.strictEqual((await resident.get('/api/cameras')).status, 403);
    assert.strictEqual(
      (await lift.post('/api/cameras', { name: 'X', stream_url: 'https://a.b/c' })).status,
      403,
    );
    assert.strictEqual(
      (await admin.post('/api/cameras', { name: 'Хаалга', stream_url: 'rtsp://1.2.3.4/live' }))
        .status,
      400,
    );
    assert.strictEqual(
      (await admin.post('/api/cameras', { name: 'Хаалга', stream_url: 'http://u:p@1.2.3.4/x' }))
        .status,
      400,
    );
    assert.strictEqual((await admin.post('/api/cameras', { name: 'Хаалга' })).status, 400);
    assert.strictEqual(
      (
        await admin.post('/api/cameras', {
          name: 'Хаалга',
          kind: 'flash',
          image_url: 'https://a.b/c.jpg',
        })
      ).status,
      400,
    );
  });
  await test('камер: нэмэх → server төлөв шалгана; засах, устгах; хотхоноор тусгаарлагдана', async () => {
    // локал server-ийн өөрийн хаяг — дотоод хаяг тул шалгахгүй (unknown)
    const c1 = (
      await admin.post('/api/cameras', {
        name: 'Гол хаалга',
        location: 'Хаалга',
        kind: 'image',
        image_url: base + '/index.html',
      })
    ).j;
    assert.strictEqual(c1.status, 'unknown');
    assert.ok(/Дотоод/.test(c1.status_note));
    const f = (await admin.req('POST', '/api/files', PNG)).j;
    const c2 = (
      await admin.post('/api/cameras', {
        name: 'Зогсоол',
        location: 'Зогсоол',
        kind: 'image',
        image_file_id: f.id,
      })
    ).j;
    assert.strictEqual(c2.image, 'api/files/' + f.id);
    const e = (
      await admin.req('PATCH', '/api/cameras/' + c1.id, { name: 'Гол хаалга 2', enabled: false })
    ).j;
    assert.strictEqual(e.name, 'Гол хаалга 2');
    assert.strictEqual(e.enabled, false);
    const list = (await admin.get('/api/cameras')).j;
    assert.deepStrictEqual(
      list.map((x) => x.location),
      ['Зогсоол', 'Хаалга'],
    );
    const other = await as('admin', 'altan');
    assert.strictEqual((await other.get('/api/cameras')).j.length, 0);
    assert.strictEqual(
      (await other.req('PATCH', '/api/cameras/' + c1.id, { name: 'x' })).status,
      404,
    );
    assert.strictEqual(
      (await other.req('POST', '/api/cameras', { name: 'X', image_file_id: f.id })).status,
      400,
    ); // өөр хотхоны файл
    ok(await admin.post('/api/cameras/check', {}));
    ok(await admin.req('DELETE', '/api/cameras/' + c1.id));
    assert.strictEqual((await admin.get('/api/cameras')).j.length, 1);
    assert.ok(await one("select id from audit_log where action = 'camera.delete'"));
  });
  await test('утасны камер: QR түлхүүрээр холбогдоно; offer → answer signaling; дахин холбоход хуучин түлхүүр хүчингүй', async () => {
    const SDP = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\n';
    const phone = new Client();
    const cam = (await admin.post('/api/cameras', { name: 'Утас', kind: 'phone' })).j;
    assert.strictEqual(cam.kind, 'phone');
    assert.ok(cam.pair.length >= 20);
    assert.strictEqual(cam.status, 'unknown');
    // утас холбогдоогүй → session үүсэхгүй
    assert.strictEqual((await admin.post('/api/cameras/' + cam.id + '/rtc', { sdp: SDP })).j.offline, true);
    assert.strictEqual((await phone.post('/api/phonecam/poll', { t: 'x'.repeat(32) })).status, 404);
    const p1 = (await phone.post('/api/phonecam/poll', { t: cam.pair })).j;
    assert.strictEqual(p1.cam.name, 'Утас');
    assert.ok(p1.ice.length);
    assert.strictEqual((await admin.get('/api/cameras')).j.find((x) => x.id === cam.id).status, 'online');
    assert.strictEqual((await resident.post('/api/cameras/' + cam.id + '/rtc', { sdp: SDP })).status, 403);
    assert.strictEqual((await admin.post('/api/cameras/' + cam.id + '/rtc', { sdp: 'hi' })).status, 400);
    const { sid } = (await admin.post('/api/cameras/' + cam.id + '/rtc', { sdp: SDP })).j;
    assert.ok(sid);
    assert.strictEqual((await admin.get('/api/cameras/' + cam.id + '/rtc/' + sid)).j.answer, null);
    const p2 = (await phone.post('/api/phonecam/poll', { t: cam.pair, have: ['old'] })).j;
    assert.deepStrictEqual(p2.offers.map((o) => o.sid), [sid]);
    assert.deepStrictEqual(p2.gone, ['old']);
    ok(await phone.post('/api/phonecam/answer', { t: cam.pair, sid, sdp: SDP + 'a=x\r\n' }));
    assert.strictEqual((await phone.post('/api/phonecam/answer', { t: cam.pair, sid, sdp: SDP })).status, 404);
    assert.ok((await admin.get('/api/cameras/' + cam.id + '/rtc/' + sid)).j.answer.includes('a=x'));
    // өөр хотхоны админ үзэж чадахгүй
    const other = await as('admin', 'altan');
    assert.strictEqual((await other.post('/api/cameras/' + cam.id + '/rtc', { sdp: SDP })).status, 404);
    ok(await admin.req('DELETE', '/api/cameras/' + cam.id + '/rtc/' + sid));
    assert.deepStrictEqual((await phone.post('/api/phonecam/poll', { t: cam.pair, have: [sid] })).j.gone, [sid]);
    // дахин холбох → хуучин холбоос ажиллахгүй
    const re = (await admin.post('/api/cameras/' + cam.id + '/pair', {})).j;
    assert.notStrictEqual(re.pair, cam.pair);
    assert.strictEqual((await phone.post('/api/phonecam/poll', { t: cam.pair })).status, 404);
    ok(await phone.post('/api/phonecam/bye', { t: re.pair }));
    assert.strictEqual((await admin.get('/api/cameras')).j.find((x) => x.id === cam.id).status, 'offline');
    ok(await admin.req('DELETE', '/api/cameras/' + cam.id));
  });
  await test('камер: дотоод сүлжээний хаягийг танина (SSRF хамгаалалт)', async () => {
    const Cam = require(path.join(__dirname, '..', 'server', 'lib', 'cameras.js'));
    for (const h of [
      'localhost',
      '127.0.0.1',
      '10.0.0.5',
      '192.168.1.20',
      '172.20.0.1',
      '169.254.169.254',
      '[::1]',
      'cam.local',
    ])
      assert.ok(Cam.isPrivateHost(h), h);
    for (const h of ['example.com', '8.8.8.8', '172.32.0.1', 'fcbank.mn'])
      assert.ok(!Cam.isPrivateHost(h), h);
  });

  console.log('8. Гэрэл');
  await test('эвдэрсэн гэрэл → цахилгаанчинд даалгавар → засахад асна + тайлан', async () => {
    const f = await admin.post('/api/lights/L07/fix');
    ok(f);
    assert.ok(/Н\. Тунгалаг|Э\. Батжаргал/.test(f.j.msg));
    const r = await one("select * from requests where ref = 'light:L07' and cx_id = 'narny'");
    const el = await new Client().login(
      'staff',
      'narny',
      r.assignee_id.split('-').slice(1).join('-'),
      'staff2026',
    );
    ok(await el.post('/api/requests/' + r.id + '/status', { status: 2 }));
    ok(await el.post('/api/requests/' + r.id + '/photos?kind=after', PNG));
    ok(await el.post('/api/requests/' + r.id + '/status', { status: 4 }));
    assert.strictEqual(
      (await one("select status from lights where cx_id = 'narny' and id = 'L07'")).status,
      'on',
    );
    assert.ok(await one("select 1 from works where title like 'Гадна гэрэл L07%'"));
  });

  console.log('7. Ус алдалт (IoT)');
  await test('мэдрэгч → алдалт + хавхлага хаах команд → ack → хаагдсан → сантехникч → засагдсан', async () => {
    const leak = await admin.post('/api/devices', { kind: 'leak', ref: '3-10' });
    const valve = await admin.post('/api/devices', { kind: 'valve', ref: '3-10' });
    ok(leak);
    const dev = (d) => ({ 'x-device-id': d.j.device.id, 'x-device-key': d.j.key });
    const c = new Client();
    assert.strictEqual(
      (
        await c.post(
          '/api/iot/leak',
          {},
          { 'x-device-id': leak.j.device.id, 'x-device-key': 'wrong' },
        )
      ).status,
      401,
    );
    const r = await c.post('/api/iot/leak', { room: 'Гал тогоо', battery: 80 }, dev(leak));
    ok(r);
    assert.ok(r.j.command);
    const dup = await c.post('/api/iot/leak', { room: 'Гал тогоо' }, dev(leak));
    assert.strictEqual(dup.j.dup, true);
    const cmds = await c.get('/api/iot/commands', dev(valve));
    assert.strictEqual(cmds.j[0].cmd, 'close');
    ok(await c.post('/api/iot/commands/' + cmds.j[0].id + '/ack', { ok: true }, dev(valve)));
    const L = await one('select * from leaks where code = $1', [r.j.leak]);
    assert.strictEqual(L.status, 'closed');
    const a = await admin.post('/api/leaks/' + L.id + '/assign');
    ok(a);
    const rq = await one('select * from requests where ref = $1', ['leak:' + L.id]);
    const pl = await new Client().login(
      'staff',
      'narny',
      rq.assignee_id.split('-').slice(1).join('-'),
      'staff2026',
    );
    ok(await pl.post('/api/requests/' + rq.id + '/status', { status: 2 }));
    ok(await pl.post('/api/requests/' + rq.id + '/photos?kind=after', PNG));
    ok(await pl.post('/api/requests/' + rq.id + '/status', { status: 4 }));
    const done = (await boot(admin)).leaks.find((x) => x.lid === L.id);
    assert.strictEqual(done.st, 'fixed');
    assert.ok(done.times.every(Boolean));
    assert.ok(await one("select 1 from outbox where body like 'Ус алдаж байна%'"));
  });

  console.log('5. Төлбөр');
  await test('нэхэмжлэл давхардахгүй; оршин суугч QPay(mock)-аар төлнө; өр 0 болно', async () => {
    const next = new Date(Date.now() + 32 * 864e5).toISOString().slice(0, 7);
    const g = await admin.post('/api/invoices/run', { month: next });
    ok(g);
    assert.ok(g.j.n > 1000);
    assert.strictEqual((await admin.post('/api/invoices/run', { month: next })).j.n, 0);
    const bill = (await boot(resident)).bill;
    assert.ok(bill.due > 0);
    const p = await resident.post('/api/payments', { channel: 'Хаан банк' });
    ok(p);
    assert.strictEqual(p.j.status, 'pending');
    assert.strictEqual(p.j.amount, bill.due);
    const again = await resident.post('/api/payments', { channel: 'Хаан банк' });
    assert.strictEqual(again.j.id, p.j.id); // давхар нэхэмжлэх үүсгэхгүй
    const conf = await resident.post('/api/payments/' + p.j.id + '/mock-confirm');
    assert.strictEqual(conf.j.status, 'paid');
    assert.strictEqual(
      (await resident.post('/api/payments/' + p.j.id + '/mock-confirm')).j.status,
      'paid',
    );
    assert.strictEqual((await boot(resident)).bill.due, 0);
    assert.ok((await boot(admin)).payments.some((x) => x.inv === 'PAY-' + p.j.id));
    assert.strictEqual(
      (await (await as('resident', 'altan')).get('/api/payments/' + p.j.id)).status,
      404,
    );
  });
  await test('бэлэн төлбөр бүртгэх, сануулга (апп + SMS)', async () => {
    ok(
      await admin.post('/api/payments/manual', { unit: '1-1', amount: '50,000', channel: 'Бэлэн' }),
    );
    const r = await admin.post('/api/reminders', { all: true });
    ok(r);
    assert.ok(r.j.n > 10);
    assert.ok(await one("select 1 from outbox where body like 'СӨХ: Төлбөрийн сануулга%'"));
    assert.ok(
      await one(
        "select 1 from payments where cx_id = 'narny' and channel = 'Бэлэн' and status = 'paid'",
      ),
    );
    const h = (await boot(admin)).invHist;
    assert.ok(h.length && h.every((x) => x.sum > 0 && x.rate >= 0 && x.rate <= 1));
  });

  console.log('9. Зогсоол');
  await test('захиалах → давхар захиалахгүй → цуцлах; бусдын түрээсийн зогсоол', async () => {
    const slots = (await boot(resident)).slots;
    assert.ok(slots.every((s) => !s.plate || s.plate === '•••• •••' || s.mine)); // оршин суугч бусдын дугаар харахгүй
    const free = slots.find((s) => s.zone === 'p' && s.st === 0 && !s.own);
    const r = await resident.post('/api/parking/reserve', { slot_id: free.id });
    ok(r);
    const other = slots.find((s) => s.zone === 'p' && s.st === 0 && !s.own && s.id !== free.id);
    const twice = await resident.post('/api/parking/reserve', { slot_id: other.id });
    assert.strictEqual(twice.status, 400, JSON.stringify(twice.j));
    assert.strictEqual((await boot(resident)).slots.find((s) => s.id === free.id).st, 3);
    ok(await resident.post('/api/parking/cancel'));
    const rented = (await boot(admin)).slots.find((s) => s.own && s.own !== '5-34');
    assert.strictEqual(
      (await resident.post('/api/parking/reserve', { slot_id: rented.id })).status,
      400,
    );
  });
  await test('хугацаа дуусвал захиалга өөрөө цуцлагдана', async () => {
    const free = (await boot(resident)).slots.find((s) => s.zone === 'p' && s.st === 0 && !s.own);
    ok(await resident.post('/api/parking/reserve', { slot_id: free.id }));
    await db.query(
      "update slot_reservations set expires_at = now('-1 minute') where status = 'held'",
    );
    assert.strictEqual((await boot(resident)).slots.find((s) => s.id === free.id).st, 0);
    assert.strictEqual((await boot(resident)).park.stage, 'idle');
  });
  await test('мэдрэгч: захиалсан машин ирэхэд бүртгэнэ, гарахад дараалалд санал болгоно', async () => {
    const free = (await boot(resident)).slots.find((s) => s.zone === 'p' && s.st === 0 && !s.own);
    const d = await admin.post('/api/devices', { kind: 'slot', ref: free.id });
    const h = { 'x-device-id': d.j.device.id, 'x-device-key': d.j.key };
    ok(await resident.post('/api/parking/reserve', { slot_id: free.id }));
    const s1 = await new Client().post(
      '/api/iot/slot',
      { occupied: true, plate: '1234 УБА', battery: 15 },
      h,
    );
    assert.strictEqual(s1.j.state, 1);
    assert.strictEqual((await boot(resident)).park.stage, 'parked');
    // өөр оршин суугч дараалалд
    const r2 = await new Client().post('/api/accounts/register', {
      role: 'resident',
      cx: 'narny',
      name: 'Э. Дараа',
      phone: '99004455',
      pw: 'daraa123',
      pw2: 'daraa123',
      b: 2,
      u: 3,
    });
    ok(await admin.req('PATCH', '/api/accounts/' + r2.j.acc.id, { status: 'active' }));
    const c2 = await new Client().login('resident', 'narny', '99004455', 'daraa123');
    // бүх сул зогсоолыг дүүргэнэ → дараалалд зогсоно
    await db.query("update slots set state = 1 where cx_id = 'narny' and state = 0");
    ok(await c2.post('/api/parking/queue'));
    assert.strictEqual((await boot(c2)).park.stage, 'waiting');
    ok(await new Client().post('/api/iot/slot', { occupied: false }, h));
    const q = (await boot(c2)).park;
    assert.strictEqual(q.stage, 'found');
    assert.strictEqual(q.slot, free.id);
    assert.strictEqual(
      (await boot(await as('admin'))).slots.find((s) => s.id === free.id).sens,
      'low',
    );
    ok(await c2.post('/api/parking/reserve', { slot_id: free.id }));
  });
  await test('сарын түрээс: нэг айлд нэг л зогсоол, нэг зогсоол нэг айлд', async () => {
    const slots = (await boot(admin)).slots;
    const s = slots.find((x) => x.zone === 'p' && !x.own);
    assert.strictEqual(
      (await admin.post('/api/slots/' + s.id + '/rental', { unit: '5-34', fee: 60000 })).status,
      409,
    );
    ok(await admin.post('/api/slots/' + s.id + '/rental', { unit: '1-2', fee: '70,000' }));
    assert.strictEqual(
      (await admin.post('/api/slots/' + s.id + '/rental', { unit: '1-3', fee: 1 })).status,
      409,
    );
    const sum = await one(
      "select count(*) as n, sum(fee) as sum from slot_rentals where cx_id = 'narny' and end_at is null",
    );
    assert.ok(sum.n >= 7 && sum.sum >= 6 * 60000 + 70000);
    ok(await admin.req('DELETE', '/api/slots/' + s.id + '/rental'));
  });

  console.log('10. Санхүү');
  await test('сан, зарлага нийтлэх → оршин суугчид мэдэгдэл', async () => {
    const f0 = (await boot(resident)).fund;
    ok(
      await admin.post('/api/finance/ledger', {
        cat: 'Засвар',
        title: 'Шатны бариул',
        amount: 450000,
        vendor: 'Төмөр ХХК',
      }),
    );
    const f1 = (await boot(resident)).fund;
    assert.strictEqual(f1.spent - f0.spent, 450000);
    assert.ok((await notifs(resident)).some((n) => n.t === 'СӨХ шинэ зарлага нийтэллээ'));
    assert.strictEqual(
      (await resident.post('/api/finance/ledger', { title: 'x', amount: 1 })).status,
      403,
    );
  });
  await test('төлөвлөсөн зардал: үлдэгдэл хүрэлцэхгүй бол 409', async () => {
    const o = await admin.post('/api/finance/obligations', {
      cat: 'Засвар',
      title: 'Дээвэр солих',
      amount: 1900000000,
    });
    ok(o);
    assert.strictEqual(
      (await admin.post('/api/finance/obligations/' + o.j.item.id + '/pay')).status,
      409,
    );
    const small = await admin.post('/api/finance/obligations', {
      cat: 'Бусад',
      title: 'Цэцэг',
      amount: 10000,
    });
    ok(await admin.post('/api/finance/obligations/' + small.j.item.id + '/pay'));
    assert.strictEqual(
      (await admin.post('/api/finance/obligations/' + small.j.item.id + '/pay')).status,
      400,
    );
  });
  await test('хийсэн ажил, сарын тайлан нийтлэх', async () => {
    ok(
      await admin.post('/api/works', {
        cat: 'Тохижилт',
        title: 'Тоглоомын талбай будав',
        location: 'Төв талбай',
      }),
    );
    const mon = new Date().toISOString().slice(0, 7);
    const p = await admin.post('/api/reports/' + mon + '/publish');
    ok(p);
    assert.ok(p.j.summary.works >= 1);
    const b = await boot(resident);
    assert.ok(b.reportPub[mon]);
    assert.ok(b.months.length >= 1);
  });
  await test('сарын тайлангийн өгөгдөл (PDF): сан, зарлага, ажил, байр, хүсэлт; ажилтанд биш', async () => {
    const mon = new Date().toISOString().slice(0, 7);
    const r = (await resident.get('/api/reports/' + mon)).j;
    assert.strictEqual(r.month, mon);
    assert.ok(r.complex);
    assert.ok(r.published_at);
    assert.ok(typeof r.fund.balance === 'number');
    assert.ok(r.works.length >= 1);
    assert.ok(Array.isArray(r.ledger) && Array.isArray(r.buildings));
    assert.ok(r.requests.created >= 1);
    assert.strictEqual((await lift.get('/api/reports/' + mon)).status, 403);
    assert.strictEqual((await admin.get('/api/reports/2026-13')).status, 400);
  });

  console.log('11. Мэдэгдэл, sync, cron, audit');
  await test('мэдэгдэл хэрэглэгч бүрт тусдаа; бүгдийг уншсан болгох', async () => {
    const a = await notifs(resident);
    assert.ok(a.some((n) => n.unread));
    const other = await notifs(await as('resident', 'altan'));
    assert.ok(!other.some((n) => a.find((m) => m.id === n.id)));
    ok(await resident.post('/api/notifications/read'));
    assert.ok(!(await notifs(resident)).some((n) => n.unread));
  });
  await test('sync: ver өөрчлөлтөөр нэмэгдэнэ', async () => {
    const v0 = (await resident.get('/api/sync')).j.ver;
    ok(await admin.post('/api/works', { cat: 'Бусад', title: 'Шал угаав' }));
    const s = (await resident.get('/api/sync?since=0')).j;
    assert.ok(s.ver > v0);
    assert.ok(s.notifs.length > 0);
  });
  await test('delta sync: хамааралгүй хэрэглэгч юу ч татахгүй; хамаатайд зөвхөн өөрчлөгдсөн хэсэг', async () => {
    const vs = async (c) => (await c.get('/api/sync')).j.ver;
    const [va, vr, vl] = [await vs(admin), await vs(resident), await vs(lift)];
    ok(await resident.post('/api/requests', { title: 'Шатны гэрэл асахгүй', cat: 'Цахилгаан', force: true }));
    const sy = async (c, v) => (await c.get('/api/sync?since=999999999&ver=' + v)).j.parts;
    assert.ok((await sy(admin, va)).includes('reqs'), 'админ');
    assert.ok((await sy(resident, vr)).includes('reqs'), 'хүсэлт гаргасан айл');
    assert.ok(!(await sy(lift, vl)).includes('reqs'), 'Лифт/Засварын ажилтанд хамааралгүй');
    // ангилал нь таарвал ажилтанд хамаатай
    const vl2 = await vs(lift);
    ok(await resident.post('/api/requests', { title: 'Лифт чичирнэ', cat: 'Лифт', force: true }));
    assert.ok((await sy(lift, vl2)).includes('reqs'));
    // scope-гүй touch (жишээ нь ажил бүртгэх) → бүтнээр
    const vr2 = await vs(resident);
    ok(await admin.post('/api/works', { cat: 'Бусад', title: 'Цонх арчив' }));
    assert.deepStrictEqual(await sy(resident, vr2), ['all']);
    // хэт хуучин / дутуу бүртгэл → бүтнээр
    assert.deepStrictEqual(await sy(resident, 1), ['all']);
    // /api/boot?parts= зөвхөн тэр хэсгийг буцаана
    const b = (await resident.get('/api/boot?parts=reqs')).j;
    assert.deepStrictEqual(b.parts, ['reqs']);
    assert.ok(Array.isArray(b.reqs) && b.reqs.length);
    assert.ok(b.ledger === undefined && b.slots === undefined && b.notifs === undefined && b.me === undefined);
    const f = (await resident.get('/api/boot?parts=bogus')).j;
    assert.ok(f.parts === undefined && Array.isArray(f.ledger), 'танихгүй хэсэг → бүтнээр');
  });
  await test('cron: нууц түлхүүргүй 401, түлхүүртэй бол бүх хотхонд ажиллана', async () => {
    assert.strictEqual((await new Client().get('/api/cron/daily')).status, 401);
    const r = await new Client().get('/api/cron/daily', { authorization: 'Bearer test-cron' });
    ok(r);
    assert.ok(r.j.complexes.narny);
  });
  await test('audit log: админы үйлдлүүд бүртгэгдэнэ', async () => {
    const r = await db.query("select action from audit_log where cx_id = 'narny'");
    const acts = r.rows.map((x) => x.action);
    for (const a of ['account.update', 'ledger.add', 'slot.rent', 'light.fix', 'payment.manual'])
      assert.ok(acts.includes(a), a);
  });
  console.log('Ус · дулаан · цахилгааны тоолуур');
  const add = (m, n) => {
    const [y, mm] = m.split('-').map(Number);
    return new Date(Date.UTC(y, mm - 1 + n, 1)).toISOString().slice(0, 7);
  };
  let mt = null;
  await test('заалт → хэрэглээ; өмнөхөөс бага / дараагийнхаас их заалтыг хүлээж авахгүй', async () => {
    const sum = await admin.get('/api/meters/summary');
    ok(sum);
    assert.strictEqual(sum.j.months.length, 6);
    const cur = sum.j.month;
    const mine = await resident.get('/api/meters/unit');
    ok(mine);
    const { b, n } = mine.j;
    mt = { cur, b, n, m2: add(cur, -2), m1: add(cur, -1) };
    ok(await admin.post('/api/meters', { b, n, month: mt.m2, cold: 100, hot: 50, kwh: 8000 }));
    const r = await admin.post('/api/meters', {
      b,
      n,
      month: mt.m1,
      cold: '104.5',
      hot: 52,
      kwh: 8210,
    });
    ok(r);
    assert.strictEqual(r.j.saved.find((x) => x.part === 'cold').use, 4.5);
    assert.strictEqual(
      (await admin.post('/api/meters', { b, n, month: mt.m1, cold: 90 })).status,
      400,
    );
    assert.strictEqual(
      (await admin.post('/api/meters', { b, n, month: mt.m2, cold: 200 })).status,
      400,
    );
    assert.strictEqual(
      (await admin.post('/api/meters', { b, n, month: add(cur, 1), cold: 200 })).status,
      400,
    );
    assert.strictEqual(
      (await admin.post('/api/meters', { b, n, month: mt.m1, cold: 'abc' })).status,
      400,
    );
    const u = await resident.get('/api/meters/unit');
    const i = u.j.months.indexOf(mt.m1);
    assert.strictEqual(u.j.use.cold[i], 4.5);
    assert.strictEqual(u.j.use.kwh[i], 210);
    assert.strictEqual(u.j.use.cold[i - 1], null); // анхны заалт — хэрэглээ тооцохгүй
    assert.strictEqual(u.j.last.cold.v, 104.5);
    const s2 = await resident.get('/api/meters/summary');
    const B = s2.j.buildings.find((x) => x.b === b);
    assert.ok(B.use.cold[i] >= 4.5 && B.read[i] >= 1);
  });
  await test('оршин суугч зөвхөн өөрийн айлын энэ сарын заалт илгээнэ; байрын жагсаалт харахгүй', async () => {
    const r = await resident.post('/api/meters', { b: 1, n: 1, cold: 106, hot: 53 });
    ok(r);
    assert.strictEqual(r.j.b, mt.b);
    assert.strictEqual(r.j.n, mt.n);
    assert.strictEqual(
      (await resident.post('/api/meters', { month: mt.m1, cold: 105 })).status,
      403,
    );
    assert.strictEqual((await resident.get('/api/meters/building/' + mt.b)).status, 403);
    const bld = await lift.get('/api/meters/building/' + mt.b);
    ok(bld);
    assert.ok(bld.j.units.find((x) => x.n === mt.n).val.cold.includes(106));
    assert.strictEqual(bld.j.units[0].owner, ''); // ажилтан эзний нэр харахгүй
    const src = (await resident.get('/api/meters/unit')).j.readings.find(
      (x) => x.month === mt.cur && x.part === 'cold',
    );
    assert.strictEqual(src.source, 'resident');
  });
  await test('CSV импорт: буруу мөрийг алгасаж, бусдыг хадгална', async () => {
    const r = await admin.post('/api/meters/import', {
      month: mt.m2,
      rows: [
        { b: 2, n: 1, cold: 10, hot: 5 },
        { b: 2, n: 2, kwh: 500 },
        { b: 99, n: 1, cold: 1 },
        { b: 2, n: 3, cold: -5 },
      ],
    });
    ok(r);
    assert.strictEqual(r.j.saved, 3);
    assert.strictEqual(r.j.errors.length, 2);
    assert.strictEqual(
      (await resident.post('/api/meters/import', { month: mt.m2, rows: [{ b: 2, n: 1, cold: 1 }] }))
        .status,
      403,
    );
  });
  await test('ухаалаг тоолуур (IoT) заалт илгээнэ', async () => {
    const d = await admin.post('/api/devices', { kind: 'meter', ref: mt.b + '-' + mt.n });
    ok(d);
    const c = new Client();
    const r = await c.post(
      '/api/iot/meter',
      { kwh: 8300 },
      { 'x-device-id': d.j.device.id, 'x-device-key': d.j.key },
    );
    ok(r);
    assert.strictEqual(r.j.saved[0].use, 90);
    assert.strictEqual(
      (
        await c.post(
          '/api/iot/meter',
          { kwh: 1 },
          { 'x-device-id': d.j.device.id, 'x-device-key': 'x' },
        )
      ).status,
      401,
    );
  });
  await test('тариф тохируулах; өмнөх сарын ус нэхэмжлэлд орно', async () => {
    assert.strictEqual(
      (await admin.req('PUT', '/api/settings', { util: { tariffs: { cold: -1 } } })).status,
      400,
    );
    const s = await admin.req('PUT', '/api/settings', {
      util: { tariffs: { cold: 2000, hot: 4000 } },
    });
    ok(s);
    assert.strictEqual(s.j.util.tariffs.cold, 2000);
    assert.strictEqual((await admin.get('/api/meters/summary')).j.tariffs.hot, 4000);
    const u = await one("select id from units where cx_id = 'narny' and b = $1 and n = $2", [
      mt.b,
      mt.n,
    ]);
    await db.query('delete from invoices where unit_id = $1 and month = $2', [u.id, mt.cur]);
    ok(await admin.post('/api/invoices/run', { month: mt.cur }));
    const inv = await one('select items from invoices where unit_id = $1 and month = $2', [
      u.id,
      mt.cur,
    ]);
    const w = inv.items.find((x) => /^Ус · /.test(x.t));
    assert.ok(w, JSON.stringify(inv.items));
    assert.strictEqual(w.amt, 4.5 * 2000 + 2 * 4000);
  });

  await test('туршилтын горим: зөвхөн админ нээнэ; tick → зогсоол, ус алдалт, хавхлага; SMS илгээхгүй', async () => {
    const Sim = require(path.join(__dirname, '..', 'server', 'lib', 'sim.js'));
    assert.strictEqual((await (await as('resident')).post('/api/sim', { on: true })).status, 403);
    assert.strictEqual((await admin.post('/api/sim', { on: true, minutes: 500 })).status, 400);
    const on = await admin.post('/api/sim', { on: true, minutes: 5 });
    ok(on);
    assert.ok(on.j.on && on.j.until > Date.now());
    assert.ok((await admin.get('/api/sim')).j.on);
    ok(await admin.post('/api/sim', { on: false })); // локал interval-ыг зогсооно, доор гараар tick хийнэ
    assert.strictEqual((await admin.get('/api/sim')).j.on, false);
    const before = Number((await one("select count(*) as c from leaks where cx_id = 'narny'")).c);
    const sms0 = Number(
      (await one("select coalesce(max(id), 0) as m from outbox where cx_id = 'narny'")).m,
    );
    let st = {};
    for (let i = 0; i < 4; i++) st = await Sim.tick('narny', st); // 2-р tick: ус алдалт, 3-р: хавхлага
    const lk = await one("select * from leaks where cx_id = 'narny' order by id desc limit 1");
    assert.strictEqual(
      Number((await one("select count(*) as c from leaks where cx_id = 'narny'")).c),
      before + 1,
    );
    assert.strictEqual(lk.status, 'closed');
    assert.strictEqual(
      Number((await one("select coalesce(max(id), 0) as m from outbox where cx_id = 'narny'")).m),
      sms0,
    );
    assert.ok((await notifs(admin)).some((n) => /туршилт/.test(n.s || n.body || '')));
  });

  await test('хотхоны тусгаарлалт: өөр хотхоны хүсэлт, айлыг харахгүй', async () => {
    const other = await as('admin', 'altan');
    assert.ok(!(await boot(other)).reqs.some((x) => x.rid === req.id));
    assert.strictEqual(
      (await other.post('/api/requests/' + req.id + '/status', { status: 2 })).status,
      404,
    );
    const u = await one("select id from units where cx_id = 'narny' limit 1");
    assert.strictEqual(
      (await other.req('PATCH', '/api/units/' + u.id, { tenant: 'x' })).status,
      404,
    );
  });

  console.log('\n' + passed + ' амжилттай, ' + failed + ' алдаатай');
  process.exitCode = failed ? 1 : 0;
  server.closeAllConnections();
  server.close();
  await db.close();
});
