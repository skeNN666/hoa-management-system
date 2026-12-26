/*
 * СӨХ Platform — утасны камерын шууд дүрс (админы browser, WebRTC үзэгч).  cameras-admin.js-ээс өмнө.
 *
 * Хуудсанд <video data-rtc="камерын id"> байвал тухайн камерт холбогдоно:
 *   offer (зөвхөн хүлээн авна, ICE нь SDP дотроо) → POST api/cameras/:id/rtc → утас answer өгтөл
 *   GET api/cameras/:id/rtc/:sid-ийг асууна → дүрс утаснаас шууд (P2P) ирнэ.
 * Утас холбогдоогүй бол 5 сек тутам дахин оролдоно. Хуудсанд тухайн камерын <video> 15 сек
 * харагдахгүй бол холболтыг хаана.
 *
 *   CamRTC.state(id) → 'connecting' | 'waiting' | 'live' | 'offline' | 'failed'
 *   CamRTC.onChange = (id, state) => …     CamRTC.retry(id)
 */
(function () {
  const SCAN_MS = 800;
  const IDLE_MS = 15000;
  const ANSWER_WAIT_MS = 60000;
  const WATCH_MS = 5000;
  const conns = new Map(); // id → { state, pc, sid, stream, seen, timer, fails, gen }
  let ice = null;

  const supported = () => !!window.RTCPeerConnection;
  const api = (m, u, b) => Api.call(m, u, b);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function set(c, id, st) {
    if (c.state === st) return;
    c.state = st;
    if (CamRTC.onChange) CamRTC.onChange(id, st);
  }
  async function getIce() {
    if (ice) return ice;
    const r = await api('GET', '/cameras/ice');
    if (r.ok && Array.isArray(r.ice)) ice = r.ice;
    return ice || [{ urls: 'stun:stun.cloudflare.com:3478' }];
  }
  const gathered = (pc, ms) =>
    new Promise((res) => {
      if (pc.iceGatheringState === 'complete') return res();
      const t = setTimeout(res, ms);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') clearTimeout(t), res();
      });
    });

  function close(id, c, keep) {
    clearTimeout(c.timer);
    clearInterval(c.watch);
    c.gen++;
    if (c.pc)
      try {
        c.pc.close();
      } catch (e) {}
    if (c.sid) api('DELETE', '/cameras/' + id + '/rtc/' + c.sid);
    c.pc = c.sid = c.stream = null;
    if (!keep) conns.delete(id);
  }
  function later(id, c, ms) {
    clearTimeout(c.timer);
    c.timer = setTimeout(() => conns.get(id) === c && connect(id, c), ms);
  }

  async function connect(id, c) {
    close(id, c, true);
    const gen = c.gen;
    const stale = () => c.gen !== gen || conns.get(id) !== c;
    if (c.state !== 'waiting' && c.state !== 'live') set(c, id, 'connecting');
    let pc;
    try {
      pc = c.pc = new RTCPeerConnection({ iceServers: await getIce() });
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.ontrack = (e) => {
        c.stream = (e.streams && e.streams[0]) || new MediaStream([e.track]);
        attach(id, c);
      };
      pc.onconnectionstatechange = () => {
        if (stale()) return;
        const s = pc.connectionState;
        if (s === 'connected') {
          c.fails = 0;
          set(c, id, 'live');
          attach(id, c);
          // утас «Зогсоох» дарсан / хуудсаа хаасан бол session устна → шууд мэдэж дахин хүлээнэ
          clearInterval(c.watch);
          c.watch = setInterval(async () => {
            if (stale() || !c.sid) return clearInterval(c.watch);
            const a = await api('GET', '/cameras/' + id + '/rtc/' + c.sid);
            if (stale()) return;
            // session устсан (404 «Холболт дууссан») эсвэл утас офлайн; сүлжээний алдааг тоохгүй
            const gone = a.ok ? a.online === false : /дууссан/.test(a.msg || '');
            if (!gone) return;
            c.sid = null;
            set(c, id, 'offline');
            connect(id, c);
          }, WATCH_MS);
        } else if (s === 'failed') {
          c.fails++;
          set(c, id, c.fails >= 2 ? 'failed' : 'connecting');
          later(id, c, c.fails >= 2 ? 10000 : 1500);
        } else if (s === 'disconnected')
          setTimeout(() => {
            if (!stale() && pc.connectionState === 'disconnected') {
              set(c, id, 'connecting');
              connect(id, c);
            }
          }, 6000);
      };
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc, 3000);
      if (stale()) return;
      const r = await api('POST', '/cameras/' + id + '/rtc', { sdp: pc.localDescription.sdp });
      if (stale()) return;
      if (!r.ok || r.offline) {
        set(c, id, r.ok ? 'offline' : 'failed');
        close(id, c, true);
        return later(id, c, r.ok ? 5000 : 10000);
      }
      c.sid = r.sid;
      // утас answer өгтөл хүлээнэ (утсан дээр «Камер асаах» дараагүй байж болно)
      const until = Date.now() + ANSWER_WAIT_MS;
      let n = 0;
      while (Date.now() < until) {
        await sleep(n++ < 8 ? 700 : 1500);
        if (stale()) return;
        const a = await api('GET', '/cameras/' + id + '/rtc/' + c.sid);
        if (stale()) return;
        if (a.ok && a.answer) {
          await pc.setRemoteDescription({ type: 'answer', sdp: a.answer });
          return;
        }
        if (!a.ok || a.online === false) break;
        if (n === 4) set(c, id, 'waiting');
      }
      set(c, id, 'offline');
      later(id, c, 3000);
    } catch (e) {
      if (stale()) return;
      c.fails++;
      set(c, id, 'failed');
      later(id, c, 10000);
    }
  }

  function attach(id, c) {
    if (!c.stream) return;
    document.querySelectorAll('video[data-rtc="' + id + '"]').forEach((v) => {
      if (v.srcObject !== c.stream) {
        v.srcObject = c.stream;
        v.play().catch(() => {});
      }
    });
  }

  // хуудсанд байгаа <video data-rtc>-уудыг ажиглана
  setInterval(() => {
    if (!supported()) return;
    const now = Date.now();
    const els = document.querySelectorAll('video[data-rtc]');
    const ids = new Set();
    els.forEach((v) => ids.add(Number(v.dataset.rtc)));
    ids.forEach((id) => {
      let c = conns.get(id);
      if (!c) {
        c = {
          state: 'connecting',
          pc: null,
          sid: null,
          stream: null,
          seen: now,
          timer: 0,
          watch: 0,
          fails: 0,
          gen: 0,
        };
        conns.set(id, c);
        connect(id, c);
      }
      c.seen = now;
      attach(id, c);
    });
    conns.forEach((c, id) => {
      if (!ids.has(id) && now - c.seen > IDLE_MS) close(id, c);
    });
  }, SCAN_MS);

  addEventListener('pagehide', () => {
    conns.forEach((c, id) => {
      if (c.sid)
        fetch('api/cameras/' + id + '/rtc/' + c.sid, { method: 'DELETE', keepalive: true }).catch(
          () => {},
        );
    });
  });

  window.CamRTC = {
    supported,
    state: (id) => (conns.get(Number(id)) || {}).state || 'connecting',
    retry(id) {
      const c = conns.get(Number(id));
      if (!c) return;
      c.fails = 0;
      set(c, Number(id), 'connecting');
      connect(Number(id), c);
    },
    /** Камер устгагдсан / дахин холбогдсон → холболтыг шууд хаана */
    drop(id) {
      const c = conns.get(Number(id));
      if (c) close(Number(id), c);
    },
    onChange: null,
  };
})();
