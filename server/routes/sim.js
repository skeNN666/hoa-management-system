/*
 * Демо мэдрэгч (IoT симулятор) — админ хуудаснаас асааж / унтраана. Терминал хэрэггүй.
 *
 *   GET  /api/sim                     → { on, until, available }
 *   POST /api/sim { on, minutes? }    → асаах (5–120 мин, анхдагч 60) / унтраах
 *
 * Хаана ажиллах:
 *   • Cloudflare: тухайн хотхоны LiveHub (Durable Object) alarm-аар 3 сек тутам server/lib/sim.js tick()
 *     → browser хаалттай байсан ч, deploy хийсний дараа ч үргэлжилнэ (until хүртэл)
 *   • Локал Node: энэ процесс дотор setInterval (server унтарвал зогсоно)
 * Хугацаа дуусахад өөрөө зогсоно → Cloudflare-ийн үнэгүй багцын өдрийн хязгаарыг дуусгахгүй.
 */
const db = require('../db');
const E = require('../lib/edge');
const C = require('../lib/core');
const Sim = require('../lib/sim');
const { bad, int } = require('../lib/util');

const local = new Map(); // локал Node: cx → { until, timer, st }

const hub = (cx) => {
  const env = E.env();
  return env && env.LIVE ? env.LIVE.get(env.LIVE.idFromName(cx)) : null;
};

function stopLocal(cx) {
  const r = local.get(cx);
  if (r) clearInterval(r.timer);
  local.delete(cx);
}
function startLocal(cx, until) {
  stopLocal(cx);
  const r = { until, st: {}, busy: false };
  r.timer = setInterval(async () => {
    if (Date.now() > r.until) return stopLocal(cx);
    if (r.busy) return;
    r.busy = true;
    try {
      r.st = await Sim.tick(cx, r.st);
    } catch (e) {
      console.error('sim', cx, e.message);
    } finally {
      r.busy = false;
    }
  }, Sim.TICK_MS);
  if (r.timer.unref) r.timer.unref();
  local.set(cx, r);
}

module.exports = (on) => {
  on('GET', '/api/sim', async (c) => {
    const me = await c.need('admin');
    const h = hub(me.cx_id);
    if (h) return { available: true, ...(await h.simStatus()) };
    const r = local.get(me.cx_id);
    const on = !!r && r.until > Date.now();
    return {
      available: true,
      on,
      until: on ? r.until : null,
      last: on ? r.st.last || '' : '',
      count: on ? r.st.count || 0 : 0,
    };
  });

  on('POST', '/api/sim', async (c) => {
    const me = await c.need('admin');
    const x = await c.json();
    const cx = me.cx_id;
    let out;
    if (x.on) {
      const min = x.minutes === undefined ? 60 : int(x.minutes, 5, 120);
      if (!min) throw bad('Хугацаа 5–120 минут');
      const until = Date.now() + min * 60000;
      const h = hub(cx);
      if (h) out = await h.simStart(cx, until);
      else {
        startLocal(cx, until);
        out = { on: true, until };
      }
      await C.audit(db.query, c, 'sim.start', 'complex', cx, { minutes: min });
    } else {
      const h = hub(cx);
      if (h) out = await h.simStop();
      else {
        stopLocal(cx);
        out = { on: false, until: null };
      }
      await C.audit(db.query, c, 'sim.stop', 'complex', cx);
    }
    return { ok: true, available: true, ...out };
  });
};
