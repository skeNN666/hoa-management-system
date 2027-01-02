/*
 * СӨХ Platform — app shell (Nar.js дээр), <sokh-shell> web component:
 *  ≥1024px: зүүн талын цэс (light/dark-д дагана, доор нь горим + гарах товч)
 *  <1024px: дээд мөр + гулсдаг цэс (удирдлага) эсвэл доод tab цэс (ажилтан, оршин суугч)
 *
 * HTML:  <sokh-shell mobile="drawer|bottom" banner></sokh-shell>
 * JS:    Shell.boot({ role, brand, sub, profile(), nav(), routes, actions, inputs, extra(), banner() })
 *   routes: { '': { title, topics:['reqs'], view: () => html``, after(el) } , ... }
 *   nav item: { h, label, icon, badge, kids, bn:false (доод цэсэнд харуулахгүй) }
 *   banner: бүх хуудасны дээд талд байнга харагдах хэсэг (bannerTopics-оор шинэчлэгдэнэ)
 *   mobile: HTML-ийн attribute-аас (эсвэл cfg.mobile)
 */
(function () {
  const { html, cx } = Nar;
  const ic = Nar.ic;
  let cfg,
    drawer = false;

  const curRoute = () => {
    const p = Nar.router.path;
    return cfg.routes[p] ? p : '';
  };
  const isOn = (h, r) => r === h || (h !== '' && r.split('/')[0] === h);

  /** <sokh-shell> — хуудасны үндсэн бүтэц (цэс, header, main, доод цэс) */
  Nar.define('sokh-shell', {
    attrs: [],
    init(el) {
      const bottom = el.str('mobile') === 'bottom';
      el.innerHTML = String(
        html`<div class="app">
            <aside id="side" class="lg-up"></aside>
            <div id="drawer"></div>
            <div class="app-main">
              <header id="hdr" class="hdr"></header>
              <main id="main" class="${cx('main scroll', bottom && 'has-bnav')}">
                ${el.bool('banner') ? html`<div id="banner"></div>` : ''}
                <div id="fbar"></div>
                <div id="view" class="view"></div>
              </main>
            </div>
            ${bottom ? html`<nav id="bnav" class="bnav lg-down" aria-label="Доод цэс"></nav>` : ''}
          </div>
          <div id="extra"></div>`,
      );
    },
  });

  /* ---------- Хайлт ба шүүлтүүр (бүх хуудсанд нийтлэг) ----------
     Хуудасны жагсаалтын мөр бүрт:
       data-f="хайх текст"   (хоосон бол мөрийн харагдах текстээр хайна)
       data-date="2026-10-16" (заавал биш — байвал он, сар, өдрөөр шүүнэ; Filter.day() хөрвүүлнэ)
       data-by="Ажилтны нэр" (заавал биш — байвал ажилтнаар шүүнэ)
     Бүлгийн хүрээнд data-fg тавьбал доторх бүх мөр нуугдахад бүлэг өөрөө нуугдана.
     Хуудсанд data-f мөр байвал шүүлтүүрийн мөр автоматаар гарна (route-д filter:false бол үгүй).
     Хуудас өөрөө бүх мөрөө зурах ёстой — шүүлт нь DOM дээр (зурсны дараа) хийгдэнэ. */
  const Filter = (() => {
    const pad = (n) => String(n).padStart(2, '0');
    const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    /** янз бүрийн огноо → 'YYYY-MM-DD' (epoch ms, '2026-10-16', '10/16' + сар, '09:40' = өнөөдөр) */
    function day(v, month) {
      if (v == null || v === '') return '';
      if (typeof v === 'number') return iso(new Date(v));
      v = String(v).trim();
      let m;
      if ((m = v.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
      if ((m = v.match(/^(\d{1,2})\/(\d{1,2})/)))
        return (
          (String(month || '').slice(0, 4) || new Date().getFullYear()) +
          '-' +
          pad(m[1]) +
          '-' +
          pad(m[2])
        );
      if (/^\d{1,2}:\d{2}$/.test(v)) return iso(new Date());
      const t = Date.parse(v.replace(' ', 'T'));
      return isNaN(t) ? '' : iso(new Date(t));
    }
    const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const blank = () => ({ q: '', pre: '', from: '', to: '', by: '' });
    let f = blank();
    let view = null;
    let R = null;

    // хурдан сонголт → [эхлэх, дуусах] огноо
    const PRESETS = [
      ['', 'Он сар өдөр'],
      ['today', 'Өнөөдөр'],
      ['week', 'Сүүлийн 7 хоног'],
      ['month', 'Энэ сар'],
      ['prev', 'Өмнөх сар'],
      ['year', 'Энэ жил'],
      ['custom', 'Огноо сонгох…'],
    ];
    function range(k) {
      const d = new Date();
      const y = d.getFullYear(),
        mo = d.getMonth();
      if (k === 'today') return [iso(d), iso(d)];
      if (k === 'week') return [iso(new Date(y, mo, d.getDate() - 6)), iso(d)];
      if (k === 'month') return [iso(new Date(y, mo, 1)), iso(new Date(y, mo + 1, 0))];
      if (k === 'prev') return [iso(new Date(y, mo - 1, 1)), iso(new Date(y, mo, 0))];
      if (k === 'year') return [y + '-01-01', y + '-12-31'];
      return ['', ''];
    }

    const active = () => !!(f.q || f.from || f.to || f.by);
    const items = () => (view ? Array.from(view.querySelectorAll('[data-f]')) : []);

    function match(el, q) {
      if (q) {
        const t = norm((el.dataset.f || '') + ' ' + el.textContent);
        if (!q.every((w) => t.includes(w))) return false;
      }
      if (f.from || f.to) {
        const d = el.dataset.date;
        if (!d) return false;
        if (f.from && d < f.from) return false;
        if (f.to && d > f.to) return false;
      }
      if (f.by && norm(el.dataset.by) !== norm(f.by)) return false;
      return true;
    }

    function apply() {
      const all = items();
      const q = norm(f.q).split(' ').filter(Boolean);
      let shown = 0;
      all.forEach((el) => {
        const ok = !active() || match(el, q);
        el.classList.toggle('f-off', !ok);
        if (ok) shown++;
      });
      if (view)
        view.querySelectorAll('[data-fg]').forEach((g) => {
          const kids = g.querySelectorAll('[data-f]');
          g.classList.toggle(
            'f-off',
            active() && kids.length > 0 && !Array.from(kids).some((k) => !k.classList.contains('f-off')),
          );
        });
      bar(all, shown);
    }

    function bar(all, shown) {
      const node = document.getElementById('fbar');
      if (!node) return;
      if ((R && R.filter === false) || !all.length) {
        if (node.innerHTML) node.innerHTML = '';
        return;
      }
      const hasDate = all.some((el) => el.dataset.date);
      const people = Array.from(
        new Set(all.map((el) => (el.dataset.by || '').trim()).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b, 'mn'));
      if (f.by && !people.includes(f.by)) people.unshift(f.by);
      const custom = f.pre === 'custom' || (!f.pre && (f.from || f.to));
      Nar.morph(
        node,
        html`<div class="fbar" role="search">
          <label class="inp-icon fbar-q"
            >${ic('search', 16)}<input
              class="inp"
              type="search"
              data-in="fQ"
              value="${f.q}"
              placeholder="${(R && R.searchHint) || 'Хайх…'}"
              aria-label="Хуудсанд хайх"
          /></label>
          ${hasDate
            ? html`<select class="inp fbar-sel" data-change="fPre" aria-label="Хугацаа">
                ${PRESETS.map(
                  (p) =>
                    html`<option value="${p[0]}" ${Nar.flag('selected', (custom ? 'custom' : f.pre) === p[0])}>
                      ${p[1]}
                    </option>`,
                )}
              </select>`
            : ''}
          ${hasDate && custom
            ? html`<span class="fbar-dates"
                ><input
                  class="inp fbar-d"
                  type="date"
                  data-change="fFrom"
                  value="${f.from}"
                  aria-label="Эхлэх огноо"
                /><span class="muted">–</span
                ><input
                  class="inp fbar-d"
                  type="date"
                  data-change="fTo"
                  value="${f.to}"
                  aria-label="Дуусах огноо"
              /></span>`
            : ''}
          ${people.length
            ? html`<select class="inp fbar-sel" data-change="fBy" aria-label="Ажилтан">
                <option value="" ${Nar.flag('selected', !f.by)}>Бүх ажилтан</option>
                ${people.map(
                  (p) => html`<option value="${p}" ${Nar.flag('selected', f.by === p)}>${p}</option>`,
                )}
              </select>`
            : ''}
          <span class="fbar-n t12 muted num"
            >${active() ? shown + ' / ' + all.length : all.length + ' бичлэг'}</span
          >
          ${active()
            ? html`<button class="btn s" data-act="fClear">${ic('x', 14)} Цэвэрлэх</button>`
            : ''}
        </div>
        ${active() && !shown ? html`<p class="fbar-empty muted t13">Шүүлтэд тохирох бичлэг алга</p>` : ''}`,
      );
    }

    return {
      day,
      run(el, route) {
        view = el;
        R = route;
        apply();
        // доторх component-ууд (sokh-ledger г.м.) microtask-д дахин зурдаг → дараа нь дахин шүүнэ
        queueMicrotask(apply);
      },
      reset() {
        f = blank();
      },
      actions: {
        fClear: () => {
          f = blank();
          apply();
        },
      },
      inputs: {
        fQ: (v) => {
          f.q = v;
          apply();
        },
        fPre: (v) => {
          f.pre = v;
          if (v !== 'custom') [f.from, f.to] = range(v);
          apply();
        },
        fFrom: (v) => {
          f.from = v;
          f.pre = 'custom';
          apply();
        },
        fTo: (v) => {
          f.to = v;
          f.pre = 'custom';
          apply();
        },
        fBy: (v) => {
          f.by = v;
          apply();
        },
      },
    };
  })();

  const themeBtn = (variant = '') =>
    html`<sokh-theme-btn
      ${Nar.flag('dark', S.state.theme === 'dark')}
      variant="${variant}"
    ></sokh-theme-btn>`;

  function side() {
    const r = curRoute();
    return html`<nav class="side" aria-label="Үндсэн цэс">
      <div class="side-brand" data-keep="all">
        <span class="logo">${ic('building', 21)}</span>
        <div class="col grow">
          <b class="t15">${cfg.brand}</b><span class="t11 side-mu trunc">${cfg.sub}</span>
        </div>
        <button class="lg-down side-x" data-act="drawer" data-arg="0" aria-label="Цэс хаах">
          ${ic('x', 20)}
        </button>
      </div>
      ${cfg.profile ? cfg.profile() : ''}
      <div class="side-nav scroll">
        ${cfg.nav().map((it) => {
          const kidsOn = it.kids && it.kids.some((k) => k.h === r);
          const on = kidsOn || isOn(it.h, r);
          return html`<div class="col g1">
            <a href="#/${it.h}" class="${cx('nav-a', on && 'on')}"
              >${ic(it.icon, 18)}<span class="grow trunc">${it.label}</span>${it.badge
                ? html`<span class="badge">${it.badge}</span>`
                : ''}</a
            >
            ${it.kids && on
              ? html`<div class="nav-kids">
                  ${it.kids.map(
                    (k) =>
                      html`<a href="#/${k.h}" class="${cx('nav-kid', r === k.h && 'on')}"
                        >${k.label}</a
                      >`,
                  )}
                </div>`
              : ''}
          </div>`;
        })}
      </div>
      <div class="flex g2">
        ${themeBtn()}<a href="index.html" data-follow="1" class="logout"
          >${ic('logout', 16)}Гарах</a
        >
      </div>
    </nav>`;
  }

  function header() {
    const R = cfg.routes[curRoute()];
    const unread = S.state.notifs[cfg.role].filter((n) => n.unread).length;
    return html`${cfg.mobile === 'drawer'
        ? html`<button class="btn sq lg-down" data-act="drawer" data-arg="1" aria-label="Цэс нээх">
            ${ic('menu', 20)}
          </button>`
        : ''}
      <h1 class="hdr-title trunc">${typeof R.title === 'function' ? R.title() : R.title}</h1>
      <span class="live md-up"
        ><span class="live-dot"><i class="ping2"></i></span>Шууд</span
      >
      <a href="#/notifications" class="btn sq rel" aria-label="Мэдэгдэл"
        >${ic('bell', 18)}${unread ? html`<span class="badge hdr-badge">${unread}</span>` : ''}</a
      >
      ${cfg.mobile === 'bottom' ? themeBtn('lg-down alt') : ''}`;
  }

  function bottomNav() {
    const r = curRoute();
    return html`${cfg
      .nav()
      .filter((it) => it.bn !== false)
      .slice(0, 5)
      .map(
        (it) =>
          html`<a href="#/${it.h}" class="${cx('bn-a', isOn(it.h, r) && 'on')}"
            >${ic(it.icon, 19)}${it.label}${it.badge
              ? html`<span class="badge bn-badge">${it.badge}</span>`
              : ''}</a
          >`,
      )}`;
  }

  let lastView = null;
  function boot(c) {
    cfg = c;
    S.role = cfg.role;
    // «Гарах»: холбоос index.html руу явна, session-ийг зэрэг хаана (CSP-д inline onclick хориотой)
    document.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('a.logout')) Api.logout();
    });
    cfg.routes.notifications = cfg.routes.notifications || {
      title: 'Мэдэгдэл',
      topics: ['notifs'],
      view: () => notifView(cfg.role),
    };
    const applyTheme = () =>
      document.documentElement.classList.toggle('dark', S.state.theme === 'dark');
    applyTheme();
    // HTML-д <sokh-shell> байхгүй бол үүсгэнэ (mobile / banner-ийг cfg-ээс авна)
    let shell = document.querySelector('sokh-shell');
    if (!shell) {
      shell = document.createElement('sokh-shell');
      if (cfg.mobile) shell.setAttribute('mobile', cfg.mobile);
      if (cfg.banner) shell.setAttribute('banner', '');
      document.body.prepend(shell);
    }
    cfg.mobile = shell.getAttribute('mobile') || cfg.mobile || 'drawer';
    const regions = [
      {
        el: '#side',
        render: side,
        topics: ['theme', 'notifs', 'reqs', 'leaks', 'lights', 'pay', 'nav'],
      },
      {
        el: '#drawer',
        render: () =>
          drawer
            ? html`<div class="drawer lg-down">
                <button
                  class="drawer-bg"
                  data-act="drawer"
                  data-arg="0"
                  aria-label="Цэс хаах"
                ></button>
                <div class="drawer-panel view-in">${side()}</div>
              </div>`
            : '',
        topics: ['nav', 'theme'],
      },
      { el: '#hdr', render: header, topics: ['theme', 'notifs', 'nav'] },
      {
        el: '#view',
        render: () => {
          const R = cfg.routes[curRoute()];
          return R.view();
        },
        topics: () => (cfg.routes[curRoute()].topics || []).concat('ui'), // 'ui' = хуудасны дотоод төлөв өөрчлөгдсөн
        after: (el) => {
          const r = curRoute();
          if (lastView !== r) {
            // эхний нээлтэд анимац өөрөө эхэлнэ — offsetWidth-ээр хүчээр layout хийлгэхгүй
            // (бүтэн самбарын layout JS дундуур ~130 ms болдог байсан)
            if (lastView !== null) {
              el.classList.remove('view-in');
              void el.offsetWidth;
              document.getElementById('main').scrollTop = 0;
            }
            lastView = r;
            el.classList.add('view-in');
          }
          const R = cfg.routes[r];
          if (R.after) R.after(el);
          Filter.run(el, R);
        },
      },
      {
        el: '#extra',
        render: () => (cfg.extra ? cfg.extra() : ''),
        topics: cfg.extraTopics || ['all'],
      },
    ];
    if (cfg.mobile === 'bottom')
      regions.push({ el: '#bnav', render: bottomNav, topics: ['notifs', 'reqs', 'pay', 'nav'] });
    if (cfg.banner && shell.querySelector('#banner'))
      regions.push({ el: '#banner', render: cfg.banner, topics: cfg.bannerTopics || ['all'] });
    const actions = Object.assign(
      {
        theme: () => S.toggleTheme(),
        drawer: (v) => {
          drawer = v === '1';
          app.refresh(['nav']);
        },
        readAll: () => S.readAll(cfg.role),
        osNotif: askOS,
        lzRetry: () => lzPages.forEach((p) => p.retry()),
      },
      Filter.actions,
      cfg.actions,
    );
    const inputs = Object.assign({}, Filter.inputs, cfg.inputs);
    // lazy модуль ачаалагдмагц өөрийн actions / inputs-ээ энд нэмнэ (Nar.app эдгээр объектыг
    // даралт бүрт нэрээр нь хайдаг тул дараа нэмсэн нь шууд ажиллана)
    live = { actions, inputs };
    const app = Nar.app({
      store: S,
      regions,
      actions,
      inputs,
      before: (T) => {
        if (T.has('theme') || T.has('all')) applyTheme();
      },
      onRoute: (p) => {
        drawer = false;
        Filter.reset();
        if (cfg.onRoute) cfg.onRoute(p);
      },
    });
    Shell.refresh = app.refresh;
    watchNotifs(cfg.role);
    return app;
  }

  /* ---------- Шинэ мэдэгдэл: апп доторх toast + үйлдлийн системийн (OS) мэдэгдэл ----------
     • Хуудас нээлттэй, харагдаж байвал → toast (хэд ирвэл ээлжлэн, 3 хүртэл).
     • Таб нуугдсан / өөр цонх идэвхтэй бол → Windows / macOS / Android-ийн жинхэнэ мэдэгдэл
       (утасны notif шиг дэлгэцийн буланд гарна, дарвал апп руу буцна).
     OS мэдэгдэлд хэрэглэгч зөвшөөрөх ёстой: «Мэдэгдэл» хуудсанд «Идэвхжүүлэх» товч бий.
     Анхаар: энэ нь хуудас (таб) нээлттэй үед л ажиллана. Browser бүрэн хаалттай үед ирэх
     мэдэгдэлд Service Worker + Web Push хэрэгтэй. */
  const canOS = () => typeof window.Notification === 'function';
  const osOn = () => canOS() && Notification.permission === 'granted';

  let queue = [],
    showing = false;
  function nextToast() {
    if (!queue.length) return (showing = false);
    showing = true;
    const n = queue.shift();
    Nar.toast(n.t, n.s, n.k);
    setTimeout(nextToast, 3600); // toast 3.4 сек харагдана
  }

  function osNotify(n, role) {
    try {
      const x = new Notification(n.t, {
        body: n.s,
        tag: 'sokh-' + role + '-' + n.id, // ижил мэдэгдэл давхардахгүй
        icon: (document.querySelector('link[rel=icon]') || {}).href || undefined,
        lang: 'mn',
        requireInteraction: n.k === 'bad', // ус алдалт г.м. яаралтайг хэрэглэгч хаах хүртэл үлдээнэ
      });
      x.onclick = () => {
        window.focus();
        location.hash = '#/' + (n.link || 'notifications');
        x.close();
      };
    } catch (e) {}
  }

  function watchNotifs(role) {
    const top = () => (S.state.notifs[role][0] || {}).id;
    let seen = top();
    S.on(() => {
      const list = S.state.notifs[role];
      if (!list.length || list[0].id === seen) return;
      const fresh = [];
      for (const n of list) {
        if (n.id === seen) break;
        if (n.from !== role) fresh.push(n);
      }
      seen = list[0].id;
      if (!fresh.length) return;
      fresh.reverse(); // хуучнаас нь шинэ рүү

      if (document.hidden && osOn()) {
        // таб нуугдсан → OS мэдэгдэл (хэт олон бол нэгтгэнэ)
        if (fresh.length <= 3) fresh.forEach((n) => osNotify(n, role));
        else
          osNotify(
            {
              id: 'many-' + Date.now(),
              k: 'acc',
              t: fresh.length + ' шинэ мэдэгдэл',
              s: fresh[fresh.length - 1].t,
            },
            role,
          );
        return;
      }
      // хуудас харагдаж байна → toast ээлжлэн
      const shown = fresh.slice(-3);
      if (fresh.length > 3)
        shown[0] = { ...shown[0], s: shown[0].s + ' · +' + (fresh.length - 3) + ' мэдэгдэл' };
      queue = queue.concat(shown).slice(-3);
      if (!showing) nextToast();
    });
  }

  /** «Идэвхжүүлэх» товч → browser-ийн зөвшөөрөл асууна (хэрэглэгч дарсан үед л асуух ёстой) */
  function askOS() {
    if (!canOS()) return Nar.toast('Энэ browser мэдэгдэл дэмждэггүй', '', 'warn');
    Notification.requestPermission().then((p) => {
      if (p === 'granted') {
        Nar.toast('Мэдэгдэл идэвхжлээ', 'Өөр цонхонд байхад ч дэлгэцийн буланд гарна', 'ok');
        osNotify({ id: 'test', k: 'ok', t: 'СӨХ Platform', s: 'Мэдэгдэл ингэж харагдана' }, 'test');
      } else if (p === 'denied')
        Nar.toast(
          'Мэдэгдэл хаалттай',
          'Browser-ийн хаягийн мөрний 🔒 → Notifications → Allow',
          'warn',
        );
      Shell.refresh(['notifs']);
    });
  }

  const NOTIF_IC = { ok: 'ok', warn: 'alert', acc: 'info', bad: 'droplet' };
  function notifView(role) {
    const list = S.state.notifs[role];
    return html`<section class="card pad col g1 max-3">
      <div class="flex jb ic mb2">
        <h2 class="h2">Мэдэгдэл</h2>
        <button class="link" data-act="readAll">Бүгдийг уншсан</button>
      </div>
      ${canOS() && Notification.permission !== 'granted'
        ? html`<div class="flex ic g3 p3 soft-box mb2">
            ${ic('bell', 18)}
            <span class="grow t13"
              >${Notification.permission === 'denied'
                ? 'Мэдэгдэл хаалттай байна. Хаягийн мөрний 🔒 дээр дарж Notifications-ийг Allow болгоно уу.'
                : 'Өөр цонхонд байхад ч ус алдалт, хүсэлт зэрэг мэдэгдэл дэлгэцийн буланд гарч ирнэ.'}</span
            >
            ${Notification.permission === 'denied'
              ? ''
              : html`<button class="btn s p" data-act="osNotif">Идэвхжүүлэх</button>`}
          </div>`
        : ''}
      ${list.map(
        (n) =>
          html`<sokh-alert
            data-key="${'n' + n.id}"
            data-f="${n.t + ' ' + n.s}"
            data-date="${Filter.day(n.at || n.time)}"
            tone="${n.k}"
            icon="${NOTIF_IC[n.k]}"
            heading="${n.t}"
            sub="${n.s}"
            time="${n.time}"
            ${Nar.flag('unread', n.unread)}
          ></sokh-alert>`,
      )}
      ${list.length ? '' : html`<p class="empty">Мэдэгдэл алга</p>`}
    </section>`;
  }

  /** жижиг туслахууд → web component tag буцаана */
  const switchBtn = (on, act, arg = '', label = '') =>
    html`<sokh-switch
      ${Nar.flag('on', on)}
      act="${act}"
      arg="${arg}"
      label="${label}"
    ></sokh-switch>`;
  const seg = (items, cur, act, variant = '') =>
    html`<sokh-seg
      value="${cur}"
      act="${act}"
      variant="${variant}"
      options="${Nar.json(items)}"
    ></sokh-seg>`;
  const prio = (p) => html`<sokh-prio p="${p}"></sokh-prio>`;

  /* ---------- хэрэгтэй үед ачаалах модуль ----------
     Shell.lazy(['js/a.js', 'js/b.js']) → Promise; script-уудыг нэг л удаа, дарааллаар нь ачаална.
     Shell.extend({ actions, inputs }) → ажиллаж буй апп-д үйлдэл нэмнэ.
     Shell.lazyPage(srcs, () => window.X, (X) => X.view) → route-ийн { view, onRoute }:
       эхний нээлтэд «Ачаалж байна…» харуулж, модуль ирмэгц жинхэнэ хуудсаа зурна. */
  let live = null;
  const loaded = {};
  const lzPages = [];
  const script = (src) =>
    (loaded[src] =
      loaded[src] ||
      new Promise((ok, fail) => {
        const el = document.createElement('script');
        el.src = src;
        el.async = false;
        el.onload = ok;
        el.onerror = () => {
          delete loaded[src]; // дараагийн удаа дахин оролдоно
          el.remove();
          fail(new Error('Ачаалж чадсангүй: ' + src));
        };
        document.head.appendChild(el);
      }));
  const lazy = (srcs) => Promise.all(srcs.map(script));
  function extend(P) {
    if (!live || !P) return;
    Object.assign(live.actions, P.actions);
    Object.assign(live.inputs, P.inputs);
  }
  function lazyPage(srcs, get, pick) {
    let state = 'idle'; // idle → loading → ready | fail
    const ensure = () => {
      if (state === 'loading' || state === 'ready') return;
      state = 'loading';
      lazy(srcs).then(
        () => {
          const P = get();
          extend(P);
          state = 'ready';
          if (P.onRoute) P.onRoute(Nar.router.path);
          Shell.refresh(['ui']);
        },
        () => {
          state = 'fail';
          Shell.refresh(['ui']);
        },
      );
    };
    const page = {
      view: () => {
        if (state === 'ready') return pick(get())();
        ensure();
        return Nar.html`<div class="card lz-wait" role="status">
          ${state === 'fail'
            ? Nar.html`Ачаалж чадсангүй. <button class="btn s" data-act="lzRetry">Дахин оролдох</button>`
            : 'Ачаалж байна…'}
        </div>`;
      },
      onRoute: (p) => {
        if (state === 'ready') {
          const P = get();
          if (P.onRoute) P.onRoute(p);
        }
      },
      ensure,
      retry: () => {
        if (state === 'fail') state = 'idle';
        Shell.refresh(['ui']);
      },
    };
    lzPages.push(page);
    return page;
  }

  window.Shell = {
    boot,
    notifView,
    themeBtn,
    switchBtn,
    seg,
    prio,
    ic,
    refresh: () => {},
    Filter,
    lazy,
    extend,
    lazyPage,
  };
  window.Filter = Filter;
})();
