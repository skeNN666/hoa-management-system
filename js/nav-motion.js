/* Sidebar: 1) хотхоны лого (skyline)  2) зөөлөн хөдөлгөөн  3) хуудас шилжих анимаци.
   Идэвхтэй цэсний хар «pill» нь хуучин байрлалаасаа шинэ рүүгээ гулсаж очно.
   Shell цэсийг дахин зурсан ч ажиллана (MutationObserver).
   Холбох: index.html / admin.html дээр Shell-ийн дараа
   <script src="js/nav-motion.js"></script> */
(function () {
  'use strict';
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let last = null; // өмнөх байрлал {y, h} — дахин зурагдсаны дараа тэндээс эхэлж гулсана
  let raf = 0;

  /* ---------- 1. Хотхоны лого ----------
     Хотхоны байр бүрийн давхрын тоогоор (D.LAYOUT.buildings[].fl) жижиг skyline зурна.
     Тиймээс хотхон бүр өөрийн гэсэн дүрстэй. Өдөр нар, шөнө сар гарна. */
  let introDone = false;
  const rnd = (a, b) => {
    // тогтмол «санамсаргүй» тоо → дахин зурахад цонх солигдохгүй
    const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  // компьютерийн цагаар: өглөө 05–10, өдөр 10–17, орой 17–21, шөнө 21–05
  const phaseOf = () => {
    if (window.SokhPhase) return window.SokhPhase();
    const h = new Date().getHours();
    return h >= 5 && h < 10 ? 'morning' : h < 17 && h >= 10 ? 'day' : h >= 17 && h < 21 ? 'evening' : 'night';
  };
  const LIT = { morning: 0.16, day: 0.04, evening: 0.4, night: 0.5 };
  // skyline(L, {w, h, sky, id}) → SVG мөр. Sidebar-ын лого болон хянах самбарын hero хоёуланд ашиглана.
  function skyline(L, o) {
    o = o || {};
    const W = o.w || 220,
      H = o.h || 58,
      k = H / 58, // масштаб
      G = H - 4 * k; // газрын шугам
    const bs = L.buildings.slice(0, 9);
    const maxF = Math.max(...bs.map((b) => b.fl || 9));
    // өндрийг нь уул шиг байрлуулна: хамгийн өндөр нь голд
    const sorted = bs.slice().sort((a, b) => (b.fl || 9) - (a.fl || 9));
    const order = [];
    sorted.forEach((b, i) => (i % 2 ? order.push(b) : order.unshift(b)));
    const gap = 5 * k;
    const bw = Math.min(30 * k, (W - 40 * k - gap * (order.length - 1)) / order.length);
    const total = bw * order.length + gap * (order.length - 1);
    let x = (W - total) / 2 - (o.sky === false ? 0 : 12 * k);
    const ph = phaseOf();
    const night = ph === 'night';
    const ws = 3 * k,
      step = 6 * k,
      rstep = 7 * k;
    let out = '';
    order.forEach((b, i) => {
      const h = Math.round((18 + ((b.fl || 9) / maxF) * 34) * k);
      const y = G - h;
      out += '<g style="--i:' + i + '">';
      out +=
        '<rect class="sb-b" x="' +
        x.toFixed(1) +
        '" y="' +
        y +
        '" width="' +
        bw.toFixed(1) +
        '" height="' +
        (h + 4 * k) +
        '" rx="' +
        3 * k +
        '"/>';
      const cols = Math.max(1, Math.floor((bw - 2 * ws) / step));
      const rows = Math.max(1, Math.floor((h - 3 * ws) / rstep));
      const ox = x + (bw - (cols * step - (step - ws))) / 2;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const v = rnd(b.n * 7 + r, c);
          const lit = v < LIT[ph];
          const tw = !lit && v > 0.93;
          out +=
            '<rect class="sb-w' +
            (lit ? ' lit' : '') +
            (tw ? ' tw' : '') +
            '"' +
            (tw
              ? ' style="--i:' + i + ';--d:' + (v * 40).toFixed(1) + 's"'
              : ' style="--i:' + i + '"') +
            ' x="' +
            (ox + c * step).toFixed(1) +
            '" y="' +
            (y + 2 * ws + r * rstep).toFixed(1) +
            '" width="' +
            ws.toFixed(1) +
            '" height="' +
            (ws * 1.15).toFixed(1) +
            '" rx="' +
            (0.6 * k).toFixed(1) +
            '"/>';
        }
      out += '</g>';
      x += bw + gap;
    });
    const cx = W - 16 * k,
      cy = (ph === 'morning' ? 30 : ph === 'evening' ? 36 : 12) * k,
      r = (ph === 'evening' ? 8 : 7) * k;
    let stars = '';
    if (night && o.sky !== false)
      for (let i = 0; i < 14; i++)
        stars +=
          '<circle class="sb-star" style="--d:' +
          (rnd(i, 5) * 4).toFixed(1) +
          's" cx="' +
          (rnd(i, 6) * W).toFixed(1) +
          '" cy="' +
          (rnd(i, 7) * 26 * k).toFixed(1) +
          '" r="' +
          ((0.4 + rnd(i, 8) * 0.6) * k).toFixed(2) +
          '"/>';
    const halo =
      o.sky === false || night
        ? ''
        : '<circle class="sb-halo" cx="' + cx + '" cy="' + cy + '" r="' + r * 2.6 + '"/>';
    const sky =
      o.sky === false
        ? ''
        : night
          ? '<g class="sb-moon"><circle cx="' +
            cx +
            '" cy="' +
            cy +
            '" r="' +
            r +
            '"/><circle class="sb-cut" cx="' +
            (cx + 4 * k) +
            '" cy="' +
            (cy - 3 * k) +
            '" r="' +
            6 * k +
            '"/></g>'
          : '<circle class="sb-sun" cx="' + cx + '" cy="' + cy + '" r="' + r + '"/>';
    const id = o.id || 'sb-clip';
    return (
      '<svg class="' +
      (o.cls || 'sb-sky') +
      '" viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" preserveAspectRatio="xMidYMax meet" aria-hidden="true">' +
      '<defs><clipPath id="' +
      id +
      '"><rect x="0" y="-40" width="' +
      W +
      '" height="' +
      (G + 40) +
      '"/></clipPath></defs>' +
      stars +
      halo +
      sky +
      '<g clip-path="url(#' +
      id +
      ')">' +
      out +
      '</g>' +
      '<line class="sb-ground" x1="0" y1="' +
      (G + 0.5) +
      '" x2="' +
      W +
      '" y2="' +
      (G + 0.5) +
      '"/></svg>'
    );
  }
  window.SokhSkyline = skyline;
  function brand() {
    const el = document.querySelector('.side-brand:not(.sb)');
    const L = window.D && window.D.LAYOUT;
    if (!el || !L || !L.buildings || !L.buildings.length) return;
    const keep = Array.from(el.querySelectorAll('button')); // утсан дээрх «хаах» товч
    const units = L.buildings.reduce((a, b) => a + (b.units || 0), 0);
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';');
    el.classList.add('sb');
    el.dataset.phase = phaseOf();
    if (!introDone) el.classList.add('intro');
    introDone = true;
    el.setAttribute('aria-label', L.n + ', СӨХ Platform');
    // хотын зургийг (~1300 элемент) эхний зурагдалтын дараа оруулна — хуудсыг хойшлуулахгүй
    const scene = window.SokhScene ? '<div class="sb-scene" aria-hidden="true"></div>' : '';
    el.innerHTML =
      scene +
      skyline(L) +
      '<div class="sb-txt"><div><span class="sb-name">' +
      esc(L.n) +
      '</span><span class="sb-meta">' +
      L.buildings.length +
      ' байр' +
      (units ? ' · ' + units.toLocaleString('en') + ' айл' : '') +
      '</span></div><span class="sb-mark">СӨХ</span></div>';
    keep.forEach((b) => el.appendChild(b));
    if (el.querySelector('.sb-scene')) requestAnimationFrame(() => setTimeout(fillScenes, 0));
  }
  // Харагдаж буй хоосон .sb-scene-д л хотын зургийг хийнэ. Утсан дээр #side нуугдмал
  // (drawer нээгдэхэд тусдаа side үүснэ) — тэнд ~1300 элементийг дэмий үүсгэхгүй.
  function fillScenes() {
    const L = window.D && window.D.LAYOUT;
    if (!L || !window.SokhScene) return;
    document.querySelectorAll('.sb-scene:empty').forEach((box) => {
      if (!box.getClientRects().length) return;
      box.innerHTML = window.SokhScene(L, { id: 'sbsc', lite: true, vb: '300 230 1000 560' });
      if (window.SokhCalm) window.SokhCalm(box);
    });
  }

  /* ---------- 2. Идэвхтэй цэсний гулсдаг pill ---------- */
  // Pill нэг цэснээс нөгөө рүү шилжихдээ «уян» хөдөлнө: эхлээд урд ирмэг нь сунаж,
  // дараа нь ар ирмэг нь гүйцэж очно (iOS-ийн tab шиг). Байрлал өөрчлөгдөөгүй бол юу ч хийхгүй.
  const EASE = 'cubic-bezier(0.3, 0.7, 0.1, 1)';
  function place(nav) {
    const on = nav.querySelector('.nav-a.on');
    let ind = nav.querySelector(':scope > .nav-ind');
    if (!on) {
      if (ind) ind.style.opacity = '0';
      return;
    }
    let fresh = false;
    if (!ind) {
      ind = document.createElement('span');
      ind.className = 'nav-ind';
      ind.setAttribute('aria-hidden', 'true');
      nav.prepend(ind);
      nav.classList.add('has-ind');
      fresh = true;
    }
    const nr = nav.getBoundingClientRect();
    const r = on.getBoundingClientRect();
    const y = Math.round(r.top - nr.top + nav.scrollTop);
    const h = Math.round(r.height);
    const set = (yy, hh) => {
      ind.style.transform = 'translateY(' + yy + 'px)';
      ind.style.height = hh + 'px';
    };
    ind.style.left = r.left - nr.left + 'px';
    ind.style.width = r.width + 'px';
    ind.style.opacity = '1';
    const from = fresh ? last : { y: ind._y, h: ind._h };
    set(y, h);
    ind._y = y;
    ind._h = h;
    last = { y, h };
    if (!from || (from.y === y && from.h === h) || reduce() || !ind.animate) return;
    const K = (yy, hh, o) => ({
      transform: 'translateY(' + yy + 'px)',
      height: hh + 'px',
      offset: o,
    });
    const down = y > from.y;
    const mid = down
      ? K(from.y + 2, y + h - from.y - 2, 0.42)
      : K(y + 2, from.y + from.h - y - 2, 0.42);
    const dist = Math.abs(y - from.y);
    if (ind._anim) ind._anim.cancel();
    ind._anim = ind.animate([K(from.y, from.h, 0), mid, K(y, h, 1)], {
      duration: Math.min(340, 200 + dist * 0.4),
      easing: EASE,
    });
    // идэвхтэй цэсний текст pill ирэх үед цайрна
    on.classList.add('arriving');
    setTimeout(() => on.classList.remove('arriving'), 260);
  }

  // Тоон тэмдэг, дэд цэс: зөвхөн шинээр гарч ирсэн эсвэл тоо нь өөрчлөгдсөн үед анимацитай.
  // (Shell цэсийг дахин зурах бүрт дахин «үсрэхээс» сэргийлнэ.)
  let seenBadge = null,
    seenKids = null;
  function pops(nav) {
    const nowBadge = {},
      nowKids = {};
    nav.querySelectorAll('.nav-a').forEach((a) => {
      const key = a.getAttribute('href') || a.textContent.trim();
      const b = a.querySelector('.badge');
      if (b) {
        nowBadge[key] = b.textContent.trim();
        if (seenBadge && seenBadge[key] !== nowBadge[key]) b.classList.add('pop');
      }
      const k = a.nextElementSibling;
      if (k && k.classList.contains('nav-kids')) {
        nowKids[key] = 1;
        if (seenKids && !seenKids[key]) k.classList.add('open-anim');
      }
    });
    seenBadge = nowBadge;
    seenKids = nowKids;
  }

  function update() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      brand();
      fillScenes(); // дэлгэц томорвол (resize) нуугдмал байсан sidebar-т
      document.querySelectorAll('.side-nav').forEach((n) => {
        pops(n);
        place(n);
      });
    });
  }

  /* ---------- 3. Хуудас шилжих анимаци ----------
     Цэсний холбоос (#/...) дарахад:
     · View Transitions API-тай браузер (Chrome, Edge, Safari 18+): хуучин хуудас дээш гулсаж
       бүдгэрэн, шинэ хуудас доороос гарч ирнэ. Sidebar хөдөлгөөнгүй үлдэнэ.
     · Бусад браузер: шинэ хуудасны картууд ээлжлэн гарч ирнэ (.page-enter). */
  const ROUTES = ['', '#', '#/'];
  const order = (h) => {
    // цэсний дараалал: доош шилжвэл доороос, дээш шилжвэл дээрээс
    const links = Array.from(
      document.querySelectorAll('.side-nav a[href^="#"], .bnav a[href^="#"]'),
    ).map((a) => a.getAttribute('href'));
    const norm = (x) => (ROUTES.includes(x) ? '#/' : x.split('?')[0]);
    const i = links.map(norm).indexOf(norm(h));
    return i < 0 ? 999 : i;
  };
  let busy = false;
  function enter() {
    const v = document.querySelector('.main .view') || document.querySelector('.view');
    if (!v) return;
    v.classList.remove('page-enter');
    void v.offsetWidth;
    v.classList.add('page-enter');
    clearTimeout(enter.t);
    enter.t = setTimeout(() => v.classList.remove('page-enter'), 250);
  }
  function go(href) {
    const from = order(location.hash || '#/'),
      to = order(href);
    document.documentElement.classList.toggle('dir-up', to < from);
    const vt = document.startViewTransition && !reduce();
    if (!vt) {
      location.hash = href;
      return;
    }
    busy = true;
    const t = document.startViewTransition(
      () =>
        new Promise((res) => {
          // Nar.app hashchange дээр дараагийн frame-д зурна → нэг frame хүлээхэд хангалттай
          const done = () => requestAnimationFrame(() => setTimeout(res, 0));
          window.addEventListener('hashchange', done, { once: true });
          location.hash = href;
          setTimeout(res, 150); // Shell зурахгүй бол гацахгүй
        }),
    );
    t.finished.finally(() => (busy = false));
  }
  function bindPages() {
    document.addEventListener(
      'click',
      (e) => {
        const a = e.target.closest('a[href^="#/"], a[href="#"]');
        if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey)
          return;
        const href = a.getAttribute('href');
        if (href === location.hash || (href === '#/' && !location.hash)) return;
        e.preventDefault();
        go(href);
      },
      true,
    );
    // кодоос (Nar.router.go гэх мэт) шилжсэн үед: картууд ээлжлэн гарна
    window.addEventListener('hashchange', () => {
      if (!busy) enter();
    });
  }

  // цаг өөрчлөгдөхөд (өглөө → өдөр → орой → шөнө) хотхоны картыг дахин зурна
  setInterval(() => {
    const ph = phaseOf();
    document.querySelectorAll('.side-brand.sb').forEach((el) => {
      if (el.dataset.phase !== ph) el.classList.remove('sb', 'intro');
    });
    update();
  }, 60000);

  function start() {
    const root = document.getElementById('side') || document.body;
    new MutationObserver(update).observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    window.addEventListener('resize', update);
    window.addEventListener('hashchange', update);
    bindPages();
    update();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
