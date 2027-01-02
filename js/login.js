/* СӨХ Platform — Нэвтрэх (index.html): 1) хотхон сонгох 2) эрх сонгоод нэвтрэх
 * + оршин суугч бүртгүүлэх хүсэлт (СӨХ батална), шинэ СӨХ бүртгүүлэх. Ажилтныг админ үүсгэнэ.
 * + нууц үг сэргээх: бүртгэлтэй утас руу SMS код (/api/auth/otp/request → /api/auth/otp/reset) */
(function () {
  const { html, cx, raw } = Nar;
  const ic = Nar.ic;
  // хотхоны жагсаалт: js/layout.js-ийн бүртгэл. Server-тэй үед зөвхөн DB-д байгаа хотхонууд.
  const ON_SERVER = Api.serverComplexIds();
  const COMPLEXES = Layout.all()
    .filter((L) => !ON_SERVER || ON_SERVER.includes(L.id))
    .map((L) => ({ id: L.id, n: L.n, sokh: L.sokh, d: L.d, c: L.c }));
  const ROLES = {
    admin: { l: 'Админ', id: 'Нэвтрэх нэр', demo: ['admin', 'admin2026'], go: 'admin.html' },
    staff: { l: 'Ажилтан', id: 'Ажилтны ID', demo: ['EMP-009', 'staff2026'], go: 'staff.html' },
    resident: {
      l: 'Оршин суугч',
      id: 'Утасны дугаар',
      demo: ['9911 2233', 'bat2026'],
      go: 'resident.html',
    },
  };
  const DISTRICTS = [
    'Баянгол',
    'Баянзүрх',
    'Сонгинохайрхан',
    'Сүхбаатар',
    'Хан-Уул',
    'Чингэлтэй',
    'Налайх',
    'Багануур',
    'Багахангай',
  ];
  const COLORS = ['#0A72B8', '#B5651E', '#0F766E', '#6D3FD6', '#2E8B57', '#C2410C', '#BE185D'];

  // Сүүлд сонгосон хотхоныг санана → дараагийн удаа шууд нэвтрэх алхам руу орно
  const LAST = 'sokh-last-cx';
  const remember = (id) => {
    try {
      localStorage.setItem(LAST, id);
    } catch (e) {}
  };
  let lastCx = null;
  try {
    lastCx = localStorage.getItem(LAST);
  } catch (e) {}
  if (!COMPLEXES.some((c) => c.id === lastCx)) lastCx = null;

  // Холбоосоор ирсэн эрх: ?role=admin|staff|resident (байхгүй бол admin)
  const qRole = new URLSearchParams(location.search).get('role');
  const s = {
    step: lastCx ? 'login' : 'cx', // cx · login · reg (оршин суугчийн хүсэлт) · sokh (шинэ СӨХ) · sent
    f: {}, // бүртгэлийн маягтын талбарууд
    info: '', // хүлээгдэж буй хүсэлтийн мэдээлэл
    sent: null,
    cx: lastCx,
    q: '',
    role: ROLES[qRole] ? qRole : 'admin',
    id: '',
    pw: '',
    show: false,
    err: '',
    busy: false,
    shake: 0,
  };
  let app;
  const set = (p) => {
    Object.assign(s, p);
    app.refresh(['ui']);
    if ('cx' in p || 'step' in p) paintScene();
  };
  const C = () => COMPLEXES.find((c) => c.id === s.cx);
  const isOnline = () => {
    try {
      return typeof Api.online === 'function' ? !!Api.online() : !!Api.online;
    } catch (e) {
      return false;
    }
  };

  /* ---------- жижиг хэсгүүд ---------- */
  /** маягтын талбар: data-in="f" data-k="<k>" → s.f[k] */
  const fld = (label, k, o = {}) =>
    html`<label class="field"
      >${label}<input
        class="inp"
        data-in="f"
        data-k="${k}"
        value="${s.f[k] || ''}"
        type="${o.type || 'text'}"
        placeholder="${o.ph || ''}"
        inputmode="${o.mode || 'text'}"
        autocomplete="${o.auto || 'off'}"
    /></label>`;
  const sel = (label, k, opts) =>
    html`<label class="field"
      >${label}<select class="inp" data-change="f" data-k="${k}">
        ${opts.map(
          ([v, l]) =>
            html`<option value="${v}" ${String(s.f[k]) === String(v) ? raw('selected') : ''}>
              ${l}
            </option>`,
        )}
      </select></label
    >`;
  const backBtn = (to, label) =>
    html`<button type="button" class="lg-home" data-act="go" data-arg="${to}">
      ${ic('arrow-right', 14, 'flip')}${label}
    </button>`;
  const errBox = () => (s.err ? html`<p class="badc t13" role="alert">${s.err}</p>` : '');
  const cxLogo = (c, small) =>
    html`<span class="${cx('cx-logo', small && 's')}" style="${'background:' + c.c}"
      >${c.n.slice(0, 2).toUpperCase()}</span
    >`;
  /** Сонгосон хотхон + «Солих» */
  const cxBar = (c, canChange) =>
    html`<div class="flex ic g3 p3 soft-box">
      ${cxLogo(c, true)}
      <div class="grow col">
        <span class="t14">${c.n}</span><span class="muted t12">${c.sokh} · ${c.d}</span>
      </div>
      ${canChange ? html`<button type="button" class="btn s" data-act="back">Солих</button>` : ''}
    </div>`;
  const pwPair = () =>
    html`<div class="cols gs c2">
      ${fld('Нууц үг', 'pw', { type: 'password', auto: 'new-password', ph: '6+ тэмдэгт' })}
      ${fld('Нууц үг давтах', 'pw2', { type: 'password', auto: 'new-password' })}
    </div>`;
  const submit = (label, busyLabel) =>
    html`<button class="btn p lg" ${s.busy ? raw('disabled') : ''}>
      ${s.busy ? busyLabel : label}
    </button>`;
  const bldOf = (L, n) => L.buildings.find((b) => String(b.n) === String(n)) || L.buildings[0];

  /* ---------- 1. Хотхон сонгох ---------- */
  function pickComplex() {
    const q = s.q.toLowerCase();
    const list = COMPLEXES.filter((x) => !q || (x.n + x.sokh + x.d).toLowerCase().includes(q));
    return html`<div>
        <h2 class="t24">Хотхоноо сонгоно уу</h2>
      </div>
      <label class="inp-icon"
        >${ic('search', 17)}<input
          class="inp"
          data-in="q"
          placeholder="Хотхон, СӨХ, дүүрэг хайх"
          value="${s.q}"
          aria-label="Хотхон хайх"
      /></label>
      <div class="col g2 scroll cx-list">
        ${list.map(
          (x) =>
            html`<button class="cx-item" data-act="cx" data-arg="${x.id}" data-key="${x.id}">
              ${cxLogo(x)}
              <span class="grow col"
                ><span class="t14">${x.n}</span
                ><span class="muted t12">${x.sokh} · ${x.d}</span></span
              >${ic('arrow-right', 16)}
            </button>`,
        )}
        ${list.length ? '' : html`<p class="muted t13 p3">Хайлтад тохирох хотхон алга.</p>`}
      </div>
      <p class="t13 muted center">
        Хотхон тань алга уу?
        <button class="link" data-act="go" data-arg="sokh">Шинэ СӨХ бүртгүүлэх</button>
      </p>`;
  }

  /* ---------- 2. Нэвтрэх ---------- */
  function loginForm() {
    const R = ROLES[s.role];
    return html`<form class="col g4" data-submit="login" autocomplete="on">
      ${cxBar(C(), true)}
      <h2 class="t24">Нэвтрэх</h2>
      <div class="seg" role="radiogroup" aria-label="Хэн нэвтрэх вэ">
        ${Object.keys(ROLES).map(
          (k) =>
            html`<button
              type="button"
              role="radio"
              aria-checked="${String(s.role === k)}"
              class="${s.role === k ? 'on' : ''}"
              data-act="role"
              data-arg="${k}"
            >
              ${ROLES[k].l}
            </button>`,
        )}
      </div>
      <label class="field"
        >${R.id}<input class="inp" name="id" data-in="id" value="${s.id}" autocomplete="username"
      /></label>
      <label class="field"
        >Нууц үг<span class="rel"
          ><input
            class="inp"
            style="padding-right:52px"
            name="pw"
            data-in="pw"
            type="${s.show ? 'text' : 'password'}"
            value="${s.pw}"
            autocomplete="current-password"
          />
          <button
            type="button"
            class="btn s sq pw-eye"
            data-act="eye"
            aria-label="${s.show ? 'Нууц үгийг нуух' : 'Нууц үгийг харах'}"
          >
            ${ic(s.show ? 'eye-off' : 'eye', 16)}
          </button></span
        ></label
      >
      ${errBox()}
      ${s.info ? html`<p class="lg-info t13">${ic('clock', 16)}<span>${s.info}</span></p>` : ''}
      ${submit('Нэвтрэх', 'Нэвтэрч байна…')}
      ${isOnline()
        ? '' // туршилтын нэвтрэлт зөвхөн server-гүй үед ажилладаг
        : html`<div class="demo-box">
            Туршилтын бүртгэл: <span class="num">${R.demo[0]} · ${R.demo[1]}</span
            ><button type="button" class="btn s ml-auto" data-act="fill">Бөглөх</button>
          </div>`}
      <p class="t13 muted center">
        ${s.role === 'resident'
          ? html`Бүртгэлгүй юу?
              <button type="button" class="link" data-act="go" data-arg="reg">
                Бүртгүүлэх хүсэлт илгээх
              </button>`
          : s.role === 'admin'
            ? html`Шинэ хотхон уу?
                <button type="button" class="link" data-act="go" data-arg="sokh">
                  СӨХ бүртгүүлэх
                </button>`
            : 'Ажилтны ID, нууц үгийг СӨХ-ийн админ олгоно.'}
      </p>
    </form>`;
  }

  /* ---------- Оршин суугчийн бүртгэлийн хүсэлт ---------- */
  function regForm() {
    const c = C();
    const L = Layout.get(c.id);
    const B = bldOf(L, s.f.b);
    return html`${backBtn('login', 'Нэвтрэх')}
      <form class="col g4" data-submit="reg" autocomplete="off">
        <div>
          <h2 class="t24">Бүртгүүлэх</h2>
          <p class="muted t13">${c.sokh} баталсны дараа утасны дугаараараа нэвтэрнэ.</p>
        </div>
        ${cxBar(c, false)} ${fld('Овог нэр', 'name', { ph: 'Б. Болд', auto: 'name' })}
        ${fld('Утасны дугаар', 'phone', { ph: '9911 2233', mode: 'tel', auto: 'tel' })}
        <div class="cols gs c3">
          ${sel(
            'Байр',
            'b',
            L.buildings.map((b) => [b.n, b.n + '-р байр']),
          )}
          ${fld('Тоот', 'u', { ph: '1–' + B.units, mode: 'numeric' })}
          ${fld('Ам бүл', 'fam', { ph: '3', mode: 'numeric' })}
        </div>
        ${pwPair()} ${errBox()} ${submit('Хүсэлт илгээх', 'Илгээж байна…')}
      </form>`;
  }

  /* ---------- Шинэ СӨХ ---------- */
  function sokhForm() {
    return html`${backBtn('cx', 'Буцах')}
      <form class="col g4" data-submit="sokh" autocomplete="off">
        <div>
          <h2 class="t24">Шинэ СӨХ бүртгүүлэх</h2>
          <p class="muted t13">Бүртгэсний дараа админаар шууд нэвтэрнэ.</p>
        </div>
        <p class="th">Хотхон</p>
        ${fld('СӨХ-ийн нэр', 'sokh', { ph: 'Мөнх-Өргөө СӨХ' })}
        ${fld('Хотхоны нэр', 'n', { ph: 'Мөнх-Өргөө хотхон' })}
        <div class="cols gs c3">
          ${sel(
            'Дүүрэг',
            'd',
            DISTRICTS.map((d) => [d, d]),
          )}
          ${fld('Байрны тоо', 'nb', { ph: '6', mode: 'numeric' })}
          ${fld('Давхар', 'fl', { ph: '12', mode: 'numeric' })}
        </div>
        <p class="th">Админ</p>
        ${fld('Овог нэр', 'name', { ph: 'Д. Сарнай', auto: 'name' })}
        <div class="cols gs c2">
          ${fld('Утасны дугаар', 'phone', { ph: '9911 2233', mode: 'tel', auto: 'tel' })}
          ${fld('Нэвтрэх нэр (латин)', 'login', { ph: 'munkh.admin', auto: 'username' })}
        </div>
        ${pwPair()} ${errBox()} ${submit('СӨХ бүртгүүлэх', 'Бүртгэж байна…')}
      </form>`;
  }

  /* ---------- Хүсэлт илгээгдлээ ---------- */
  function sent() {
    const a = s.sent;
    const c = C();
    return html`<div class="col g4 center">
      <span class="lg-sent-ic">${ic('check', 30)}</span>
      <div class="col g1">
        <h2 class="t24">Хүсэлт илгээгдлээ</h2>
        <p class="muted t13">${c.sokh} баталсны дараа утасны дугаараараа нэвтэрнэ.</p>
      </div>
      <div class="soft-box p3 col g1 t13" style="text-align:left">
        <span><span class="muted">Нэр:</span> ${a.name}</span>
        <span><span class="muted">Хаяг:</span> ${c.n}, ${a.b}-р байр, ${a.u} тоот</span>
        <span><span class="muted">Утас:</span> <span class="num">${a.phone}</span></span>
      </div>
      <button class="btn p lg" data-act="go" data-arg="login">Нэвтрэх хуудас руу</button>
    </div>`;
  }

  /* ---------- Арын зураг: js/landscape.js (SokhScene) — компьютерийн цагаар өглөө/өдөр/орой/шөнө ---------- */
  // хот нь «Тавтай морил» ба нэвтрэх картын хооронд харагдана
  const sceneSvg = (L) => (window.SokhScene ? window.SokhScene(L, { cityX: innerWidth >= 1024 ? 640 : 800 }) : '');
  let sceneFor = undefined;
  function paintScene() {
    const ph = window.SokhPhase ? window.SokhPhase() : '';
    const id = s.cx || '';
    if (sceneFor === id + '|' + ph) return;
    sceneFor = id + '|' + ph;
    document.body.dataset.phase = ph;
    let el = document.getElementById('lg-scene');
    if (!el) {
      el = document.createElement('div');
      el.id = 'lg-scene';
      el.className = 'lg-scene';
      document.body.prepend(el);
      const w = document.createElement('div');
      w.className = 'lg-welcome';
      w.setAttribute('aria-hidden', 'true');
      document.body.prepend(w);
    }
    let L = null;
    try {
      L = id ? Layout.get(id) : null;
    } catch (e) {}
    el.innerHTML = sceneSvg(L);
    if (window.SokhCalm) window.SokhCalm(el);
    const c = C();
    document.querySelector('.lg-welcome').innerHTML =
      '<span class="lg-mark">СӨХ PLATFORM</span><span class="lg-hi">Тавтай<br><i>морил</i></span><span class="lg-sub">' +
      (c ? String(c.n).replace(/[<>&]/g, '') : 'Хотхоныхоо амьдралыг нэг дороос') +
      '</span>';
  }

  function view() {
    if (s.step === 'reg') return regForm();
    if (s.step === 'sokh') return sokhForm();
    if (s.step === 'sent') return sent();
    if (s.step === 'login' && C()) return loginForm();
    return pickComplex();
  }
  function card() {
    try {
      return view();
    } catch (e) {
      console.error(e);
      return html`<div class="col g2">
        <p class="badc t13">Нэвтрэх хэсгийг зурахад алдаа гарлаа:</p>
        <p class="t13 num">
          ${String((e && e.stack) || e)
            .split('\n')
            .slice(0, 3)
            .join(' · ')}
        </p>
        <button type="button" class="btn s self-start" data-act="back">
          Хотхон сонгох руу буцах
        </button>
      </div>`;
    }
  }

  try {
    const st = JSON.parse(localStorage.getItem('sokh-v1') || 'null');
    if (st && st.theme) document.documentElement.classList.toggle('dark', st.theme === 'dark');
  } catch (e) {}
  // бүтэц (#card) нь index.html-д бичигдсэн
  document.body.classList.add('lg-scenic');
  try {
    paintScene();
  } catch (e) {
    console.error(e);
  }
  // компьютерийн цаг өөрчлөгдөхөд (өглөө → өдөр → орой → шөнө) арын зургийг солино
  setInterval(() => {
    try {
      paintScene();
    } catch (e) {}
  }, 60000);
  app = Nar.app({
    regions: [
      {
        el: '#card',
        render: card,
        topics: ['ui'],
        after: (el) => {
          if (el.dataset.shake !== String(s.shake)) {
            el.dataset.shake = s.shake;
            if (s.shake) {
              el.classList.remove('shake');
              void el.offsetWidth;
              el.classList.add('shake');
            }
          }
        },
      },
    ],
    actions: {
      // хотхон дээр дармагц нэвтрэх алхам руу шууд орно
      cx: (id) => {
        remember(id);
        set({ cx: id, step: 'login', err: '', info: '' });
      },
      back: () => set({ step: 'cx', err: '', info: '' }),
      go: (step) => {
        const f = {};
        if (step === 'reg') f.b = Layout.get(s.cx).buildings[0].n;
        if (step === 'sokh') f.d = DISTRICTS[0];
        if (step === 'forgot') f.login = s.id.trim();
        set({ step, f, fp: 'req', err: '', info: '', busy: false });
      },
      role: (k) => set({ role: k, err: '', info: '' }),
      eye: () => set({ show: !s.show }),
      fill: () => {
        const R = ROLES[s.role];
        set({ id: R.demo[0], pw: R.demo[1] });
      },
      login: async () => {
        const R = ROLES[s.role];
        const enter = (id, name) => {
          // session: эрх + хотхон (admin / staff / resident хуудас энэ хотхоны зургийг ачаална)
          Api.login(s.role, s.cx, id, name);
          location.href = R.go;
        };
        if (!s.id.trim() || !s.pw)
          return set({ err: R.id + ', нууц үгээ бичнэ үү', shake: s.shake + 1 });
        set({ err: '', info: '', busy: true });
        // server-гүй демо горимд л туршилтын бүртгэлээр шууд оруулна
        if (!isOnline() && s.id.trim() === R.demo[0] && s.pw === R.demo[1])
          return enter(s.id.trim());
        const r = await Api.accounts.signIn(s.role, s.cx, s.id, s.pw);
        if (r.ok) return enter(r.acc.login, r.acc.name);
        if (r.status === 'pending') return set({ busy: false, info: r.msg });
        set({ busy: false, err: r.msg, shake: s.shake + 1 });
      },
      otpReq: async () => {
        const login = String(s.f.login || '').trim();
        if (!login) return set({ err: ROLES[s.role].id + ' оруулна уу' });
        if (!Api.online()) return set({ err: 'Нууц үг сэргээх нь сервертэй холбогдсон үед л ажиллана' });
        set({ busy: true, err: '', info: '' });
        const r = await Api.call('POST', '/auth/otp/request', { role: s.role, cx: s.cx, login });
        if (!r.ok) return set({ busy: false, err: r.msg });
        set({ busy: false, fp: 'code', info: r.msg, f: { login } });
      },
      fpAgain: () => set({ fp: 'req', err: '', info: '', f: { login: s.f.login } }),
      otpReset: async () => {
        const f = s.f;
        if (!/^\d{6}$/.test(String(f.code || '').replace(/\s/g, ''))) return set({ err: '6 оронтой кодоо оруулна уу' });
        set({ busy: true, err: '' });
        const r = await Api.call('POST', '/auth/otp/reset', {
          role: s.role,
          cx: s.cx,
          login: f.login,
          code: String(f.code).replace(/\s/g, ''),
          pw: f.pw || '',
          pw2: f.pw2 || '',
        });
        if (!r.ok) return set({ busy: false, err: r.msg, shake: s.shake + 1 });
        set({ busy: false, step: 'login', id: f.login, pw: '', f: {}, info: r.msg, err: '' });
      },
      reg: async () => {
        const f = s.f;
        const B = bldOf(Layout.get(s.cx), f.b);
        if (Number(f.u) > B.units)
          return set({ err: B.n + '-р байр ' + B.units + ' айлтай. Тоотоо шалгана уу.' });
        set({ busy: true, err: '' });
        const r = await Api.accounts.register({ ...f, role: 'resident', cx: s.cx });
        if (!r.ok) return set({ busy: false, err: r.msg });
        set({ busy: false, step: 'sent', sent: r.acc, f: {} });
      },
      sokh: async () => {
        const f = s.f;
        const nb = Math.round(Number(f.nb)),
          fl = Math.round(Number(f.fl));
        if (!String(f.sokh || '').trim() || !String(f.n || '').trim())
          return set({ err: 'СӨХ болон хотхоны нэрийг бичнэ үү' });
        if (COMPLEXES.some((c) => c.n.toLowerCase() === f.n.trim().toLowerCase()))
          return set({ err: 'Ийм нэртэй хотхон бүртгэлтэй байна' });
        if (!(nb >= 1 && nb <= 30)) return set({ err: 'Байрны тоо 1–30 хооронд байна' });
        if (!(fl >= 2 && fl <= 30)) return set({ err: 'Давхар 2–30 хооронд байна' });
        const id = 'cx-' + Date.now().toString(36);
        set({ busy: true, err: '' });
        // хотхоны анхны зураг — server бүртгэл, хотхон, зургийг нэг гүйлгээнд хадгална
        const L = Object.assign(
          Layout.generate({
            buildings: nb,
            floors: [fl, fl],
            slots: nb * 8,
            seed: Date.now() % 997,
          }),
          {
            id,
            n: f.n.trim(),
            sokh: f.sokh.trim(),
            d: f.d,
            c: COLORS[COMPLEXES.length % COLORS.length],
          },
        );
        const r = await Api.accounts.register({ ...f, role: 'admin', cx: id, layout: L });
        if (!r.ok) return set({ busy: false, err: r.msg });
        Api.login('admin', id, r.acc.login, r.acc.name);
        const saved = await Layout.save(L); // browser-ийн хуулбар (server дээр аль хэдийн хадгалагдсан)
        if (!saved.ok) {
          Api.logout();
          return set({ busy: false, err: saved.msg });
        }
        remember(id);
        location.href = 'admin.html';
      },
    },
    inputs: {
      q: (v) => set({ q: v }),
      id: (v) => {
        s.id = v;
      },
      pw: (v) => {
        s.pw = v;
      },
      f: (v, el) => {
        s.f[el.dataset.k] = v;
        if (el.dataset.k === 'b') app.refresh(['ui']); // тоотын хязгаар шинэчлэгдэнэ
      },
    },
  });
})();
