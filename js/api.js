/*
 * СӨХ Platform — backend адаптер + нэвтрэлтийн session (layout.js-ээс өмнө ачаална).
 *
 * • Server байвал (node server/server.js):  хотхоны map-ууд серверт хадгалагдаж, бүх
 *   компьютер, browser дээр ижил харагдана. Хуудас ачаалахад серверийн map-уудыг
 *   localStorage руу татна (layout.js синхрон уншдаг тул).
 * • Server байхгүй бол (index.html-ийг шууд нээсэн, python http.server г.м.):
 *   өмнөх шигээ зөвхөн browser-ийн localStorage-д ажиллана.
 *
 *   Api.online()            → server холбогдсон эсэх
 *   Api.saveLayout(L)        → Promise<{ ok, msg }>
 *   Api.resetLayout(id)      → Promise<{ ok, msg }>
 *   Api.session() / login(role, cx, id) / logout()
 *   Api.guard('admin')       → өөр эрхтэй хэрэглэгчийг өөрийнх нь хуудас руу шилжүүлнэ
 *   Api.can('editLayout')    → эрх шалгах
 *   Api.accounts.register(x) / signIn(role, cx, login, pw) / list() / createStaff(x) / createResident(x) /
 *                decide(id, status, note) / watch(cb)  — бүгд Promise<{ ok, msg, acc }>
 *                (дүрэм js/accounts.js-д; server байвал серверт, үгүй бол localStorage-д)
 */
(function () {
  const BASE = window.SOKH_API || 'api';
  const LAYOUTS = 'sokh-layouts',
    SESSION = 'sokh-session',
    CUR = 'sokh-cx',
    ACCS = 'sokh-accounts';
  const PAGES = { admin: 'admin.html', staff: 'staff.html', resident: 'resident.html' };
  // эрх бүрийн зөвшөөрөл (backend ч ижил дүрмээр шалгана)
  const RIGHTS = {
    admin: ['editLayout', 'assignSlot', 'finance', 'viewAll'],
    staff: ['viewAll'],
    resident: [],
  };
  let online = false;

  const read = (k) => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null');
    } catch (e) {
      return null;
    }
  };
  const session = () => read(SESSION);

  /*
   * Эхний өгөгдөл — asynchronous (synchronous XHR нь хуудсыг гацааж, browser-т deprecated).
   * HTML-д api.js-ийн дараах script-ууд type="text/x-sokh" — browser тэдгээрийг шууд ажиллуулахгүй.
   * Энд: (1) тэдгээрийг preload-оор зэрэг татаж эхэлнэ, (2) /api/layouts (+ login-д /api/complexes,
   * апп хуудсанд /api/boot)-ыг зэрэг асууна, (3) хариу ирмэгц script-уудыг дарааллаар нь ажиллуулна.
   * Ингэснээр layout.js, remote.js, admin.js … өмнөх шигээ өгөгдөл бэлэн үед ажиллана.
   */
  const pageName = (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '') + '.html';
  const pre = {}; // Api.pre('boot') → { status, data }
  let cxIds = null; // server дээрх хотхонуудын id (нэвтрэх хуудас)
  // HTML-ийн <link rel="preload" as="fetch"> хүсэлттэй таарч, давхар татахгүйн тулд нэмэлт толгойгүй
  const getJSON = (url) =>
    fetch(url).then(async (r) => ({
      status: r.status,
      data: /json/.test(r.headers.get('Content-Type') || '') ? await r.json().catch(() => null) : null,
    }));
  const jobs = [];
  if (/^https?:$/.test(location.protocol)) {
    jobs.push(
      getJSON(BASE + '/layouts').then(
        (r) => {
          if (r.status === 200 && r.data) {
            localStorage.setItem(LAYOUTS, JSON.stringify(r.data));
            online = true;
          }
        },
        () => {},
      ),
    );
    if (pageName === 'index.html')
      jobs.push(
        getJSON(BASE + '/complexes').then(
          (r) => {
            if (r.status === 200 && Array.isArray(r.data)) cxIds = r.data.map((c) => c.id);
          },
          () => {},
        ),
      );
    if (Object.values(PAGES).includes(pageName) && session())
      jobs.push(getJSON(BASE + '/boot').then((r) => (pre.boot = r), () => {}));
  }
  const domReady = new Promise((ok) =>
    document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', ok) : ok(),
  );
  domReady.then(() => {
    const gated = [...document.querySelectorAll('script[type="text/x-sokh"]')];
    for (const g of gated) {
      if (document.querySelector('link[rel="preload"][href="' + g.getAttribute('src') + '"]')) continue; // build нэмсэн
      const l = document.createElement('link');
      l.rel = 'preload';
      l.as = 'script';
      l.href = g.src;
      document.head.appendChild(l);
    }
    Promise.all(jobs).then(() => {
      for (const g of gated) {
        const s = document.createElement('script');
        s.src = g.src;
        s.async = false; // оруулсан дарааллаар ажиллана
        g.replaceWith(s);
      }
    });
  });

  const headers = () => {
    const s = session() || {};
    return {
      'Content-Type': 'application/json',
      'X-Sokh-Role': s.role || '',
      'X-Sokh-Cx': s.cx || '',
      'X-Sokh-User': encodeURIComponent(s.id || ''),
    };
  };
  async function call(method, url, body) {
    try {
      const r = await fetch(BASE + url, {
        method,
        headers: headers(),
        body: body ? JSON.stringify(body) : undefined,
      });
      const j = await r.json().catch(() => ({}));
      return r.ok
        ? { ok: true, ...j }
        : {
            ok: false,
            msg: j.error || 'Серверийн алдаа ' + r.status,
            status: j.status,
            http: r.status,
          };
    } catch (e) {
      return { ok: false, msg: 'Сервертэй холбогдож чадсангүй' };
    }
  }
  function can(right) {
    const s = session();
    if (!s) return true; // нэвтрээгүй demo горим (хуудсыг шууд нээсэн)
    return (RIGHTS[s.role] || []).includes(right);
  }

  /* ---------- хэрэглэгчийн бүртгэл ---------- */
  // offline: js/accounts.js-ийн дүрмээр localStorage-д (server-тэй ижил үр дүн)
  const local = (fn, write) => {
    const list = read(ACCS) || [];
    const r = fn(list);
    if (r.ok && write) localStorage.setItem(ACCS, JSON.stringify(list));
    if (r.acc) r.acc = Accounts.pub(r.acc);
    return Promise.resolve(r);
  };
  const isAdmin = () => {
    const s = session();
    return s && s.role === 'admin' ? s : null;
  };
  const DENY = Promise.resolve({ ok: false, msg: 'Зөвхөн СӨХ-ийн админ' });
  const accounts = {
    register(x) {
      if (online) return call('POST', '/accounts/register', x);
      return local((l) => Accounts.register(l, x), true);
    },
    signIn(role, cx, login, pw) {
      if (online) return call('POST', '/accounts/login', { role, cx, login, pw });
      return local((l) => Accounts.check(l, role, cx, login, pw));
    },
    /** тухайн хотхоны бүх бүртгэл (нууц үггүй) → Promise<{ ok, list }> */
    list() {
      const s = isAdmin();
      if (!s) return DENY;
      if (online)
        return fetch(BASE + '/accounts', { headers: headers() })
          .then((r) => (r.ok ? r.json() : Promise.reject()))
          .then((list) => ({ ok: true, list }))
          .catch(() => ({ ok: false, msg: 'Сервертэй холбогдож чадсангүй', list: [] }));
      const list = (read(ACCS) || []).filter((a) => a.cx === s.cx).map(Accounts.pub);
      return Promise.resolve({ ok: true, list });
    },
    createStaff(x) {
      const s = isAdmin();
      if (!s) return DENY;
      if (online) return call('POST', '/accounts/staff', x);
      return local((l) => Accounts.createStaff(l, s.cx, x, s.id), true);
    },
    createResident(x) {
      const s = isAdmin();
      if (!s) return DENY;
      if (online) return call('POST', '/accounts/resident', x);
      return local((l) => Accounts.createResident(l, s.cx, x, s.id), true);
    },
    decide(id, status, note) {
      const s = isAdmin();
      if (!s) return DENY;
      if (online) return call('PATCH', '/accounts/' + encodeURIComponent(id), { status, note });
      return local((l) => Accounts.decide(l, s.cx, id, status, note, s.id), true);
    },
    /** шинэ хүсэлт ирэхэд cb() — offline: өөр таб (storage event), online: 8 сек тутам (таб нуугдсан үед биш) */
    watch(cb) {
      addEventListener('storage', (e) => e.key === ACCS && cb());
      if (!online) return;
      setInterval(() => !document.hidden && cb(), 8000);
      document.addEventListener('visibilitychange', () => !document.hidden && cb());
    },
  };

  // Server дээр бүртгэлтэй хотхонуудын id (нэвтрэх хуудсанд). offline → null (бүх демо хотхон)
  const serverComplexIds = () => (online ? cxIds : null);

  window.Api = {
    online: () => online,
    /** эхэнд татсан өгөгдөл: pre('boot') → { status, data } | undefined */
    pre: (k) => pre[k],
    serverComplexIds,
    session,
    can,
    accounts,
    login(role, cx, id, name) {
      localStorage.setItem(SESSION, JSON.stringify({ role, cx, id, name, t: Date.now() }));
      localStorage.setItem(CUR, cx);
    },
    logout() {
      localStorage.removeItem(SESSION);
      // серверээс татсан өгөгдлийг browser-т үлдээхгүй (theme-ийг хадгална)
      try {
        const v = JSON.parse(localStorage.getItem('sokh-v1') || 'null');
        if (v && String(v.__v).startsWith('remote:'))
          localStorage.setItem('sokh-v1', JSON.stringify({ theme: v.theme }));
      } catch (e) {}
      // серверийн session cookie-г устгана (хуудас шилжсэн ч keepalive-аар дуусна)
      if (online)
        fetch(BASE + '/auth/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
          keepalive: true,
        }).catch(() => {});
    },
    /** server холбогдсон + нэвтэрсэн → js/remote.js өгөгдлийг серверээс авна */
    remote: () => online && !!session(),
    /** call('POST', '/requests', body) → Promise<{ ok, msg, ...json }> */
    call,
    /** Энэ хуудсанд өөр эрхтэй хэрэглэгч орвол өөрийнх нь хуудас руу; server байхад нэвтрээгүй бол login руу */
    guard(role) {
      const s = session();
      if (!s && online) {
        location.replace('index.html');
        return false;
      }
      if (s && s.role !== role && PAGES[s.role]) {
        location.replace(PAGES[s.role]);
        return false;
      }
      return true;
    },
    saveLayout(L) {
      if (!can('editLayout'))
        return Promise.resolve({ ok: false, msg: 'Map засах эрх зөвхөн админд байна' });
      if (!online) return Promise.resolve({ ok: true });
      return call('PUT', '/layouts/' + encodeURIComponent(L.id), L);
    },
    resetLayout(id) {
      if (!can('editLayout'))
        return Promise.resolve({ ok: false, msg: 'Map засах эрх зөвхөн админд байна' });
      if (!online) return Promise.resolve({ ok: true });
      return call('DELETE', '/layouts/' + encodeURIComponent(id));
    },
  };
})();
