/*
 * СӨХ Platform — утасны камер (phone-cam.html).
 *
 * Админ «Камер» хуудаснаас QR уншуулж / холбоос нээж ирнэ: phone-cam.html#t=<түлхүүр>.
 * Нэвтрэх шаардлагагүй — түлхүүр нь зөвхөн энэ нэг камерт дүрс дамжуулах эрх өгнө.
 *
 *   1. 2 сек тутам POST api/phonecam/poll → админы browser-ийн WebRTC offer-ууд
 *   2. Offer бүрт тусдаа RTCPeerConnection: камерын дүрс → answer (ICE нь SDP дотроо) → api/phonecam/answer
 *   3. Дүрс утаснаас админ руу шууд (P2P) — server дүрс дамжуулахгүй, зөвхөн signaling
 *
 * Камер ашиглахад HTTPS (эсвэл localhost) заавал — browser-ийн шаардлага.
 */
(function () {
  const KEY = 'sokh-phonecam';
  const POLL_MS = 2000;
  const $ = (id) => document.getElementById(id);

  // түлхүүр: #t=… (дараа нь хаягаас арилгана — дэлгэцийн зураг, түүхэнд үлдэхгүй)
  let token = '';
  const m = /[#&]t=([\w-]{20,64})/.exec(location.hash);
  try {
    if (m) {
      token = m[1];
      localStorage.setItem(KEY, token);
      history.replaceState(null, '', location.pathname);
    } else token = localStorage.getItem(KEY) || '';
  } catch (e) {
    token = m ? m[1] : '';
  }

  let ice = [];
  let stream = null;
  let facing = 'environment';
  let running = false;
  let timer = 0;
  let wake = null;
  let fails = 0;
  const peers = new Map(); // sid → RTCPeerConnection

  /* ---------- дэлгэц ---------- */
  function panel(title, text, o = {}) {
    $('panel').hidden = false;
    $('pTitle').textContent = title;
    $('pText').textContent = text;
    $('pIc').className = 'ic' + (o.bad ? ' bad' : '');
    $('start').hidden = !o.btn;
    if (o.btn) $('start').textContent = o.btn;
    $('pHint').hidden = !!o.bad;
  }
  function setState(text, tone) {
    $('state').className = 'pill ' + (tone || '');
    $('state').lastChild.textContent = text;
  }
  function note(t) {
    $('msg').hidden = !t;
    $('msg').textContent = t || '';
  }
  function showLive(on) {
    $('panel').hidden = on;
    ['v', 'top', 'bot'].forEach((id) => ($(id).hidden = !on));
  }
  function info(cam) {
    $('camName').textContent = cam.name;
    $('camLoc').textContent = cam.location || '';
    document.title = cam.name + ' · Утасны камер';
  }
  function viewers() {
    let n = 0;
    peers.forEach((pc) => pc.connectionState === 'connected' && n++);
    if (!running) return;
    if (n) setState('Шууд · ' + n + ' үзэгч', 'live');
    else setState('Хүлээж байна', '');
    note(n ? '' : 'Камер бэлэн — админ «Камер» хуудсыг нээхэд дүрс автоматаар дамжина.');
  }

  /* ---------- server ---------- */
  async function call(path, body) {
    const r = await fetch('api/phonecam/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ t: token, ...body }),
      cache: 'no-store',
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.error || 'Сервертэй холбогдож чадсангүй');
      e.status = r.status;
      throw e;
    }
    return j;
  }

  /* ---------- камер ---------- */
  async function openCam() {
    const s = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 24, max: 30 },
      },
    });
    const old = stream;
    stream = s;
    const track = s.getVideoTracks()[0];
    track.contentHint = 'motion';
    track.onended = () => running && setTimeout(restartCam, 500);
    $('v').srcObject = s;
    $('v').classList.toggle('mirror', facing === 'user');
    // нээлттэй холболтуудын дүрсийг шинэ камераар солино (дахин холбогдох шаардлагагүй)
    peers.forEach((pc) =>
      pc.getSenders().forEach((sn) => sn.track && sn.track.kind === 'video' && sn.replaceTrack(track)),
    );
    if (old) old.getTracks().forEach((t) => t.stop());
  }
  async function restartCam() {
    if (!running) return;
    try {
      await openCam();
    } catch (e) {
      note('Камер нээгдсэнгүй: ' + camErr(e));
    }
  }
  function camErr(e) {
    const n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError')
      return 'Камерын зөвшөөрөл олгоогүй байна. Browser-ийн тохиргооноос энэ сайтад камер зөвшөөрнө үү.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Камер олдсонгүй.';
    if (n === 'NotReadableError') return 'Камерыг өөр апп ашиглаж байна — тэр аппыг хаана уу.';
    return (e && e.message) || 'Тодорхойгүй алдаа';
  }

  /* ---------- WebRTC ---------- */
  const gathered = (pc, ms) =>
    new Promise((res) => {
      if (pc.iceGatheringState === 'complete') return res();
      const t = setTimeout(res, ms);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') clearTimeout(t), res();
      });
    });

  async function answer(o) {
    const pc = new RTCPeerConnection({ iceServers: ice });
    peers.set(o.sid, pc);
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'failed' || s === 'closed') drop(o.sid);
      else if (s === 'disconnected')
        setTimeout(() => pc.connectionState === 'disconnected' && drop(o.sid), 8000);
      viewers();
    };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp });
      const track = stream.getVideoTracks()[0];
      const tr = pc.getTransceivers().find((t) => t.receiver.track.kind === 'video');
      if (!tr) throw new Error('offer-т видео алга');
      tr.direction = 'sendonly';
      await tr.sender.replaceTrack(track);
      try {
        const p = tr.sender.getParameters();
        p.encodings = p.encodings && p.encodings.length ? p.encodings : [{}];
        p.encodings[0].maxBitrate = 1500000;
        p.degradationPreference = 'maintain-framerate';
        await tr.sender.setParameters(p);
      } catch (e) {}
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc, 3000);
      await call('answer', { sid: o.sid, sdp: pc.localDescription.sdp });
    } catch (e) {
      drop(o.sid);
    }
  }
  function drop(sid) {
    const pc = peers.get(sid);
    if (!pc) return;
    peers.delete(sid);
    try {
      pc.close();
    } catch (e) {}
    viewers();
  }

  /* ---------- давталт ---------- */
  async function poll() {
    clearTimeout(timer);
    if (!running) return;
    try {
      const r = await call('poll', { have: [...peers.keys()] });
      fails = 0;
      ice = r.ice && r.ice.length ? r.ice : ice;
      info(r.cam);
      if (!r.cam.enabled) {
        setState('Идэвхгүй', 'warn');
        note('Админ энэ камерыг идэвхгүй болгосон байна.');
        peers.forEach((_, sid) => drop(sid));
      } else {
        r.gone.forEach(drop);
        r.offers.filter((o) => !peers.has(o.sid)).forEach(answer);
        viewers();
      }
    } catch (e) {
      if (e.status === 404) return invalid(e.message);
      fails++;
      setState('Холболт тасарсан', 'warn');
      note('Интернэт холболтоо шалгана уу — автоматаар дахин холбогдоно.');
    }
    timer = setTimeout(poll, fails ? Math.min(POLL_MS * (fails + 1), 15000) : POLL_MS);
  }

  async function start() {
    $('start').disabled = true;
    try {
      await openCam();
    } catch (e) {
      $('start').disabled = false;
      return panel('Камер нээгдсэнгүй', camErr(e), { btn: 'Дахин оролдох', bad: true });
    }
    running = true;
    showLive(true);
    setState('Холбогдож байна', '');
    keepAwake();
    poll();
  }
  function stop() {
    running = false;
    clearTimeout(timer);
    peers.forEach((_, sid) => drop(sid));
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    bye();
    if (wake) wake.release().catch(() => {});
    wake = null;
    showLive(false);
    $('start').disabled = false;
    panel($('camName').textContent, 'Дамжуулалт зогссон.', { btn: 'Дахин эхлүүлэх' });
  }
  function bye() {
    if (!token) return;
    const b = new Blob([JSON.stringify({ t: token })], { type: 'application/json' });
    if (!(navigator.sendBeacon && navigator.sendBeacon('api/phonecam/bye', b)))
      call('bye', {}).catch(() => {});
  }
  function invalid(msg) {
    running = false;
    clearTimeout(timer);
    peers.forEach((_, sid) => drop(sid));
    if (stream) stream.getTracks().forEach((t) => t.stop());
    showLive(false);
    try {
      localStorage.removeItem(KEY);
    } catch (e) {}
    panel('Холбоос хүчингүй', msg || 'Админаас шинэ QR код авч дахин уншуулна уу.', { bad: true });
  }

  // дэлгэц унтрахаас сэргийлнэ (дэмждэг browser-т)
  async function keepAwake() {
    try {
      if ('wakeLock' in navigator && running && document.visibilityState === 'visible')
        wake = await navigator.wakeLock.request('screen');
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !running) return;
    keepAwake();
    // зарим утас арын горимд камерыг зогсоодог → буцаж ирэхэд дахин нээнэ
    if (!stream || stream.getVideoTracks().every((t) => t.readyState === 'ended')) restartCam();
    poll();
  });
  addEventListener('pagehide', () => running && bye());

  $('start').onclick = start;
  $('stop').onclick = stop;
  $('flip').onclick = async () => {
    $('flip').disabled = true;
    const prev = facing;
    facing = facing === 'environment' ? 'user' : 'environment';
    try {
      // зарим утас хоёр камерыг зэрэг нээж чаддаггүй → эхлээд хуучныг зогсооно
      if (stream) stream.getTracks().forEach((t) => t.stop());
      await openCam();
    } catch (e) {
      facing = prev;
      await restartCam();
    }
    $('flip').disabled = false;
  };

  /* ---------- эхлэл ---------- */
  (async function init() {
    if (!token)
      return panel(
        'Холбоос алга',
        'Админы «Камер» хуудаснаас утасны камерын QR кодыг утсаараа уншуулна уу.',
        { bad: true },
      );
    if (!window.isSecureContext || !navigator.mediaDevices || !window.RTCPeerConnection)
      return panel(
        'HTTPS шаардлагатай',
        'Browser камерыг зөвхөн аюулгүй (https://) хаягаар ашиглуулна. Сайтыг Cloudflare (https) хаягаар нь нээнэ үү.',
        { bad: true },
      );
    try {
      const r = await call('poll', { have: [] });
      ice = r.ice || [];
      info(r.cam);
      panel(r.cam.name, (r.cam.location ? r.cam.location + ' · ' : '') + 'энэ утасны камерыг хотхоны камер болгон дамжуулна.', {
        btn: 'Камер асааж дамжуулах',
      });
    } catch (e) {
      if (e.status === 404) return invalid(e.message);
      panel('Сервертэй холбогдож чадсангүй', e.message, { btn: 'Дахин оролдох', bad: true });
      $('start').onclick = () => location.reload();
    }
  })();
})();
