/*
 * СӨХ Platform — Машин бүртгэл (admin · resident · staff/харуул хуудсууд хуваалцана).
 *   VehPage.resident()  — Профайл → «Миний машин»: машин бүртгүүлэх, зочны түр эрх
 *   VehPage.admin()     — Хотхон → «Машин»: батлах/татгалзах, тоотоор бүртгэх, харуулын шалгалт, түүх
 *   VehPage.guard()     — Харуул: дугаараар шалгах
 *   VehPage.actions / inputs / onRoute(path)  — хуудсын Shell.boot-д нэгтгэнэ
 *
 * Өгөгдөл: /api/vehicles, /api/guest-passes, /api/gate/* (server/routes/vehicles.js).
 * Server-гүй демо горимд ажиллахгүй (бүртгэл өгөгдлийн санд хадгалагдана).
 */
(function () {
  const { html, cx } = Nar;
  const ic = (n, s, c) => Nar.ic(n, s, c);

  const ST = {
    pending: ['Хүлээгдэж буй', 'c-warn'],
    active: ['Бүртгэлтэй', 'c-ok'],
    rejected: ['Татгалзсан', 'c-bad'],
  };
  const RES = {
    resident: ['Оршин суугч', 'ok', 'check', 'Нэвтрүүлж болно'],
    guest: ['Зочин', 'acc', 'user', 'Түр эрхтэй — нэвтрүүлж болно'],
    pending: ['Бүртгэл хүлээгдэж буй', 'warn', 'clock', 'СӨХ батлаагүй — айлтай нь холбогдоно уу'],
    unknown: ['Бүртгэлгүй', 'bad', 'x', 'Энэ хотхонд бүртгэлгүй машин'],
  };
  const HOURS = [3, 24, 72];

  const ui = {
    loaded: false,
    loading: false,
    err: '',
    items: [],
    passes: [],
    pending: 0,
    max: { cars: 3, guests: 5 },
    status: '',
    q: '',
    f: { plate: '', make: '', color: '', unit: '' },
    g: { plate: '', guest: '', hours: 24 },
    busy: '',
    chk: { plate: '', res: null, busy: false },
    log: [],
    logLoaded: false,
  };
  const refresh = () => window.Shell && Shell.refresh(['ui']);
  const online = () => !!(window.S && S.remote && window.Api);
  const toast = (t, s, k) => S.toast(t, s || '', k || 'ok');
  const when = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    const today = new Date().toDateString() === d.toDateString();
    return (today ? '' : p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ') + p(d.getHours()) + ':' + p(d.getMinutes());
  };

  function load(quiet) {
    if (!online() || ui.loading) return;
    ui.loading = true;
    if (!quiet) refresh();
    const qs = new URLSearchParams();
    if (S.role === 'admin') {
      if (ui.status) qs.set('status', ui.status);
      if (ui.q) qs.set('q', ui.q);
    }
    Api.call('GET', '/vehicles?' + qs).then((r) => {
      ui.loading = false;
      ui.loaded = true;
      if (!r.ok) ui.err = r.msg;
      else {
        ui.err = '';
        Object.assign(ui, { items: r.items, passes: r.passes, max: r.max, pending: r.pending || 0 });
      }
      refresh();
    });
  }
  function loadLog() {
    if (!online()) return;
    Api.call('GET', '/gate/log').then((r) => {
      ui.logLoaded = true;
      if (r.ok) ui.log = r.items;
      refresh();
    });
  }

  /* ---------- жижиг хэсгүүд ---------- */
  const offline = () =>
    html`<div class="card p5 col g2 ic center">
      ${ic('car', 28)}<b>Машин бүртгэл server-тэй ажиллана</b>
      <span class="muted t13">Бүртгэл өгөгдлийн санд хадгалагдах тул server-тэй нэвтэрсэн үед ашиглана.</span>
    </div>`;
  const plateTag = (p) => html`<span class="veh-plate">${p}</span>`;
  const field = (label, k, ph, val, obj = 'vehF', extra = '') =>
    html`<label class="field"
      >${label}<input
        class="inp"
        data-in="${obj}"
        data-k="${k}"
        value="${val || ''}"
        placeholder="${ph}"
        ${extra ? Nar.raw(extra) : ''}
    /></label>`;
  const busyAttr = (k) => (ui.busy === k ? Nar.raw('disabled') : '');

  /** Харуулын шалгалтын хайрцаг (админ + харуул) */
  function checkBox(big) {
    const r = ui.chk.res;
    const R = r && RES[r.result];
    return html`<section class="${cx('card p4 col g3', big && 'veh-gate')}" aria-label="Дугаараар шалгах">
      <div class="flex jb ic g2">
        <b class="t15 flex ic g2">${ic('shield', 17)}Хаалган дээр шалгах</b>
        ${S.role === 'admin'
          ? ''
          : html`<span class="faint t12">Шалгалт бүр түүхэнд бүртгэгдэнэ</span>`}
      </div>
      <div class="flex g2">
        <input
          class="${cx('inp grow veh-plate-in', big && 'lg')}"
          data-in="vehChk"
          value="${ui.chk.plate}"
          placeholder="1234 УБА"
          autocomplete="off"
          aria-label="Улсын дугаар"
        />
        <button class="btn p" data-act="vehCheck" ${ui.chk.busy ? Nar.raw('disabled') : ''}>
          ${ui.chk.busy ? ic('refresh', 16, 'spin') : ic('search', 16)}Шалгах
        </button>
      </div>
      ${R
        ? html`<div class="${'veh-res ' + R[1]}" role="status">
            <span class="veh-res-ic">${ic(R[2], 22)}</span>
            <div class="col g1 grow">
              <span class="flex ic g2 wrap">${plateTag(r.plate)}<b>${R[0]}</b></span>
              <span class="t13">${R[3]}</span>
              ${r.unit
                ? html`<span class="muted t13"
                    >${r.unit}${r.make || r.color
                      ? ' · ' + [r.make, r.color].filter(Boolean).join(', ')
                      : ''}${r.slot ? ' · зогсоол ' + r.slot : ''}${r.guest
                      ? ' · зочин: ' + r.guest
                      : ''}${r.valid_to ? ' · ' + when(r.valid_to) + ' хүртэл' : ''}</span
                  >`
                : ''}
            </div>
          </div>`
        : ''}
    </section>`;
  }
  function logBox() {
    if (!ui.logLoaded) loadLog();
    return html`<section class="card p4 col g2" aria-label="Шалгалтын түүх">
      <div class="flex jb ic">
        <b class="t15">Сүүлийн шалгалтууд</b>
        <button class="btn s ghost" data-act="vehLog" aria-label="Шинэчлэх">${ic('refresh', 14)}</button>
      </div>
      ${ui.log.length
        ? html`<ul class="veh-log">
            ${ui.log.map(
              (x) =>
                html`<li>
                  ${plateTag(x.plate)}<span class="${'veh-dot ' + RES[x.result][1]}"></span
                  ><span class="grow">${RES[x.result][0]}${x.unit ? ' · ' + x.unit : ''}</span
                  ><span class="faint t12">${when(x.at)} · ${x.by}</span>
                </li>`,
            )}
          </ul>`
        : html`<span class="muted t13">Одоогоор шалгалт алга</span>`}
    </section>`;
  }
  function passList(admin) {
    if (!ui.passes.length)
      return html`<span class="muted t13">Идэвхтэй зочны эрх алга</span>`;
    return html`<ul class="veh-list">
      ${ui.passes.map(
        (p) =>
          html`<li>
            ${plateTag(p.plate)}
            <span class="grow col">
              <span>${p.guest || 'Зочин'}${admin ? ' · ' + p.b + '-' + p.n : ''}</span>
              <span class="faint t12">${when(p.valid_to)} хүртэл</span>
            </span>
            <button class="btn s ghost" data-act="vehPassDel" data-arg="${p.id}" ${busyAttr('p' + p.id)}>
              ${ic('x', 14)}Цуцлах
            </button>
          </li>`,
      )}
    </ul>`;
  }

  /* ======================= оршин суугч ======================= */
  function resident() {
    if (!online()) return offline();
    if (!ui.loaded && !ui.loading) load();
    const cars = ui.items;
    const live = cars.filter((c) => c.status !== 'rejected').length;
    return html`<div class="col g4 max-3">
      <section class="card p4 col g3" aria-label="Миний машин">
        <div class="flex jb ic">
          <b class="t18">Миний машин</b>
          <span class="faint t12">${live}/${ui.max.cars}</span>
        </div>
        ${ui.loading && !ui.loaded ? html`<span class="muted t13">Ачаалж байна…</span>` : ''}
        ${ui.err ? html`<p class="badc t13">${ui.err}</p>` : ''}
        ${cars.length
          ? html`<ul class="veh-list">
              ${cars.map(
                (c) =>
                  html`<li>
                    ${plateTag(c.plate)}
                    <span class="grow col">
                      <span>${[c.make, c.color].filter(Boolean).join(' · ') || 'Машин'}</span>
                      <span class="faint t12"
                        >${c.slot ? 'Зогсоол ' + c.slot : ''}${c.status === 'rejected' && c.note
                          ? 'Шалтгаан: ' + c.note
                          : ''}</span
                      >
                    </span>
                    <span class="${'chip ' + ST[c.status][1]}">${ST[c.status][0]}</span>
                    <button
                      class="btn s ghost"
                      data-act="vehDel"
                      data-arg="${c.id}"
                      aria-label="${c.plate + ' хасах'}"
                      ${busyAttr('d' + c.id)}
                    >
                      ${ic('trash', 14)}
                    </button>
                  </li>`,
              )}
            </ul>`
          : ui.loaded
            ? html`<span class="muted t13"
                >Машинаа бүртгүүлбэл харуул таныг хаалган дээр шууд таньж нэвтрүүлнэ.</span
              >`
            : ''}
        ${live < ui.max.cars
          ? html`<div class="veh-form">
              ${field('Улсын дугаар', 'plate', '1234 УБА', ui.f.plate, 'vehF', 'autocomplete="off"')}
              ${field('Марк (заавал биш)', 'make', 'Toyota Prius', ui.f.make)}
              ${field('Өнгө (заавал биш)', 'color', 'Цагаан', ui.f.color)}
              <button class="btn p" data-act="vehAdd" ${busyAttr('add')}>
                ${ic('plus', 16)}Бүртгүүлэх
              </button>
            </div>
            <span class="faint t12">СӨХ баталгаажуулсны дараа «Бүртгэлтэй» болно.</span>`
          : html`<span class="faint t12">Айлд ${ui.max.cars} хүртэл машин бүртгэнэ.</span>`}
      </section>

      <section class="card p4 col g3" aria-label="Зочны машин">
        <div class="flex jb ic">
          <b class="t18">Зочны машин</b>
          <span class="faint t12">Түр нэвтрэх эрх</span>
        </div>
        ${passList(false)}
        <div class="veh-form">
          ${field('Зочны машины дугаар', 'plate', '5678 УНА', ui.g.plate, 'vehG', 'autocomplete="off"')}
          ${field('Зочны нэр (заавал биш)', 'guest', 'Болд', ui.g.guest, 'vehG')}
          <div class="col g1 veh-hours">
            <span class="muted t12">Хугацаа</span>
            <div class="seg">
              ${HOURS.map(
                (h) =>
                  html`<button
                    class="${cx(ui.g.hours === h && 'on')}"
                    data-act="vehHours"
                    data-arg="${h}"
                    aria-pressed="${String(ui.g.hours === h)}"
                  >
                    ${h < 24 ? h + ' цаг' : h / 24 + ' өдөр'}
                  </button>`,
              )}
            </div>
          </div>
          <button class="btn p" data-act="vehPass" ${busyAttr('pass')}>${ic('plus', 16)}Эрх өгөх</button>
        </div>
      </section>
    </div>`;
  }

  /* ======================= админ ======================= */
  function admin() {
    if (!online()) return offline();
    if (!ui.loaded && !ui.loading) load();
    const tabs = [
      ['', 'Бүгд'],
      ['pending', 'Хүлээгдэж буй' + (ui.pending ? ' · ' + ui.pending : '')],
      ['active', 'Бүртгэлтэй'],
      ['rejected', 'Татгалзсан'],
    ];
    return html`<div class="dash">
      <header class="d-head">
        <div>
          <h2 class="d-h1">Машин бүртгэл</h2>
          <p class="d-h1 d-mu">
            ${ui.pending ? html`<span class="warnc">${ui.pending} батлах хүсэлт</span> · ` : ''}${ui
              .passes.length} идэвхтэй зочны эрх
          </p>
        </div>
      </header>

      <div class="veh-grid">
        <div class="col g4">
          <section class="card p4 col g3" aria-label="Машины жагсаалт">
            <div class="flex jb ic wrap g2">
              <div class="seg">
                ${tabs.map(
                  ([k, l]) =>
                    html`<button
                      class="${cx(ui.status === k && 'on')}"
                      data-act="vehTab"
                      data-arg="${k}"
                      aria-pressed="${String(ui.status === k)}"
                    >
                      ${l}
                    </button>`,
                )}
              </div>
              <input
                class="inp veh-search"
                data-in="vehQ"
                value="${ui.q}"
                placeholder="Дугаар эсвэл тоот (5-34)"
                aria-label="Хайх"
              />
            </div>
            ${ui.err ? html`<p class="badc t13">${ui.err}</p>` : ''}
            ${ui.items.length
              ? html`<ul class="veh-list">
                  ${ui.items.map(
                    (c) =>
                      html`<li data-key="${'v' + c.id}">
                        ${plateTag(c.plate)}
                        <span class="grow col">
                          <span>${c.b}-р байр ${c.n} тоот${c.slot ? ' · зогсоол ' + c.slot : ''}</span>
                          <span class="faint t12"
                            >${[c.make, c.color].filter(Boolean).join(' · ')}${c.note
                              ? ' · ' + c.note
                              : ''}</span
                          >
                        </span>
                        <span class="${'chip ' + ST[c.status][1]}">${ST[c.status][0]}</span>
                        ${c.status === 'pending'
                          ? html`<button
                                class="btn s p"
                                data-act="vehOk"
                                data-arg="${c.id}"
                                ${busyAttr('o' + c.id)}
                              >
                                ${ic('check', 14)}Батлах
                              </button>
                              <button
                                class="btn s"
                                data-act="vehNo"
                                data-arg="${c.id}"
                                ${busyAttr('o' + c.id)}
                              >
                                Татгалзах
                              </button>`
                          : ''}
                        <button
                          class="btn s ghost"
                          data-act="vehDel"
                          data-arg="${c.id}"
                          aria-label="${c.plate + ' хасах'}"
                          ${busyAttr('d' + c.id)}
                        >
                          ${ic('trash', 14)}
                        </button>
                      </li>`,
                  )}
                </ul>`
              : html`<span class="muted t13"
                  >${ui.loading ? 'Ачаалж байна…' : ui.q || ui.status ? 'Илэрц алга' : 'Машин бүртгэгдээгүй байна'}</span
                >`}
          </section>

          <section class="card p4 col g3" aria-label="Машин бүртгэх">
            <b class="t15">Тоотоор бүртгэх</b>
            <div class="veh-form">
              ${field('Тоот', 'unit', '5-34', ui.f.unit, 'vehF', 'autocomplete="off"')}
              ${field('Улсын дугаар', 'plate', '1234 УБА', ui.f.plate, 'vehF', 'autocomplete="off"')}
              ${field('Марк', 'make', 'Toyota Prius', ui.f.make)}
              ${field('Өнгө', 'color', 'Цагаан', ui.f.color)}
              <button class="btn p" data-act="vehAdd" ${busyAttr('add')}>${ic('plus', 16)}Бүртгэх</button>
            </div>
            <span class="faint t12">Админы бүртгэсэн машин шууд «Бүртгэлтэй» болно.</span>
          </section>
        </div>

        <div class="col g4">
          ${checkBox(false)}
          <section class="card p4 col g3" aria-label="Зочны эрх">
            <b class="t15">Идэвхтэй зочны эрх</b>
            ${passList(true)}
          </section>
          ${logBox()}
        </div>
      </div>
    </div>`;
  }

  /* ======================= харуул ======================= */
  function guard() {
    if (!online()) return offline();
    return html`<div class="col g4 max-3">${checkBox(true)} ${logBox()}</div>`;
  }

  /* ======================= үйлдлүүд ======================= */
  async function run(key, fn) {
    if (ui.busy) return;
    ui.busy = key;
    refresh();
    try {
      return await fn();
    } finally {
      ui.busy = '';
      refresh();
    }
  }
  const clearForm = (obj, keys) => {
    keys.forEach((k) => (obj[k] = ''));
    document.querySelectorAll('[data-in="vehF"],[data-in="vehG"]').forEach((el) => {
      if (keys.includes(el.dataset.k)) el.value = '';
    });
  };

  const actions = {
    vehAdd: () =>
      run('add', async () => {
        const body = { plate: ui.f.plate, make: ui.f.make, color: ui.f.color };
        if (S.role === 'admin') body.unit = ui.f.unit;
        const r = await Api.call('POST', '/vehicles', body);
        if (!r.ok) return toast('Бүртгэгдсэнгүй', r.msg, 'bad');
        toast(r.msg);
        clearForm(ui.f, ['plate', 'make', 'color']);
        load(true);
      }),
    vehDel: (id) =>
      run('d' + id, async () => {
        const r = await Api.call('DELETE', '/vehicles/' + id);
        if (!r.ok) return toast('Хасаж чадсангүй', r.msg, 'bad');
        toast(r.msg);
        load(true);
      }),
    vehOk: (id) => decide(id, 'active'),
    vehNo: (id) => decide(id, 'rejected'),
    vehTab: (k) => {
      ui.status = k || '';
      load();
    },
    vehHours: (h) => {
      ui.g.hours = Number(h) || 24;
      refresh();
    },
    vehPass: () =>
      run('pass', async () => {
        const r = await Api.call('POST', '/guest-passes', ui.g);
        if (!r.ok) return toast('Эрх өгч чадсангүй', r.msg, 'bad');
        toast(r.msg);
        clearForm(ui.g, ['plate', 'guest']);
        load(true);
      }),
    vehPassDel: (id) =>
      run('p' + id, async () => {
        const r = await Api.call('DELETE', '/guest-passes/' + id);
        if (!r.ok) return toast('Цуцалж чадсангүй', r.msg, 'bad');
        toast(r.msg);
        load(true);
      }),
    vehCheck: async () => {
      if (ui.chk.busy) return;
      if (!ui.chk.plate.trim()) return toast('Дугаараа оруулна уу', '', 'warn');
      ui.chk.busy = true;
      refresh();
      const r = await Api.call('GET', '/gate/check?plate=' + encodeURIComponent(ui.chk.plate));
      ui.chk.busy = false;
      if (!r.ok) {
        ui.chk.res = null;
        toast('Шалгаж чадсангүй', r.msg, 'bad');
      } else ui.chk.res = r;
      refresh();
      loadLog();
    },
    vehLog: () => loadLog(),
  };
  async function decide(id, status) {
    const note = status === 'rejected' ? 'СӨХ татгалзсан · дэлгэрэнгүйг СӨХ-өөс асууна уу' : '';
    return run('o' + id, async () => {
      const r = await Api.call('PATCH', '/vehicles/' + id, { status, note });
      if (!r.ok) return toast('Алдаа', r.msg, 'bad');
      toast(status === 'active' ? 'Батлагдлаа' : 'Татгалзлаа', r.plate);
      load(true);
    });
  }

  let qTimer = 0;
  const inputs = {
    vehF: (v, el) => (ui.f[el.dataset.k] = v),
    vehG: (v, el) => (ui.g[el.dataset.k] = v),
    vehChk: (v) => (ui.chk.plate = v),
    vehQ: (v) => {
      ui.q = v.trim();
      clearTimeout(qTimer);
      qTimer = setTimeout(() => load(true), 300);
    },
  };
  // Enter товч: шалгах / бүртгэх
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.dataset) return;
    const k = e.target.dataset.in;
    if (k === 'vehChk') actions.vehCheck();
  });

  // хуудас руу орох бүрт чимээгүй шинэчилнэ (өөр хүн өөрчилсөн байж болно)
  const onRoute = (p) => {
    if ((p === 'vehicles' || p === 'cars') && ui.loaded) load(true);
    if (p === 'vehicles' || p === 'gate') ui.logLoaded = false;
  };

  window.VehPage = { resident, admin, guard, actions, inputs, onRoute };
})();
