/*
 * LiveHub — Durable Object, хотхон бүрт нэг (idFromName(cx_id)).
 * Тухайн хотхоны нээлттэй бүх хуудас (админ, ажилтан, оршин суугч) WebSocket-оор холбогдоно.
 *
 * Өгөгдөл ДАМЖУУЛАХГҮЙ — зөвхөн «өөрчлөлт гарлаа» дохио ({type:'sync'}). Browser дохио авмагц
 * өөрийн эрхээр /api/sync хийнэ → хэн юуг харах эрхтэй нь хуучнаараа server-ийн шалгалтаар.
 *
 *   Worker (/api/live)  → нэвтрэлт шалгаад stub.fetch(request) → энд WebSocket
 *   Worker (хариуны дараа) → stub.signal() → бүх холболт руу {type:'sync'}
 *
 * Демо мэдрэгч (server/lib/sim.js): админ асаахад simStart() → alarm 3 сек тутам tick() → өөрчлөлт
 * гарвал signal(). Хугацаа (until) дуусахад өөрөө зогсоно. Browser хаалттай байсан ч ажиллана.
 */
import './setup.js';
import { DurableObject } from 'cloudflare:workers';
import { scope } from './setup.js';
import Sim from '../server/lib/sim.js';

export class LiveHub extends DurableObject {
  async fetch(request) {
    if (request.headers.get('upgrade') !== 'websocket')
      return new Response('WebSocket хүлээж байна', { status: 426 });
    const [client, server] = Object.values(new WebSocketPair());
    // Hibernation API: идэвхгүй үед объект унтана, холболт тасрахгүй
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      uid: request.headers.get('x-live-uid') || '',
      role: request.headers.get('x-live-role') || '',
      at: Date.now(),
    });
    server.send(JSON.stringify({ type: 'hello', online: this.ctx.getWebSockets().length }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    // Browser 30 сек тутам ping илгээж холболтоо амьд байлгана
    if (raw === 'ping') ws.send('pong');
  }

  async webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 ? 1000 : code, 'bye');
    } catch {}
  }

  /** RPC (Worker-ээс): хотхонд өөрчлөлт гарлаа → бүгдэд дохио. → холбогдсон тоо */
  async signal() {
    const s = JSON.stringify({ type: 'sync', at: Date.now() });
    const all = this.ctx.getWebSockets();
    for (const ws of all) {
      try {
        ws.send(s);
      } catch {}
    }
    return all.length;
  }

  /* ---------- демо мэдрэгч ---------- */
  async simStart(cx, until) {
    await this.ctx.storage.put('sim', { cx, until, st: {} });
    await this.ctx.storage.setAlarm(Date.now() + 500);
    return { on: true, until };
  }
  async simStop() {
    await this.ctx.storage.delete('sim');
    await this.ctx.storage.deleteAlarm();
    return { on: false, until: null };
  }
  async simStatus() {
    const s = await this.ctx.storage.get('sim');
    const on = !!s && s.until > Date.now();
    return {
      on,
      until: on ? s.until : null,
      last: on ? (s.st && s.st.last) || '' : '',
      count: on ? (s.st && s.st.count) || 0 : 0,
    };
  }
  async alarm() {
    const s = await this.ctx.storage.get('sim');
    if (!s) return;
    if (Date.now() > s.until) {
      await this.ctx.storage.delete('sim');
      return;
    }
    // Worker-ийн хүсэлттэй ижил орчин: D1 binding + env (R2/KV) + өөрчлөгдсөн хотхонууд
    const store = { d1: this.env.DB, env: this.env, dirty: null };
    try {
      s.st = await scope.run(store, () => Sim.tick(s.cx, s.st));
    } catch (e) {
      console.error('sim tick', s.cx, e && e.message);
    }
    await this.ctx.storage.put('sim', s);
    if (store.dirty && store.dirty.size) await this.signal();
    await this.ctx.storage.setAlarm(Date.now() + Sim.TICK_MS);
  }
}
