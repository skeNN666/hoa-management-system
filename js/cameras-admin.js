/*
 * СӨХ Platform — Удирдлага → Хотхон → Камер (зөвхөн админ).  admin.js-ээс өмнө ачаална.
 *
 *   CamPage.view() / after(el) / actions / inputs  — admin.js-ийн Shell.boot-д нэгтгэнэ
 *
 * Өгөгдөл: S.cams (js/remote.js → /api/cameras). Server-гүй үед, эсвэл «Демо камер» товчоор
 * js/cameras-demo.js-ийн CamDemo.items-ийг харуулна (canvas CCTV дүрс / бэлэн видео, DB-д бичихгүй).
 *
 * Утасны камер (kind = 'phone'): QR / холбоосоор утсаа холбоно (phone-cam.html), дүрс WebRTC-ээр
 * утаснаас шууд ирнэ — js/cam-rtc.js (<video data-rtc>), QR — js/qr.js.
 *
 * Хоёр төрлийн төлөв:
 *   • Холболт (server-ийн шалгалт)  — online · offline · unknown  (status, status_note, checked_at)
 *   • Шууд дамжуулалт (энэ browser) — loading · live · error       (<img>/<video>/<iframe>-ийн event)
 */
(function () {
  const { html, cx } = Nar;
  const ic = (n, s, c) => Nar.ic(n, s, c);

  const KINDS = [
    ['mjpeg', 'MJPEG урсгал', 'http(s)://…/video.mjpg — ихэнх IP камер, go2rtc'],
    ['hls', 'HLS (.m3u8)', 'Safari, iOS, Android Chrome шууд; бусад browser-т «Шинэ цонхонд»'],
    ['video', 'Видео файл (mp4/webm)', 'Шууд холбоос'],
    ['image', 'Зураг (snapshot)', '10 сек тутам шинэчлэгдэнэ'],
    ['embed', 'Embed хуудас (iframe)', 'YouTube Live, камерын вэб хуудас'],
    [
      'phone',
      'Утасны камер',
      'Хаяг хэрэггүй — хадгалсны дараа гарах QR-ыг утсаараа уншуулж, утсан дээр «Камер асаах» дарна',
    ],
  ];
  const KIND_NAME = Object.fromEntries(KINDS.map((k) => [k[0], k[1]]));
  KIND_NAME.demo = 'Демо дүрс';
  const CONN = {
    online: ['Онлайн', 'ok', 'wifi'],
    offline: ['Офлайн', 'bad', 'wifi-off'],
    unknown: ['Шалгаагүй', 'mute', 'wifi'],
  };
  const LIVE = {
    loading: ['Холбогдож байна', 'warn'],
    live: ['Шууд', 'live'],
    error: ['Дүрс ирэхгүй', 'bad'],
    off: ['Идэвхгүй', 'mute'],
    still: ['Зураг', 'mute'],
  };
  const IMG_EVERY = 10000;

  const ui = {
    loaded: false,
    loading: false,
    err: null,
    items: [],
    view: 'grid',
    q: '',
    loc: '',
    live: {}, // id → loading | live | error
    tick: 0, // snapshot шинэчлэх
    busy: {}, // id → 'check' | 'del'
    checking: false,
    full: null, // бүтэн дэлгэцээр харж буй id
    pair: null, // QR харуулж буй утасны камерын id
    copied: false,
    form: null, // засаж буй камер
    formErr: '',
    saving: false,
    del: null,
  };
  try {
    const v = localStorage.getItem('sokh-cam-view');
    if (v === 'list' || v === 'grid') ui.view = v;
    ui.demo = localStorage.getItem('sokh-cam-demo') === '1';
  } catch (e) {}

  const refresh = () => Shell.refresh(['ui']);
  const modalRefresh = () => Nar.modal.refresh();
  const online = () => !!(S.remote && S.cams);
  const hasDemo = () => !!window.CamDemo;
  const demoMode = () => hasDemo() && (!online() || ui.demo);
  const items = () => (demoMode() ? CamDemo.items : ui.items);
  const byId = (id) => items().find((c) => c.id === Number(id));

  function load(quiet) {
    if (!online() || demoMode() || ui.loading) return;
    ui.loading = true;
    if (!quiet) ui.err = null;
    S.cams.list().then((r) => {
      ui.loading = false;
      ui.loaded = true;
      if (r.ok) {
        ui.items = r.items;
        ui.err = null;
      } else ui.err = r.msg;
      refresh();
      if (ui.full) modalRefresh();
    });
  }
  function upsert(c) {
    const i = ui.items.findIndex((x) => x.id === c.id);
    if (i >= 0) ui.items[i] = c;
    else ui.items.push(c);
    ui.items.sort((a, b) => a.location.localeCompare(b.location) || a.sort - b.sort || a.id - b.id);
  }

  /* ---------- урсгал (media) ---------- */
  const withT = (u) => u + (u.includes('?') ? '&' : '?') + '_t=' + ui.tick;
  const mixed = (u) => location.protocol === 'https:' && /^http:\/\//i.test(u || '');
  const canHls = () => {
    try {
      return !!document.createElement('video').canPlayType('application/vnd.apple.mpegurl');
    } catch (e) {
      return false;
    }
  };
  /** Камерын харагдах байдал → { el, state } */
  function media(c, big) {
    const k = 'cam' + c.id + (big ? 'b' : '');
    const still = c.image ? (c.image_url && c.kind === 'image' ? withT(c.image) : c.image) : '';
    if (!c.enabled)
      return {
        state: 'off',
        el: html`<div class="cam-ph">
          ${ic('video-off', big ? 40 : 28)}<span>Камер идэвхгүй</span>
        </div>`,
      };
    // демо: canvas-д зурна (cameras-demo.js), бэлэн / оруулсан видео ч мөн энд
    if (c.kind === 'demo')
      return {
        state: 'live',
        el: html`<canvas
          data-demo="${c.id}"
          data-key="${k}"
          width="640"
          height="360"
          role="img"
          aria-label="${c.name} — демо дүрс"
        ></canvas>`,
      };
    if (c.kind === 'phone') return phoneMedia(c, k, big);
    // жагсаалт харагдацад урсгал нээхгүй (олон холболт) — зөвхөн зураг
    if (!big && ui.view === 'list')
      return still
        ? {
            state: 'still',
            el: html`<img
              data-cam="${c.id}"
              data-key="${k}"
              src="${still}"
              alt=""
              loading="lazy"
            />`,
          }
        : { state: 'still', el: html`<div class="cam-ph">${ic('cctv', 22)}</div>` };
    const src = c.stream_url;
    if (src && mixed(src))
      return {
        state: 'error',
        el: html`<div class="cam-ph warn">
          ${ic('alert', big ? 34 : 24)}<span>HTTPS сайтад HTTP урсгалыг browser хаадаг</span
          ><a class="btn s" href="${src}" target="_blank" rel="noopener"
            >${ic('external', 14)}Шинэ цонхонд</a
          >
        </div>`,
      };
    const live = ui.live[c.id] || 'loading';
    // дүрс ирээгүй → эвдэрсэн зургийн оронд цэвэр placeholder + дахин оролдох
    if (live === 'error' && c.kind !== 'embed')
      return {
        state: 'error',
        el: html`<div class="cam-ph">
          ${still && still !== src
            ? html`<img class="cam-bgimg" src="${still}" alt="" />`
            : ''}${ic('video-off', big ? 36 : 26)}<span>Дүрс ирэхгүй байна</span
          ><button class="btn s" data-act="camRetry" data-arg="${c.id}">
            ${ic('refresh', 14)}Дахин оролдох
          </button>
        </div>`,
      };
    if (src && c.kind === 'mjpeg')
      return {
        state: live,
        el: html`<img
          data-cam="${c.id}"
          data-key="${k}"
          src="${src}"
          alt="${c.name} — шууд дүрс"
        />`,
      };
    if (src && (c.kind === 'video' || (c.kind === 'hls' && canHls())))
      return {
        state: live,
        el: html`<video
          data-cam="${c.id}"
          data-key="${k}"
          src="${src}"
          muted
          autoplay
          playsinline
          loop
          ${still ? html`poster="${still}"` : ''}
          ${big ? Nar.raw('controls') : ''}
        ></video>`,
      };
    if (src && c.kind === 'hls')
      return {
        state: 'error',
        el: html`<div class="cam-ph">
          ${still ? html`<img class="cam-bgimg" src="${still}" alt="" />` : ''}${ic(
            'video',
            big ? 34 : 24,
          )}<span>Энэ browser HLS-ийг шууд тоглуулдаггүй</span
          ><a class="btn s" href="${src}" target="_blank" rel="noopener"
            >${ic('external', 14)}Шинэ цонхонд</a
          >
        </div>`,
      };
    if (src && c.kind === 'embed')
      return {
        state: live,
        el: html`<iframe
          data-cam="${c.id}"
          data-key="${k}"
          src="${src}"
          title="${c.name}"
          loading="lazy"
          referrerpolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          allow="autoplay; fullscreen; picture-in-picture"
        ></iframe>`,
      };
    if (still || (src && c.kind === 'image'))
      return {
        state: c.kind === 'image' ? live : 'still',
        el: html`<img
          data-cam="${c.id}"
          data-key="${k}"
          src="${src && c.kind === 'image' ? withT(src) : still}"
          alt="${c.name}"
        />`,
      };
    return {
      state: 'error',
      el: html`<div class="cam-ph">${ic('image-off', 26)}<span>Урсгалын хаяг алга</span></div>`,
    };
  }
  /** Утасны камер: <video data-rtc> (js/cam-rtc.js холбоно) + дүрс ирэх хүртэл тайлбар */
  const RTC_LIVE = {
    connecting: 'loading',
    waiting: 'loading',
    live: 'live',
    offline: 'error',
    failed: 'error',
  };
  function phoneMedia(c, k, big) {
    if (!big && ui.view === 'list')
      return { state: 'still', el: html`<div class="cam-ph">${ic('phone', 22)}</div>` };
    if (!window.CamRTC || !CamRTC.supported())
      return {
        state: 'error',
        el: html`<div class="cam-ph">
          ${ic('alert', 26)}<span>Энэ browser WebRTC дэмжихгүй байна</span>
        </div>`,
      };
    const st = CamRTC.state(c.id);
    const s = big ? 36 : 26;
    const over = {
      connecting: html`${ic('refresh', s, 'spin')}<span>Утастай холбогдож байна…</span>`,
      waiting: html`${ic('phone', s)}<span
          >Утас нээлттэй байна — утсан дээр <b>«Камер асааж дамжуулах»</b> товчийг дарна уу</span
        >`,
      offline: html`${ic('phone', s)}<span
          >${c.last_ok_at
            ? 'Утасны камерын хуудас хаалттай байна'
            : 'Утас холбоогүй — QR кодыг утсаараа уншуулна уу'}</span
        ><button class="btn s" data-act="camPair" data-arg="${c.id}">
          ${ic('grid', 14)}QR харуулах
        </button>`,
      failed: html`${ic('wifi-off', s)}<span
          >Утастай шууд холбогдож чадсангүй — утас, компьютер өөр сүлжээнд байвал TURN server
          хэрэгтэй (README)</span
        ><button class="btn s" data-act="camRtcRetry" data-arg="${c.id}">
          ${ic('refresh', 14)}Дахин оролдох
        </button>`,
    }[st];
    return {
      state: RTC_LIVE[st] || 'loading',
      el: html`<video
          data-rtc="${c.id}"
          data-key="${k}"
          muted
          autoplay
          playsinline
          ${big ? Nar.raw('controls') : ''}
          aria-label="${c.name} — утасны камерын шууд дүрс"
        ></video
        >${over ? html`<div class="cam-ph over" data-key="${k + 'o'}">${over}</div>` : ''}`,
    };
  }
  if (window.CamRTC)
    CamRTC.onChange = (id, st) => {
      const c = ui.items.find((x) => x.id === id);
      if (c && st === 'live') c.status = 'online';
      if (c && st === 'offline' && c.status === 'online') c.status = 'offline';
      refresh();
      if (ui.full === id) modalRefresh();
    };

  // <img>/<video>/<iframe> event → шууд дамжуулалтын төлөв (load/error bubble хийдэггүй тул capture)
  let errT = 0;
  const setLive = (el, v) => {
    const id = Number(el.dataset.cam);
    if (!id || ui.live[id] === v) return;
    if (v === 'error' && el.classList.contains('cam-bgimg')) return;
    ui.live[id] = v;
    if (v === 'error') {
      // placeholder руу шилжүүлэхийн тулд дахин зурна (олон камер зэрэг унавал нэг л удаа)
      clearTimeout(errT);
      errT = setTimeout(() => {
        refresh();
        if (ui.full) modalRefresh();
      }, 50);
      return;
    }
    // зөвхөн badge-ийг шууд солино (бүх хуудсыг дахин зурахгүй)
    document.querySelectorAll('[data-cam-live="' + id + '"]').forEach((b) => {
      b.className = 'cam-live ' + LIVE[v][1];
      b.lastChild.textContent = LIVE[v][0];
    });
  };
  ['load', 'loadeddata', 'playing'].forEach((t) =>
    document.addEventListener(
      t,
      (e) => e.target.dataset && e.target.dataset.cam && setLive(e.target, 'live'),
      true,
    ),
  );
  document.addEventListener(
    'error',
    (e) => e.target.dataset && e.target.dataset.cam && setLive(e.target, 'error'),
    true,
  );
  document.addEventListener(
    'stalled',
    (e) => e.target.dataset && e.target.dataset.cam && setLive(e.target, 'loading'),
    true,
  );

  /* ---------- badge-ууд ---------- */
  const connBadge = (c) => {
    const [l, t, i] = CONN[c.status] || CONN.unknown;
    return html`<span class="${'cam-conn ' + t}" title="${c.status_note || l}"
      >${ic(i, 13)}${l}</span
    >`;
  };
  const liveBadge = (c, state) => {
    const [l, t] = LIVE[state] || LIVE.loading;
    return html`<span class="${'cam-live ' + t}" data-cam-live="${c.id}"><i></i>${l}</span>`;
  };
  const ago = (t) => {
    if (!t) return 'шалгаагүй';
    const m = Math.round((Date.now() - new Date(t).getTime()) / 60000);
    return m < 1
      ? 'дөнгөж сая'
      : m < 60
        ? m + ' мин өмнө'
        : m < 1440
          ? Math.round(m / 60) + ' цаг өмнө'
          : Math.round(m / 1440) + ' өдөр өмнө';
  };

  /* ---------- карт, мөр ---------- */
  function card(c) {
    const m = media(c);
    return html`<article class="${cx('cam-card', !c.enabled && 'off')}" data-key="${'c' + c.id}">
      <div class="cam-screen">
        ${m.el}
        <div class="cam-over">${liveBadge(c, m.state)}${connBadge(c)}</div>
        <button
          class="cam-full-btn"
          data-act="camFull"
          data-arg="${c.id}"
          aria-label="${c.name} — томоор харах"
        >
          ${ic('maximize', 16)}
        </button>
      </div>
      <div class="cam-body">
        <div class="cam-name">
          <b class="trunc">${c.name}</b>
          <span class="faint t12 trunc"
            >${ic('pin', 12)}${c.location || 'Байршилгүй'} · ${KIND_NAME[c.kind]}</span
          >
        </div>
        ${c.demo
          ? demoTools(c)
          : html`<div class="cam-tools">
              ${c.kind === 'phone'
                ? html`<button
                    class="btn s sq ghost"
                    data-act="camPair"
                    data-arg="${c.id}"
                    aria-label="Утас холбох (QR)"
                    title="Утас холбох (QR)"
                  >
                    ${ic('phone', 15)}
                  </button>`
                : ''}
              <button
                class="btn s sq ghost"
                data-act="camCheck"
                data-arg="${c.id}"
                aria-label="Холболт шалгах"
                title="Холболт шалгах"
                ${ui.busy[c.id] ? Nar.raw('disabled') : ''}
              >
                ${ic('refresh', 15, ui.busy[c.id] === 'check' ? 'spin' : '')}
              </button>
              <button
                class="btn s sq ghost"
                data-act="camEdit"
                data-arg="${c.id}"
                aria-label="Засах"
                title="Засах"
              >
                ${ic('edit', 15)}
              </button>
              <button
                class="btn s sq ghost danger-h"
                data-act="camDel"
                data-arg="${c.id}"
                aria-label="Устгах"
                title="Устгах"
              >
                ${ic('trash', 15)}
              </button>
            </div>`}
      </div>
      <p class="cam-note faint t12" title="${c.status_note}">
        ${ic('clock', 12)}${ago(c.checked_at)}${c.status_note ? ' · ' + c.status_note : ''}
      </p>
    </article>`;
  }
  function row(c) {
    const m = media(c);
    return html`<div class="${cx('cam-row', !c.enabled && 'off')}" data-key="${'r' + c.id}">
      <button
        class="cam-thumb"
        data-act="camFull"
        data-arg="${c.id}"
        aria-label="${c.name} — харах"
      >
        ${m.el}
      </button>
      <div class="cam-row-main">
        <b class="trunc">${c.name}</b>
        <span class="faint t12 trunc"
          >${KIND_NAME[c.kind]} · ${c.kind === 'phone'
            ? 'QR-аар холбоно'
            : c.stream_url || c.image_url || 'Зураг'}</span
        >
      </div>
      <div class="cam-row-st">
        ${connBadge(c)}<span class="faint t12">${ago(c.checked_at)}</span>
      </div>
      ${c.demo
        ? demoTools(c)
        : html`<div class="cam-tools">
            ${c.kind === 'phone'
              ? html`<button
                  class="btn s sq ghost"
                  data-act="camPair"
                  data-arg="${c.id}"
                  aria-label="Утас холбох (QR)"
                >
                  ${ic('phone', 15)}
                </button>`
              : ''}
            <button
              class="btn s sq ghost"
              data-act="camCheck"
              data-arg="${c.id}"
              aria-label="Холболт шалгах"
              ${ui.busy[c.id] ? Nar.raw('disabled') : ''}
            >
              ${ic('refresh', 15, ui.busy[c.id] === 'check' ? 'spin' : '')}
            </button>
            <button class="btn s sq ghost" data-act="camEdit" data-arg="${c.id}" aria-label="Засах">
              ${ic('edit', 15)}
            </button>
            <button
              class="btn s sq ghost danger-h"
              data-act="camDel"
              data-arg="${c.id}"
              aria-label="Устгах"
            >
              ${ic('trash', 15)}
            </button>
          </div>`}
    </div>`;
  }
  /** Демо камерын хэрэгсэл: видео оруулах / хасах */
  function demoTools(c) {
    const v = CamDemo.hasVideo(c.id);
    return html`<div class="cam-tools">
      <button
        class="btn s sq ghost"
        data-act="camDemoVid"
        data-arg="${c.id}"
        aria-label="Бэлэн видео оруулах"
        title="Бэлэн видео оруулах (mp4/webm)"
      >
        ${ic('upload', 15)}
      </button>
      ${v === 'file'
        ? html`<button
            class="btn s sq ghost danger-h"
            data-act="camDemoVidDel"
            data-arg="${c.id}"
            aria-label="Видео хасах"
            title="Видео хасах — демо дүрс рүү буцна"
          >
            ${ic('x', 15)}
          </button>`
        : ''}
    </div>`;
  }

  /* ---------- хуудас ---------- */
  function state(icon, title, sub, btn, tone) {
    return html`<section class="d-card cam-state">
      <span class="${cx('cam-state-ic', tone)}">${ic(icon, 26)}</span><b class="t16">${title}</b
      ><span class="muted t13">${sub}</span>${btn || ''}
    </section>`;
  }
  function view() {
    if (!online() && !hasDemo())
      return html`<div class="col g4">
        ${state(
          'cctv',
          'Камер server-тэй ажиллана',
          'Камерын тохиргоо өгөгдлийн санд хадгалагддаг тул server-тэй (npm start эсвэл Cloudflare) нэвтэрсэн үед ашиглана.',
        )}
      </div>`;
    const demo = demoMode();
    if (!demo && !ui.loaded && !ui.err) load();
    const all = items();
    const n = (s) => all.filter((c) => c.enabled && c.status === s).length;
    const locs = [...new Set(all.map((c) => c.location || ''))].sort();
    if (ui.loc && !locs.includes(ui.loc)) ui.loc = '';
    const term = ui.q.toLowerCase();
    const list = all.filter(
      (c) =>
        (!ui.loc || (c.location || '') === ui.loc) &&
        (!term || (c.name + ' ' + c.location + ' ' + c.stream_url).toLowerCase().includes(term)),
    );
    const groups = locs
      .filter((l) => !ui.loc || l === ui.loc)
      .map((l) => [l, list.filter((c) => (c.location || '') === l)])
      .filter((g) => g[1].length);

    const head = html`<header class="d-head">
      <div>
        <h2 class="d-h1">Хотхоны камер</h2>
        <p class="d-h1 d-mu">
          ${all.length
            ? html`${all.length} камер · <span class="okc">${n('online')} онлайн</span>${n(
                  'offline',
                )
                  ? html` · <span class="badc">${n('offline')} офлайн</span>`
                  : ''}`
            : 'Камер бүртгээгүй байна'}
        </p>
      </div>
      <div class="flex wrap g2">
        ${online() && hasDemo()
          ? html`<button
              class="${cx('d-btn', demo && 'on')}"
              data-act="camDemo"
              aria-pressed="${String(!!demo)}"
              title="Бодит камергүй үед хотхоны дүрсийг демогоор харуулна"
            >
              ${ic('video', 15)}${demo ? 'Демогоос гарах' : 'Демо камер'}
            </button>`
          : ''}
        ${all.length
          ? html`<button
              class="d-btn"
              data-act="camCheckAll"
              ${ui.checking ? Nar.raw('disabled') : ''}
            >
              ${ic('refresh', 15, ui.checking ? 'spin' : '')}${ui.checking
                ? 'Шалгаж байна…'
                : 'Бүгдийг шалгах'}
            </button>`
          : ''}
        ${demo
          ? ''
          : html`<button class="btn p s" data-act="camNew">${ic('plus', 16)}Камер нэмэх</button>`}
      </div>
    </header>`;
    const banner = demo
      ? html`<div class="cam-demo-note">
          ${ic('info', 16)}
          <span
            ><b>Демо горим</b> — бодит камер биш, хотхоны дүрсийг жишээгээр харуулж байна.
            ${online()
              ? ''
              : 'Бодит камер холбохын тулд server-тэй (npm start эсвэл Cloudflare) нэвтэрнэ үү. '}Камер
            бүрийн «Бэлэн видео оруулах» товчоор өөрийн бичлэгийг (mp4/webm) тавьж болно.</span
          >
        </div>`
      : '';

    let body;
    if (demo) body = null;
    else if (ui.err && !ui.loaded)
      body = state(
        'alert',
        'Камерын жагсаалт ачаалагдсангүй',
        ui.err,
        html`<button class="btn s" data-act="camReload">${ic('refresh', 15)}Дахин оролдох</button>`,
        'bad',
      );
    else if (!ui.loaded)
      body = html`<div class="cam-grid">
        ${[1, 2, 3].map(
          () =>
            html`<div class="cam-card sk">
              <div class="cam-screen"></div>
              <div class="cam-body"><i></i></div>
            </div>`,
        )}
      </div>`;
    else if (!all.length)
      body = state(
        'cctv',
        'Камер нэмээгүй байна',
        'Хаалга, зогсоол, орц, тоглоомын талбайн камераа нэмж нэг дороос хянана. MJPEG, HLS, видео, зураг, embed холбоос дэмжинэ — эсвэл утсаа QR-аар холбож камер болгоно.',
        html`<button class="btn p" data-act="camNew">${ic('plus', 16)}Эхний камераа нэмэх</button>`,
      );
    if (body) {
      /* алдаа / ачаалж байна / хоосон */
    } else if (!list.length)
      body = state('search', 'Тохирох камер алга', 'Хайлт эсвэл байршлын шүүлтүүрээ өөрчилнө үү.');
    else
      body = groups.map(
        ([l, cs]) =>
          html`<section class="cam-group" data-key="${'g' + l}">
            <h3 class="cam-group-h">
              ${ic('pin', 15)}${l || 'Байршилгүй'}<span class="faint">${cs.length}</span>
            </h3>
            ${ui.view === 'grid'
              ? html`<div class="cam-grid">${cs.map(card)}</div>`
              : html`<div class="d-card cam-list">${cs.map(row)}</div>`}
          </section>`,
      );

    return html`<div class="dash cam-page">
      ${head}${banner}
      ${all.length
        ? html`<div class="cam-bar">
            <label class="inp-icon grow"
              >${ic('search', 16)}<input
                class="inp"
                type="search"
                data-in="camQ"
                value="${ui.q}"
                placeholder="Нэр, байршил, хаягаар хайх"
                aria-label="Камер хайх"
            /></label>
            <div class="seg" role="group" aria-label="Байршил">
              ${[['', 'Бүх байршил']]
                .concat(locs.map((l) => [l, l || 'Байршилгүй']))
                .map(
                  ([k, lbl]) =>
                    html`<button
                      class="${cx(ui.loc === k && 'on')}"
                      data-act="camLoc"
                      data-arg="${k}"
                      aria-pressed="${String(ui.loc === k)}"
                    >
                      ${lbl}
                    </button>`,
                )}
            </div>
            <div class="seg" role="group" aria-label="Харагдац">
              <button
                class="${cx(ui.view === 'grid' && 'on')}"
                data-act="camView"
                data-arg="grid"
                aria-label="Урьдчилж харах (grid)"
                aria-pressed="${String(ui.view === 'grid')}"
              >
                ${ic('grid', 15)}
              </button>
              <button
                class="${cx(ui.view === 'list' && 'on')}"
                data-act="camView"
                data-arg="list"
                aria-label="Жагсаалт"
                aria-pressed="${String(ui.view === 'list')}"
              >
                ${ic('rows', 15)}
              </button>
            </div>
          </div>`
        : ''}
      ${body}
    </div>`;
  }

  /* ---------- бүтэн дэлгэц ---------- */
  function fullView() {
    const c = byId(ui.full);
    if (!c)
      return html`<div class="cam-state">
        <b>Камер олдсонгүй</b><button class="btn s" data-act="__close">Хаах</button>
      </div>`;
    const m = media(c, true);
    return html`<div class="cam-fv">
      <div class="flex jb ic g2">
        <div class="cam-name">
          <b class="t18 trunc">${c.name}</b
          ><span class="faint t12">${c.location || 'Байршилгүй'} · ${KIND_NAME[c.kind]}</span>
        </div>
        <button class="btn s sq ghost" data-act="__close" aria-label="Хаах">${ic('x', 18)}</button>
      </div>
      <div class="cam-screen big">
        ${m.el}
        <div class="cam-over">${liveBadge(c, m.state)}${connBadge(c)}</div>
      </div>
      <dl class="rq-meta">
        <div>
          <dt>${ic('wifi', 14)}Холболт</dt>
          <dd>${(CONN[c.status] || CONN.unknown)[0]} · ${ago(c.checked_at)}</dd>
        </div>
        <div>
          <dt>${ic('check', 14)}Сүүлд хүрсэн</dt>
          <dd>${c.last_ok_at ? ReqUI.when(c.last_ok_at) : '—'}</dd>
        </div>
        <div class="wide">
          <dt>${ic('info', 14)}Тайлбар</dt>
          <dd>${c.status_note || '—'}</dd>
        </div>
      </dl>
      ${c.demo
        ? html`<div class="flex wrap g2">
            <button class="btn s" data-act="camDemoVid" data-arg="${c.id}">
              ${ic('upload', 14)}Бэлэн видео оруулах
            </button>
            ${CamDemo.hasVideo(c.id) === 'file'
              ? html`<button class="btn s ghost" data-act="camDemoVidDel" data-arg="${c.id}">
                  ${ic('x', 14)}Видео хасах
                </button>`
              : ''}
          </div>`
        : html`<div class="flex wrap g2">
            ${c.kind === 'phone'
              ? html`<button class="btn s" data-act="camPair" data-arg="${c.id}">
                  ${ic('phone', 14)}Утас холбох (QR)
                </button>`
              : ''}
            ${c.stream_url
              ? html`<a class="btn s" href="${c.stream_url}" target="_blank" rel="noopener"
                  >${ic('external', 14)}Шинэ цонхонд</a
                >`
              : ''}
            <button
              class="btn s"
              data-act="camCheck"
              data-arg="${c.id}"
              ${ui.busy[c.id] ? Nar.raw('disabled') : ''}
            >
              ${ic('refresh', 14, ui.busy[c.id] === 'check' ? 'spin' : '')}Холболт шалгах
            </button>
            <button class="btn s" data-act="camEdit" data-arg="${c.id}">
              ${ic('edit', 14)}Засах
            </button>
          </div>`}
    </div>`;
  }

  /* ---------- утас холбох (QR) ---------- */
  const pairLink = (c) => new URL('phone-cam.html#t=' + c.pair, location.href).href;
  function pairView() {
    const c = ui.items.find((x) => x.id === ui.pair);
    if (!c || !c.pair)
      return html`<div class="cam-state">
        <b>Камер олдсонгүй</b><button class="btn s" data-act="__close">Хаах</button>
      </div>`;
    const link = pairLink(c);
    const h = location.hostname;
    const local = h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
    const insecure = location.protocol !== 'https:';
    let qr = '';
    try {
      qr = window.QR ? QR.svg(link) : '';
    } catch (e) {}
    const live = window.CamRTC && CamRTC.state(c.id) === 'live';
    return html`<div class="col g3 cam-pair">
      <div class="flex jb ic">
        <h2 class="t20">Утас холбох — ${c.name}</h2>
        <button class="btn s sq ghost" data-act="__close" aria-label="Хаах">${ic('x', 18)}</button>
      </div>
      ${local
        ? html`<p class="rq-warn" role="alert">
            ${ic('alert', 14)}<span
              >Та сайтыг <b>localhost</b>-оор нээсэн тул энэ холбоос утсанд нээгдэхгүй. Сайтыг
              Cloudflare-ийн (https://…) хаягаар нь нээгээд QR-ыг дахин харна уу.</span
            >
          </p>`
        : insecure
          ? html`<p class="rq-warn" role="alert">
              ${ic('alert', 14)}<span
                >Утасны browser камерыг зөвхөн <b>https://</b> хаягаар зөвшөөрнө. Сайтыг
                Cloudflare-ийн хаягаар эсвэл
                <code>npx cloudflared tunnel --url http://localhost:8080</code>-ийн https хаягаар
                нээнэ үү.</span
              >
            </p>`
          : ''}
      <div class="cam-pair-body">
        <div class="cam-qr">${qr ? Nar.raw(qr) : ic('grid', 40)}</div>
        <ol class="cam-steps t13">
          <li>Утасныхаа камераар энэ QR кодыг уншуулна (эсвэл доорх холбоосыг утсандаа илгээнэ).</li>
          <li>Нээгдсэн хуудсанд <b>«Камер асааж дамжуулах»</b> дарж, камерын зөвшөөрөл өгнө.</li>
          <li>Утсаа байрлуулахад дүрс энд, «Камер» хуудсанд шууд гарна. Хуудсыг нээлттэй байлгана.</li>
        </ol>
      </div>
      <div class="flex g2">
        <input class="inp grow" readonly value="${link}" aria-label="Утсанд нээх холбоос" data-sel />
        <button class="btn s" data-act="camPairCopy">
          ${ic(ui.copied ? 'check' : 'clipboard', 14)}${ui.copied ? 'Хуулсан' : 'Хуулах'}
        </button>
      </div>
      <p class="faint t12 cam-pair-note">
        ${ic('lock', 13)}<span
          >Холбоос нь зөвхөн энэ камерт дүрс дамжуулах эрхтэй (нэвтрэх эрх өгөхгүй). Хэн нэгэнд
          алдсан бол «Шинэ QR» дарж хуучин холбоосыг хүчингүй болгоно.</span
        >
      </p>
      <div class="flex jb ic wrap g2">
        <span class="${cx('cam-live', live ? 'live' : 'mute')}"
          ><i></i>${live ? 'Утаснаас дүрс ирж байна' : 'Утас хүлээж байна'}</span
        >
        <div class="flex g2">
          <button class="btn s ghost" data-act="camRepair" ${ui.busy[c.id] ? Nar.raw('disabled') : ''}>
            ${ic('refresh', 14, ui.busy[c.id] === 'pair' ? 'spin' : '')}Шинэ QR
          </button>
          <button class="btn s p" data-act="__close">Болсон</button>
        </div>
      </div>
    </div>`;
  }
  function openPair(id) {
    ui.pair = Number(id);
    ui.copied = false;
    Nar.modal.open(pairView, { cls: 'cam-modal', onClose: () => (ui.pair = null) });
  }

  /* ---------- нэмэх / засах маягт ---------- */
  const blank = () => ({
    id: null,
    name: '',
    location: '',
    kind: 'mjpeg',
    stream_url: '',
    image_url: '',
    image_file_id: null,
    image: '',
    enabled: true,
  });
  function validate(f) {
    if (String(f.name).trim().length < 2) return 'Камерын нэрийг бичнэ үү';
    for (const [k, l] of [
      ['stream_url', 'Урсгалын хаяг'],
      ['image_url', 'Зургийн хаяг'],
    ]) {
      const v = String(f[k] || '').trim();
      if (/^rtsps?:\/\//i.test(v))
        return (
          l + ': RTSP-г browser тоглуулдаггүй — go2rtc / MediaMTX-ээр HLS эсвэл MJPEG болгоно уу'
        );
      if (v && !/^https?:\/\/[^\s]+$/i.test(v)) return l + ' http:// эсвэл https://-ээр эхэлнэ';
    }
    if (f.kind === 'phone') return '';
    if (!String(f.stream_url).trim() && !String(f.image_url).trim() && !f.image_file_id)
      return 'Урсгалын хаяг, зургийн хаяг эсвэл зургийн аль нэгийг оруулна уу';
    return '';
  }
  function form() {
    const f = ui.form;
    const locs = [
      ...new Set(
        items()
          .map((c) => c.location)
          .filter(Boolean),
      ),
    ];
    const kind = KINDS.find((k) => k[0] === f.kind) || KINDS[0];
    const fld = (label, k, ph, o = {}) =>
      html`<label class="field"
        >${label}${o.req ? html`<span class="badc"> *</span>` : ''}
        <input
          class="inp"
          data-in="camF"
          data-k="${k}"
          value="${f[k] || ''}"
          placeholder="${ph}"
          ${o.list ? html`list="${o.list}"` : ''}
          maxlength="${o.max || 1000}"
          ${o.type ? html`type="${o.type}" inputmode="url"` : ''}
          autocomplete="off"
        />
        ${o.hint ? html`<small class="faint">${o.hint}</small>` : ''}
      </label>`;
    return html`<form class="cam-form" data-submit="camSave" novalidate>
      <div class="flex jb ic">
        <h2 class="t20">${f.id ? 'Камер засах' : 'Камер нэмэх'}</h2>
        <button type="button" class="btn s sq ghost" data-act="__close" aria-label="Хаах">
          ${ic('x', 18)}
        </button>
      </div>
      <div class="cols gs c1 sm-c2">
        ${fld('Нэр', 'name', 'Гол хаалга', { req: true, max: 80 })}
        ${fld('Байршил', 'location', 'Хаалга, Зогсоол, 3-р байрны орц…', {
          list: 'cam-locs',
          max: 80,
        })}
      </div>
      <datalist id="cam-locs">${locs.map((l) => html`<option value="${l}"></option>`)}</datalist>
      <label class="field"
        >Урсгалын төрөл
        <select class="inp" data-change="camKind" aria-label="Урсгалын төрөл">
          ${KINDS.map(
            (k) =>
              html`<option value="${k[0]}" ${k[0] === f.kind ? Nar.raw('selected') : ''}>
                ${k[1]}
              </option>`,
          )}
        </select>
        <small class="faint">${kind[2]}</small>
      </label>
      ${f.kind === 'phone'
        ? html`<div class="cam-demo-note">
            ${ic('phone', 16)}<span
              >Утсаа камер болгоно: хадгалсны дараа QR код гарна — утасныхаа камераар уншуулж,
              нээгдсэн хуудсанд «Камер асааж дамжуулах» дарна. Дүрс утаснаас энэ хуудас руу шууд
              (WebRTC) ирнэ.</span
            >
          </div>`
        : ''}
      ${f.kind === 'phone'
        ? ''
        : fld('Шууд урсгалын хаяг (URL)', 'stream_url', 'https://camera.example.mn/stream.mjpg', {
            type: 'url',
          })}
      <div class="${cx('cam-img-f', f.kind === 'phone' && 'hide')}">
        <div class="cam-img-prev">
          ${f.image ? html`<img src="${f.image}" alt="Камерын зураг" />` : ic('image', 26)}
        </div>
        <div class="col g2 grow">
          ${fld('Зургийн хаяг (snapshot URL)', 'image_url', 'https://…/snapshot.jpg', {
            type: 'url',
            hint: 'Эсвэл зураг оруулна — урьдчилж харах, урсгал тасарсан үед харагдана',
          })}
          <div class="flex wrap g2">
            <button
              type="button"
              class="btn s"
              data-act="camImg"
              ${ui.saving ? Nar.raw('disabled') : ''}
            >
              ${ic('upload', 14)}Зураг оруулах
            </button>
            ${f.image_file_id
              ? html`<button type="button" class="btn s ghost" data-act="camImgDel">
                  ${ic('x', 14)}Зураг хасах
                </button>`
              : ''}
          </div>
        </div>
      </div>
      <div class="flex ic g3 soft-box p3">
        <sokh-switch ${Nar.flag('on', f.enabled)} act="camEnabled" label="Идэвхтэй"></sokh-switch>
        <div class="grow">
          <b class="t14">Идэвхтэй</b
          ><span class="block faint t12">Идэвхгүй камерыг шалгахгүй, урсгал нээхгүй</span>
        </div>
      </div>
      ${ui.formErr ? html`<p class="rq-warn" role="alert">${ic('alert', 14)}${ui.formErr}</p>` : ''}
      <div class="flex g2 jend">
        <button type="button" class="btn" data-act="__close">Болих</button>
        <button type="submit" class="btn p" ${ui.saving ? Nar.raw('disabled') : ''}>
          ${ui.saving ? ic('refresh', 15, 'spin') : ic('check', 15)}${f.id ? 'Хадгалах' : 'Нэмэх'}
        </button>
      </div>
    </form>`;
  }
  function confirmDel() {
    const c = byId(ui.del);
    if (!c) return '';
    return html`<div class="col g3">
      <span class="cam-state-ic bad">${ic('trash', 24)}</span>
      <h2 class="t18">«${c.name}» камерыг устгах уу?</h2>
      <p class="muted t13">Тохиргоо бүрмөсөн устна. Камер өөрөө, бичлэгт нөлөөлөхгүй.</p>
      <div class="flex g2 jend">
        <button class="btn" data-act="__close">Болих</button>
        <button class="btn danger" data-act="camDelGo" ${ui.busy[c.id] ? Nar.raw('disabled') : ''}>
          ${ic('trash', 15)}Устгах
        </button>
      </div>
    </div>`;
  }

  /* ---------- үйлдэл ---------- */
  async function check(id) {
    if (ui.busy[id]) return;
    const dc = id < 0 && byId(id);
    if (dc) {
      dc.checked_at = dc.last_ok_at = new Date().toISOString();
      S.toast(dc.name + ' · Онлайн', 'Демо дүрс', 'ok');
      refresh();
      return modalRefresh();
    }
    ui.busy[id] = 'check';
    refresh();
    modalRefresh();
    const r = await S.cams.check(id);
    delete ui.busy[id];
    if (r.ok) {
      upsert(r);
      delete ui.live[id];
      S.toast(
        r.name + ' · ' + (CONN[r.status] || CONN.unknown)[0],
        r.status_note || '',
        r.status === 'online' ? 'ok' : r.status === 'offline' ? 'bad' : 'acc',
      );
    } else S.toast(r.msg || 'Шалгаж чадсангүй', '', 'bad');
    refresh();
    modalRefresh();
  }
  const actions = {
    camPair: (id) => openPair(id),
    camRtcRetry: (id) => window.CamRTC && CamRTC.retry(id),
    camPairCopy: async () => {
      const c = ui.items.find((x) => x.id === ui.pair);
      if (!c) return;
      const link = pairLink(c);
      try {
        await navigator.clipboard.writeText(link);
      } catch (e) {
        const el = document.querySelector('.cam-pair [data-sel]');
        if (el) el.select();
        document.execCommand && document.execCommand('copy');
      }
      ui.copied = true;
      modalRefresh();
    },
    camRepair: async () => {
      const id = ui.pair;
      if (!id || ui.busy[id]) return;
      ui.busy[id] = 'pair';
      modalRefresh();
      const r = await Api.call('POST', '/cameras/' + id + '/pair', {});
      delete ui.busy[id];
      if (r.ok) {
        upsert(r);
        if (window.CamRTC) CamRTC.drop(id);
        ui.copied = false;
        S.toast('Шинэ QR үүслээ', 'Хуучин холбоос хүчингүй боллоо — утсаа дахин холбоно уу', 'ok');
      } else S.toast(r.msg || 'Шинэ QR үүсгэж чадсангүй', '', 'bad');
      modalRefresh();
      refresh();
    },
    camReload: () => {
      ui.loaded = false;
      ui.err = null;
      load();
      refresh();
    },
    camView: (v) => {
      ui.view = v === 'list' ? 'list' : 'grid';
      try {
        localStorage.setItem('sokh-cam-view', ui.view);
      } catch (e) {}
      refresh();
    },
    camLoc: (l) => {
      ui.loc = l || '';
      refresh();
    },
    camFull: (id) => {
      ui.full = Number(id);
      Nar.modal.open(fullView, { cls: 'wide cam-modal', onClose: () => (ui.full = null) });
    },
    camCheck: (id) => check(Number(id)),
    camRetry: (id) => {
      delete ui.live[Number(id)];
      ui.tick++;
      refresh();
      if (ui.full) modalRefresh();
    },
    camDemo: () => {
      ui.demo = !ui.demo;
      try {
        localStorage.setItem('sokh-cam-demo', ui.demo ? '1' : '0');
      } catch (e) {}
      ui.loc = '';
      refresh();
    },
    camDemoVid: (id) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'video/*';
      inp.onchange = () => {
        const f = inp.files && inp.files[0];
        if (!f) return;
        if (!/^video\//.test(f.type)) return S.toast('Видео файл сонгоно уу', 'mp4, webm', 'bad');
        CamDemo.setVideo(Number(id), f);
        S.toast('Видео оруулагдлаа', f.name + ' · зөвхөн энэ browser-т', 'ok');
        setTimeout(() => {
          refresh();
          if (ui.full) modalRefresh();
        }, 300);
      };
      inp.click();
    },
    camDemoVidDel: (id) => {
      CamDemo.clearVideo(Number(id));
      refresh();
      if (ui.full) modalRefresh();
    },
    camCheckAll: async () => {
      if (ui.checking) return;
      if (demoMode()) {
        const now = new Date().toISOString();
        CamDemo.items.forEach((c) => (c.checked_at = c.last_ok_at = now));
        S.toast(
          'Холболт шалгагдлаа',
          CamDemo.items.length + ' / ' + CamDemo.items.length + ' камер онлайн (демо)',
          'ok',
        );
        return refresh();
      }
      ui.checking = true;
      refresh();
      const r = await S.cams.checkAll();
      ui.checking = false;
      if (r.ok) {
        r.items.forEach(upsert);
        ui.live = {};
        S.toast(
          'Холболт шалгагдлаа',
          r.online + ' / ' + r.checked + ' камер онлайн',
          r.online === r.checked ? 'ok' : 'warn',
        );
      } else S.toast(r.msg || 'Шалгаж чадсангүй', '', 'bad');
      refresh();
    },
    camNew: () => {
      ui.form = blank();
      ui.formErr = '';
      Nar.modal.open(form, { cls: 'cam-modal', lock: () => ui.saving });
    },
    camEdit: (id) => {
      const c = byId(id);
      if (!c) return;
      ui.form = { ...c };
      ui.formErr = '';
      Nar.modal.open(form, { cls: 'cam-modal', lock: () => ui.saving });
    },
    camEnabled: () => {
      ui.form.enabled = !ui.form.enabled;
      modalRefresh();
    },
    camImg: async () => {
      const r = await S.cams.uploadImage();
      if (r.ok && ui.form) {
        ui.form.image_file_id = r.id;
        ui.form.image = r.url;
        ui.formErr = '';
      }
      modalRefresh();
    },
    camImgDel: () => {
      Object.assign(ui.form, { image_file_id: null, image: ui.form.image_url || '' });
      modalRefresh();
    },
    camSave: async () => {
      const f = ui.form;
      if (!f || ui.saving) return;
      ui.formErr = validate(f);
      if (ui.formErr) return modalRefresh();
      ui.saving = true;
      modalRefresh();
      const body = {
        name: f.name.trim(),
        location: f.location.trim(),
        kind: f.kind,
        stream_url: f.stream_url.trim(),
        image_url: f.image_url.trim(),
        image_file_id: f.image_file_id || null,
        enabled: !!f.enabled,
      };
      if (f.id) body.id = f.id;
      const r = await S.cams.save(body);
      ui.saving = false;
      if (!r.ok) {
        ui.formErr = r.msg || 'Хадгалж чадсангүй';
        return modalRefresh();
      }
      upsert(r);
      delete ui.live[r.id];
      ui.form = null;
      Nar.modal.close(true);
      S.toast(
        f.id ? 'Камер хадгалагдлаа' : 'Камер нэмэгдлээ',
        r.name + ' · ' + (CONN[r.status] || CONN.unknown)[0],
        'ok',
      );
      refresh();
      // шинэ утасны камер → шууд QR харуулна
      if (r.kind === 'phone' && (!f.id || f.kind !== 'phone' || !r.last_ok_at)) openPair(r.id);
    },
    camDel: (id) => {
      ui.del = Number(id);
      Nar.modal.open(confirmDel, { onClose: () => (ui.del = null) });
    },
    camDelGo: async () => {
      const id = ui.del;
      if (!id || ui.busy[id]) return;
      ui.busy[id] = 'del';
      modalRefresh();
      const r = await S.cams.remove(id);
      delete ui.busy[id];
      if (r.ok) {
        const c = byId(id);
        if (window.CamRTC) CamRTC.drop(id);
        ui.items = ui.items.filter((x) => x.id !== id);
        Nar.modal.close(true);
        S.toast('Камер устгагдлаа', c ? c.name : '', 'ok');
      } else {
        S.toast(r.msg || 'Устгаж чадсангүй', '', 'bad');
        modalRefresh();
      }
      refresh();
    },
  };
  const inputs = {
    camQ: (v) => {
      ui.q = v.trim();
      refresh();
    },
    camF: (v, el) => {
      if (!ui.form) return;
      ui.form[el.dataset.k] = v;
      if (el.dataset.k === 'image_url' && !ui.form.image_file_id) ui.form.image = v.trim();
      if (ui.formErr) {
        ui.formErr = '';
        modalRefresh();
      }
    },
    camKind: (v) => {
      if (ui.form) ui.form.kind = v;
      modalRefresh();
    },
  };

  // snapshot камерыг 10 сек тутам шинэчилнэ (зөвхөн «Камер» хуудас харагдаж байхад)
  setInterval(() => {
    if (document.hidden || Nar.router.path !== 'cameras' || ui.view !== 'grid') return;
    if (!ui.items.some((c) => c.enabled && c.kind === 'image' && (c.stream_url || c.image_url)))
      return;
    ui.tick++;
    refresh();
    if (ui.full) modalRefresh();
  }, IMG_EVERY);
  // хуудас руу орох бүрт жагсаалтыг чимээгүй шинэчилнэ (өөр админ өөрчилсөн байж болно)
  const onRoute = (p) => {
    if (p === 'cameras' && ui.loaded && !demoMode()) load(true);
  };

  window.CamPage = { view, actions, inputs, onRoute, stats: () => ui.items };
})();
