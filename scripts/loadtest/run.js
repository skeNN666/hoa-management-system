#!/usr/bin/env node
/*
 * СӨХ Platform — ачааллын тест (HTTP + WebSocket). Гадны сан хэрэггүй (Node ≥ 22: fetch, WebSocket).
 *
 *   node scripts/loadtest/run.js --vus 100                 # 100 хэрэглэгч, config.run-ийн ramp/hold
 *   node scripts/loadtest/run.js --vus 10 --hold 20 --url http://localhost:8095
 *   npm run loadtest                                       # товчлууртай самбар (panel.js) — http://localhost:8099
 *
 * Хэрэглэгч (VU) бүр бодит хүн шиг: нэвтэрсэн session-оор (cookie) санамсаргүй завсарлагатай
 * (config.run.thinkMs) үйлдэл хийнэ — хүсэлт үүсгэх, төлбөр эхлүүлэх, жагсаалт харах, /api/sync …
 * Мөн /api/live WebSocket-оор холбогдож, ping → pong хугацааг хэмжинэ (production Worker-т л бий).
 *
 * Session: нэвтрэлт бүр D1-д мөр бичдэг тул config.run.sessions тооны хэрэглэгч л нэвтэрч (нэг удаа,
 * .loadtest/sessions-<host>.json-д хадгална, 30 хоног хүчинтэй), VU-ууд тэднийг хуваалцана.
 *
 * Хамгаалалт (production):
 *   • Өдрийн төсөв — D1 rows_written (Server-Timing `rw`-ээр ЯГ хэмжинэ) ба Worker-ийн хүсэлтийн тоо.
 *     Бичилтийн төсөв дуусвал зөвхөн унших үйлдэл; хүсэлтийн төсөв дуусвал тест зогсоно.
 *   • Алдааны хувь config.run.stop.errorRate-ээс хэтэрвэл зогсоно.
 *   • Ctrl+C, самбарын «Зогсоох», эсвэл .loadtest/STOP файл.
 * Төлбөр: зөвхөн POST /api/payments (QPay түлхүүргүй production → 503, бодит мөнгө/нэхэмжлэх үүсэхгүй).
 *
 * Үр дүн: .loadtest/results/<цаг>-<N>vu.json + .md
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { monitorEventLoopDelay } = require('perf_hooks');
const { CFG, OUT, args, budget, spend } = require('./lib');

const R = CFG.run;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/* ---------------- статистик ---------------- */
function pct(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}
function summarize(lat) {
  const s = lat.slice().sort((a, b) => a - b);
  const sum = s.reduce((a, b) => a + b, 0);
  return {
    n: s.length,
    avg: s.length ? Math.round(sum / s.length) : 0,
    min: Math.round(s[0] || 0),
    med: Math.round(pct(s, 50)),
    p90: Math.round(pct(s, 90)),
    p95: Math.round(pct(s, 95)),
    p99: Math.round(pct(s, 99)),
    max: Math.round(s[s.length - 1] || 0),
  };
}
const parseTiming = (h) => {
  const o = {};
  String(h || '')
    .split(',')
    .forEach((p) => {
      const m = /^\s*(\w+)(?:;dur=([\d.]+))?(?:;desc="?([^"]*)"?)?/.exec(p);
      if (m) o[m[1]] = { dur: m[2] ? Number(m[2]) : null, desc: m[3] != null ? Number(m[3]) : null };
    });
  return o;
};

class Test {
  constructor(o) {
    this.o = o;
    this.base = (o.url || R.baseUrl).replace(/\/$/, '');
    this.remote = !/localhost|127\.0\.0\.1/.test(this.base);
    this.stopped = false;
    this.why = '';
    this.t0 = Date.now();
    this.vusActive = 0;
    this.ep = {}; // endpoint → { lat:[], codes:{}, fail, timeout, app:[], db:[], dbq:0, rw:0, rr:0 }
    this.win = []; // сүүлийн секундүүдийн { t, ok, fail }
    this.timeline = [];
    this.totals = { req: 0, ok: 0, fail: 0, rw: 0, rr: 0, biz: 0 };
    this.ws = { signals: 0, attempts: 0, open: 0, failed: 0, closedUnexpected: 0, reconnects: 0, msgs: 0, pings: 0, pongs: 0, connect: [], rtt: [] };
    this.writesOff = false;
    this.pendRw = 0; // төсөвт бичигдээгүй зарцуулалт (секунд бүр budget.json-д)
    this.pendReq = 0;
    this.pendRr = 0;
    this.loop = monitorEventLoopDelay({ resolution: 20 });
    this.loop.enable();
    this.cpu0 = process.cpuUsage();
    this.cpuT = Date.now();
    this.listeners = [];
    this.stopP = new Promise((r) => (this.stopR = r)); // зогсоход бүх завсарлага тасарна
  }
  nap(ms) {
    return Promise.race([sleep(ms), this.stopP]);
  }
  on(fn) {
    this.listeners.push(fn);
  }
  log(msg) {
    const line = new Date().toISOString().slice(11, 19) + ' ' + msg;
    console.log(line);
    this.listeners.forEach((f) => f({ type: 'log', line }));
  }
  stop(why) {
    if (this.stopped) return;
    this.stopped = true;
    this.stopR();
    this.why = why || 'зогсоосон';
    this.log('■ Зогсож байна: ' + this.why);
  }
  flush() {
    if (this.pendRw || this.pendReq || this.pendRr) spend(this.pendRw, this.pendReq, this.pendRr);
    this.pendRw = this.pendReq = this.pendRr = 0;
  }
  budgetLeft() {
    this.flush();
    const b = budget();
    return { rw: R.budget.rowsWrittenPerDay - b.rw, req: R.budget.requestsPerDay - b.req, rr: R.budget.rowsReadPerDay - b.rr, used: b };
  }

  /* ---------- HTTP ---------- */
  async http(name, method, p, sess, body) {
    if (this.stopped) return null;
    const e = (this.ep[name] = this.ep[name] || { lat: [], codes: {}, fail: 0, timeout: 0, app: [], db: [], dbq: 0, rw: 0, rr: 0 });
    const t = performance.now();
    let res = null,
      code = 0,
      data = null;
    try {
      res = await fetch(this.base + p, {
        method,
        headers: {
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(sess && sess.cookie ? { cookie: sess.cookie } : {}),
          'user-agent': 'sokh-loadtest/1.0',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(R.timeoutMs),
        redirect: 'manual',
      });
      code = res.status;
      const txt = await res.text();
      try {
        data = JSON.parse(txt);
      } catch (_) {}
    } catch (err) {
      code = err && err.name === 'TimeoutError' ? 'timeout' : 'neterr';
    }
    const ms = performance.now() - t;
    e.lat.push(ms);
    e.codes[code] = (e.codes[code] || 0) + 1;
    this.totals.req++;
    let rw = 0,
      rrOf = 0;
    if (res) {
      const st = parseTiming(res.headers.get('server-timing'));
      if (st.app && st.app.dur != null) e.app.push(st.app.dur);
      if (st.db) {
        if (st.db.dur != null) e.db.push(st.db.dur);
        e.dbq += st.db.desc || 0;
      }
      rw = (st.rw && st.rw.desc) || 0;
      const rr = (rrOf = (st.rr && st.rr.desc) || 0);
      e.rw += rw;
      e.rr += rr;
      this.totals.rw += rw;
      this.totals.rr += rr;
    }
    // 5xx, timeout, сүлжээ = алдаа; 4xx (409 давхардал, 400 төлбөргүй г.м.) = бизнесийн хариу
    const fail = !(typeof code === 'number' && code < 500) || code === 429;
    if (code === 'timeout') e.timeout++;
    if (fail) {
      e.fail++;
      this.totals.fail++;
    } else {
      this.totals.ok++;
      if (code >= 400) this.totals.biz++;
    }
    const sec = Math.floor(Date.now() / 1000);
    const w = this.win[this.win.length - 1];
    if (w && w.t === sec) fail ? w.fail++ : w.ok++;
    else this.win.push({ t: sec, ok: fail ? 0 : 1, fail: fail ? 1 : 0 });
    if (this.remote) (this.pendRw += rw), (this.pendRr += rrOf), this.pendReq++;
    return { code, data, res };
  }

  /* ---------- session-ууд (нэг удаа нэвтэрч хадгална) ---------- */
  sessFile() {
    return path.join(OUT, 'sessions-' + this.base.replace(/^https?:\/\//, '').replace(/[^a-z0-9.-]/gi, '_') + '.json');
  }
  async sessions(n) {
    // seed-users.js --target <орчин> нь users-<орчин>.json бичдэг
    const kind = this.remote ? 'remote' : /:8787\b/.test(this.base) ? 'local' : 'sqlite';
    const uf = path.join(OUT, 'users-' + kind + '.json');
    if (!fs.existsSync(uf)) throw new Error(uf + ' алга — эхлээд: node scripts/loadtest/seed-users.js --target ' + kind);
    const users = JSON.parse(fs.readFileSync(uf, 'utf8'));
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(this.sessFile(), 'utf8'));
    } catch (e) {}
    // хэрэглэгчийн хуваарь: оршин суугч / ажилтан / админ — config.run.roleShare
    const want = {};
    for (const r of ['resident', 'staff', 'admin']) want[r] = Math.max(1, Math.round(n * (R.roleShare[r] || 0)));
    const chosen = [];
    for (const r of Object.keys(want)) chosen.push(...users.filter((u) => u.role === r).slice(0, want[r]));
    const need = chosen.filter((u) => !saved[u.id]);
    if (need.length) this.log('Нэвтэрч байна: ' + need.length + ' хэрэглэгч (өмнө хадгалсан ' + (chosen.length - need.length) + ')');
    let i = 0,
      done = 0;
    const worker = async () => {
      while (i < need.length && !this.stopped) {
        const u = need[i++];
        const r = await this.http('login', 'POST', '/api/accounts/login', null, { role: u.role, cx: u.cx, login: u.login, pw: CFG.users.password });
        const sc = r && r.res && r.res.headers.get('set-cookie');
        const m = sc && /sokh_sid=([^;]+)/.exec(sc);
        if (m) saved[u.id] = 'sokh_sid=' + m[1];
        else if (r) this.log('Нэвтэрч чадсангүй: ' + u.login + ' (' + r.code + ' ' + ((r.data && r.data.error) || '') + ')');
        if (++done % 200 === 0) {
          this.log('  … ' + done + '/' + need.length);
          fs.writeFileSync(this.sessFile(), JSON.stringify(saved));
        }
      }
    };
    await Promise.all(Array.from({ length: R.loginConcurrency }, worker));
    fs.writeFileSync(this.sessFile(), JSON.stringify(saved));
    return chosen.filter((u) => saved[u.id]).map((u) => ({ ...u, cookie: saved[u.id], since: 0, reqs: [] }));
  }

  /* ---------- үйлдлүүд ---------- */
  async act(name, s) {
    switch (name) {
      case 'sync': {
        const r = await this.http('GET /api/sync', 'GET', '/api/sync?since=' + s.since + (s.ver != null ? '&ver=' + s.ver : ''), s);
        const top = r && r.data && r.data.notifs && r.data.notifs[0];
        if (top && top.id > s.since) s.since = top.id;
        if (r && r.code === 401) s.dead = true;
        return r;
      }
      case 'bootParts': {
        // delta: зөвхөн sync-ийн хэлсэн хэсгүүд (js/remote.js refresh(parts))
        const r = await this.http('GET /api/boot?parts', 'GET', '/api/boot?parts=' + s.parts.join(','), s);
        if (r && r.data && Array.isArray(r.data.reqs)) s.reqs = r.data.reqs.map((q) => ({ id: q.rid, st: q.st }));
        return r;
      }
      case 'boot': {
        const r = await this.http('GET /api/boot', 'GET', '/api/boot', s);
        if (r && r.data && Array.isArray(r.data.reqs)) s.reqs = r.data.reqs.map((q) => ({ id: q.rid, st: q.st }));
        if (r && r.data && r.data.ver != null) s.ver = r.data.ver;
        return r;
      }
      case 'reqList':
        return this.http('GET /api/requests', 'GET', '/api/requests?scope=all&limit=20', s);
      case 'accounts':
        return this.http('GET /api/accounts', 'GET', '/api/accounts', s);
      case 'reqCreate': {
        const T = [
          ['Угаалтуурын ус урсахгүй байна', 'Сантехник'],
          ['Орцны гэрэл асахгүй', 'Цахилгаан'],
          ['Лифт чимээ гаргаж байна', 'Лифт'],
          ['Радиатор халахгүй байна', 'Дулаан'],
          ['Шатны хашлага суларсан', 'Засвар'],
          ['Хогийн сав дүүрсэн', 'Цэвэрлэгээ'],
        ];
        const [title, cat] = pick(T);
        return this.http('POST /api/requests', 'POST', '/api/requests', s, {
          title: title + ' · #' + Math.floor(Math.random() * 1e6),
          cat,
          priority: pick(['LOW', 'MED', 'MED', 'HIGH']),
          descr: 'Ачааллын тест (loadtest) — автоматаар үүсгэсэн.',
        });
      }
      case 'payStart':
        return this.http('POST /api/payments', 'POST', '/api/payments', s, { channel: pick(['QPay', 'SocialPay', 'Хаан банк']) });
      case 'notifRead':
        return this.http('POST /api/notifications/read', 'POST', '/api/notifications/read', s, {});
      case 'reqTake': {
        const open = (s.reqs || []).filter((q) => q.st === 0);
        if (!open.length) return this.act('boot', s);
        const q = pick(open);
        q.st = 1;
        return this.http('POST /api/requests/:id/take', 'POST', '/api/requests/' + q.id + '/take', s, {});
      }
      case 'reqStatus': {
        const mine = (s.reqs || []).filter((q) => q.st >= 1 && q.st < 3);
        if (!mine.length) return this.act('reqList', s);
        const q = pick(mine);
        q.st++;
        return this.http('POST /api/requests/:id/status', 'POST', '/api/requests/' + q.id + '/status', s, { status: q.st, note: 'loadtest' });
      }
    }
  }
  choose(role) {
    const mix = R.mix[role].filter((m) => !(m[2] && this.writesOff));
    const tot = mix.reduce((a, m) => a + m[1], 0);
    let x = Math.random() * tot;
    for (const m of mix) if ((x -= m[1]) < 0) return m[0];
    return mix[0][0];
  }

  /* ---------- WebSocket ---------- */
  wsOpen(s, tries = 0) {
    if (!R.ws.enabled || this.wsOff || this.stopped || typeof WebSocket !== 'function') return;
    const url = this.base.replace(/^http/, 'ws') + '/api/live';
    const W = this.ws;
    W.attempts++;
    if (this.remote) this.pendReq++;
    const t = performance.now();
    let ws, ping, pingAt = 0, opened = false;
    try {
      ws = new WebSocket(url, { headers: { cookie: s.cookie, 'user-agent': 'sokh-loadtest/1.0' } });
    } catch (e) {
      W.failed++;
      return;
    }
    s.ws = ws;
    ws.onopen = () => {
      opened = true;
      W.everOpen = true;
      s.live = true;
      s.lastPoll = 0; // js/remote.js: холбогдмогц алдсан өөрчлөлтийг нөхнө
      W.open++;
      W.connect.push(performance.now() - t);
      ping = setInterval(() => {
        if (ws.readyState !== 1) return;
        pingAt = performance.now();
        W.pings++;
        ws.send('ping');
      }, R.ws.pingSec * 1000 * rand(0.8, 1.2));
    };
    ws.onmessage = (ev) => {
      W.msgs++;
      if (typeof ev.data === 'string' && ev.data.includes('"sync"')) (s.signal = true), W.signals++;
      if (ev.data === 'pong' && pingAt) {
        W.pongs++;
        W.rtt.push(performance.now() - pingAt);
        pingAt = 0;
      }
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      clearInterval(ping);
      s.live = false;
      if (opened) W.open--;
      else W.failed++;
      if (s.closing || this.stopped) return;
      if (opened) W.closedUnexpected++;
      // нэг ч холболт нээгдээгүй бол (жишээ нь локал Node сервер — /api/live алга) WebSocket-ийг унтраана
      if (!W.everOpen && W.failed >= 20 && !this.wsOff) {
        this.wsOff = true;
        this.log('⚠ WebSocket холбогдохгүй байна (' + W.failed + ' оролдлого) — энэ орчинд /api/live алга байж магадгүй, WS тестийг унтраалаа');
        return;
      }
      if (R.ws.reconnect && !this.stopped && tries < 8) {
        W.reconnects++;
        // exponential backoff: 1, 2, 4 … 60 сек (бүгд зэрэг дахин холбогдож «шуурга» үүсгэхгүй)
        setTimeout(() => this.wsOpen(s, opened ? 0 : tries + 1), Math.min(60000, 1000 * 2 ** tries) * rand(0.5, 1.5));
      }
    };
  }

  /* ---------- нэг хэрэглэгч ---------- */
  /* js/remote.js-ийн яг адил: WS дохио ирвэл дараагийн секундэд /api/sync, эс бөгөөс live үед 30 сек
     (live биш 5 сек) тутам; sync-ийн ver өөрчлөгдсөн бол /api/boot (refresh). */
  async browser(s) {
    s.lastPoll = Date.now() - rand(0, 30000);
    while (!this.stopped && Date.now() < this.endAt && !s.dead) {
      await this.nap(1000);
      const gap = s.live ? 30000 : 5000;
      if (!s.signal && Date.now() - s.lastPoll < gap) continue;
      s.signal = false;
      s.lastPoll = Date.now();
      const r = await this.act('sync', s);
      const d = r && r.data;
      if (!d || d.ver == null) continue;
      if (s.ver == null) {
        s.ver = d.ver;
        continue;
      }
      // js/remote.js-тэй адил: parts (шинэ server) эсвэл ver зөрвөл бүтнээр (хуучин server)
      const parts = d.parts ? d.parts.slice() : d.ver !== s.ver ? ['all'] : [];
      if (d.notifs && d.notifs.length && !parts.includes('notifs')) parts.push('notifs');
      if (parts.includes('all')) await this.act('boot', s);
      else if (parts.length) {
        s.parts = parts;
        const b = await this.act('bootParts', s);
        if (b && b.code === 200 && d.ver > s.ver) s.ver = d.ver;
      } else if (d.ver > s.ver) s.ver = d.ver;
    }
  }
  async vu(s) {
    this.vusActive++;
    this.wsOpen(s);
    const bg = R.browserSync ? this.browser(s) : null;
    await this.nap(rand(0, R.thinkMs[0]));
    while (!this.stopped && Date.now() < this.endAt && !s.dead) {
      await this.act(this.choose(s.role), s);
      await this.nap(rand(R.thinkMs[0], R.thinkMs[1]));
    }
    s.closing = true;
    if (s.ws && s.ws.readyState <= 1) s.ws.close();
    await bg;
    this.vusActive--;
  }

  /* ---------- секунд бүрийн хэмжилт ---------- */
  tick() {
    const now = Date.now();
    const sec = Math.floor(now / 1000);
    this.win = this.win.filter((w) => w.t > sec - R.stop.windowSec);
    const last = this.win.filter((w) => w.t === sec - 1)[0] || { ok: 0, fail: 0 };
    const wOk = this.win.reduce((a, w) => a + w.ok, 0),
      wFail = this.win.reduce((a, w) => a + w.fail, 0);
    const errRate = wOk + wFail ? wFail / (wOk + wFail) : 0;
    const cpu = process.cpuUsage(this.cpu0);
    const cpuPct = ((cpu.user + cpu.system) / 1000 / Math.max(1, now - this.cpuT)) * 100;
    this.cpu0 = process.cpuUsage();
    this.cpuT = now;
    const recent = [];
    for (const k in this.ep) {
      const l = this.ep[k].lat;
      for (let i = Math.max(0, l.length - 2000); i < l.length; i++) recent.push(l[i]);
    }
    const lr = summarize(recent);
    const mem = process.memoryUsage();
    const b = this.budgetLeft();
    const row = {
      t: Math.round((now - this.t0) / 1000),
      vus: this.vusActive,
      rps: last.ok + last.fail,
      err: Math.round(errRate * 1000) / 10,
      avg: lr.avg,
      p95: lr.p95,
      p99: lr.p99,
      wsOpen: this.ws.open,
      req: this.totals.req,
      rw: this.totals.rw,
      budgetRw: b.used.rw,
      budgetReq: b.used.req,
      budgetRr: b.used.rr,
      genCpu: Math.round(cpuPct),
      genRss: Math.round(mem.rss / 1048576),
      loopP99: Math.round(this.loop.percentile(99) / 1e6),
      freeMem: Math.round(os.freemem() / 1048576),
    };
    this.loop.reset();
    this.timeline.push(row);
    this.listeners.forEach((f) => f({ type: 'tick', row }));
    // хамгаалалт
    if (this.remote && b.rw <= 0 && !this.writesOff) {
      this.writesOff = true;
      this.log('⚠ D1 бичилтийн өдрийн төсөв дууслаа → зөвхөн унших үйлдэл');
    }
    if (this.remote && b.req <= 0) this.stop('Worker хүсэлтийн өдрийн төсөв дууслаа');
    if (this.remote && b.rr <= 0) this.stop('D1 уншилтын (rows_read) өдрийн төсөв дууслаа');
    if (wOk + wFail >= R.stop.minSamples && errRate > R.stop.errorRate)
      this.stop('алдааны хувь ' + Math.round(errRate * 100) + '% > ' + R.stop.errorRate * 100 + '%');
    if (fs.existsSync(path.join(OUT, 'STOP'))) {
      fs.unlinkSync(path.join(OUT, 'STOP'));
      this.stop('.loadtest/STOP файл');
    }
    if (row.loopP99 > 200 && row.t > 5 && !this.genWarned) {
      this.genWarned = true;
      this.log('⚠ Ачаалал үүсгэгч (энэ компьютер) өөрөө гацаж эхэллээ (event loop p99 ' + row.loopP99 + ' ms) — хэмжилт бодит байдлаас удаан гарч магадгүй');
    }
  }

  /* ---------- гүйцэтгэл ---------- */
  async run() {
    const N = Number(this.o.vus) || 10;
    const ramp = Number(this.o.ramp != null ? this.o.ramp : R.rampSec) * 1000;
    const hold = Number(this.o.hold != null ? this.o.hold : R.holdSec) * 1000;
    const b = this.budgetLeft();
    this.log('▶ ' + N + ' хэрэглэгч · ' + this.base + ' · ramp ' + ramp / 1000 + 's · hold ' + hold / 1000 + 's');
    if (this.remote) this.log('Өнөөдрийн төсөв үлдсэн: D1 бичилт ' + b.rw + ' мөр · D1 уншилт ' + b.rr + ' мөр · Worker хүсэлт ' + b.req);
    this.log('Браузерийн sync (WS дохио → /api/sync → надад хамаатай хэсэг л /api/boot?parts=): ' + (R.browserSync ? 'асаалттай' : 'унтраалттай'));
    if (this.remote && (b.req <= 0 || b.rr <= 0)) return this.finish('өдрийн төсөв дууссан');
    const tk = setInterval(() => this.tick(), 1000);
    let pool;
    try {
      pool = await this.sessions(Math.min(N, R.sessions));
    } catch (e) {
      clearInterval(tk);
      this.log('✖ ' + e.message);
      return this.finish(e.message);
    }
    if (!pool.length) {
      clearInterval(tk);
      return this.finish('нэвтэрсэн session алга');
    }
    this.log('Session: ' + pool.length + ' (' + (N > pool.length ? 'нэг session-ийг ~' + Math.ceil(N / pool.length) + ' хэрэглэгч хуваалцана' : 'хэрэглэгч бүр өөрийн') + ')');
    this.endAt = Date.now() + ramp + hold;
    this.tStart = Date.now();
    const runs = [];
    for (let i = 0; i < N && !this.stopped; i++) {
      const base = pool[i % pool.length];
      runs.push(this.vu({ ...base, reqs: [], since: 0 }));
      if (ramp) await this.nap(ramp / N);
    }
    await Promise.all(runs);
    clearInterval(tk);
    this.tick();
    return this.finish(this.why || 'дууссан');
  }

  finish(why) {
    this.loop.disable();
    this.flush();
    const endpoints = {};
    for (const k in this.ep) {
      const e = this.ep[k];
      const s = summarize(e.lat);
      const secs = Math.max(1, (Date.now() - (this.tStart || this.t0)) / 1000);
      endpoints[k] = {
        ...s,
        rps: Math.round((s.n / secs) * 10) / 10,
        fail: e.fail,
        timeout: e.timeout,
        errPct: s.n ? Math.round((e.fail / s.n) * 1000) / 10 : 0,
        codes: e.codes,
        serverAppP95: Math.round(pct(e.app.slice().sort((a, b) => a - b), 95)),
        serverDbP95: Math.round(pct(e.db.slice().sort((a, b) => a - b), 95)),
        dbQueriesPerReq: s.n ? Math.round((e.dbq / s.n) * 10) / 10 : 0,
        rowsWritten: e.rw,
        rowsRead: e.rr,
      };
    }
    const all = summarize(Object.values(this.ep).flatMap((e) => e.lat));
    const W = this.ws;
    const out = {
      at: new Date(this.t0).toISOString(),
      target: this.base,
      remote: this.remote,
      config: { browserSync: !!R.browserSync, vus: Number(this.o.vus), ramp: this.o.ramp ?? R.rampSec, hold: this.o.hold ?? R.holdSec, sessions: R.sessions, thinkMs: R.thinkMs, mix: R.mix, roleShare: R.roleShare },
      result: why,
      durationSec: Math.round((Date.now() - this.t0) / 1000),
      peakVus: Math.max(0, ...this.timeline.map((r) => r.vus)),
      peakRps: Math.max(0, ...this.timeline.map((r) => r.rps)),
      totals: { ...this.totals, latency: all },
      endpoints,
      websocket: {
        attempts: W.attempts,
        peakOpen: Math.max(0, ...this.timeline.map((r) => r.wsOpen)),
        failed: W.failed,
        unexpectedClose: W.closedUnexpected,
        reconnects: W.reconnects,
        messages: W.msgs,
        syncSignals: W.signals,
        pings: W.pings,
        pongs: W.pongs,
        connectMs: summarize(W.connect),
        rttMs: summarize(W.rtt),
      },
      generator: {
        peakCpuPct: Math.max(0, ...this.timeline.map((r) => r.genCpu)),
        peakRssMb: Math.max(0, ...this.timeline.map((r) => r.genRss)),
        peakLoopP99Ms: Math.max(0, ...this.timeline.map((r) => r.loopP99)),
        cpus: os.cpus().length,
        totalMemMb: Math.round(os.totalmem() / 1048576),
      },
      budgetAfter: budget(),
      timeline: this.timeline,
    };
    delete out.budgetAfter.all;
    const dir = path.join(OUT, 'results');
    fs.mkdirSync(dir, { recursive: true });
    const name = out.at.replace(/[:.]/g, '-').slice(0, 19) + '-' + (out.config.vus || 0) + 'vu';
    fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(out, null, 1));
    fs.writeFileSync(path.join(dir, name + '.md'), report(out));
    this.log('✔ Үр дүн: .loadtest/results/' + name + '.md (' + why + ')');
    this.listeners.forEach((f) => f({ type: 'done', out, file: name }));
    return out;
  }
}

/* ---------------- тайлан ---------------- */
function report(o) {
  const L = [];
  const t = o.totals;
  L.push('# Ачааллын тест — ' + o.config.vus + ' хэрэглэгч');
  L.push('');
  L.push('- Цаг: ' + o.at + ' · хугацаа ' + o.durationSec + ' сек · үр дүн: **' + o.result + '**');
  L.push('- Зорилт: ' + o.target + (o.remote ? ' (production)' : ' (локал)'));
  L.push('- Тохиргоо: ramp ' + o.config.ramp + 's, hold ' + o.config.hold + 's, завсарлага ' + o.config.thinkMs.join('–') + ' ms, session ' + o.config.sessions);
  L.push('- Оргил: ' + o.peakVus + ' идэвхтэй хэрэглэгч · ' + o.peakRps + ' хүсэлт/сек');
  L.push('- Нийт хүсэлт: ' + t.req + ' · амжилттай ' + t.ok + ' (үүнээс бизнесийн 4xx ' + t.biz + ') · алдаа ' + t.fail + ' (' + (t.req ? Math.round((t.fail / t.req) * 1000) / 10 : 0) + '%)');
  L.push('- Хариу (бүгд): дундаж ' + t.latency.avg + ' · медиан ' + t.latency.med + ' · P95 ' + t.latency.p95 + ' · P99 ' + t.latency.p99 + ' · max ' + t.latency.max + ' ms');
  L.push('- D1: rows_written ' + t.rw + ' · rows_read ' + t.rr + ' (Server-Timing-ээр хэмжсэн)');
  L.push('');
  L.push('## Endpoint');
  L.push('');
  L.push('| Endpoint | тоо | rps | дундаж | P50 | P90 | P95 | P99 | max | алдаа % | timeout | сервер P95 | DB P95 | query/хүсэлт | rows written | код |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|');
  Object.entries(o.endpoints)
    .sort((a, b) => b[1].p95 - a[1].p95)
    .forEach(([k, e]) =>
      L.push(`| ${k} | ${e.n} | ${e.rps} | ${e.avg} | ${e.med} | ${e.p90} | ${e.p95} | ${e.p99} | ${e.max} | ${e.errPct} | ${e.timeout} | ${e.serverAppP95} | ${e.serverDbP95} | ${e.dbQueriesPerReq} | ${e.rowsWritten} | ${Object.entries(e.codes).map(([c, n]) => c + '×' + n).join(' ')} |`),
    );
  const W = o.websocket;
  L.push('');
  L.push('## WebSocket (/api/live)');
  L.push('');
  L.push('- Оролдлого ' + W.attempts + ' · оргил нээлттэй ' + W.peakOpen + ' · амжилтгүй ' + W.failed + ' · гэнэт тасарсан ' + W.unexpectedClose + ' · дахин холбогдсон ' + W.reconnects);
  L.push('- Холбогдох хугацаа: медиан ' + W.connectMs.med + ' · P95 ' + W.connectMs.p95 + ' · P99 ' + W.connectMs.p99 + ' ms');
  L.push('- «sync» дохио хүлээн авсан: ' + (W.syncSignals || 0) + ' (браузерийн sync ' + (o.config.browserSync ? 'асаалттай — дохио бүрт /api/sync, хамаатай хэсэг л /api/boot?parts=' : 'унтраалттай') + ')');
  L.push('- ping→pong: ' + W.pongs + '/' + W.pings + ' · медиан ' + W.rttMs.med + ' · P95 ' + W.rttMs.p95 + ' · P99 ' + W.rttMs.p99 + ' ms · нийт мессеж ' + W.messages);
  L.push('');
  L.push('## Ачаалал үүсгэгч (энэ компьютер)');
  L.push('');
  const g = o.generator;
  L.push('- CPU оргил ' + g.peakCpuPct + '% (нэг цөмийн хувиар, нийт ' + g.cpus + ' цөм) · RAM ' + g.peakRssMb + ' MB · event loop P99 оргил ' + g.peakLoopP99Ms + ' ms');
  L.push(g.peakLoopP99Ms > 200 ? '- ⚠ Үүсгэгч өөрөө ачаалалд орсон — энэ ачааллын түвшинд хэмжилт бодит байдлаас удаан гарсан байж магадгүй.' : '- Үүсгэгч хэвийн ажилласан.');
  L.push('');
  L.push('Өдрийн төсөв (UTC ' + o.budgetAfter.day + '): D1 rows_written ' + o.budgetAfter.rw + ' · rows_read ' + (o.budgetAfter.rr || 0) + ' · Worker хүсэлт ' + o.budgetAfter.req);
  return L.join('\n') + '\n';
}

module.exports = { Test };

if (require.main === module) {
  const a = args();
  const t = new Test({ vus: a.vus, ramp: a.ramp, hold: a.hold, url: a.url });
  process.on('SIGINT', () => t.stop('Ctrl+C'));
  t.run().then(() => process.exit(0));
}
