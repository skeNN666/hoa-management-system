/*
 * СӨХ Platform — хүсэлтийн дэлгэрэнгүй, хаах, архив, зураг (admin · staff · resident гурвуулаа).
 * store.js / remote.js-ийн дараа, хуудасны js-ээс өмнө ачаална.
 *
 *   ReqUI.open(code | rid, { extra })   → баруун талын sheet: мэдээлэл, өмнө ↔ дараах зураг,
 *                                          үйл явдлын түүх, хаах / дахин нээх, зураг оруулах.
 *                                          extra() — тухайн хуудасны нэмэлт хэсэг (админ: оноох, төлөв)
 *   ReqUI.archive({ scope, title })     → хаагдсан / дууссан хүсэлтийн жагсаалт (хайлт, хуудаслалт)
 *   ReqUI.thumbs(q)                     → жижиг зургийн мөр (ажилтны даалгаврын самбар)
 *   ReqUI.lightbox(list, i)             → зургийг бүтэн дэлгэцээр (← → Esc, хуруугаар гүйлгэнэ)
 *
 * Өгөгдөл: S.reqDetail · S.closeRequest · S.reopenRequest · S.reqArchive · S.uploadReqPhoto
 * (server-тэй бол /api/requests/*, server-гүй демо горимд store.js).
 * Товчнууд data-rq="…" атрибутаар энэ модулийн өөрийн click handler-т очно — хуудасны actions-тай холилдохгүй.
 */
(function () {
  const { html, cx } = Nar;
  const ic = (n, s, c) => Nar.ic(n, s, c);

  const STATUS_TONE = ['c-acc', 'c-acc', 'c-warn', 'c-mute', 'c-ok'];
  const KIND_NAME = { completed: 'Дууссан', cancelled: 'Цуцалсан' };
  const SRC_NAME = {
    resident: 'Оршин суугч',
    staff: 'Ажилтан',
    admin: 'СӨХ',
    system: 'Мэдрэгч',
    sensor: 'Мэдрэгч',
  };
  const PRI = { HIGH: ['Яаралтай', 'c-bad'], MED: ['Дунд', 'c-warn'], LOW: ['Бага', 'c-mute'] };

  const pad = (n) => String(n).padStart(2, '0');
  /** ISO → «12/06 14:05» (тухайн жил бол жилгүй) */
  function when(t) {
    if (!t) return '—';
    const d = new Date(t);
    if (isNaN(d)) return '—';
    const y = d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '/';
    return (
      y +
      pad(d.getMonth() + 1) +
      '/' +
      pad(d.getDate()) +
      ' ' +
      pad(d.getHours()) +
      ':' +
      pad(d.getMinutes())
    );
  }
  const where = (r) =>
    r.b ? r.b + '-р байр' + (r.n ? ', ' + r.n + ' тоот' : ', нийтийн') : 'Нийтийн талбай';
  // inline (dropdown) горимд хуудсыг, sheet горимд modal-ыг дахин зурна
  const refresh = () =>
    cur.inline ? window.Shell && Shell.refresh && Shell.refresh(['ui']) : Nar.modal.refresh();

  /* ======================= дэлгэрэнгүй (sheet) ======================= */
  const cache = new Map(); // key → { loading, data, err, at }
  const cur = {
    key: null,
    code: '',
    opt: {},
    close: null,
    note: '',
    busy: '',
    reopen: false,
    inline: false,
  };

  /** S.state.reqs-ээс хайна (code эсвэл rid) */
  const fromState = (key) =>
    (S.state.reqs || []).find((q) => q.id === key || (q.rid && q.rid === key));
  const keyOf = (k) => {
    const q = fromState(k);
    return q ? (S.remote ? q.rid : q.id) : k;
  };

  function load(key, quiet) {
    const c = cache.get(key) || {};
    if (c.loading) return;
    cache.set(key, { ...c, loading: true, err: quiet ? c.err : null });
    if (!quiet) refresh();
    Promise.resolve(S.reqDetail(key))
      .then((r) => {
        cache.set(
          key,
          r && r.ok
            ? { data: r, at: Date.now(), sig: c.sig }
            : { err: (r && r.msg) || 'Ачаалж чадсангүй', data: c.data, sig: c.sig },
        );
      })
      .catch(() =>
        cache.set(key, { err: 'Сервертэй холбогдож чадсангүй', data: c.data, sig: c.sig }),
      )
      .finally(() => {
        if (cur.key === key) refresh();
        thumbsChanged();
      });
  }

  function open(k, opt = {}) {
    const key = keyOf(k);
    Object.assign(cur, {
      key,
      code: (fromState(k) || {}).id || String(k),
      opt,
      close: null,
      note: '',
      busy: '',
      reopen: false,
      inline: false,
    });
    Nar.modal.open(sheet, {
      side: true,
      cls: 'rq-sheet',
      onClose: () => {
        cur.key = null;
        if (opt.onClose) opt.onClose();
      },
    });
    load(key);
  }

  /* ---------- dropdown (жагсаалт дотор задрах) ----------
     ReqUI.toggle(k, opt) — дарсан мөрийг задлана / дахин дарвал хумина (нэг удаад нэг л мөр нээлттэй).
     ReqUI.panel(k)       — тухайн мөр нээлттэй бол дэлгэрэнгүй (зураг, түүх, хаах) буцаана, үгүй бол ''. */
  const isInline = (k) => cur.inline && cur.key != null && keyOf(k) === cur.key;
  function toggle(k, opt = {}) {
    if (isInline(k)) {
      Object.assign(cur, { key: null, inline: false });
      return Shell.refresh(['ui']);
    }
    const key = keyOf(k);
    Object.assign(cur, {
      key,
      code: (fromState(k) || {}).id || String(k),
      opt,
      close: null,
      note: '',
      busy: '',
      reopen: false,
      inline: true,
    });
    load(key);
    Shell.refresh(['ui']);
  }
  function panel(k) {
    if (!isInline(k)) return '';
    return html`<div class="rq-drop" role="region" aria-label="Хүсэлтийн дэлгэрэнгүй">
      ${detail(true)}
    </div>`;
  }

  function skeleton() {
    return html`<div class="rq-skel" aria-busy="true" aria-label="Ачаалж байна">
      <i style="width:40%"></i><i style="width:80%;height:22px"></i><i style="width:60%"></i>
      <div class="rq-cmp"><i class="rq-skel-ph"></i><i class="rq-skel-ph"></i></div>
      <i style="width:90%"></i><i style="width:70%"></i>
    </div>`;
  }

  const sheet = () => detail(false);
  function detail(inline) {
    const c = cache.get(cur.key) || {};
    const d = c.data;
    const head = inline
      ? ''
      : html`<div class="rq-top">
          <span class="rq-code">${d ? d.cat + ' · ' + d.code : cur.code}</span>
          <button class="btn s sq ghost" data-act="__close" aria-label="Хаах">
            ${ic('x', 18)}
          </button>
        </div>`;
    if (!d && c.err)
      return html`${head}
        <div class="rq-state">
          <span class="rq-state-ic bad">${ic('alert', 22)}</span>
          <b>Дэлгэрэнгүй ачаалагдсангүй</b><span class="muted t13">${c.err}</span>
          <button class="btn s" data-rq="retry">${ic('refresh', 15)}Дахин оролдох</button>
        </div>`;
    if (!d) return html`${head}${skeleton()}`;
    const closed = !!d.closed_at;
    const pri = PRI[d.priority] || PRI.MED;
    return html`${head} ${inline ? '' : html`<h2 class="rq-title">${d.title}</h2>`}
      <div class="rq-chips">
        ${closed
          ? html`<span class="chip ${d.close_kind === 'cancelled' ? 'c-mute' : 'c-ok'}"
              >${ic(d.close_kind === 'cancelled' ? 'ban' : 'lock', 13)}Хаагдсан ·
              ${KIND_NAME[d.close_kind] || ''}</span
            >`
          : html`<span class="chip ${STATUS_TONE[d.status]}">${d.statusName}</span>`}
        <span class="chip ${pri[1]}">${pri[0]}</span>
        ${c.loading
          ? html`<span class="rq-sync" aria-label="Шинэчилж байна">${ic('refresh', 13)}</span>`
          : ''}
      </div>
      ${c.err ? html`<p class="rq-warn">${ic('alert', 14)}${c.err}</p>` : ''}
      <dl class="rq-meta">
        <div>
          <dt>${ic('pin', 14)}Байршил</dt>
          <dd>${where(d)}</dd>
        </div>
        <div>
          <dt>${ic('user', 14)}Хариуцагч</dt>
          <dd>${d.assignee || 'Оноогоогүй'}</dd>
        </div>
        <div>
          <dt>${ic('calendar', 14)}Илгээсэн</dt>
          <dd>${when(d.created_at)}</dd>
        </div>
        <div>
          <dt>${ic('message', 14)}Эх сурвалж</dt>
          <dd>${SRC_NAME[d.source] || d.source || '—'}</dd>
        </div>
        ${d.resolved_at
          ? html`<div>
              <dt>${ic('check', 14)}Шийдэгдсэн</dt>
              <dd>${when(d.resolved_at)}</dd>
            </div>`
          : ''}
        ${closed
          ? html`<div>
              <dt>${ic('lock', 14)}Хаасан</dt>
              <dd>${when(d.closed_at)} · ${d.closed_by || '—'}</dd>
            </div>`
          : ''}
      </dl>
      ${d.descr && d.descr !== d.title ? html`<p class="rq-desc">${d.descr}</p>` : ''}
      ${closed && d.close_note
        ? html`<p class="rq-note">
            ${ic('message', 14)}<span><b>Хаах үеийн тэмдэглэл:</b> ${d.close_note}</span>
          </p>`
        : ''}
      ${cur.opt.extra && !closed ? html`<div class="rq-extra">${cur.opt.extra(d)}</div>` : ''}
      ${dupsSec(d)} ${compare(d)} ${timeline(d)} ${actions(d)}`;
  }

  /* ---------- давхардал (админ) ---------- */
  function dupsSec(d) {
    const list = d.dups || [];
    if (!list.length) return '';
    const codes = list.slice(0, 5).map((x) => x.code).join(', ') + (list.length > 5 ? '…' : '');
    return html`<section class="rq-sec rq-dups" aria-label="Давхардсан хүсэлт">
      <p class="rq-warn">
        ${ic('alert', 14)}<span
          >Энэ айлаас ижил <b>${list.length}</b> хүсэлт нээлттэй байна: ${codes}</span
        >
      </p>
      <button class="btn" data-rq="dups" ${cur.busy ? Nar.raw('disabled') : ''}>
        ${cur.busy === 'dups' ? ic('refresh', 15, 'spin') : ic('ban', 15)}Давхардсан
        ${list.length} хүсэлтийг хаах
      </button>
      <span class="faint t12"
        >Бусдыг нь «цуцалсан · давхардсан» гэж архивт шилжүүлээд энэ хүсэлтийг үлдээнэ.</span
      >
    </section>`;
  }
  async function doDups() {
    if (cur.busy || !S.closeDups) return;
    cur.busy = 'dups';
    refresh();
    const r = await S.closeDups(cur.key);
    cur.busy = '';
    if (r && r.ok) {
      cache.set(cur.key, { data: r, at: Date.now() });
      Arc.invalidate();
    }
    refresh();
  }

  /* ---------- өмнө ↔ дараах зураг ---------- */
  function photoCol(d, kind) {
    const list = d.photos.filter((p) => p.kind === kind);
    const all = d.photos;
    const can = kind === 'before' ? d.can.before : d.can.after;
    const label = kind === 'before' ? 'Өмнө' : 'Дараа';
    const sub = kind === 'before' ? 'Хүсэлт илгээх үеийн зураг' : 'Засварын дараах зураг';
    return html`<div class="${cx('rq-col', kind)}">
      <div class="rq-col-h">
        <span class="${cx('rq-tag', kind)}">${label}</span
        ><span class="faint t12">${list.length || ''}</span>
        ${can
          ? html`<button
              class="btn s ghost rq-up"
              data-rq="${'upload:' + kind}"
              ${cur.busy === kind ? Nar.raw('disabled') : ''}
              aria-label="${label} зураг нэмэх"
            >
              ${cur.busy === kind ? ic('refresh', 14, 'spin') : ic('upload', 14)}<span>Нэмэх</span>
            </button>`
          : ''}
      </div>
      ${list.length
        ? html`<div class="${cx('rq-ph', list.length === 1 && 'one')}">
            ${list.map(
              (p) =>
                html`<button
                  class="rq-img"
                  data-rq="${'photo:' + all.indexOf(p)}"
                  aria-label="${label} зураг — томоор харах"
                  data-key="${'p' + p.id}"
                >
                  <img src="${p.url}" alt="${label} зураг" loading="lazy" decoding="async" />
                  <span class="rq-img-fb" aria-hidden="true">${ic('image-off', 22)}</span>
                </button>`,
            )}
          </div>`
        : html`<div class="rq-empty-ph">
            ${ic(kind === 'before' ? 'image' : 'camera', 26)}
            <span
              >${kind === 'before'
                ? 'Зураг хавсаргаагүй'
                : d.status === 4 || d.closed_at
                  ? 'Дараах зураг алга'
                  : 'Засвар дуусахад энд харагдана'}</span
            >
            <small>${sub}</small>
          </div>`}
    </div>`;
  }
  function compare(d) {
    return html`<section class="rq-sec">
      <div class="rq-sec-h">
        <span class="th">${ic('images', 14)}Зураг · өмнө ба дараа</span>
        ${d.demo ? html`<span class="faint t12">Демо горимд зураг хадгалахгүй</span>` : ''}
      </div>
      <div class="rq-cmp">${photoCol(d, 'before')}${photoCol(d, 'after')}</div>
    </section>`;
  }

  /* ---------- үйл явдлын түүх ---------- */
  function timeline(d) {
    if (!d.events.length) return '';
    return html`<section class="rq-sec">
      <span class="th">${ic('history', 14)}Түүх</span>
      <ol class="rq-tl">
        ${d.events.map(
          (e, i) =>
            html`<li class="${cx(i === d.events.length - 1 && 'last')}">
              <span class="rq-tl-dot ${STATUS_TONE[e.status] || ''}"></span>
              <div>
                <b>${e.note || e.name}</b>
                <span class="faint t12">${when(e.at)}${e.by ? ' · ' + e.by : ''}</span>
              </div>
            </li>`,
        )}
      </ol>
    </section>`;
  }

  /* ---------- хаах / дахин нээх ---------- */
  function actions(d) {
    if (d.can.reopen)
      return html`<section class="rq-sec rq-act">
        ${cur.reopen
          ? html`<label class="field"
                >Дахин нээх шалтгаан
                <textarea
                  class="inp"
                  rows="2"
                  maxlength="300"
                  data-rqin="note"
                  placeholder="Жишээ нь: дахин гоожиж эхэлсэн"
                >
${cur.note}</textarea
                >
              </label>
              <div class="flex g2">
                <button class="btn" data-rq="reopenCancel">Болих</button>
                <button
                  class="btn p grow"
                  data-rq="reopenGo"
                  ${cur.busy ? Nar.raw('disabled') : ''}
                >
                  ${ic('unlock', 15)}Дахин нээх
                </button>
              </div>`
          : html`<button class="btn" data-rq="reopen">${ic('unlock', 15)}Дахин нээх</button>`}
      </section>`;
    if (!d.can.close) {
      if (d.closed_at)
        return html`<p class="rq-lockline">${ic('lock', 14)}Хаагдсан хүсэлт зөвхөн уншигдана.</p>`;
      if (S.role === 'resident' && d.status > 0 && d.status < 4)
        return html`<p class="rq-lockline">
          ${ic('info', 14)}Ажил явагдаж байна. Шийдэгдсэний дараа «Хаах» боломжтой.
        </p>`;
      return '';
    }
    const kinds = d.can.closeKinds;
    const k = cur.close || kinds[0];
    const resident = S.role === 'resident';
    // админ шийдэгдээгүйг «дууссан» гэж хаахад дараах зураг заавал (демо горимд зураг хадгалахгүй тул шаардахгүй)
    const needAfter =
      !resident &&
      !d.demo &&
      k === 'completed' &&
      d.status !== 4 &&
      !d.photos.some((p) => p.kind === 'after');
    const label =
      k === 'cancelled'
        ? resident
          ? 'Хүсэлтээ цуцлах'
          : 'Цуцалж хаах'
        : resident
          ? 'Засвар хийгдсэн — хаах'
          : d.status === 4
            ? 'Дууссан гэж хаах'
            : 'Дууссан гэж батлаад хаах';
    if (!cur.close)
      return html`<section class="rq-sec rq-act">
        <button class="${cx('btn', k === 'cancelled' ? '' : 'p')}" data-rq="${'closeStart:' + k}">
          ${ic(k === 'cancelled' ? 'ban' : 'check-check', 16)}${label}
        </button>
        ${resident && k === 'completed'
          ? html`<span class="faint t12"
              >Засварын үр дүнг шалгаад баталгаажуулна уу. Хаасны дараа архивт шилжинэ.</span
            >`
          : ''}
      </section>`;
    return html`<section class="rq-sec rq-act rq-confirm" role="group" aria-label="Хүсэлт хаах">
      <b class="t14">${label}?</b>
      ${kinds.length > 1
        ? html`<div class="seg">
            ${kinds.map(
              (x) =>
                html`<button
                  class="${cx(x === k && 'on')}"
                  data-rq="${'closeKind:' + x}"
                  aria-pressed="${String(x === k)}"
                >
                  ${KIND_NAME[x]}
                </button>`,
            )}
          </div>`
        : ''}
      ${needAfter
        ? html`<p class="rq-warn">
            ${ic('camera', 14)}Засварын дараах зургийг дээрх «Дараа» хэсэгт оруулсны дараа «дууссан»
            гэж хаана.
          </p>`
        : k === 'completed' && d.status !== 4
          ? html`<p class="rq-warn">
              ${ic('alert', 14)}Шийдэгдээгүй хүсэлт «Шийдэгдсэн» болж, тайланд бүртгэгдэнэ.
            </p>`
          : ''}
      <label class="field"
        >Тэмдэглэл (заавал биш)
        <textarea
          class="inp"
          rows="2"
          maxlength="300"
          data-rqin="note"
          placeholder="${k === 'cancelled' ? 'Цуцлах шалтгаан' : 'Жишээ нь: шалгаж хүлээн авав'}"
        >
${cur.note}</textarea
        >
      </label>
      <div class="flex g2">
        <button class="btn" data-rq="closeCancel">Болих</button>
        <button
          class="${cx('btn grow', k === 'cancelled' ? 'warnb' : 'p')}"
          data-rq="closeGo"
          ${cur.busy || needAfter ? Nar.raw('disabled') : ''}
        >
          ${cur.busy === 'close' ? ic('refresh', 15, 'spin') : ic('lock', 15)}Хаах
        </button>
      </div>
    </section>`;
  }

  async function doClose() {
    const d = (cache.get(cur.key) || {}).data;
    if (!d || cur.busy) return;
    cur.busy = 'close';
    refresh();
    const r = await S.closeRequest(cur.key, cur.close || d.can.closeKinds[0], cur.note.trim());
    cur.busy = '';
    if (r && r.ok) {
      cache.set(cur.key, { data: r, at: Date.now() });
      Object.assign(cur, { close: null, note: '' });
      Arc.invalidate();
    }
    refresh();
  }
  async function doReopen() {
    if (cur.busy) return;
    cur.busy = 'reopen';
    refresh();
    const r = await S.reopenRequest(cur.key, cur.note.trim());
    cur.busy = '';
    if (r && r.ok) {
      cache.set(cur.key, { data: r, at: Date.now() });
      Object.assign(cur, { reopen: false, note: '' });
      Arc.invalidate();
    }
    refresh();
  }
  async function doUpload(kind, key = cur.key) {
    if (cur.busy) return;
    cur.busy = kind;
    refresh();
    const r = await S.uploadReqPhoto(key, kind);
    cur.busy = '';
    if (r && r.ok) load(key, true);
    refresh();
    thumbsChanged();
  }

  /* ======================= lightbox ======================= */
  let lb = null;
  function lightbox(list, i) {
    if (!list || !list.length) return;
    lb = { list, i: Math.max(0, Math.min(list.length - 1, i || 0)), x0: null };
    let el = document.getElementById('rq-lb');
    if (!el) {
      el = document.createElement('div');
      el.id = 'rq-lb';
      el.className = 'rq-lb';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-label', 'Зураг томоор');
      document.body.appendChild(el);
      el.addEventListener('pointerdown', (e) => (lb.x0 = e.clientX));
      el.addEventListener('pointerup', (e) => {
        if (lb.x0 == null) return;
        const dx = e.clientX - lb.x0;
        lb.x0 = null;
        if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
      });
    }
    paintLb();
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('on'));
    el.querySelector('.rq-lb-x').focus();
  }
  function paintLb() {
    const el = document.getElementById('rq-lb');
    const p = lb.list[lb.i];
    const n = lb.list.length;
    const kind = p.kind === 'after' ? 'Дараа' : 'Өмнө';
    el.innerHTML = String(
      html`<button class="rq-lb-bg" data-rq="lbClose" aria-label="Хаах"></button>
        <figure class="rq-lb-fig">
          <img src="${p.url}" alt="${kind} зураг ${lb.i + 1}/${n}" />
          <span class="rq-img-fb big" aria-hidden="true"
            >${ic('image-off', 40)}<small>Зураг ачаалагдсангүй</small></span
          >
          <figcaption>
            <span class="${cx('rq-tag', p.kind)}">${kind}</span>
            <span
              >${lb.i + 1} / ${n}${p.by ? ' · ' + p.by : ''}${p.at ? ' · ' + when(p.at) : ''}</span
            >
            <a class="rq-lb-open" href="${p.url}" target="_blank" rel="noopener"
              >${ic('external', 14)}Эх хэмжээгээр</a
            >
          </figcaption>
        </figure>
        <button class="rq-lb-x" data-rq="lbClose" aria-label="Хаах (Esc)">${ic('x', 22)}</button>
        ${n > 1
          ? html`<button class="rq-lb-nav prev" data-rq="lbPrev" aria-label="Өмнөх зураг">
                ${ic('chevron-left', 26)}
              </button>
              <button class="rq-lb-nav next" data-rq="lbNext" aria-label="Дараагийн зураг">
                ${ic('chevron-right', 26)}
              </button>`
          : ''}`,
    );
  }
  function step(k) {
    if (!lb) return;
    lb.i = (lb.i + k + lb.list.length) % lb.list.length;
    paintLb();
  }
  function closeLb() {
    const el = document.getElementById('rq-lb');
    if (!el || el.hidden) return;
    el.classList.remove('on');
    el.hidden = true;
    lb = null;
  }
  const lbOpen = () => {
    const el = document.getElementById('rq-lb');
    return el && !el.hidden;
  };
  // Esc: lightbox нээлттэй бол зөвхөн түүнийг хаана (доорх sheet-ийг биш)
  document.addEventListener(
    'keydown',
    (e) => {
      if (!lbOpen()) return;
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.preventDefault();
        closeLb();
      } else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
    },
    true,
  );
  // эвдэрсэн зураг → placeholder
  document.addEventListener(
    'error',
    (e) => {
      const t = e.target;
      if (t && t.tagName === 'IMG' && t.parentNode && t.parentNode.classList) {
        const p = t.parentNode;
        if (
          p.classList.contains('rq-img') ||
          p.classList.contains('rq-lb-fig') ||
          p.classList.contains('rq-th')
        )
          p.classList.add('broken');
      }
    },
    true,
  );

  /* ======================= жижиг зургийн мөр (ажилтан) ======================= */
  let thumbsTimer = 0;
  function thumbsChanged() {
    clearTimeout(thumbsTimer);
    thumbsTimer = setTimeout(() => window.Shell && Shell.refresh && Shell.refresh(['ui']), 30);
  }
  /** q — S.state.reqs-ийн мөр. Зургийн тоо/төлөв өөрчлөгдвөл дахин татна. */
  function thumbs(q) {
    const key = S.remote ? q.rid : q.id;
    const c = cache.get(key) || {};
    const sig = (q.photos || 0) + ':' + q.st;
    if (q.photos && S.remote && (!c.data || c.sig !== sig) && !c.loading) {
      cache.set(key, { ...c, sig });
      load(key, true);
    }
    const ph = (c.data && c.data.photos) || [];
    if (!q.photos || !S.remote)
      return html`<div class="rq-thumbs empty">
        ${ic('camera', 18)}<span
          >${q.photos
            ? q.photos + ' зураг (демо горимд харагдахгүй)'
            : 'Өмнө / дараах зураг оруулна уу'}</span
        >
      </div>`;
    if (!ph.length)
      return html`<div class="rq-thumbs">
        ${Array.from({ length: Math.min(q.photos, 6) }, () => html`<span class="rq-th sk"></span>`)}
      </div>`;
    return html`<div class="rq-thumbs">
      ${ph.map(
        (p, i) =>
          html`<button
            class="rq-th"
            data-rq="${'thumb:' + key + ':' + i}"
            data-key="${'t' + p.id}"
            aria-label="Зураг томоор харах"
          >
            <img src="${p.url}" alt="" loading="lazy" decoding="async" /><span
              class="${cx('rq-tag mini', p.kind)}"
              >${p.kind === 'after' ? 'Дараа' : 'Өмнө'}</span
            ><span class="rq-img-fb" aria-hidden="true">${ic('image-off', 16)}</span>
          </button>`,
      )}
    </div>`;
  }

  /* ======================= архив ======================= */
  const Arc = {
    st: {
      scope: 'closed',
      q: '',
      kind: '',
      page: 1,
      loading: false,
      err: null,
      data: null,
      sig: '',
    },
    invalidate() {
      Arc.st.sig = '';
    },
  };
  let qTimer = 0;
  function arcLoad() {
    const a = Arc.st;
    const sig = [a.scope, a.q, a.kind, a.page].join('|');
    if (a.loading || a.sig === sig) return;
    a.sig = sig;
    a.loading = true;
    a.err = null;
    Promise.resolve(S.reqArchive({ scope: a.scope, q: a.q, kind: a.kind, page: a.page }))
      .then((r) => {
        if (r && r.ok) a.data = r;
        else a.err = (r && r.msg) || 'Архив ачаалагдсангүй';
      })
      .catch(() => (a.err = 'Сервертэй холбогдож чадсангүй'))
      .finally(() => {
        a.loading = false;
        if (sig !== [a.scope, a.q, a.kind, a.page].join('|')) a.sig = ''; // хүлээх хооронд шүүлтүүр өөрчлөгдсөн
        Shell.refresh(['ui']);
      });
  }
  /** o: { scope: 'closed'|'done', title, intro } */
  function archive(o = {}) {
    const a = Arc.st;
    if (o.scope && a.scope !== o.scope) Object.assign(a, { scope: o.scope, page: 1, sig: '' });
    arcLoad();
    const d = a.data;
    const items = (d && d.items) || [];
    const row = (r) =>
      html`<div class="${cx('rq-acc', isInline(r.id) && 'open')}" data-key="${'a' + r.id}">
        <button class="rq-row" data-rq="${'openArc:' + r.id}" aria-expanded="${String(!!(isInline(r.id)))}">
          <span class="${cx('rq-row-ic', r.close_kind === 'cancelled' ? 'mute' : 'ok')}"
            >${ic(r.close_kind === 'cancelled' ? 'ban' : r.closed_at ? 'lock' : 'check', 16)}</span
          >
          <span class="rq-row-main">
            <b>${r.title}</b>
            <span class="muted t12"
              >${r.code} · ${r.cat} · ${where(r)}${r.assignee ? ' · ' + r.assignee : ''}</span
            >
          </span>
          <span class="rq-row-side">
            <span
              class="${cx(
                'chip',
                r.closed_at ? (r.close_kind === 'cancelled' ? 'c-mute' : 'c-ok') : 'c-acc',
              )}"
              >${r.closed_at ? KIND_NAME[r.close_kind] || 'Хаагдсан' : 'Хаагдаагүй'}</span
            >
            <span class="faint t12"
              >${r.photos ? html`${ic('image', 12)}${r.photos} · ` : ''}${when(
                r.closed_at || r.resolved_at,
              )}</span
            >
          </span>
          <span class="rq-chev" aria-hidden="true">${ic('chevron-down', 16)}</span>
        </button>
        ${panel(r.id)}
      </div>`;
    let body;
    if (a.err && !d)
      body = html`<div class="rq-state">
        <span class="rq-state-ic bad">${ic('alert', 22)}</span><b>Архив ачаалагдсангүй</b
        ><span class="muted t13">${a.err}</span>
        <button class="btn s" data-rq="arcRetry">${ic('refresh', 15)}Дахин оролдох</button>
      </div>`;
    else if (!d)
      body = html`<div class="rq-list">
        ${[1, 2, 3, 4].map(() => html`<div class="rq-row sk"><i></i><i></i></div>`)}
      </div>`;
    else if (!items.length)
      body = html`<div class="rq-state">
        <span class="rq-state-ic">${ic('archive', 22)}</span>
        <b>${a.q || a.kind ? 'Хайлтад тохирох хүсэлт алга' : 'Архив хоосон байна'}</b>
        <span class="muted t13"
          >${a.q || a.kind
            ? 'Өөр үгээр хайж үзнэ үү.'
            : 'Хаагдсан болон дууссан хүсэлтүүд энд хадгалагдана.'}</span
        >
      </div>`;
    else
      body = html`<div class="${cx('rq-list', a.loading && 'dim')}">${items.map(row)}</div>
        ${d.pages > 1
          ? html`<nav class="rq-pager" aria-label="Хуудас">
              <button class="btn s" data-rq="arcPage:-1" ${d.page <= 1 ? Nar.raw('disabled') : ''}>
                ${ic('chevron-left', 15)}Өмнөх
              </button>
              <span class="faint t13">${d.page} / ${d.pages}</span>
              <button
                class="btn s"
                data-rq="arcPage:1"
                ${d.page >= d.pages ? Nar.raw('disabled') : ''}
              >
                Дараах${ic('chevron-right', 15)}
              </button>
            </nav>`
          : ''}`;
    return html`<section class="rq-arc" aria-label="${o.title || 'Архив'}">
      <div class="rq-arc-bar">
        <label class="inp-icon grow"
          >${ic('search', 16)}<input
            class="inp"
            type="search"
            data-rqin="arcQ"
            value="${a.q}"
            placeholder="Код, гарчиг, ангилал, ажилтан, байр-тоот…"
            aria-label="Архиваас хайх"
        /></label>
        <div class="seg" role="group" aria-label="Хаасан төрөл">
          ${[
            ['', 'Бүгд'],
            ['completed', 'Дууссан'],
            ['cancelled', 'Цуцалсан'],
          ].map(
            ([k, l]) =>
              html`<button
                class="${cx(a.kind === k && 'on')}"
                data-rq="${'arcKind:' + k}"
                aria-pressed="${String(a.kind === k)}"
              >
                ${l}
              </button>`,
          )}
        </div>
      </div>
      ${o.intro ? html`<p class="muted t13">${o.intro}</p>` : ''}
      ${d
        ? html`<p class="faint t12">${d.total} хүсэлт${a.loading ? ' · шинэчилж байна…' : ''}</p>`
        : ''}
      ${body}
    </section>`;
  }

  /* ======================= үйлдлүүд ======================= */
  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('[data-rq]');
    if (!el || el.disabled) return;
    const [a, x, y] = el.dataset.rq.split(':');
    const d = (cache.get(cur.key) || {}).data;
    e.preventDefault();
    switch (a) {
      case 'retry':
        return load(cur.key);
      case 'upload':
        return doUpload(x);
      case 'photo':
        return d && lightbox(d.photos, Number(x));
      case 'thumb': {
        const k = S.remote ? Number(x) : x;
        const c = cache.get(k);
        return c && c.data && lightbox(c.data.photos, Number(y));
      }
      case 'closeStart':
        cur.close = x;
        cur.note = '';
        return refresh();
      case 'closeKind':
        cur.close = x;
        return refresh();
      case 'closeCancel':
        cur.close = null;
        return refresh();
      case 'closeGo':
        return doClose();
      case 'dups':
        return doDups();
      case 'reopen':
        cur.reopen = true;
        cur.note = '';
        return refresh();
      case 'reopenCancel':
        cur.reopen = false;
        return refresh();
      case 'reopenGo':
        return doReopen();
      case 'lbClose':
        return closeLb();
      case 'lbPrev':
        return step(-1);
      case 'lbNext':
        return step(1);
      case 'openArc':
        return toggle(S.remote ? Number(x) : x);
      case 'arcRetry':
        Arc.st.sig = '';
        return Shell.refresh(['ui']);
      case 'arcKind':
        Object.assign(Arc.st, { kind: x || '', page: 1 });
        return Shell.refresh(['ui']);
      case 'arcPage':
        Arc.st.page = Math.max(1, Arc.st.page + Number(x));
        return Shell.refresh(['ui']);
    }
  });
  document.addEventListener('input', (e) => {
    const el = e.target.closest && e.target.closest('[data-rqin]');
    if (!el) return;
    if (el.dataset.rqin === 'note') cur.note = el.value;
    if (el.dataset.rqin === 'arcQ') {
      clearTimeout(qTimer);
      qTimer = setTimeout(() => {
        Object.assign(Arc.st, { q: el.value.trim(), page: 1 });
        Shell.refresh(['ui']);
      }, 300);
    }
  });

  // Бусдын өөрчлөлт (sync) ирвэл нээлттэй дэлгэрэнгүйг чимээгүй шинэчилнэ, архивыг дахин татна
  let syncT = 0;
  S.on((T) => {
    if (!(T.includes('reqs') || T.includes('all'))) return;
    Arc.invalidate();
    if (cur.key == null) return;
    clearTimeout(syncT);
    syncT = setTimeout(() => cur.key != null && !cur.busy && load(cur.key, true), 250);
  });

  window.ReqUI = {
    open,
    toggle,
    panel,
    expanded: isInline,
    archive,
    thumbs,
    lightbox,
    when,
    where,
    isOpen: () => cur.key != null && !cur.inline,
  };
})();
