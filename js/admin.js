/* СӨХ Platform — Удирдлага (admin.html) */
(function () {
  if (!Api.guard('admin')) return; // өөр эрхтэй хэрэглэгч → өөрийнх нь хуудас
  const { html, cx } = Nar;
  const { ic, seg, switchBtn, prio } = Shell;
  const { money, nf, ago, REQ_STATUS, BUILDINGS } = D;
  const SLA_DEF = (S.state && S.state.sla) || 60;
  const NB = BUILDINGS.length;
  const BN = BUILDINGS.map((b) => b.n);
  const ui = {
    sim: { loaded: false, on: false, until: null, last: '', busy: false }, // туршилтын горим
    leakB: null, // ус алдалт: шүүсэн байр (null = бүгд)
    urgAll: false, // хянах самбар: «Яаралтай» жагсаалтыг бүтнээр нь харуулах эсэх
    mode: 'light',
    night: false,
    selB: null,
    selL: 'L07',
    zone: 'p',
    selSlot: null,
    asg: { u: '', f: '60000' }, // зогсоол түрээслүүлэх маягт
    b: Math.min(5, NB),
    unit: 34,
    q: '',
    payTab: 'debt',
    sla: SLA_DEF,
    repM: D.CUR_MONTH,
    // ус, дулаан, цахилгаан: байр, сар (өмнөх бүтэн сар), сонгосон тоот
    wb: Math.min(5, NB),
    wm: D.UTIL.months[D.UTIL.months.length - 2],
    uk: 'water', // ус · дулаан · цахилгаан
    wu: null,
    mf: {}, // заалт оруулах маягт: { cold, hot, gcal, kwh }
    imp: { month: '', text: '', res: null }, // олноор оруулах (CSV)
    ts: {}, // тариф маягт

    exp: { cat: 'Засвар', t: '', amt: '', v: '' },
    wk: { cat: 'Засвар', t: '', where: '' },
    // Бүртгэл: оршин суугчийн хүсэлт, ажилтны бүртгэл (js/accounts.js)
    acc: { tab: 'pending', list: [], f: {}, made: null, busy: false },
    expOpen: false, // тайлан: зарлага нэмэх маягт
    wkOpen: false, // тайлан: хийсэн ажил нэмэх маягт
    lyMore: false, // хотхоны бүтэц: нэмэлт тохиргоо
    resF: 'all', // орон сууц: бүх айл | зөвхөн өртэй
    reqTab: 'new', // хүсэлт: new | run | done
  };
  const set = (p) => {
    Object.assign(ui, p);
    Shell.refresh(['ui']);
  };
  const st = () => S.state;
  const debtorsOf = () => S.units.flat().filter((u) => u.st !== 0);

  /* ------------------------------ Dashboard ------------------------------ */
  // Зөвхөн арга хэмжээ шаардсан зүйл харагдана. Тоо нь 0 бол тэр хэсэг огт гарахгүй.
  const WD = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];
  const goBtn = (label, href, acc) =>
    html`<a href="${href}" class="${cx('d-go', acc && 'acc')}"
      >${label}<i>${ic('arrow-right', 16)}</i></a
    >`;
  /* ---------- Туршилтын горим (server/lib/sim.js) — жинхэнэ мэдрэгчийн оронд хуурамч өгөгдөл ----------
     Нээлттэй үед: бүх хуудасны дээд талд шар зурвас + хянах самбарт дэлгэрэнгүй карт.
     4 сек тутам төлөвөө шалгаж «сүүлийн үйл явдал», тоо, үлдсэн хугацааг шинэчилнэ. */
  let simTimer = null;
  function simPoll(on) {
    clearInterval(simTimer);
    simTimer = on ? setInterval(loadSim, 4000) : null;
  }
  async function loadSim() {
    const r = await Api.call('GET', '/sim');
    const was = ui.sim.on;
    const on = !!(r.ok && r.on);
    set({
      sim: {
        ...ui.sim,
        loaded: true,
        on,
        until: r.until || null,
        last: r.last || '',
        count: r.count || 0,
      },
    });
    if (was && !on) S.toast('Туршилтын горим хаагдлаа', '60 минутын хугацаа дууслаа', 'ok');
    if (on !== was || !simTimer) simPoll(on);
  }
  async function simSwitch(on) {
    set({ sim: { ...ui.sim, busy: true } });
    const r = await Api.call('POST', '/sim', { on, minutes: 60 });
    const now = !!(r.ok && r.on);
    set({ sim: { ...ui.sim, busy: false, on: now, until: r.until || null, last: '', count: 0 } });
    simPoll(now);
    if (!r.ok) return S.toast('Туршилтын горим', r.msg, 'bad');
    S.toast(
      on ? 'Туршилтын горим нээгдлээ' : 'Туршилтын горим хаагдлаа',
      on ? '60 минут хуурамч мэдрэгчийн өгөгдөл үүснэ' : 'Хуурамч өгөгдөл үүсэхээ больсон',
      on ? 'warn' : 'ok',
    );
  }
  const simLeft = () =>
    ui.sim.until ? Math.max(0, Math.ceil((ui.sim.until - Date.now()) / 60000)) : 0;
  const simOpen = () => ui.sim.on && simLeft() > 0;
  function simEnsure() {
    if (!Api.online()) return false; // server-гүй демо горимд store.js өөрөө симуляц хийдэг
    if (!ui.sim.loaded) {
      ui.sim.loaded = true;
      setTimeout(loadSim);
    }
    return true;
  }
  /** Бүх хуудасны дээд талд: туршилтын горим нээлттэй байгааг хэзээ ч мартахгүй */
  function simBanner() {
    if (!simEnsure() || !simOpen()) return '';
    return html`<div class="sim-banner" role="status">
      <span class="sim-dot on" aria-hidden="true"></span>
      <span class="grow"
        >Туршилтын горим нээлттэй · ${simLeft()} мин үлдсэн
        <span class="sim-banner-sub">· хуурамч өгөгдөл үүсч байна</span></span
      >
      <button class="d-btn" data-act="simOff" ${ui.sim.busy ? Nar.raw('disabled') : ''}>
        Хаах
      </button>
    </div>`;
  }
  /** Хянах самбарын карт */
  function simBar() {
    if (!simEnsure()) return '';
    const on = simOpen();
    return html`<section class="${cx('d-card sim-bar', on && 'on')}" aria-live="polite">
      <span class="${cx('sim-dot', on && 'on')}" aria-hidden="true"></span>
      <div class="grow col g1 sim-txt">
        <span class="t14 flex ic g2"
          >Туршилтын горим
          <span class="${cx('sim-st', on && 'on')}">${on ? 'Нээлттэй' : 'Хаалттай'}</span></span
        >
        ${on
          ? html`<span class="t13 sim-last"
                >${ui.sim.last || 'Эхний үйл явдлыг хүлээж байна…'}</span
              >
              <span class="t12 muted"
                >${ui.sim.count || 0} үйл явдал · ${simLeft()} мин үлдсэн</span
              >`
          : html`<span class="t12 muted"
              >Жинхэнэ мэдрэгчийн оронд 60 минут хуурамч өгөгдөл үүсгэнэ: зогсоол, тоолуур, гэрэл,
              ус алдалт</span
            >`}
      </div>
      <button
        class="${cx('d-btn', !on && 'sim-go')}"
        data-act="${on ? 'simOff' : 'simOn'}"
        ${ui.sim.busy ? Nar.raw('disabled') : ''}
      >
        ${ui.sim.busy ? '…' : on ? 'Хаах' : 'Нээх'}
      </button>
    </section>`;
  }

  /* ---------- Хянах самбар: төлбөр цуглуулалт, ажилтнууд ---------- */
  /** энэ сарын төлбөр цуглуулалт: нийт хувь + байр бүрээр (хамгийн муу нь дээрээ) */
  function collectCard() {
    const f = S.fund();
    const all = S.units.flat();
    const paidN = all.filter((u) => u.st === 0).length;
    const pct = Math.round(f.rate * 100);
    const byB = Report.rates(S.units).sort((a, b) => a[1] - b[1]);
    return html`<section class="d-card" aria-label="Төлбөр цуглуулалт">
      <div class="d-top">
        <span class="d-ic">${ic('receipt', 18)}</span>
        <span class="d-sub">Энэ сарын төлбөр</span>
      </div>
      <div class="d-big">
        <span class="d-n">${pct}%</span
        ><span>цугларсан · ${nf(paidN)} / ${nf(all.length)} айл төлсөн</span>
      </div>
      <div class="d-bar" role="img" aria-label="${'Нэхэмжилсэн дүнгийн ' + pct + '% цугларсан'}">
        <i style="${'width:' + pct + '%'}"></i>
      </div>
      <div class="d-blds">
        ${byB.map(([n, r]) => {
          const p = Math.round(r * 100);
          return html`<a
            class="d-bld"
            href="#/residents"
            data-act="mcB"
            data-arg="${n}"
            data-key="${'cb' + n}"
          >
            <span class="nowrap">${n}-р байр</span>
            <span class="${cx('d-bar', p < 60 && 'low')}"
              ><i style="${'width:' + p + '%'}"></i
            ></span>
            <b class="num right">${p}%</b>
          </a>`;
        })}
      </div>
      ${goBtn('Хэн төлөөгүй вэ', '#/payments')}
    </section>`;
  }

  /** ажилтнууд: ээлжинд байгаа эсэх, яг одоо юу хийж байгаа, хэдэн ажил хүлээж байна */
  function staffCard(s) {
    const rows = s.staff
      .map((p) => {
        const mine = s.reqs
          .filter((q) => q.by === p.n && q.st < 4)
          .sort((a, b) => b.st - a.st || a.stAt - b.stAt);
        return { p, mine };
      })
      .sort((a, b) => b.p.on - a.p.on || b.mine.length - a.mine.length);
    const onN = rows.filter((r) => r.p.on).length;
    const busyN = rows.filter((r) => r.mine.length).length;
    const shown = rows.slice(0, 8);
    return html`<section class="d-card d-full" aria-label="Ажилтнууд">
      <div class="d-top">
        <span class="d-ic">${ic('users', 18)}</span>
        <span class="d-sub"
          >${onN} ээлжинд · ${busyN} ажилтай · ${onN - busyN > 0 ? onN - busyN : 0} сул</span
        >
      </div>
      <div class="d-staff">
        ${shown.map(({ p, mine }) => {
          const cur = mine[0];
          return html`<div class="${cx('d-person', !p.on && 'off')}" data-key="${'sp' + p.id}">
            <span class="avatar"
              >${(p.n.split(' ')[1] || p.n).slice(0, 2)}<i class="${cx('on', !p.on && 'off')}"></i
            ></span>
            <div class="grow col">
              <b class="t14 trunc">${p.n}</b>
              <span class="d-sub trunc"
                >${!p.on
                  ? p.role + ' · Амралттай'
                  : cur
                    ? (cur.st >= 2 ? 'Хийж байна: ' : 'Хүлээн авсан: ') + cur.title
                    : p.role + ' · Сул'}</span
              >
            </div>
            ${mine.length
              ? html`<button
                  class="${cx('d-cnt', mine.length >= 3 && 'hi')}"
                  data-act="openReq"
                  data-arg="${cur.id}"
                  aria-label="${p.n + ': ' + mine.length + ' ажил'}"
                >
                  ${mine.length}
                </button>`
              : ''}
          </div>`;
        })}
      </div>
      ${goBtn(
        rows.length > shown.length ? 'Бүх ' + rows.length + ' ажилтан' : 'Ажилтнууд',
        '#/staff',
      )}
    </section>`;
  }

  // хянах самбарын ландшафт: цаг тус бүрд SVG мөрийг нэг л удаа үүсгэнэ
  // Эхний зурагдалтын (LCP) дараа оруулна — чимэглэл тул гарчиг, тоонуудыг хойшлуулах ёсгүй.
  const landSvg = {};
  let landWait = false;
  function landAfter() {
    if (landWait || !window.SokhScene) return;
    landWait = true;
    requestAnimationFrame(() =>
      setTimeout(() => {
        landWait = false;
        landFill();
      }, 0),
    );
  }
  function landFill() {
    const box = document.querySelector('#view .hero-land:empty');
    if (!box) return;
    const ph = window.SokhPhase ? window.SokhPhase() : '';
    box.innerHTML = landSvg[ph] =
      landSvg[ph] ||
      window.SokhScene(D.LAYOUT, {
        phase: ph || undefined,
        cityX: 1150,
        orbX: 1430,
        orbY: 470,
        k: 0.75,
        id: 'hero',
        vb: '0 260 1600 600',
        lite: true, // grain filter-гүй, цонх/машин цөөн — banner-т ялгаа бараг үл мэдэгдэнэ
      });
    if (window.SokhCalm) window.SokhCalm(box);
  }
  function dashboard() {
    const s = st();
    const now = Date.now();
    const SLA = SLA_DEF * 60000;

    const debtors = debtorsOf();
    const overdue = debtors.filter((u) => u.st === 1);
    const debtSum = debtors.reduce((a, u) => a + u.amt + u.prev, 0);

    const open = s.reqs.filter((q) => q.st < 4);
    const isLate = (q) => q.st <= 1 && now - q.stAt >= SLA;
    const late = open.filter(isLate);
    const unassigned = open.filter((q) => q.st === 0);

    const leaks = s.leaks.filter((x) => x.st !== 'fixed');
    const act = leaks.filter((x) => x.st === 'active');
    const calm = leaks.filter((x) => x.st !== 'active'); // засвар явж байгаа

    const off = s.lights.filter((l) => l.st === 'off');
    const sOff = s.slots.filter((x) => x.sens === 'off');
    const sLow = s.slots.filter((x) => x.sens === 'low');

    const URG_MAX = 4; // үүнээс олон бол хураагдана
    // 1. Яг одоо: ус алдаж байгаа, хугацаа хэтэрсэн хүсэлт, холбогдохгүй мэдрэгч
    // Мөр бүр 2 мөр текст: юу болсон + хаана/хэр удсан. Дүрс нь төрлийг нь хэлнэ.
    const urgent = [
      ...act.map((x) => ({
        key: x.id,
        icon: 'droplet',
        title: 'Ус алдаж байна',
        sub: x.b + '-р байр, ' + x.u + ' тоот · ' + x.room,
        cta: 'Хавхлага хаах',
        act: 'closeLeak',
        arg: x.id,
      })),
      // нэг айлаас ижил гарчигтай хүсэлтүүдийг нэг мөрөнд нэгтгэнэ (хамгийн удаан хүлээсэн нь эхэнд)
      ...Object.values(
        late.reduce((g, q) => {
          const k = q.title + '|' + q.b + '|' + (q.u || '');
          (g[k] = g[k] || []).push(q);
          return g;
        }, {}),
      ).map((grp) => {
        grp.sort((a, b) => a.stAt - b.stAt);
        const q = grp[0];
        const photos = grp.reduce((a, x) => a + (x.photos || 0), 0);
        return {
          key: q.id,
          icon: 'wrench',
          title: q.title,
          n: grp.length,
          photos,
          sub:
            (q.u ? q.b + '-р байр, ' + q.u + ' тоот' : q.b + '-р байр') +
            ' · ' +
            (grp.length > 1 ? grp.length + ' ижил хүсэлт · хамгийн удаан нь ' : '') +
            ago(now - q.stAt) +
            ' хүлээж байна',
          cta: 'Нээх',
          act: 'openReq',
          arg: q.id,
        };
      }),
      // холбогдохгүй мэдрэгчүүдийг нэг мөрөнд нэгтгэнэ
      ...(sOff.length
        ? [
            {
              key: 's-off',
              icon: 'radio',
              title:
                sOff.length === 1 ? 'Мэдрэгч холбогдохгүй' : sOff.length + ' мэдрэгч холбогдохгүй',
              sub: 'Зогсоол ' + sOff.map((x) => x.id).join(', '),
              cta: 'Техникч илгээх',
              act: 'task',
              arg: sOff.map((x) => x.id).join(', ') + ' шалгах',
            },
          ]
        : []),
    ];

    // 2. Өнөөдөр: тоо + нэг үйлдэл
    const cards = [
      open.length && {
        key: 'c-req',
        icon: 'wrench',
        n: open.length,
        l: 'нээлттэй хүсэлт',
        sub: unassigned.length
          ? unassigned.length + ' нь хариуцагчгүй'
          : late.length
            ? late.length + ' нь хугацаа хэтэрсэн'
            : 'Бүгд хугацаандаа',
        bad: late.length > 0,
        href: '#/requests',
        cta: 'Хуваарилах',
      },
      off.length && {
        key: 'c-light',
        icon: 'bulb',
        n: off.length,
        l: 'гэрэл унтарсан',
        sub: off.map((l) => l.id).join(', '),
        href: '#/map',
        cta: 'Засвар захиалах',
      },
      pendingN() && {
        key: 'c-acc',
        icon: 'users',
        n: pendingN(),
        l: 'айл бүртгэл хүлээж байна',
        sub: accs('resident', ['pending'])
          .slice(0, 3)
          .map((a) => a.b + '-' + a.u + ' · ' + a.name)
          .join(', '),
        act: 'accGo',
        cta: 'Батлах',
      },
      sLow.length && {
        key: 'c-sens',
        icon: 'radio',
        n: sLow.length,
        l: 'мэдрэгчийн цэнэг бага',
        sub: sLow.map((x) => x.id).join(', '),
        href: '#/parking',
        cta: 'Батарей солих',
      },
    ].filter(Boolean);

    const todo = urgent.length + cards.length;
    const d = new Date();
    const hr = d.getHours();
    const hello = hr < 12 ? 'Өглөөний мэнд' : hr < 18 ? 'Өдрийн мэнд' : 'Оройн мэнд';
    const pct = debtors.length ? Math.round((overdue.length / debtors.length) * 100) : 0;

    const pad = (n) => (n < 10 ? '0' + n : String(n));
    const nums = [
      [leaks.length, 'ус алдалт', '#/leak'],
      [open.length, 'нээлттэй хүсэлт', '#/requests'],
      [debtors.length, 'өртэй айл', '#/payments'],
      [Math.round(S.fund().rate * 100) + '%', 'төлбөрөө төлсөн', '#/payments'],
    ];
    // Ландшафт (js/landscape.js) байвал нэвтрэх хуудастай ижил уул, сар, нуур; үгүй бол gradient
    const LAND = typeof window !== 'undefined' && window.SokhScene;
    const SKY = !LAND && typeof window !== 'undefined' && window.SokhSkyline; // js/nav-motion.js
    // Ландшафтын SVG (~1–3 мянган элемент)-ийг HTML-д биш, after()-д нэг л удаа хийнэ: самбар
    // хүсэлт, төлбөр, симуляц бүрт дахин зурагддаг тул SVG-г дахин parse/diff хийвэл
    // render бүр ~100 ms болдог байсан. data-keep → morph дотор нь хүрэхгүй; цаг (өглөө → өдөр)
    // солигдоход data-key өөрчлөгдөж шинээр үүснэ.
    const landPh = LAND && window.SokhPhase ? window.SokhPhase() : '';
    const sky = SKY
      ? Nar.raw(SKY(D.LAYOUT, { w: 560, h: 170, cls: 'hero-sky', id: 'hero-clip', sky: false }))
      : '';

    return html`<div class="dash">
      <header class="${cx('hero', LAND && 'has-land')}">
        ${LAND
          ? html`<div class="hero-land" aria-hidden="true" data-keep data-key="land-${landPh}"></div>`
          : html`<div class="hero-bg" aria-hidden="true">
                <i class="hb1"></i><i class="hb2"></i><i class="hb3"></i>
              </div>
              ${sky}`}
        <div class="hero-txt">
          <span class="hero-k"
            >${WD[d.getDay()]} · ${MN[d.getMonth()]}ын ${d.getDate()} · ${D.LAYOUT.n}</span
          >
          <h2 class="hero-h">${hello}.</h2>
          <p class="hero-p">
            ${todo ? 'Өнөөдөр ' + todo + ' зүйл таныг хүлээж байна' : 'Өнөөдөр бүх зүйл хэвийн'}
          </p>
        </div>
        <nav class="hero-nums" aria-label="Товч тойм">
          ${nums.map(
            ([n, l, h]) =>
              html`<a class="hero-num" href="${h}"
                ><span class="hero-n">${pad(n)}</span><span class="hero-l">${l}</span></a
              >`,
          )}
        </nav>
      </header>

      ${simBar()}

      <div class="d-grid">
        ${urgent.length
          ? html`<section class="d-card d-full" aria-label="Яаралтай">
              ${(ui.urgAll ? urgent : urgent.slice(0, URG_MAX)).map(
                (u, i) =>
                  html`<div class="d-urow" data-key="${u.key}">
                    <span class="d-ic bad">${ic(u.icon, 20)}</span>
                    <div class="d-utext">
                      <span class="d-title"
                        >${u.title}${u.photos
                          ? html` <span class="r-ph" title="Зурагтай — нээж харна уу"
                              >${ic('image', 12)}${u.photos}</span
                            >`
                          : ''}</span
                      >
                      <span class="d-sub">${u.sub}</span>
                    </div>
                    ${i === 0
                      ? html`<button class="d-go acc" data-act="${u.act}" data-arg="${u.arg}">
                          ${u.cta}<i>${ic('arrow-right', 16)}</i>
                        </button>`
                      : html`<button class="d-btn" data-act="${u.act}" data-arg="${u.arg}">
                          ${u.cta}
                        </button>`}
                  </div>`,
              )}
              ${urgent.length > URG_MAX
                ? html`<button
                    class="d-more"
                    data-act="urgAll"
                    aria-expanded="${String(!!ui.urgAll)}"
                  >
                    ${ui.urgAll ? 'Хураах' : 'Бүгдийг харах · +' + (urgent.length - URG_MAX)}
                    ${ic('chevron-down', 16)}
                  </button>`
                : ''}
            </section>`
          : ''}
        ${cards.map(
          (c) =>
            html`<section class="d-card" data-key="${c.key}">
              <div class="d-top">
                <span class="d-ic">${ic(c.icon, 18)}</span>
                ${c.bad ? html`<span class="d-chip bad"><i></i>Яаралтай</span>` : ''}
              </div>
              <div>
                <div class="d-big"><span class="d-n">${nf(c.n)}</span><span>${c.l}</span></div>
                <span class="d-sub">${c.sub}</span>
              </div>
              ${c.act
                ? html`<button class="d-go acc" data-act="${c.act}">
                    ${c.cta}<i>${ic('arrow-right', 16)}</i>
                  </button>`
                : goBtn(c.cta, c.href)}
            </section>`,
        )}

        <div class="d-full d-pair">
          <section class="d-card" aria-label="Төлбөр">
            <div class="d-top">
              <span class="d-ic">${ic('wallet', 18)}</span>
              <span class="d-sub">Өр</span>
            </div>
            ${debtors.length
              ? html`<span class="d-n"
                    ><span class="d-cur">₮</span>${money(debtSum).replace('₮', '')}</span
                  >
                  <div
                    class="d-bar"
                    role="img"
                    aria-label="${nf(debtors.length) +
                    ' өртэй айлын ' +
                    nf(overdue.length) +
                    ' нь 2+ сар хэтэрсэн'}"
                  >
                    <i style="${'width:' + pct + '%'}"></i>
                  </div>
                  <span class="d-sub"
                    >${nf(debtors.length)} айл, үүнээс ${nf(overdue.length)} нь 2+ сар</span
                  >`
              : html`<span class="d-title">Өртэй айл алга</span>`}
            ${goBtn('Жагсаалт ба сануулга', '#/payments')}
          </section>
          ${collectCard()}
        </div>

        ${staffCard(s)}
        ${calm.length
          ? html`<section class="d-card" aria-label="Ус алдалт">
              <div class="d-top">
                <span class="d-ic">${ic('droplet', 18)}</span>
              </div>
              <div>
                <span class="d-title">${calm.length} айлд засвар явж байна</span>
                <p class="d-sub">Танаас юу ч шаардлагагүй</p>
              </div>
              ${goBtn('Явцыг харах', '#/leak')}
            </section>`
          : ''}
      </div>
    </div>`;
  }

  /* ------------------------------ Ус алдалт ------------------------------ */
  const STEPS = [
    'Чип ус илрүүлэв',
    'Айл, сантехникч, доод айлд мэдэгдэв',
    'Айлын хавхлага хаагдав',
    'Сантехникч ажиллаж байна',
    'Засагдаж, хавхлага нээгдэв',
  ];
  const SI = { active: 1, closed: 2, fixing: 3, fixed: 4 };
  const LNAME = {
    active: 'Ус алдаж байна',
    closed: 'Хавхлага хаагдсан',
    fixing: 'Засаж байна',
    fixed: 'Засагдсан',
  };
  const LTONE = { active: 'c-bad', closed: 'c-acc', fixing: 'c-warn', fixed: 'c-ok' };
  function leak() {
    const leaks = st().leaks;
    const open = leaks.filter((x) => x.st !== 'fixed').sort((p, q) => SI[p.st] - SI[q.st]);
    const fb = ui.leakB; // null = бүх байр
    const shown = fb ? open.filter((x) => x.b === fb) : open;
    const act = shown.filter((x) => x.st === 'active');
    const rest = shown.filter((x) => x.st !== 'active');
    const floorOf = (x) => Math.ceil(x.u / BUILDINGS[x.b - 1].per);
    const cntB = (n) => open.filter((x) => x.b === n).length;
    const addr = (x) => x.b + '-р байр, ' + x.u + ' тоот';
    const steps = (x) =>
      html`<div class="d-steps" role="img" aria-label="${SI[x.st] + 1 + '/5 алхам'}">
        ${STEPS.map((l, i) => html`<i class="${i <= SI[x.st] ? 'on' : ''}"></i>`)}
      </div>`;

    return html`<div class="dash">
      <header class="d-head">
        <div>
          <h2 class="d-h1">Ус алдалт</h2>
          <p class="d-h1 d-mu">
            ${act.length
              ? 'Яг одоо ' + act.length + ' айлд ус алдаж байна'
              : shown.length
                ? shown.length + ' айлд засвар явагдаж байна'
                : 'Бүх айл хэвийн'}
          </p>
        </div>
        <div class="flex wrap g2">
          <button class="d-btn" data-act="leakHist">${ic('history', 15)}Түүх</button
          ><button class="d-btn" data-act="demoLeak">Туршилтын алдалт</button>
        </div>
      </header>

      <div class="d-pills" role="tablist" aria-label="Байраар шүүх">
        <button
          role="tab"
          aria-selected="${String(!fb)}"
          class="${cx('d-pill', !fb && 'on')}"
          data-act="leakB"
          data-arg=""
        >
          Бүх байр
        </button>
        ${BN.map(
          (n) =>
            html`<button
              role="tab"
              aria-selected="${String(fb === n)}"
              class="${cx('d-pill', fb === n && 'on')}"
              data-act="leakB"
              data-arg="${n}"
            >
              ${n}-р байр${cntB(n) ? html`<span class="d-pill-n">${cntB(n)}</span>` : ''}
            </button>`,
        )}
      </div>

      <div class="d-grid">
        ${act.length
          ? html`<section class="d-card d-full" aria-label="Яг одоо ус алдаж байна">
              ${act.map(
                (x, i) =>
                  html`<div
                    class="d-urow"
                    data-key="${x.id}"
                    data-f="${x.id}"
                    data-by="${x.by || ''}"
                  >
                    <span class="d-ic bad">${ic('droplet', 20)}</span>
                    <div class="d-utext">
                      <span class="d-tag"
                        >Ус алдаж байна${x.times[0] ? ' · ' + x.times[0] : ''}</span
                      >
                      <span class="d-title">${addr(x)}</span>
                      <span class="d-sub"
                        >${floorOf(x)}-р давхар · ${x.room} · айл, доод айл, сантехникчид
                        мэдэгдсэн</span
                      >
                    </div>
                    ${i === 0
                      ? html`<button class="d-go acc" data-act="closeLeak" data-arg="${x.id}">
                          Хавхлага хаах<i>${ic('arrow-right', 16)}</i>
                        </button>`
                      : html`<button class="d-btn" data-act="closeLeak" data-arg="${x.id}">
                          Хавхлага хаах
                        </button>`}
                  </div>`,
              )}
            </section>`
          : ''}
        ${rest.map(
          (x) =>
            html`<section
              class="d-card"
              data-key="${x.id}"
              data-f="${x.id}"
              data-by="${x.by || ''}"
            >
              <div class="d-top">
                <span class="d-ic">${ic('droplet', 18)}</span>
                <span class="${cx('d-chip', x.st === 'closed' && 'acc')}"
                  ><i></i>${LNAME[x.st]}</span
                >
              </div>
              <div>
                <span class="d-title">${addr(x)}</span>
                <p class="d-sub">${floorOf(x)}-р давхар · ${x.room}</p>
              </div>
              ${steps(x)}
              <div class="d-row">
                <span>${STEPS[SI[x.st]]}</span><span class="num">${x.times[SI[x.st]] || ''}</span>
              </div>
              <button class="d-btn d-self" data-act="call" data-arg="${x.b + '-' + x.u}">
                ${ic('phone', 15)}Айл руу залгах
              </button>
            </section>`,
        )}
        ${shown.length
          ? ''
          : html`<section class="d-card d-full">
              <div class="d-urow">
                <span class="d-ic ok">${ic('ok', 20)}</span>
                <div class="d-utext">
                  <span class="d-title">Ус алдалт алга</span>
                  <span class="d-sub"
                    >Айл бүрийн угаалгын өрөө, гал тогоонд мэдрэгч ажиллаж байна</span
                  >
                </div>
              </div>
            </section>`}
      </div>
    </div>`;
  }
  function leakHistory() {
    const leaks = st().leaks;
    return html`<div class="flex jb ic">
        <div>
          <h2 class="h2">Сүүлийн алдалтууд</h2>
          <p class="muted t12">${leaks.length} бүртгэл</p>
        </div>
        <button class="btn s sq" data-act="__close" aria-label="Хаах">${ic('x', 16)}</button>
      </div>
      <div class="list">
        ${leaks.map(
          (x) =>
            html`<div class="hist-row">
              <b>${x.b}-р байр · ${x.u} тоот</b><span class="muted sm-up">${x.room}</span
              ><span class="${'chip self-start ' + LTONE[x.st]}">${LNAME[x.st]}</span
              ><span class="num faint t12 right sm-up">${x.times[0]}</span>
            </div>`,
        )}
      </div>`;
  }

  /* ------------------------------ 3D map ------------------------------ */
  /** Сонгосон байрны айл бүр: давхар × давхартаа айл, төлбөр / ус алдалтын өнгөөр. Дарвал тэр айл руу */
  const PAY_TONE = ['ok', 'bad', 'warn']; // st: 0 төлсөн, 1 хугацаа хэтэрсэн, 2 энэ сар төлөөгүй
  function unitGrid(B, BU, s) {
    const FL = Math.ceil(B.units / B.per);
    const wet = new Set(s.leaks.filter((x) => x.b === B.n && x.st !== 'fixed').map((x) => x.u));
    const cnt = [0, 0, 0];
    BU.forEach((u) => cnt[u.st]++);
    const rows = [];
    for (let f = FL; f >= 1; f--) {
      const cells = [];
      for (let k = 0; k < B.per; k++) {
        const n = (f - 1) * B.per + k + 1;
        const u = BU[n - 1];
        if (!u) break;
        cells.push(
          html`<button
            class="${cx('mc-u', PAY_TONE[u.st], wet.has(n) && 'wet')}"
            data-act="mcUnit"
            data-arg="${B.n + '-' + n}"
            title="${n + ' тоот · ' + u.owner + (wet.has(n) ? ' · ус алдалт' : '')}"
            aria-label="${n + ' тоот'}"
          ></button>`,
        );
      }
      rows.push(
        html`<div class="mc-row">
          <span class="num">${f}</span>
          <div>${cells}</div>
        </div>`,
      );
    }
    const lg = (cls, label, n) =>
      n
        ? html`<span><i class="${'mc-u ' + cls}"></i>${label} <span class="num">${n}</span></span>`
        : '';
    return html`<div class="mc-units" style="${'--per:' + B.per}">
      <div class="mc-legend">
        ${lg('ok', 'Төлсөн', cnt[0])}${lg('bad', 'Хугацаа хэтэрсэн', cnt[1])}${lg(
          'warn',
          'Энэ сар төлөөгүй',
          cnt[2],
        )}${lg('wet', 'Ус алдалт', wet.size)}
      </div>
      <div class="mc-grid">${rows}</div>
    </div>`;
  }
  function mapView() {
    const s = st();
    const L = s.lights.find((l) => l.id === ui.selL) || s.lights[0];
    const off = s.lights.filter((l) => l.st !== 'on');
    // хамгийн сүүлд асуудал гарсан нь дээрээ (at: server-ийн updated_at / демо горимд эвдэрсэн цаг)
    const offNew = off
      .map((l, i) => [l, Date.parse(l.at) || 0, i])
      .sort((a, b) => b[1] - a[1] || a[2] - b[2])
      .map((x) => x[0]);
    const B = ui.selB != null ? BUILDINGS[ui.selB] : null;
    const BU = B ? S.units[B.n - 1] : [];
    const paid = BU.length ? BU.filter((u) => u.st === 0).length / BU.length : 0;
    const LT = {
      on: ['c-ok', 'Ажиллаж байна'],
      off: ['c-bad', 'Унтарсан'],
      fixing: ['c-warn', 'Засварт'],
    };
    return html`<div class="col g4">
      <section class="card p0 ovh map-box">
        <sokh-scene3d key="complex3d"></sokh-scene3d>
        <div class="map-title">
          <b class="${cx('t24 b9', ui.night && 'night')}">${D.LAYOUT.n}</b>
          <p class="t12 b sm-up" style="color:#7A7365">
            Чирж эргүүлнэ · байр дээр дарж дэлгэрэнгүйг харна
          </p>
        </div>
        <button class="map-night" data-act="night" aria-label="Өдөр / шөнө">
          ${ic(ui.night ? 'moon' : 'sun', 18)}
        </button>
        <div class="map-modes">
          ${[
            ['light', 'Гэрэлтүүлэг'],
            ['pay', 'Төлбөр'],
            ['leak', 'Ус алдалт'],
          ].map(
            ([k, l]) =>
              html`<button class="${ui.mode === k ? 'on' : ''}" data-act="mode" data-arg="${k}">
                ${l}
              </button>`,
          )}
        </div>
        ${B
          ? html`<div class="map-card view-in" role="dialog" aria-label="${B.n + '-р байр'}">
              <div class="flex jb is g3">
                <div class="col">
                  <span class="t20">${B.n}-р байр</span>
                  <span class="muted t13">${B.fl} давхар · ${BU.length} айл</span>
                  <button class="link self-start mt1" data-act="mcB" data-arg="${B.n}">
                    Айлуудын жагсаалт →
                  </button>
                </div>
                <button class="mc-x" data-act="selB" data-arg="" aria-label="Хаах">
                  ${ic('x', 16)}
                </button>
              </div>
              <div class="mc-stats">
                <div>
                  <span class="mc-n num">${Math.round(paid * 100)}%</span
                  ><span class="mc-l">төлсөн</span>
                </div>
                <div>
                  <span class="mc-n num"
                    >${s.reqs.filter((q) => q.b === B.n && q.st < 4).length}</span
                  ><span class="mc-l">хүсэлт</span>
                </div>
                <div>
                  <span class="mc-n num"
                    >${s.leaks.filter((x) => x.b === B.n && x.st !== 'fixed').length}</span
                  ><span class="mc-l">ус алдалт</span>
                </div>
              </div>
              ${unitGrid(B, BU, s)}
            </div>`
          : ''}
      </section>
      <div class="cols c1 md-c2">
        <section class="card p4 col g1">
          <div class="flex jb ib mb1">
            <span class="h2"
              >${off.length ? off.length + ' гэрэл асуудалтай' : 'Бүх гэрэл хэвийн'}</span
            ><span class="muted t12 num"
              >${s.lights.length - off.length}/${s.lights.length} ажиллаж байна</span
            >
          </div>
          ${(ui.lightsAll ? offNew : offNew.slice(0, 3)).map(
            (l) =>
              html`<button
                class="${cx('trow flex ic g2 p2 t13', L.id === l.id && 'acc-soft')}"
                data-act="selL"
                data-arg="${l.id}"
                data-key="${l.id}"
              >
                <span class="num" style="width:40px">${l.id}</span
                ><span class="grow muted">${l.loc}</span
                ><span class="${'chip ' + LT[l.st][0]}">${LT[l.st][1]}</span>
              </button>`,
          )}
          ${offNew.length > 3
            ? html`<button
                class="btn s self-start mt1"
                data-act="lightsAll"
                aria-expanded="${String(!!ui.lightsAll)}"
              >
                ${ui.lightsAll ? 'Хураах' : 'Бүгдийг харуулах (' + offNew.length + ')'}
              </button>`
            : ''}
        </section>
        <section class="card p4 col g3">
          <div class="flex jb ic">
            <span class="th">Сонгосон гэрэл</span
            ><span class="${'chip ' + LT[L.st][0]}">${LT[L.st][1]}</span>
          </div>
          <span class="t24 num">${L.id}</span>
          <p class="t13 muted">${L.loc} · 19:00–07:00</p>
          ${L.st === 'off'
            ? html`<button class="btn p self-start" data-act="fixLight" data-arg="${L.id}">
                Засвар захиалах
              </button>`
            : ''}
          ${L.st === 'on'
            ? html`<button class="btn self-start" data-act="breakLight" data-arg="${L.id}">
                Эвдрэл бүртгэх
              </button>`
            : ''}
          ${L.st === 'fixing' ? html`<p class="warnc t13">Засвар хийгдэж байна</p>` : ''}
        </section>
      </div>
    </div>`;
  }
  function mapAfter(view) {
    const complex = view.querySelector('sokh-scene3d').use((host) =>
      Scenes.complex(host, {
        onSelectB: (i) => set({ selB: i }),
        onSelectLight: (id) => set({ selL: id, selB: null }),
      }),
    );
    complex.update({
      lights: st().lights,
      leaks: st().leaks,
      units: S.units,
      slots: st().slots, // зогсоолын хуудастай sync
      mode: ui.mode,
      night: ui.night,
      selB: ui.selB,
      selLight: ui.selL,
    });
  }

  /* ------------------------------ Санхүү ------------------------------ */
  const MN = [
    '1-р сар',
    '2-р сар',
    '3-р сар',
    '4-р сар',
    '5-р сар',
    '6-р сар',
    '7-р сар',
    '8-р сар',
    '9-р сар',
    '10-р сар',
    '11-р сар',
    '12-р сар',
  ];
  function invoices() {
    const c = st().invoice;
    const now = new Date();
    let next = new Date(now.getFullYear(), now.getMonth(), c.day, Number(c.time.slice(0, 2)));
    if (next <= now)
      next = new Date(now.getFullYear(), now.getMonth() + 1, c.day, Number(c.time.slice(0, 2)));
    const days = Math.ceil((next - now) / 86400000);
    const sum = S.units.flat().reduce((a, u) => a + u.amt, 0);
    const p2 = (n) => String(n).padStart(2, '0');
    const sel = (k, opts, cur, fmt) =>
      html`<select class="inp" data-change="inv" data-k="${k}">
        ${opts.map(
          (o) =>
            html`<option value="${o}" ${String(o) === String(cur) ? Nar.raw('selected') : ''}>
              ${fmt ? fmt(o) : o}
            </option>`,
        )}
      </select>`;
    return html`<div class="cols c1 xl-side" style="--sw:380px">
      <section class="card pad col g4">
        <div class="flex wrap g3 jb is">
          <div>
            <h2 class="h2">Автомат нэхэмжлэл</h2>
            <p class="muted t12 max-xl">
              Сар бүр заасан өдөр бүх айлд апп болон SMS-ээр автоматаар очно.
            </p>
          </div>
          <label class="flex ic g3 t12 b"
            ><span class="muted">${c.auto ? 'Автомат · асаалттай' : 'Унтраалттай'}</span
            >${switchBtn(c.auto, 'invToggle', 'auto', 'Автомат илгээлт')}</label
          >
        </div>
        <div class="${cx('inv-next', !c.auto && 'off')}">
          <div class="cal"><span>${MN[next.getMonth()]}</span><b class="num">${c.day}</b></div>
          <div class="grow" style="min-width:180px">
            <span class="th">Дараагийн илгээлт</span
            ><b class="block t18 num"
              >${next.getFullYear()}/${p2(next.getMonth() + 1)}/${p2(c.day)} · ${c.time}</b
            ><span class="muted t12 num"
              >${nf(S.units.flat().length)} айл · ${money(sum)} · төлөх хугацаа ${c.due} хоног</span
            >
          </div>
          <div class="right">
            <b class="num t24 accc">${c.auto ? days + ' өдөр' : '—'}</b
            ><span class="block muted t12 b">үлдлээ</span>
          </div>
        </div>
        <div class="cols gs c1 sm-c3">
          <label class="field">Сар бүрийн өдөр${sel('day', [1, 5, 10, 15, 20, 25], c.day)}</label>
          <label class="field"
            >Илгээх цаг${sel('time', ['08:00', '09:00', '10:00', '12:00', '18:00'], c.time)}</label
          >
          <label class="field"
            >Төлөх хугацаа${sel('due', [7, 10, 15], c.due, (d) => d + ' хоногийн дотор')}</label
          >
        </div>
        ${[
          ['remBefore', 'Төлөх хугацаа дуусахаас 3 хоногийн өмнө сануулга'],
          ['remAfter', 'Хугацаа хэтэрмэгц өдөр бүр сануулга (3 удаа)'],
          ['remSms', 'Апп мэдэгдэлтэй хамт SMS илгээх'],
        ].map(
          ([k, l]) =>
            html`<div class="flex ic g3 t13 semi">${switchBtn(c[k], 'invToggle', k, l)}${l}</div>`,
        )}
        <div class="bt pt3 col g2">
          <span class="th">Өмнөх автомат илгээлтүүд</span> ${(st().invHist
            ? st().invHist.map((h) => [
                h.at,
                nf(h.n) + ' нэхэмжлэл · ₮' + (h.sum / 1e6).toFixed(1) + 'M',
                Math.round(h.rate * 100) + '% төлсөн',
              ])
            : [
                ['10/01 · 09:00', '1,248 нэхэмжлэл · ₮96.8M', '86% төлсөн'],
                ['09/01 · 09:00', '1,248 нэхэмжлэл · ₮96.2M', '97% төлсөн'],
                ['08/01 · 09:00', '1,246 нэхэмжлэл · ₮95.8M', '99% төлсөн'],
              ]
          ).map(
            (h) =>
              html`<div class="flex wrap ic g3 t13">
                <span class="chip icon s round c-ok" style="width:24px;height:24px"
                  >${ic('check', 13)}</span
                ><b class="num" style="width:112px">${h[0]}</b
                ><span class="muted grow num">${h[1]}</span><b class="num">${h[2]}</b>
              </div>`,
          )}
        </div>
        <button class="link self-start" data-act="runInv">Туршилтаар одоо ажиллуулах →</button>
      </section>
      <aside class="card p0 ovh xl-sticky">
        <div class="inv-head">
          <span class="t12">Нэхэмжлэлийн жишээ</span
          ><b class="block t18">2026 оны 10 сарын СӨХ төлбөр</b>
        </div>
        <div class="p5 col g3 t13">
          ${[
            ['СӨХ-ийн сарын хураамж', 50000],
            ['Лифт', 10000],
            ['Дундын цахилгаан', 5000],
            ['Ус', 12000],
            ['Өмнөх сарын өр', 20000],
          ].map(
            ([l, v]) =>
              html`<div class="flex jb"><span>${l}</span><b class="num">${money(v)}</b></div>`,
          )}
          <div class="inv-sum flex jb ib"><b>Нийт</b><b class="num t24">₮97,000</b></div>
          <p class="faint t12 flex g2">
            ${ic('calendar', 14)}QPay, SocialPay, банкны аппаар төлнө. Төлмөгц eBarimt автоматаар
            очно.
          </p>
        </div>
      </aside>
    </div>`;
  }

  function payments() {
    const s = st();
    const debtors = debtorsOf().sort((a, b) => b.amt + b.prev - (a.amt + a.prev));
    const out = debtors.reduce((a, u) => a + u.amt + u.prev, 0);
    return html`<div class="col g4">
      <section class="card pad flex wrap ie jb g4">
        <div class="col g1">
          <span class="th">Нийт үлдэгдэл</span>
          <span class="num t30">${money(out)}</span>
          <span class="muted t13 num"
            >${nf(debtors.length)} өртэй айл · ${nf(debtors.filter((u) => u.st === 1).length)} нь
            хугацаа хэтэрсэн</span
          >
        </div>
        <div class="col g1 right">
          <span class="th">Өнөөдөр орсон</span>
          <span class="num t20 okc">${money(s.payments.reduce((a, p) => a + p.amt, 0))}</span>
        </div>
      </section>
      ${seg(
        [
          ['debt', 'Өр төлбөр'],
          ['pay', 'Орж ирсэн төлбөр'],
        ],
        ui.payTab,
        'payTab',
      )}
      ${ui.payTab === 'debt'
        ? html`<section class="card pad ovx">
            <div class="tbl" style="min-width:560px">
              <div class="flex wrap jb ic g2 mb2">
                <div>
                  <h2 class="h2">Өртэй айлууд</h2>
                  <p class="muted t12">Их өртэйгээс нь эхэлж харуулав</p>
                </div>
                <button class="btn s p" data-act="remindAll">
                  ${nf(debtors.length)} айлд сануулга илгээх
                </button>
              </div>
              <div class="rows">
                <div class="r head th g-debt">
                  <span>Тоот</span><span>Өмчлөгч</span><span>Төлөв</span
                  ><span class="right">Дүн</span><span></span>
                </div>
                ${debtors.slice(0, 14).map((u) => {
                  const k = u.b + '-' + u.n;
                  return html`<div class="r trow g-debt" data-key="${k}" data-f="">
                    <b class="num">${u.b}-р · ${u.n}</b><span>${u.owner}</span
                    ><span class="${'chip self-start ' + (u.st === 1 ? 'c-bad' : 'c-warn')}"
                      >${u.st === 1 ? 'Хугацаа хэтэрсэн' : 'Төлөөгүй'}</span
                    ><b class="num right">${money(u.amt + u.prev)}</b
                    ><button
                      class="btn s"
                      data-act="remind"
                      data-arg="${k}"
                      ${s.reminded[k] ? Nar.raw('disabled') : ''}
                    >
                      ${s.reminded[k] ? html`${ic('check', 14)}Илгээсэн` : 'Сануулга'}
                    </button>
                  </div>`;
                })}
              </div>
            </div>
          </section>`
        : html`<section class="card pad ovx">
            <div style="min-width:620px">
              <div class="flex jb ic mb2">
                <h2 class="h2">Орж ирсэн төлбөр</h2>
                <span class="chip c-ok"><span class="dot ok pulse2"></span>Шууд</span>
              </div>
              <div class="rows">
                ${s.payments.map(
                  (p) =>
                    html`<div
                      class="r trow g-pay view-in"
                      data-key="${p.inv + p.time}"
                      data-f=""
                      data-date="${Filter.day(p.at || p.time)}"
                    >
                      <span class="num muted">${p.time}</span><b class="num">${p.inv}</b
                      ><span>${p.unit} · ${p.name}</span><span class="muted">${p.ch}</span
                      ><b class="num okc right">+${money(p.amt)}</b
                      ><span class="okc t12" style="justify-self:end">Баталгаажсан</span>
                    </div>`,
                )}
              </div>
            </div>
          </section>`}
    </div>`;
  }

  const REV = [88.2, 90.1, 91.4, 92.0, 94.8, 96.8],
    EXP = [51.2, 50.4, 53.9, 52.1, 54.6, 52.7],
    MM = ['5-р', '6-р', '7-р', '8-р', '9-р', '10-р'];
  const RC = [
    ['СӨХ төлбөр', 87.1],
    ['Зогсоол', 5.8],
    ['Торгууль', 1.5],
    ['Түрээс · бусад', 2.4],
  ];
  const EC = [
    ['Цалин', 21.4],
    ['Цахилгаан', 8.2],
    ['Засвар', 6.8],
    ['Ус', 4.9],
    ['Харуул', 4.1],
    ['Цэвэрлэгээ', 3.6],
    ['Лифт', 2.9],
    ['Бусад', 0.8],
  ];
  function finance() {
    const r = REV[5],
      e = EXP[5];
    const struct = (t, L, cls) => {
      const mx = Math.max(...L.map((x) => x[1]));
      return html`<div class="col g3">
        <span class="${'th ' + cls}">${t}</span>${L.map(
          ([l, v]) =>
            html`<div class="col g1">
              <div class="flex jb t12"><span class="semi">${l}</span><b class="num">₮${v}M</b></div>
              <div class="bar thin">
                <i
                  class="${cls === 'okc' ? 'okbg' : 'badbg'}"
                  style="${'width:' + (v / mx) * 100 + '%'}"
                ></i>
              </div>
            </div>`,
        )}
      </div>`;
    };
    return html`<div class="col g4">
      <div class="cols gs c1 sm-c3">
        <div class="card p5">
          <span class="th">Орлого · 10-р сар</span><b class="block num t30 okc">₮${r}M</b>
        </div>
        <div class="card p5">
          <span class="th">Зарлага · 10-р сар</span><b class="block num t30 badc">₮${e}M</b>
        </div>
        <div class="card p5 acc-card">
          <span class="th">Цэвэр үлдэгдэл</span><b class="block num t30">₮${(r - e).toFixed(1)}M</b>
        </div>
      </div>
      <div class="cols c1 xl-split2">
        <section class="card p5 col g4">
          <div class="flex wrap jb g2">
            <h2 class="h2">Орлого ба зарлага · 6 сар</h2>
            <div class="flex g3 t12 muted">
              <span class="flex ic g1"><i class="lg-sq accbg"></i>Орлого</span
              ><span class="flex ic g1"><i class="lg-sq warnbg"></i>Зарлага</span>
            </div>
          </div>
          <div class="chart">
            ${REV.map(
              (v, i) =>
                html`<div class="chart-col" title="${'₮' + v + 'M / ₮' + EXP[i] + 'M'}">
                  <i class="accbg" style="${'height:' + v + '%'}"></i
                  ><i class="warnbg" style="${'height:' + EXP[i] + '%'}"></i>
                </div>`,
            )}
          </div>
          <div class="chart-x">${MM.map((m) => html`<span>${m} сар</span>`)}</div>
        </section>
        <section class="card p5 cols c1 sm-c2">
          ${struct('Орлогын бүтэц', RC, 'okc')}${struct('Зарлагын бүтэц', EC, 'badc')}
        </section>
      </div>
    </div>`;
  }

  /* ------------------------------ Ил тод тайлан ------------------------------ */
  function report() {
    const s = st();
    const f = S.fund();
    const m = ui.repM;
    const isCur = m === D.CUR_MONTH;
    const L = s.ledger.filter((x) => x.month === m);
    const Wk = s.works.filter((x) => x.month === m);
    const pub = s.reportPub[m];
    const opt = (list, cur) =>
      list.map(
        (c) => html`<option value="${c}" ${c === cur ? Nar.raw('selected') : ''}>${c}</option>`,
      );
    return html`<div class="col g4">
      <div class="flex wrap g3 jb ic">
        <div>
          <h2 class="h2">СӨХ-ийн сан ба ил тод байдал</h2>
          <p class="muted t12">
            Энд оруулсан зарлага, хийсэн ажил бүх оршин суугчид тэр дороо харагдаж, мэдэгдэл очно.
          </p>
        </div>
        <a href="#/payments" class="btn s">${ic('users', 15)}Хэн төлсөн бэ →</a>
      </div>
      <sokh-fund-stats data="${Nar.json(f)}"></sokh-fund-stats>
      <section class="card pad col g2">
        <div class="flex jb ic mb1">
          <h2 class="h2">Энэ сард төлөх зардал</h2>
          <span class="muted t12 num">${money(f.due)} үлдсэн</span>
        </div>
        ${s.obligations.map(
          (o) =>
            html`<div
              class="trow flex ic g3 p2 t13"
              data-key="${o.id}"
              data-f=""
              data-date="${Filter.day(o.due, D.CUR_MONTH)}"
            >
              <span class="${'chip icon s ' + (o.paid ? 'c-ok' : 'c-warn')}"
                >${ic(o.paid ? 'ok' : 'clock', 15)}</span
              >
              <div class="grow">
                <b class="block">${o.t}</b
                ><span class="muted t12">${o.cat} · хугацаа ${o.due}</span>
              </div>
              <b class="num nowrap">${money(o.amt)}</b>
              ${o.paid
                ? html`<span class="chip c-ok">Төлсөн</span>`
                : html`<button class="btn s" data-act="payOb" data-arg="${o.id}">Төлөх</button>`}
            </div>`,
        )}
      </section>
      <div class="flex wrap g2 jb ic">
        ${seg(D.MONTHS, m, 'repM')}
        <div class="flex wrap ic g2">
          ${pub
            ? html`<span class="chip c-ok">${ic('ok', 13)}Нийтлэгдсэн · ${pub}</span>`
            : html`<span class="chip c-warn">Тайлан нийтлээгүй</span>`}
          <button class="btn s" data-act="repPdf" title="Хэвлэх цонхонд «PDF болгон хадгалах»-ыг сонгоно">
            ${ic('file', 15)}PDF татах
          </button>
          <button class="btn s p" data-act="pubReport">
            ${ic('megaphone', 15)}${Report.mLabel(m)}ын тайланг нийтлэх
          </button>
        </div>
      </div>
      <div class="cols c1 xl-split2">
        <section class="card pad col g3">
          <div class="flex jb ic">
            <h2 class="h2">Зарлага · юунд зарцуулав</h2>
            <b class="num badc">−${money(Report.sum(L))}</b>
          </div>
          <sokh-cat-bars data="${Nar.json(L)}"></sokh-cat-bars>
          ${isCur && !ui.expOpen
            ? html`<button class="btn s self-start" data-act="expOpen">
                ${ic('plus', 15)}Зарлага нэмэх
              </button>`
            : ''}
          ${isCur && ui.expOpen
            ? html`<div class="add-box col g2">
                <span class="th">Шинэ зарлага</span>
                <div class="cols gs c1 sm-c2">
                  <label class="field"
                    >Ангилал<select class="inp" data-change="expCat">
                      ${opt(D.EXP_CATS, ui.exp.cat)}
                    </select></label
                  ><label class="field"
                    >Дүн (₮)<input
                      class="inp num"
                      inputmode="numeric"
                      data-in="expAmt"
                      placeholder="1,250,000"
                  /></label>
                </div>
                <label class="field"
                  >Юунд зарцуулсан<input
                    class="inp"
                    data-in="expT"
                    placeholder="Жишээ: 3-р байрны орцны хаалга солив"
                /></label>
                <label class="field"
                  >Хэнд төлсөн<input class="inp" data-in="expV" placeholder="Байгууллагын нэр"
                /></label>
                <div class="flex g2">
                  <button class="btn p" data-act="addExp">Нийтлэх</button
                  ><button class="btn" data-act="expOpen">Болих</button>
                </div>
              </div>`
            : ''}
          <sokh-ledger data="${Nar.json(L)}"></sokh-ledger>
        </section>
        <section class="card pad col g3">
          <div class="flex jb ic">
            <h2 class="h2">Хийсэн ажил</h2>
            <span class="chip c-acc num">${Wk.length} ажил</span>
          </div>
          <p class="muted t12">Ажилтны шийдсэн ажил энд автоматаар нэмэгдэнэ.</p>
          ${isCur && !ui.wkOpen
            ? html`<button class="btn s self-start" data-act="wkOpen">
                ${ic('plus', 15)}Ажил нэмэх
              </button>`
            : ''}
          ${isCur && ui.wkOpen
            ? html`<div class="add-box col g2">
                <span class="th">Хийсэн ажил</span>
                <div class="cols gs c1 sm-c2">
                  <label class="field"
                    >Төрөл<select class="inp" data-change="wkCat">
                      ${opt(D.WORK_CATS, ui.wk.cat)}
                    </select></label
                  ><label class="field"
                    >Хаана<input class="inp" data-in="wkWhere" placeholder="Жишээ: 3-р байр"
                  /></label>
                </div>
                <label class="field"
                  >Юу хийсэн<input
                    class="inp"
                    data-in="wkT"
                    placeholder="Жишээ: Подвалын гэрэлтүүлгийг шинэчилсэн"
                /></label>
                <div class="flex g2">
                  <button class="btn p" data-act="addWork">Нэмэх</button
                  ><button class="btn" data-act="wkOpen">Болих</button>
                </div>
              </div>`
            : ''}
          <sokh-work-timeline data="${Nar.json(Wk)}"></sokh-work-timeline>
        </section>
      </div>
      <section class="card pad col g3">
        <div class="flex wrap jb ic g2">
          <h2 class="h2">Төлбөрийн гүйцэтгэл · байраар</h2>
          <span class="muted t12">Оршин суугчид айлын нэргүйгээр, зөвхөн байрны хувиар харна</span>
        </div>
        <sokh-bld-rates data="${Nar.json(Report.rates(S.units))}"></sokh-bld-rates>
      </section>
    </div>`;
  }
  // маягтын талбаруудыг цэвэрлэнэ (input-ийн утгыг morph өөрчилдөггүй)
  const clearInputs = (prefix) =>
    document.querySelectorAll('[data-in^="' + prefix + '"]').forEach((el) => (el.value = ''));

  /* ------------------------------ Орон сууц ------------------------------ */
  // st: 0 төлсөн · 1 хугацаа хэтэрсэн · 2 энэ сар төлөөгүй
  const U_TONE = ['ok', 'bad', 'warn'];
  const U_NAME = ['Төлсөн', 'Хугацаа хэтэрсэн', 'Энэ сар төлөөгүй'];
  const U_CHIP = ['c-ok', 'c-bad', 'c-warn'];
  function residents() {
    const s = st();
    const L = S.units[ui.b - 1];
    const u = ui.unit ? L[ui.unit - 1] : null;
    const q = ui.q.trim().toLowerCase();
    const found = q
      ? S.units
          .flat()
          .filter(
            (x) =>
              x.owner.toLowerCase().includes(q) ||
              (x.plate || '').toLowerCase().includes(q) ||
              String(x.n) === q,
          )
          .slice(0, 8)
      : [];
    const BB = BUILDINGS[ui.b - 1];
    const nf0 = Math.ceil(BB.units / BB.per);
    const floors = Array.from({ length: nf0 }, (_, i) => nf0 - i);
    const cnt = [0, 0, 0];
    L.forEach((x) => cnt[x.st]++);
    const debtOnly = ui.resF === 'debt';
    const k = u ? ui.b + '-' + u.n : '';
    return html`<div class="cols c1 xl-side" style="--sw:360px">
      <section class="card pad col g4">
        <div class="flex wrap g2 jb ic">
          ${seg(
            BN.map((n) => [n, n + '-р байр']),
            ui.b,
            'resB',
          )}
          <label class="inp-icon search-box"
            >${ic('search', 16)}<input
              class="inp"
              style="height:40px"
              data-in="resQ"
              placeholder="Нэр, тоот, машины дугаар"
              value="${ui.q}"
              aria-label="Айл хайх"
          /></label>
        </div>
        ${found.length
          ? html`<div class="col g1 p2 soft-box">
              ${found.map(
                (x) =>
                  html`<button
                    class="trow flex g2 p2 t13"
                    data-act="pickUnit"
                    data-arg="${x.b + '-' + x.n}"
                  >
                    <span class="num" style="width:64px">${x.b}-${x.n}</span
                    ><span class="grow">${x.owner}</span><span class="num muted">${x.plate}</span>
                  </button>`,
              )}
            </div>`
          : ''}
        <div class="flex wrap g3 jb ic">
          <div class="u-legend">
            ${[1, 2, 0].map(
              (i) =>
                html`<span
                  ><i class="${'u-key ' + U_TONE[i]}"></i>${U_NAME[i]}
                  <span class="num">${cnt[i]}</span></span
                >`,
            )}
          </div>
          ${seg(
            [
              ['all', 'Бүх айл'],
              ['debt', 'Зөвхөн өртэй · ' + (cnt[1] + cnt[2])],
            ],
            debtOnly ? 'debt' : 'all',
            'resF',
          )}
        </div>
        <div class="ovx">
          <div class="${cx('floors', debtOnly && 'debt-only')}" style="${'--per:' + BB.per}">
            ${floors.map(
              (f) =>
                html`<div class="flex ic g2">
                  <span class="fl-n num">${f}</span>
                  <div class="fl-row">
                    ${L.filter((x) => x.floor === f).map(
                      (x) =>
                        html`<button
                          class="${cx('unit', U_TONE[x.st], ui.unit === x.n && 'sel')}"
                          data-act="unit"
                          data-arg="${x.n}"
                          title="${x.n + ' тоот · ' + x.owner + ' · ' + U_NAME[x.st]}"
                          aria-label="${x.n + ' тоот, ' + U_NAME[x.st]}"
                        >
                          ${x.n}
                        </button>`,
                    )}
                  </div>
                </div>`,
            )}
          </div>
        </div>
      </section>
      <aside class="card p5 col g3 xl-sticky">
        ${u
          ? html`<span class="th">${ui.b}-р байр · ${u.floor}-р давхар</span
              ><span class="t24">${u.n} тоот</span>
              <span class="${'chip self-start ' + U_CHIP[u.st]}">${U_NAME[u.st]}</span>
              ${[
                ['Өмчлөгч', u.owner],
                ['Түрээслэгч', u.tenant || '—'],
                ['Утас', u.phone],
                ['Автомашин', u.plate || '—'],
                ['Энэ сарын төлбөр', money(u.amt)],
                ['Өмнөх өр', u.prev ? money(u.prev) : '—'],
              ].map(
                ([k, v]) =>
                  html`<div class="flex jb t13 bb pb2">
                    <span class="muted">${k}</span><span class="num">${v}</span>
                  </div>`,
              )}
              <div class="flex wrap g2 pt2">
                ${u.st
                  ? html`<button
                      class="btn p s grow"
                      data-act="remind"
                      data-arg="${k}"
                      ${s.reminded[k] ? Nar.raw('disabled') : ''}
                    >
                      ${s.reminded[k] ? 'Сануулга илгээсэн' : 'Сануулга илгээх'}
                    </button>`
                  : ''}
                <button class="btn s grow" data-act="call" data-arg="${k}">
                  ${ic('phone', 15)}Залгах
                </button>
              </div>`
          : html`<span class="t15">Айл сонгоно уу</span>
              <p class="muted t13">Тор дээрх тоот дээр дарж дэлгэрэнгүйг харна.</p>`}
      </aside>
    </div>`;
  }

  /* ------------------------------ Ус · дулаан · цахилгаан ------------------------------ */
  // Бүх тоо серверт оруулсан тоолуурын заалтаас (js/meters.js → /api/meters). Демо өгөгдөл байхгүй.
  const PART_ALL = ['cold', 'hot', 'gcal', 'kwh'];
  const PART_LBL = {
    cold: 'Хүйтэн ус (м³)',
    hot: 'Халуун ус (м³)',
    gcal: 'Дулаан (Гкал)',
    kwh: 'Цахилгаан (кВт·ц)',
  };
  const SRC = {
    manual: 'СӨХ',
    resident: 'Оршин суугч',
    device: 'Ухаалаг тоолуур',
    import: 'Импорт',
  };
  const num2 = (v) => (v == null ? '—' : Math.round(v * 1000) / 1000);
  function waterMsg(t, s) {
    return html`<section class="card p5 col g2 ic center">
      ${ic('droplet', 28)}<b class="t18">${t}</b><span class="muted t13">${s}</span>
    </section>`;
  }
  function water() {
    const MI = S.meters();
    if (!MI.online)
      return waterMsg(
        'Сервертэй холбогдоогүй байна',
        'Тоолуурын заалт серверт хадгалагдана. Нэвтэрч орсны дараа энд харагдана.',
      );
    if (!MI.ready)
      return MI.err
        ? waterMsg('Ачаалж чадсангүй', MI.err)
        : waterMsg('Ачаалж байна…', 'Тоолуурын заалтыг серверээс татаж байна');
    const kind = ui.uk;
    const K = D.UTIL[kind];
    const months = D.UTIL.months;
    const m = months.includes(ui.wm) ? ui.wm : months[months.length - 2];
    const W = S.utilBld(kind, ui.wb, m);
    const all = S.utilAll(kind, m);
    const BB = BUILDINGS[ui.wb - 1];
    const nf0 = Math.ceil(BB.units / BB.per);
    const floors = Array.from({ length: nf0 }, (_, i) => nf0 - i);
    const fm = (x, d) => Util.fmt(kind, x, d);
    const q = (t) => {
      if (!W || !W.avg) return 0;
      const x = t / W.avg;
      return x < 0.6 ? 0 : x < 0.85 ? 1 : x < 1.15 ? 2 : x < 1.5 ? 3 : 4;
    };
    const sel = ui.wu && W ? S.util(kind, ui.wb, ui.wu) : null;
    const det = ui.wu ? S.utilDetail(ui.wb, ui.wu) : null;
    const selRow = sel && W && W.rows.find((r) => r.n === ui.wu);
    const part = m === MI.cur;
    const tot = all.reduce(
      (a, x) => ({
        tot: a.tot + x.tot,
        cost: a.cost + x.cost,
        read: a.read + x.read,
        units: a.units + x.units,
      }),
      { tot: 0, cost: 0, read: 0, units: 0 },
    );
    const M = W ? W.month : { tot: 0, cost: 0 };
    return html`<div class="col g4" style="${'--u-c: var(--u-' + kind + ')'}">
      <div class="flex wrap g2 jb ic">
        ${Util.tabs(kind, 'utK')}
        <div class="flex wrap g2 ic">
          ${seg(
            months
              .slice(-3)
              .map((x, i, a) => [x, Util.mLabel(x) + (i === a.length - 1 ? ' · одоо' : '')]),
            m,
            'waterM',
          )}
          <button class="btn s" data-act="mtrImport">${ic('file', 15)}Олноор оруулах</button>
          <button class="btn s" data-act="mtrSet">${ic('coins', 15)}Тариф</button>
        </div>
      </div>
      ${seg(
        BN.map((n) => [n, n + '-р байр']),
        ui.wb,
        'waterB',
      )}
      <div class="cols gs c2 lg-c4">
        <sokh-stat
          label="${ui.wb + '-р байр · ' + K.gen + ' хэрэглээ'}"
          value="${W ? fm(M.tot, 0) : '…'}"
          sub="${K.parts.length > 1 && W
            ? K.parts.map((p) => p.label + ' ' + fm(M[p.k], 0)).join(' · ')
            : Util.mLabel(m)}"
        ></sokh-stat>
        <sokh-stat
          label="${K.label + ' · төлбөр'}"
          value="${W ? money(M.cost) : '…'}"
          sub="${(part ? 'Явагдаж буй сар · ' : Util.mLabel(m) + ' · ') + K.short}"
        ></sokh-stat>
        <sokh-stat
          label="Заалт өгсөн айл"
          value="${W ? W.read + ' / ' + W.units : '…'}"
          sub="${W ? 'Хэрэглээ тооцогдсон ' + W.used + ' айл · дундаж ' + fm(W.avg) : ''}"
          tone="${W && W.read < W.units ? 'warnc' : 'okc'}"
        ></sokh-stat>
        <sokh-stat
          label="Хэт их хэрэглээтэй айл"
          value="${W ? W.high.length : '…'}"
          sub="${'Дунджаас ' + MI.high + '× их · ' + K.high}"
          tone="${W && W.high.length ? 'badc' : 'okc'}"
        ></sokh-stat>
      </div>
      <div class="cols c1 xl-side" style="--sw:380px">
        <div class="col g4">
          <section class="card pad col g3">
            <div class="flex jb ic wrap g2">
              <h2 class="h2">${ui.wb}-р байр · ${K.gen} хэрэглээ сараар</h2>
              ${Util.legend(kind)}
            </div>
            ${W
              ? Util.chart(kind, W.months, { d: 0, sel: m, act: 'waterM' })
              : html`<p class="muted t13">Ачаалж байна…</p>`}
          </section>
          <section class="card pad col g3">
            <div class="flex jb ic wrap g2">
              <h2 class="h2">Айл бүрийн ${K.gen} хэрэглээ · ${Util.mLabel(m)}</h2>
              <div class="flex ic g1 t12 muted">
                Бага${[0, 1, 2, 3, 4].map((i) => html`<i class="${'w-sw wq' + i}"></i>`)}Их
                <i class="w-sw wq0 whigh" style="margin-left:8px"></i>Хэт их
                <i class="w-sw wnone" style="margin-left:8px"></i>Заалтгүй
              </div>
            </div>
            ${!W
              ? html`<p class="muted t13">Ачаалж байна…</p>`
              : html`<div class="ovx">
                    <div class="floors" style="${'--per:' + BB.per}">
                      ${floors.map(
                        (f) =>
                          html`<div class="flex ic g2">
                            <span class="fl-n num">${f}</span>
                            <div class="fl-row">
                              ${W.rows
                                .filter((r) => Math.ceil(r.n / BB.per) === f)
                                .map(
                                  (r) =>
                                    html`<button
                                      class="${cx(
                                        'unit',
                                        r.has ? 'wq' + q(r.tot) : 'wnone',
                                        r.high && 'whigh',
                                        ui.wu === r.n && 'sel',
                                      )}"
                                      data-act="waterU"
                                      data-arg="${r.n}"
                                      title="${r.n +
                                      ' тоот · ' +
                                      (r.has
                                        ? fm(r.tot) + ' · ' + money(r.cost)
                                        : r.read
                                          ? 'анхны заалт'
                                          : 'заалт оруулаагүй')}"
                                    >
                                      ${r.n}
                                    </button>`,
                                )}
                            </div>
                          </div>`,
                      )}
                    </div>
                  </div>
                  ${W.used
                    ? ''
                    : html`<p class="muted t13 soft-box p3">
                        ${Util.mLabel(m)}-д ${K.gen} хэрэглээ тооцогдоогүй байна. Хэрэглээ гарахын
                        тулд тухайн сар болон өмнөх сарын заалт хоёулаа оруулагдсан байх ёстой.
                      </p>`}`}
          </section>
          <section class="card pad col g2">
            <h2 class="h2 mb2">Хотхон · байраар (${K.label}, ${Util.mLabel(m)})</h2>
            <div class="flex g2 py2 t12 b muted">
              <span class="grow">Байр</span><span class="w-td">Заалт</span
              ><span class="w-td">Нийт</span><span class="w-td">Айлын дундаж</span
              ><span class="w-td">Төлбөр</span><span class="w-td">Хэт их</span>
            </div>
            ${all.map(
              (x) =>
                html`<button
                  class="${cx('trow flex g2 p2 t13', x.b === ui.wb && 'soft-box')}"
                  data-key="${'wb' + x.b}"
                  data-act="waterB"
                  data-arg="${x.b}"
                >
                  <b class="grow" style="text-align:left">${x.b}-р байр</b
                  ><span class="${cx('w-td num', x.read < x.units && 'warnc')}"
                    >${x.read}/${x.units}</span
                  ><span class="w-td num">${fm(x.tot, 0)}</span
                  ><span class="w-td num">${fm(x.avg)}</span><b class="w-td num">${money(x.cost)}</b
                  ><span class="${cx('w-td num b', x.high ? 'badc' : 'muted')}"
                    >${x.high == null ? '—' : x.high}</span
                  >
                </button>`,
            )}
            <div class="flex g2 p2 t13 bt">
              <b class="grow">Нийт</b><span class="w-td num">${tot.read}/${tot.units}</span
              ><span class="w-td num">${fm(tot.tot, 0)}</span><span class="w-td"></span
              ><b class="w-td num">${money(tot.cost)}</b><span class="w-td"></span>
            </div>
          </section>
        </div>
        <aside class="col g4 xl-sticky">
          <section class="card p5 col g3">
            ${!ui.wu
              ? html`<p class="muted">
                  Айлын хэрэглээг харах, заалт оруулахын тулд тоот сонгоно уу
                </p>`
              : !sel
                ? html`<p class="muted">Ачаалж байна…</p>`
                : html`<span class="th"
                      >${ui.wb}-р байр · ${Math.ceil(ui.wu / BB.per)}-р давхар</span
                    ><b class="t24">${ui.wu} тоот</b>
                    ${selRow && selRow.high
                      ? html`<span class="chip c-bad self-start"
                          >${ic('alert', 13)}Хэт их хэрэглээ · ${K.high}</span
                        >`
                      : selRow && selRow.has
                        ? html`<span class="chip c-ok self-start">${ic('ok', 13)}Хэвийн</span>`
                        : html`<span class="chip c-mute self-start"
                            >${Util.mLabel(m)} · хэрэглээ тооцогдоогүй</span
                          >`}
                    ${[['Өмчлөгч', (selRow && selRow.owner) || '—']]
                      .concat(
                        selRow && selRow.has
                          ? K.parts
                              .map((p) => [
                                Util.mLabel(m) + ' · ' + p.label.toLowerCase(),
                                fm(selRow[p.k], 2),
                              ])
                              .concat([[Util.mLabel(m) + ' · төлбөр', money(selRow.cost)]])
                          : [],
                        K.parts.map((p) => [
                          'Сүүлийн заалт' +
                            (K.parts.length > 1 ? ' · ' + p.label.toLowerCase() : ''),
                          sel.meter[p.k] == null
                            ? '—'
                            : num2(sel.meter[p.k]) + ' (' + Util.mLabel(sel.lastAt[p.k].m) + ')',
                        ]),
                      )
                      .map(
                        ([k, v]) =>
                          html`<div class="flex jb t13 bb pb2">
                            <span class="muted">${k}</span><b class="num">${v}</b>
                          </div>`,
                      )}
                    ${Util.legend(kind)} ${Util.chart(kind, sel.hist, { sel: m })}
                    <div class="add-box col g2">
                      <span class="th">Заалт оруулах · ${Util.mLabel(m)}</span>
                      <div class="cols gs c2">
                        ${PART_ALL.map(
                          (k) =>
                            html`<label class="field"
                              >${PART_LBL[k]}<input
                                class="inp num"
                                inputmode="decimal"
                                data-in="mtrIn"
                                data-k="${k}"
                                data-key="${'mi' + ui.wb + '-' + ui.wu + k + m}"
                                placeholder="${det && det.last && det.last[k]
                                  ? String(det.last[k].v)
                                  : '0'}"
                            /></label>`,
                        )}
                      </div>
                      <button class="btn p self-start" data-act="mtrSave">
                        ${ic('ok', 15)}Хадгалах
                      </button>
                      <span class="faint t12"
                        >Хоосон талбарыг алгасна. Өмнөх сарын заалтаас бага байж болохгүй.</span
                      >
                    </div>
                    ${selRow && selRow.high
                      ? html`<button
                          class="btn"
                          data-act="task"
                          data-arg="${K.worker +
                          ' · ' +
                          ui.wb +
                          '-р байр ' +
                          ui.wu +
                          ' тоот · ' +
                          K.gen +
                          ' хэрэглээ шалгах'}"
                        >
                          ${ic('wrench', 15)}${K.worker} илгээх
                        </button>`
                      : ''}
                    ${det && det.readings && det.readings.length
                      ? html`<div class="col g1 t12">
                          <span class="th">Заалтын түүх</span>
                          ${det.readings.slice(0, 10).map(
                            (r) =>
                              html`<div
                                class="flex jb g2 bb pb1"
                                data-key="${'rh' + r.month + r.part}"
                              >
                                <span class="muted"
                                  >${Util.mLabel(r.month)} · ${PART_LBL[r.part]}</span
                                ><span
                                  ><b class="num">${num2(r.value)}</b>
                                  <span class="faint"
                                    >·
                                    ${SRC[r.source] || r.source}${r.by_name && r.source !== 'device'
                                      ? ' · ' + r.by_name
                                      : ''}</span
                                  ></span
                                >
                              </div>`,
                          )}
                        </div>`
                      : ''}`}
          </section>
          <section class="card p4 col g2">
            <span class="th">Хэт их хэрэглээтэй айл · ${ui.wb}-р байр</span>
            ${W && W.high.length
              ? W.high.map(
                  (r) =>
                    html`<button
                      class="trow flex jb ic p2 t13"
                      data-act="waterU"
                      data-arg="${r.n}"
                      data-key="${'wh' + r.n}"
                    >
                      <b class="num">${r.n} тоот</b
                      ><span class="num badc b"
                        >${fm(r.tot)} · ${Math.round((r.tot / W.avg) * 10) / 10}×</span
                      >
                    </button>`,
                )
              : html`<span class="muted t13"
                  >${W && W.used ? 'Бүх айл хэвийн' : 'Хэрэглээ тооцогдоогүй'}</span
                >`}
          </section>
        </aside>
      </div>
    </div>`;
  }

  /** CSV / Excel-ээс хуулсан мөрүүд: байр, тоот, хүйтэн, халуун, дулаан, цахилгаан */
  function parseCsv(text) {
    const rows = [];
    const lines = []; // rows[i] → textarea-ийн мөрийн дугаар
    const bad = [];
    String(text || '')
      .split(/\r?\n/)
      .forEach((line, i) => {
        const c = line.split(/[,;\t]/).map((x) => x.trim());
        if (!c.join('')) return;
        if (!/^\d+$/.test(c[0] || '') || !/^\d+$/.test(c[1] || '')) {
          if (i > 0) bad.push(i + 1);
          return; // толгой мөр
        }
        const r = { b: Number(c[0]), n: Number(c[1]) };
        PART_ALL.forEach((k, j) => {
          if (c[j + 2] !== undefined && c[j + 2] !== '') r[k] = c[j + 2];
        });
        rows.push(r);
        lines.push(i + 1);
      });
    return { rows, lines, bad };
  }
  function meterImport() {
    const I = ui.imp;
    const months = D.UTIL.months.slice(-3);
    const P = parseCsv(I.text);
    return html`<div class="flex jb ic">
        <div>
          <h2 class="h2">Тоолуурын заалт олноор оруулах</h2>
          <p class="muted t12">Excel / Google Sheets-ээс хуулж буулгаж болно</p>
        </div>
        <button class="btn s sq" data-act="__close" aria-label="Хаах">${ic('x', 16)}</button>
      </div>
      <div class="col g3">
        ${seg(
          months.map((x) => [x, Util.mLabel(x)]),
          I.month,
          'impM',
        )}
        <p class="t12 muted">
          Мөр бүр: <b>байр, тоот, хүйтэн ус, халуун ус, дулаан, цахилгаан</b> (таслал, цэг таслал
          эсвэл tab-аар). Байхгүй баганыг хоосон үлдээнэ. Жишээ:
          <span class="num">5,34,128.4,61.2,,10450</span>
        </p>
        <textarea
          class="inp w-csv"
          data-in="impText"
          placeholder="байр,тоот,хүйтэн,халуун,дулаан,цахилгаан
5,1,128.4,61.2,32.10,10450
5,2,98.0,40.5,,8820"
        >
${I.text}</textarea
        >
        <span class="t13"
          ><b class="num">${P.rows.length}</b> мөр
          уншигдлаа${P.bad.length
            ? html` · <span class="warnc">буруу мөр: ${P.bad.slice(0, 10).join(', ')}</span>`
            : ''}</span
        >
        <button class="btn p self-start" data-act="impRun">
          ${ic('file', 15)}${Util.mLabel(I.month)}ын заалт хадгалах
        </button>
        ${I.res
          ? html`<div class="soft-box p3 col g1 t12">
              <b>${I.res.msg}</b>
              ${(I.res.errors || [])
                .slice(0, 30)
                .map((e) => html`<span class="badc">${e.row}-р мөр · ${e.msg}</span>`)}
            </div>`
          : ''}
      </div>`;
  }
  function meterSettings() {
    const MI = S.meters();
    const T = MI.tariffs;
    return html`<div class="flex jb ic">
        <div>
          <h2 class="h2">Тариф ба тохиргоо</h2>
          <p class="muted t12">Ус · дулаан · цахилгаан</p>
        </div>
        <button class="btn s sq" data-act="__close" aria-label="Хаах">${ic('x', 16)}</button>
      </div>
      <div class="col g3">
        <div class="cols gs c2">
          ${[
            ['cold', 'Хүйтэн ус · ₮/м³'],
            ['hot', 'Халуун ус · ₮/м³'],
            ['gcal', 'Дулаан · ₮/Гкал'],
            ['kwh', 'Цахилгаан · ₮/кВт·ц'],
          ].map(
            ([k, l]) =>
              html`<label class="field"
                >${l}<input
                  class="inp num"
                  inputmode="decimal"
                  data-in="setT"
                  data-k="${k}"
                  placeholder="${String(T[k])}"
              /></label>`,
          )}
          <label class="field"
            >«Хэт их» босго (дунджаас ×)<input
              class="inp num"
              inputmode="decimal"
              data-in="setT"
              data-k="high"
              placeholder="${String(MI.high)}"
          /></label>
        </div>
        <div class="flex ic g3 t13 semi">
          ${switchBtn(MI.billWater, 'utTog', 'billWater')}Өмнөх сарын усны хэрэглээг СӨХ-ийн
          нэхэмжлэлд оруулах
        </div>
        <div class="flex ic g3 t13 semi">
          ${switchBtn(MI.residentSubmit, 'utTog', 'residentSubmit')}Оршин суугч заалтаа апп-аар
          илгээж болно
        </div>
        <button class="btn p self-start" data-act="setSave">${ic('ok', 15)}Хадгалах</button>
      </div>`;
  }

  /* ------------------------------ Зогсоол ------------------------------ */
  const SL = ['Сул', 'Эзэмшсэн', 'Зочин · түр', 'Захиалсан'];
  const SLT = ['c-ok', 'c-mute', 'c-warn', 'c-acc'];
  function parking() {
    const nP = Layout.slots(D.LAYOUT),
      nG = D.LAYOUT.garage;
    if (!nG) ui.zone = 'p';
    const z = st().slots.filter((s) => s.zone === ui.zone);
    const n = (k) => z.filter((s) => s.st === k).length;
    const cur = ui.selSlot ? st().slots.find((s) => s.id === ui.selSlot) : null;
    const rent = S.rentIncome();
    return html`<div class="col g4">
      <div class="flex wrap g2 jb ic">
        ${seg(
          [
            ['p', 'Гадна зогсоол · ' + nP + ' байр'],
            nG ? ['g', 'Газар доорх гараж · ' + nG + ' байр'] : null,
          ].filter(Boolean),
          ui.zone,
          'zone',
        )}
        <div class="flex wrap g2">
          <span class="chip lg c-ok">Сул · <span class="num">${n(0)}</span></span
          ><span class="chip lg c-mute">Эзэмшсэн · <span class="num">${n(1)}</span></span>
          ${z.some((s) => s.sens !== 'ok')
            ? html`<span class="chip lg c-bad"
                >Мэдрэгч асуудалтай · ${z.filter((s) => s.sens !== 'ok').length}</span
              >`
            : ''}
        </div>
      </div>
      <div class="cols c1 xl-side" style="--sw:320px">
        <section class="card p0 ovh park-box">
          <sokh-scene3d key="${'park-' + ui.zone}"></sokh-scene3d>
          <div class="map-title">
            <b class="t20 b9">${ui.zone === 'p' ? 'Гадна зогсоол' : 'Газар доорх гараж'}</b>
          </div>
        </section>
        <section class="card p4 col g3">
          <span class="th">Сонгосон зогсоол</span>
          ${cur
            ? html`<b class="t30 num">${cur.id}</b
                ><span class="${'chip self-start ' + SLT[cur.st]}">${SL[cur.st]}</span> ${[
                  ['Машин', cur.plate || '—'],
                  ['Айл', cur.unit || (cur.st === 2 ? 'Зочин' : '—')],
                  [
                    'Мэдрэгч',
                    cur.sens === 'off'
                      ? 'Холбогдохгүй'
                      : cur.sens === 'low'
                        ? 'Цэнэг ' + cur.bat + '%'
                        : 'Онлайн',
                  ],
                ].map(
                  ([k, v]) =>
                    html`<div class="flex jb t13">
                      <span class="muted">${k}</span><b class="num">${v}</b>
                    </div>`,
                )}
                <div class="soft-box p3 col g2">
                  <span class="th">Айлд түрээслүүлэх</span>
                  ${cur.own
                    ? html`<div class="flex jb t13">
                          <span class="muted">Түрээслэгч</span
                          ><b class="num">${cur.own.replace('-', '-р байр ')} тоот</b>
                        </div>
                        <div class="flex jb t13">
                          <span class="muted">Сарын төлбөр</span
                          ><b class="num">${money(cur.fee || 0)}</b>
                        </div>
                        <button class="btn s" data-act="slotUnassign" data-arg="${cur.id}">
                          Хуваарилалт цуцлах
                        </button>`
                    : html`<div class="cols gs c2">
                          <label class="field"
                            >Айл (байр-тоот)<input
                              class="inp num"
                              data-in="asgU"
                              placeholder="5-34"
                              value="${ui.asg.u}"
                          /></label>
                          <label class="field"
                            >Сарын төлбөр ₮<input
                              class="inp num"
                              inputmode="numeric"
                              data-in="asgF"
                              value="${ui.asg.f}"
                          /></label>
                        </div>
                        <button class="btn p s" data-act="slotAssign" data-arg="${cur.id}">
                          ${ic('check', 14)}Хуваарилах
                        </button>`}
                </div>`
            : html`<p class="muted t13">Зураг дээрх зогсоол дээр дарж сонгоно уу.</p>`}
          <p class="muted t12 bt pt3">
            Түрээс · ${rent.n} зогсоол · <span class="num">${money(rent.sum)}</span> / сар
          </p>
        </section>
      </div>
    </div>`;
  }
  function parkAfter(view) {
    const k = ui.zone;
    // zone бүр өөрийн key-тэй тул гадна зогсоол, гараж тус тусдаа 3D үзэгдэлтэй
    view
      .querySelector('sokh-scene3d')
      .use((host) =>
        Scenes.parking(host, {
          zone: k,
          onPick: (s) => set({ selSlot: s.id }),
        }),
      )
      .update({ slots: st().slots, selected: ui.selSlot });
  }

  /* ------------------------------ Хүсэлт ------------------------------ */
  // Өгөгдөл 5 төлөвтэй хэвээр (REQ_STATUS), харин админд 3 таб л харагдана:
  // Шинэ (0) · Явагдаж буй (1–3) · Дууссан (4)
  // «Архив» таб нь /api/requests?scope=closed-оос (хаагдсан бүх хүсэлт, хайлттай) — js/requests-ui.js
  const REQ_TABS = [
    ['new', 'Шинэ', (q) => q.st === 0],
    ['run', 'Явагдаж буй', (q) => q.st > 0 && q.st < 4],
    ['done', 'Дууссан', (q) => q.st === 4 && !q.closed],
    ['arc', 'Архив', () => false],
  ];
  const RUN_NAME = ['', 'Хүлээн авсан', 'Хийгдэж байна', 'Оршин суугч шалгаж байна', 'Дууссан'];
  const SLA_OPTS = [15, 30, 60, 120];
  const slaName = (m) => (m < 60 ? m + ' минут' : m / 60 + ' цаг');
  // Хүний хэлээр хугацаа: «Дөнгөж сая», «12 мин», «3 цаг», «2 өдөр»
  const since = (ms) => {
    const m = Math.floor(ms / 60000);
    if (m < 1) return 'Дөнгөж сая';
    if (m < 60) return m + ' мин';
    const h = Math.floor(m / 60);
    return h < 24 ? h + ' цаг' : Math.floor(h / 24) + ' өдөр';
  };
  const reqAddr = (q) => (q.u ? q.b + '-р байр, ' + q.u + ' тоот' : q.b + '-р байр, нийтийн');
  const PRIO_W = { high: 0, med: 1, low: 2 };

  function requests() {
    const s = st();
    const now = Date.now();
    const late = (q) => q.st <= 1 && now - q.stAt >= ui.sla * 60000;
    const tab = REQ_TABS.find((t) => t[0] === ui.reqTab) || REQ_TABS[0];
    const cnt = (t) => s.reqs.filter(t[2]).length;
    const lateN = s.reqs.filter(late).length;
    const list = s.reqs
      .filter(tab[2])
      .sort((p, q) =>
        tab[0] === 'done'
          ? q.stAt - p.stAt
          : late(q) - late(p) || (PRIO_W[p.p] ?? 1) - (PRIO_W[q.p] ?? 1) || p.stAt - q.stAt,
      );
    const nNew = cnt(REQ_TABS[0]);

    const row = (q) => {
      const hot = late(q);
      const right =
        tab[0] === 'new'
          ? html`<span class="r-go">Хуваарилах</span>`
          : html`<span class="r-who">${q.by || 'Хариуцагчгүй'}</span>`;
      const on = ReqUI.expanded(q.id);
      return html`<div
        class="${cx('r-acc', on && 'open')}"
        data-key="${q.id}"
        data-f="${q.id + ' ' + (q.desc || '')}"
        data-date="${Filter.day(q.createdAt)}"
        data-by="${q.by || ''}"
      >
        <button
          class="${cx('r-row', hot && 'late')}"
          data-act="reqToggle"
          data-arg="${q.id}"
          aria-expanded="${String(!!on)}"
        >
          <span class="${cx('r-dot', q.p === 'high' && 'hi')}" aria-hidden="true"></span>
          <span class="r-main">
            <span class="r-title">${q.title}</span>
            <span class="r-sub"
              >${reqAddr(q)} ·
              ${q.cat}${tab[0] === 'run' ? ' · ' + RUN_NAME[q.st] : ''}${q.p === 'high'
                ? html` · <span class="r-hi">Яаралтай</span>`
                : ''}</span
            >
          </span>
          <span class="r-time"
            >${q.photos ? html`<span class="r-ph">${ic('image', 12)}${q.photos}</span>` : ''}${hot
              ? 'Хугацаа хэтэрсэн · '
              : ''}${tab[0] === 'done' ? since(now - q.stAt) + ' өмнө' : since(now - q.stAt)}</span
          >
          ${right}
          <span class="rq-chev" aria-hidden="true">${ic('chevron-down', 16)}</span>
        </button>
        ${ReqUI.panel(q.id)}
      </div>`;
    };

    return html`<div class="dash">
      <header class="d-head">
        <div>
          <h2 class="d-h1">Хүсэлт</h2>
          <p class="d-h1 d-mu">
            ${lateN
              ? lateN + ' хүсэлт удаж байна'
              : nNew
                ? nNew + ' хүсэлт хариуцагч хүлээж байна'
                : 'Бүх хүсэлт хариуцагчтай'}
          </p>
        </div>
        <button
          class="d-btn"
          data-act="slaNext"
          title="Энэ хугацаанд хүлээж авахгүй бол ажилтнуудад сануулга очно"
        >
          ${ic('history', 15)}Хүлээн авах хугацаа: ${slaName(ui.sla)}
        </button>
      </header>

      <div class="d-pills" role="tablist" aria-label="Хүсэлтийн төлөв">
        ${REQ_TABS.map((t) => {
          const n = cnt(t);
          const on = t === tab;
          return html`<button
            role="tab"
            aria-selected="${String(!!on)}"
            class="${cx('d-pill', on && 'on')}"
            data-act="reqTab"
            data-arg="${t[0]}"
          >
            ${t[0] === 'arc' ? ic('archive', 14) : ''}${t[1]}${t[0] === 'done' || t[0] === 'arc'
              ? ''
              : n
                ? html`<span class="${cx('r-n', t[0] === 'new' && 'hot')}">${n}</span>`
                : ''}
          </button>`;
        })}
      </div>

      ${tab[0] === 'arc'
        ? html`<section class="d-card p4">
            ${ReqUI.archive({
              scope: 'closed',
              title: 'Хаагдсан хүсэлтүүд',
              intro:
                'Хаагдсан (дууссан, цуцалсан) бүх хүсэлт. Дарж дэлгэрэнгүй, өмнө ба дараах зургийг харна.',
            })}
          </section>`
        : list.length
          ? html`<section class="d-card r-list" aria-label="${tab[1]}">${list.map(row)}</section>`
          : html`<section class="d-card r-empty">
              <span class="d-ic ok">${ic('check', 20)}</span>
              <span class="d-sub"
                >${tab[0] === 'new'
                  ? 'Шинэ хүсэлт алга. Бүгд хариуцагчтай.'
                  : tab[0] === 'run'
                    ? 'Одоогоор хийгдэж буй ажил алга.'
                    : 'Хаагдаагүй дууссан хүсэлт алга. Хаагдсан хүсэлтүүд «Архив»-т.'}</span
              >
            </section>`}
    </div>`;
  }
  /** Хүсэлтийн дэлгэрэнгүй (js/requests-ui.js) доторх админы хэсэг: төлөв солих, ажилтан оноох */
  function reqExtra(d) {
    const q = st().reqs.find((x) => x.id === d.code);
    if (!q) return '';
    const pool = st().staff.filter((s) => s.on !== false && (s.cats || [s.cat]).includes(q.cat));
    const list = (pool.length ? pool : st().staff).slice(0, 5);
    return html`<div class="col g1">
        <span class="th">Төлөв</span>
        <div class="flex wrap g1">
          ${RUN_NAME.map((l, i) => (i ? l : 'Шинэ')).map(
            (l, i) =>
              html`<button
                class="${cx('d-pill r-st', q.st === i && 'on')}"
                data-act="reqSt"
                data-arg="${q.id + ':' + i}"
                ${i === 0 || q.st === 4 ? Nar.raw('disabled') : ''}
              >
                ${l}
              </button>`,
          )}
        </div>
        ${q.st === 4
          ? html`<span class="faint t12"
              >Шийдэгдсэн хүсэлтийг доорх «Хаах»-аар архивт шилжүүлнэ.</span
            >`
          : ''}
      </div>
      ${q.st < 4
        ? html`<div class="col g1">
            <span class="th">Ажилтан оноох</span>
            ${list.length
              ? list.map(
                  (s) =>
                    html`<button
                      class="${cx('trow flex ic g3 p2 t13', q.by === s.n && 'acc-soft')}"
                      data-act="assign"
                      data-arg="${q.id + ':' + s.n}"
                    >
                      <span class="avatar soft">${(s.n.split(' ')[1] || s.n).slice(0, 2)}</span
                      ><span class="grow"
                        ><b>${s.n}</b
                        ><span class="block muted t12"
                          >${s.role} · ${s.on ? 'Ээлжинд' : 'Амралттай'}</span
                        ></span
                      >${q.by === s.n ? html`<span class="chip c-acc">Хариуцсан</span>` : ''}
                    </button>`,
                )
              : html`<span class="faint t13">Ажилтан бүртгэгдээгүй байна.</span>`}
          </div>`
        : ''}`;
  }

  function staffView() {
    const s = st();
    return html`<div class="cols gs c1 sm-c2 lg-c3 xl-c4">
      ${s.staff.map((p) => {
        const mine = s.reqs.filter((q) => q.by === p.n && q.st < 4);
        return html`<section
          class="card p4 col g3"
          data-key="${p.id}"
          data-f="${p.id}"
          data-by="${p.n}"
        >
          <div class="flex ic g3">
            <span class="avatar"
              >${(p.n.split(' ')[1] || p.n).slice(0, 2)}<i class="${cx('on', !p.on && 'off')}"></i
            ></span>
            <div class="grow">
              <b class="block trunc">${p.n}</b><span class="muted t12">${p.role} · ${p.id}</span>
            </div>
          </div>
          <div class="cols gs c3 center">
            <div class="mini"><b class="num block">${mine.length}</b><span>Идэвхтэй</span></div>
            <div class="mini"><b class="num block">${p.done}</b><span>Энэ сар</span></div>
            <div class="mini">
              <b class="num flex ic jc g1"
                >${p.rating.toFixed(1)}<span class="star">${ic('star', 12)}</span></b
              ><span>Үнэлгээ</span>
            </div>
          </div>
          ${mine[0]
            ? html`<p class="t12 muted trunc">
                Одоо: <b style="color:var(--ink)">${mine[0].title}</b>
              </p>`
            : ''}
        </section>`;
      })}
    </div>`;
  }

  /* ------------------------------ Бүртгэл ------------------------------ */
  // Оршин суугч өөрөө хүсэлт илгээнэ → энд батлах / татгалзах. Ажилтныг зөвхөн админ үүсгэнэ.
  const accs = (role, st) =>
    ui.acc.list.filter((a) => a.role === role && (!st || st.includes(a.status)));
  const pendingN = () => accs('resident', ['pending']).length;
  function loadAccounts() {
    return Api.accounts.list().then((r) => {
      if (!r.ok) return;
      const before = pendingN();
      ui.acc.list = r.list.sort((a, b) => b.at - a.at);
      if (pendingN() > before && before >= 0 && loadAccounts.done)
        S.toast('Шинэ бүртгэлийн хүсэлт', pendingN() + ' хүсэлт хүлээгдэж байна', 'acc');
      loadAccounts.done = true;
      Shell.refresh(['ui', 'nav']);
    });
  }
  const ACC_ST = {
    pending: ['c-warn', 'Хүлээгдэж байна'],
    active: ['c-ok', 'Идэвхтэй'],
    rejected: ['c-bad', 'Татгалзсан'],
    disabled: ['c-mute', 'Идэвхгүй'],
  };
  const stChip = (a) =>
    html`<span class="${'chip self-start ' + ACC_ST[a.status][0]}">${ACC_ST[a.status][1]}</span>`;
  const when = (t) =>
    Date.now() - t < 86400000 ? ago(Date.now() - t) + ' өмнө' : new Date(t).toLocaleDateString();
  const accFld = (label, k, o = {}) =>
    html`<label class="field"
      >${label}<input
        class="inp"
        data-in="accF"
        data-k="${k}"
        value="${ui.acc.f[k] || ''}"
        type="${o.type || 'text'}"
        placeholder="${o.ph || ''}"
        inputmode="${o.mode || 'text'}"
        autocomplete="off"
    /></label>`;

  function pendingList() {
    const list = accs('resident', ['pending']);
    if (!list.length)
      return html`<div class="card p5 empty">
        ${ic('inbox', 26)}
        <b>Хүлээгдэж буй хүсэлт алга</b>
        <span class="muted t13">Оршин суугч бүртгүүлэх хүсэлт илгээхэд энд гарна.</span>
      </div>`;
    const taken = accs('resident', ['active']);
    return html`<div class="cols gs c1 lg-c2">
      ${list.map((a) => {
        const dup = taken.find((x) => x.b === a.b && x.u === a.u);
        return html`<section
          class="card p4 col g3"
          data-key="${a.id}"
          data-f="${a.phone || ''}"
          data-date="${Filter.day(a.at)}"
        >
          <div class="flex ic g3">
            <span class="avatar">${a.name.slice(0, 2)}</span>
            <div class="grow col">
              <b class="trunc">${a.name}</b
              ><span class="muted t12 num">${a.b}-р байр · ${a.u} тоот · ${a.fam} хүн</span>
            </div>
            <span class="faint t11 num">${when(a.at)}</span>
          </div>
          <div class="flex ic g2 wrap t13">
            ${ic('phone', 15)}<b class="num">${a.phone}</b>${stChip(a)}
          </div>
          ${dup
            ? html`<p class="chip c-warn self-start">Энэ тоотод ${dup.name} бүртгэлтэй байна</p>`
            : ''}
          <div class="flex g2">
            <button class="btn s okb grow" data-act="accSet" data-arg="${a.id}:active">
              ${ic('check', 15)} Батлах
            </button>
            <button class="btn s grow" data-act="accSet" data-arg="${a.id}:rejected">
              ${ic('x', 15)} Татгалзах
            </button>
          </div>
        </section>`;
      })}
    </div>`;
  }

  function accTable(list, cols, row) {
    if (!list.length)
      return html`<div class="card p5 empty"><span class="muted t13">Бүртгэл алга</span></div>`;
    return html`<div class="card p4 ovx">
      <div class="rows" style="min-width:560px">
        <div class="${'r head th ' + cols}">${row(null)}</div>
        ${list.map(
          (a) =>
            html`<div
              class="${'r trow ' + cols}"
              data-key="${a.id}"
              data-f="${[a.login, a.phone, a.name].filter(Boolean).join(' ')}"
              data-date="${Filter.day(a.at)}"
            >
              ${row(a)}
            </div>`,
        )}
      </div>
    </div>`;
  }

  /** шинээр үүсгэсэн бүртгэлийн нэвтрэх мэдээлэл (нэг л удаа харагдана) */
  const madeBox = (m, who) =>
    m
      ? html`<div class="soft-box p3 col g1 t13">
          <b class="okc flex ic g1">${ic('ok', 16)}${m.name} бүртгэгдлээ</b>
          <span>Нэвтрэх нэр: <b class="num">${m.login}</b></span>
          <span>Нууц үг: <b class="num">${m.pw}</b></span>
          <span class="muted t12">Энэ мэдээллийг ${who} өгнө үү — дахин харагдахгүй.</span>
        </div>`
      : '';

  function residentList() {
    const f = ui.acc.f;
    const B = BUILDINGS.find((b) => String(b.n) === String(f.b)) || BUILDINGS[0];
    return html`<div class="cols gs c1 lg-c3">
      <form class="card p4 col g3" data-submit="accRes" autocomplete="off">
        <div>
          <h2 class="h2">Оршин суугч нэмэх</h2>
          <p class="muted t13">Шууд идэвхтэй болно. Утасны дугаар, нууц үгээрээ нэвтэрнэ.</p>
        </div>
        ${accFld('Овог нэр', 'name', { ph: 'Б. Болд' })}
        ${accFld('Утасны дугаар', 'phone', { ph: '9911 2233', mode: 'tel' })}
        <div class="cols gs c2">
          <label class="field"
            >Байр<select class="inp" data-change="accF" data-k="b">
              ${BUILDINGS.map(
                (b) =>
                  html`<option value="${b.n}" ${b === B ? Nar.raw('selected') : ''}>
                    ${b.n}-р байр
                  </option>`,
              )}
            </select></label
          >
          ${accFld('Тоот (1–' + B.units + ')', 'u', { ph: '34', mode: 'numeric' })}
        </div>
        ${accFld('Ам бүл', 'fam', { ph: '3', mode: 'numeric' })}
        ${accFld('Анхны нууц үг', 'pw', { ph: 'дор хаяж 6 тэмдэгт' })}
        <button class="btn p" ${ui.acc.busy ? Nar.raw('disabled') : ''}>
          ${ic('plus', 16)} Бүртгэх
        </button>
        ${madeBox(ui.acc.made, 'оршин суугчид')}
      </form>
      <div class="lg-span2">${residentTable()}</div>
    </div>`;
  }

  function residentTable() {
    return accTable(accs('resident', ['active', 'rejected', 'disabled']), 'g-acc', (a) =>
      !a
        ? html`<span>Нэр</span><span>Тоот</span><span>Утас</span><span>Төлөв</span><span></span>`
        : html`<b class="trunc">${a.name}</b><span class="num">${a.b}-р · ${a.u}</span
            ><span class="num">${a.phone}</span>${stChip(a)}${a.status === 'active'
              ? html`<button class="btn s" data-act="accSet" data-arg="${a.id}:disabled">
                  Идэвхгүй болгох
                </button>`
              : html`<button class="btn s" data-act="accSet" data-arg="${a.id}:active">
                  Идэвхжүүлэх
                </button>`}`,
    );
  }

  function staffAccounts() {
    const m = ui.acc.made;
    return html`<div class="cols gs c1 lg-c3">
      <form class="card p4 col g3" data-submit="accStaff" autocomplete="off">
        <div>
          <h2 class="h2">Ажилтан нэмэх</h2>
          <p class="muted t13">ID автоматаар үүснэ. Нууц үгийг ажилтандаа өгнө.</p>
        </div>
        ${accFld('Овог нэр', 'name', { ph: 'Г. Төмөр' })}
        ${accFld('Албан тушаал', 'pos', { ph: 'Цахилгаанчин' })}
        ${accFld('Утасны дугаар', 'phone', { ph: '8811 2233', mode: 'tel' })}
        ${accFld('Анхны нууц үг', 'pw', { ph: 'дор хаяж 6 тэмдэгт' })}
        <button class="btn p" ${ui.acc.busy ? Nar.raw('disabled') : ''}>
          ${ic('plus', 16)} Бүртгэл үүсгэх
        </button>
        ${madeBox(m, 'ажилтанд')}
      </form>
      <div class="lg-span2">
        ${accTable(accs('staff'), 'g-acc', (a) =>
          !a
            ? html`<span>Нэр</span><span>ID</span><span>Албан тушаал</span><span>Төлөв</span
                ><span></span>`
            : html`<b class="trunc">${a.name}</b><b class="num">${a.login}</b
                ><span class="trunc">${a.pos}</span>${stChip(a)}${a.status === 'active'
                  ? html`<button class="btn s" data-act="accSet" data-arg="${a.id}:disabled">
                      Идэвхгүй болгох
                    </button>`
                  : html`<button class="btn s" data-act="accSet" data-arg="${a.id}:active">
                      Идэвхжүүлэх
                    </button>`}`,
        )}
      </div>
    </div>`;
  }

  /** createStaff | createResident → амжилттай бол нэвтрэх мэдээллийг нэг удаа харуулна */
  async function accCreate(fn) {
    const f = ui.acc.f;
    if (fn === 'createResident') {
      f.b = f.b || BUILDINGS[0].n;
      const B = BUILDINGS.find((b) => String(b.n) === String(f.b));
      if (B && Number(f.u) > B.units)
        return S.toast('Тоот буруу', f.b + '-р байр ' + B.units + ' айлтай', 'warn');
    }
    ui.acc.busy = true;
    set({});
    const r = await Api.accounts[fn](f);
    ui.acc.busy = false;
    if (!r.ok) return set({}), S.toast('Бүртгэл үүссэнгүй', r.msg, 'warn');
    ui.acc.made = { name: r.acc.name, login: r.acc.login, pw: f.pw };
    ui.acc.f = f.b ? { b: f.b } : {}; // сонгосон байр select-д харагдсаар үлдэнэ
    clearInputs('accF');
    loadAccounts();
  }

  function accountsView() {
    const n = pendingN();
    return html`<div class="col g4">
      <div class="flex ic g3 wrap">
        ${seg(
          [
            ['pending', 'Хүсэлт' + (n ? ' · ' + n : '')],
            ['resident', 'Оршин суугч'],
            ['staff', 'Ажилтан'],
          ],
          ui.acc.tab,
          'accTab',
        )}
        <span class="muted t13 ml-auto"
          >${Api.online()
            ? 'Сервертэй холбогдсон'
            : 'Зөвхөн энэ төхөөрөмжид хадгалагдаж байна'}</span
        >
      </div>
      ${ui.acc.tab === 'pending'
        ? pendingList()
        : ui.acc.tab === 'resident'
          ? residentList()
          : staffAccounts()}
    </div>`;
  }

  /* ------------------------- Хотхоны бүтэц (layout model) ------------------------- */
  // Хотхоноо үгээр тайлбарлахад model (Layout.parse → Layout.generate) map, зогсоолыг зохион байгуулна.
  // Админ зөвхөн өөрийн хотхоны (D.LAYOUT.id) map-ыг харж, засна — бусад хотхонд хүрэхгүй.
  const LY_EX = [
    '8 байр, 12-20 давхар, 60 зогсоол, тоглоомын талбай, гараж 30',
    '12 байр, 16 давхар, 96 машины зогсоол, спорт талбай, газар доорх гараж 80',
    '4 байр нэг эгнээ, 9 давхар, давхартаа 6 айл, 24 зогсоол',
    '5 bair 20-24 davhar 40 zogsool togloomyn talbai',
  ];
  const DOORS = [
    ['n', 'Хойд'],
    ['s', 'Урд'],
    ['w', 'Баруун'],
    ['e', 'Зүүн'],
  ];
  const clone = (x) => JSON.parse(JSON.stringify(x));
  /** Хотхоны таних мэдээлэл (id, нэр, дүүрэг, өнгө) үргэлж өөрийнх хэвээр үлдэнэ */
  const own = (L) =>
    Object.assign(L, {
      id: D.LAYOUT.id,
      n: D.LAYOUT.n,
      sokh: D.LAYOUT.sokh,
      d: D.LAYOUT.d,
      c: D.LAYOUT.c,
    });
  const lyState = () =>
    ui.ly ||
    (ui.ly = { text: '', L: clone(D.LAYOUT), got: [], sel: null, saved: true, hist: [], fut: [] });
  const lySpec = () => Object.assign({}, Layout.DEF, lyState().L.spec || {});
  /** spec-ийн нэг утгыг өөрчлөөд map-ыг дахин үүсгэнэ (id, нэр, өнгө хадгалагдана) */
  function lyRegen(patch) {
    const y = lyState();
    const sp = Object.assign(lySpec(), { manual: false }, patch);
    sp.floors = [Math.min(sp.floors[0], sp.floors[1]), Math.max(sp.floors[0], sp.floors[1])];
    y.hist.push(JSON.stringify(y.L)); // бүхэлд нь шинээр үүсгэсэн ч буцаах боломжтой
    y.fut = [];
    y.L = own(Layout.generate(sp));
    y.sel = null;
    y.saved = false;
    set({});
  }
  /* ---------- Builder: 2D дээр чирж зөөх, palette-аас чирж нэмэх, 3D preview ---------- */
  const LY_PAL = [
    ['b', 'Байр', 'building'],
    ['lot', 'Зогсоол', 'car'],
    ['play', 'Тоглоомын талбай', 'party'],
    ['sport', 'Спорт талбай', 'star'],
    ['rh', 'Хэвтээ зам', 'arrow-right'],
    ['rv', 'Босоо зам', 'list'],
  ];
  const SHAPES = [
    ['rect', 'Тэгш өнцөгт'],
    ['L', 'L хэлбэр'],
    ['U', 'U хэлбэр'],
  ];
  /** дэлгэцийн цэгийг SVG (map) координат руу */
  const lyPt = (svg, e) => {
    const p = svg.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    return p.matrixTransform(svg.getScreenCTM().inverse());
  };

  /* Буцаах / дахих: засвар бүрийн өмнөх map-ыг түүхэнд хадгална (40 хүртэл) */
  function lyMut(fn) {
    const y = lyState();
    const before = JSON.stringify(y.L);
    const r = fn(y.L);
    const after = JSON.stringify(y.L);
    if (after !== before) {
      y.hist.push(before);
      if (y.hist.length > 40) y.hist.shift();
      y.fut = [];
      y.saved = false;
    }
    return r;
  }
  function lyUndo(back) {
    const y = lyState();
    const from = back ? y.hist : y.fut,
      to = back ? y.fut : y.hist;
    if (!from.length) return;
    to.push(JSON.stringify(y.L));
    y.L = JSON.parse(from.pop());
    y.sel = null;
    y.saved = false;
    set({});
  }

  /* Томруулах / гүйлгэх: viewBox (y.vb) */
  const lyFull = (L) => ({ x: -L.size[0] / 2, z: -L.size[1] / 2, w: L.size[0], d: L.size[1] });
  function lyZoomAt(y, k, cx, cz) {
    const v = y.vb || lyFull(y.L);
    const W = y.L.size[0];
    const nw = Math.max(W / 8, Math.min(W * 1.6, v.w * k));
    const s = nw / v.w;
    if (cx == null) {
      cx = v.x + v.w / 2;
      cz = v.z + v.d / 2;
    }
    y.vb = { x: cx - (cx - v.x) * s, z: cz - (cz - v.z) * s, w: nw, d: v.d * s };
  }
  const vbStr = (v) => v.x + ' ' + v.z + ' ' + v.w + ' ' + v.d;

  let lyDrag = null;
  const pinch = new Map(); // хоёр хуруугаар томруулах
  document.addEventListener('pointerdown', (e) => {
    const svg = e.target.closest && e.target.closest('.ly-svg');
    if (!svg || !ui.ly) return;
    const y = ui.ly;
    const cap = () => {
      try {
        svg.setPointerCapture(e.pointerId);
      } catch (err) {} // зарим төхөөрөмж дэмжихгүй
      e.preventDefault();
    };
    const base = { svg, p0: lyPt(svg, e), dx: 0, dz: 0, moved: false, id: e.pointerId };
    const rz = e.target.closest('[data-resize]');
    if (rz) {
      // хэмжээ өөрчлөх бариул
      const o = Layout.itemOf(y.L, rz.dataset.resize);
      if (!o) return;
      const ghost = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      ghost.setAttribute('class', 'ly-ghost');
      svg.appendChild(ghost);
      lyDrag = { ...base, type: 'rz', key: rz.dataset.resize, o, ghost };
      return cap();
    }
    const g = e.target.closest('[data-drag]');
    if (g) {
      const o = Layout.itemOf(y.L, g.dataset.drag);
      if (!o) return;
      lyDrag = { ...base, type: 'mv', key: g.dataset.drag, g, o };
      return cap();
    }
    // хоосон газар: гүйлгэх (эсвэл дэвсгэр зургийг зөөх), хоёр хуруу → томруулах
    pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.size === 2) {
      const [a, b] = [...pinch.values()];
      lyDrag = {
        ...base,
        type: 'pinch',
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        vb0: y.vb || lyFull(y.L),
      };
      return cap();
    }
    lyDrag = {
      ...base,
      type: y.bgMove && y.L.bg ? 'bg' : 'pan',
      vb0: y.vb || lyFull(y.L),
      c0: { x: e.clientX, y: e.clientY },
    };
    cap();
  });
  document.addEventListener('pointermove', (e) => {
    const d = lyDrag;
    if (pinch.has(e.pointerId)) pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!d) return;
    const y = ui.ly;
    if (d.type === 'pinch') {
      const [a, b] = [...pinch.values()];
      if (!b) return;
      const k = d.dist / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      y.vb = d.vb0;
      lyZoomAt(y, k);
      d.svg.setAttribute('viewBox', vbStr(y.vb));
      d.moved = true;
      return;
    }
    if (e.pointerId !== d.id) return;
    if (d.type === 'pan' || d.type === 'bg') {
      // дэлгэцийн пикселийг map-ын нэгж рүү (viewBox-ын харьцаагаар)
      const r = d.svg.getBoundingClientRect();
      const k = Math.max(d.vb0.w / r.width, d.vb0.d / r.height);
      const mx = (e.clientX - d.c0.x) * k,
        mz = (e.clientY - d.c0.y) * k;
      if (Math.hypot(mx, mz) > 0.4) d.moved = true;
      if (d.type === 'pan') {
        y.vb = { ...d.vb0, x: d.vb0.x - mx, z: d.vb0.z - mz };
        d.svg.setAttribute('viewBox', vbStr(y.vb));
      } else {
        d.dx = Math.round(mx * 2) / 2;
        d.dz = Math.round(mz * 2) / 2;
        const im = d.svg.querySelector('.ly-bg');
        if (im) im.setAttribute('transform', 'translate(' + d.dx + ' ' + d.dz + ')');
      }
      return;
    }
    const p = lyPt(d.svg, e);
    d.dx = Math.round((p.x - d.p0.x) * 2) / 2;
    d.dz = Math.round((p.y - d.p0.y) * 2) / 2;
    if (d.type === 'mv' && d.key.startsWith('r:')) {
      // зам зөвхөн перпендикуляр чиглэлд хөдөлнө
      if (d.o.it.z1 === d.o.it.z2) d.dx = 0;
      else d.dz = 0;
    }
    if (Math.hypot(d.dx, d.dz) > 0.4) d.moved = true;
    if (!d.moved) return;
    if (d.type === 'rz') {
      const w = Math.max(4, d.o.r.w + d.dx),
        dd = Math.max(4, d.o.r.d + d.dz);
      Object.entries({ x: d.o.r.x, y: d.o.r.z, width: w, height: dd }).forEach(([k, v]) =>
        d.ghost.setAttribute(k, v),
      );
      return;
    }
    // чирж байх үед DOM-ыг шууд хөдөлгөнө (дахин зурахгүй) — давхцвал улаан
    d.g.setAttribute('transform', 'translate(' + d.dx + ' ' + d.dz + ')');
    d.g.classList.add('drag');
    d.g.classList.toggle('bad', !Layout.canPlace(y.L, d.key, d.o.r.x + d.dx, d.o.r.z + d.dz));
  });
  const lyDrop = (e, cancel) => {
    pinch.delete(e.pointerId);
    const d = lyDrag;
    if (!d || (e.pointerId !== d.id && d.type !== 'pinch')) return;
    lyDrag = null;
    const y = lyState();
    if (d.g) {
      d.g.removeAttribute('transform');
      d.g.classList.remove('drag', 'bad');
    }
    if (d.ghost) d.ghost.remove();
    if (cancel || d.type === 'pinch' || d.type === 'pan') {
      if (d.type === 'pan' && !d.moved && y.sel) {
        y.sel = null; // хоосон газар дарвал сонголт арилна
        set({});
      }
      return;
    }
    if (d.type === 'bg') {
      if (d.moved) lyMut((L) => Layout.bgAdjust(L, { dx: d.dx, dz: d.dz }));
      return set({});
    }
    if (!d.moved) {
      y.sel = y.sel === d.key ? null : d.key;
      return set({});
    }
    const r = lyMut((L) =>
      d.type === 'rz'
        ? Layout.resizeItem(L, d.key, d.o.r.w + d.dx, d.o.r.d + d.dz)
        : Layout.moveItem(L, d.key, d.o.r.x + d.dx, d.o.r.z + d.dz),
    );
    if (!r.ok)
      S.toast(d.type === 'rz' ? 'Хэмжээ өөрчлөх боломжгүй' : 'Зөөх боломжгүй', r.msg, 'warn');
    else y.sel = d.key;
    set({});
  };
  document.addEventListener('pointerup', (e) => lyDrop(e));
  document.addEventListener('pointercancel', (e) => lyDrop(e, true));
  // хулганы дугуйгаар томруулах (заагчийн цэгийг төв болгоно)
  document.addEventListener(
    'wheel',
    (e) => {
      const svg = e.target.closest && e.target.closest('.ly-svg');
      if (!svg || !ui.ly) return;
      e.preventDefault();
      const p = lyPt(svg, e);
      lyZoomAt(ui.ly, e.deltaY > 0 ? 1.15 : 1 / 1.15, p.x, p.y);
      svg.setAttribute('viewBox', vbStr(ui.ly.vb));
    },
    { passive: false },
  );
  // товчлуур: Ctrl+Z буцаах, Ctrl+Y / Ctrl+Shift+Z дахих, Delete устгах, Esc сонголт арилгах
  document.addEventListener('keydown', (e) => {
    if (!ui.ly || !/#\/layout/.test(location.hash)) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName))
      return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      lyUndo(!e.shiftKey);
    } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
      e.preventDefault();
      lyUndo(false);
    } else if ((k === 'delete' || k === 'backspace') && ui.ly.sel) {
      e.preventDefault();
      lyActions.lyDel();
    } else if (k === 'escape' && ui.ly.sel) {
      ui.ly.sel = null;
      set({});
    }
  });
  // palette → map руу чирж нэмэх (HTML5 drag & drop)
  document.addEventListener('dragstart', (e) => {
    const b = e.target.closest && e.target.closest('[data-add]');
    if (!b) return;
    e.dataTransfer.setData('text/plain', 'ly:' + b.dataset.add);
    e.dataTransfer.effectAllowed = 'copy';
  });
  document.addEventListener('dragover', (e) => {
    if (e.target.closest && e.target.closest('.ly-box')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  });
  document.addEventListener('drop', (e) => {
    const box = e.target.closest && e.target.closest('.ly-box');
    const t = e.dataTransfer.getData('text/plain');
    if (!box || !t.startsWith('ly:')) return;
    e.preventDefault();
    const p = lyPt(box.querySelector('.ly-svg'), e);
    lyAddAt(t.slice(3), p.x, p.y);
  });
  function lyAddAt(kind, x, z) {
    const y = lyState();
    const r = lyMut((L) =>
      kind === 'rh' || kind === 'rv'
        ? Layout.addRoad(L, kind === 'rh' ? 'h' : 'v', x == null ? null : kind === 'rh' ? z : x)
        : Layout.addItem(L, kind, x, z),
    );
    if (!r.ok) return S.toast('Нэмэх боломжгүй', r.msg, 'warn');
    y.sel = r.key;
    set({});
    S.toast('Зураг засагдлаа', r.msg, 'ok');
  }
  /** Сонгосон объект дээр builder үйлдэл (эргүүлэх, устгах, зогсоолын тоо) */
  function lyItem(fn) {
    const y = lyState();
    if (!y.sel) return;
    const r = lyMut((L) => fn(L, y.sel));
    if (r && r.ok === false) S.toast('Боломжгүй', r.msg || '', 'warn');
    set({});
  }
  /** Дэвсгэр зураг: localStorage-д багтаахын тулд 1600px хүртэл жижигрүүлж JPEG болгоно */
  function lyBgFile(f) {
    const rd = new FileReader();
    rd.onload = () => {
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, 1600 / Math.max(im.width, im.height));
        const c = document.createElement('canvas');
        c.width = Math.round(im.width * k);
        c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        const src = c.toDataURL('image/jpeg', 0.8);
        lyMut((L) => Layout.setBg(L, src, im.width / im.height));
        lyState().bgMove = true;
        set({});
        S.toast(
          'Дэвсгэр зураг нэмлээ',
          'Зургийг чирж байрлуулаад, дээр нь байр, замаа зурна',
          'ok',
        );
      };
      im.onerror = () => S.toast('Зураг уншигдсангүй', 'PNG эсвэл JPG файл сонгоно уу', 'bad');
      im.src = rd.result;
    };
    rd.readAsDataURL(f);
  }

  /* 3D preview — засаж буй layout-ыг жинхэнэ 3D map-аар харуулна */
  let ly3key = '',
    ly3state = null;
  function lyPreviewState(L) {
    const r = Layout.rng(7);
    const n = Layout.slots(L);
    return {
      lights: L.lights.map((l, i) => ({ ...l, id: 'L' + i, st: 'on' })),
      leaks: [],
      units: L.buildings.map((b) =>
        Array.from({ length: b.units }, () => ({ st: r() < 0.85 ? 0 : 2, amt: 90000, prev: 0 })),
      ),
      slots: Array.from({ length: n }, (_, i) => ({
        id: 'P' + i,
        zone: 'p',
        st: r() < 0.6 ? 1 : 0,
        color: D.CAR_COLORS[i % D.CAR_COLORS.length],
        sens: 'ok',
      })),
      mode: 'light',
      night: false,
      selLight: null,
    };
  }
  function lyAfter(view) {
    const y = ui.ly;
    const el = view.querySelector('sokh-scene3d[key="ly3d"]');
    if (!y || y.view !== '3d' || !el) return;
    const key = JSON.stringify(y.L);
    if (key !== ly3key) {
      ly3key = key;
      el.reset(); // хуучин WebGL-ийг чөлөөлнө
      ly3state = lyPreviewState(y.L);
    }
    const ly3 = el.use((host) =>
      Scenes.complex(host, {
        layout: y.L,
        onSelectB: (i) => {
          y.sel = i == null ? null : 'b:' + i;
          set({});
        },
        onSelectLight: () => {},
      }),
    );
    const o = y.sel && y.sel.startsWith('b:') ? Number(y.sel.slice(2)) : null;
    ly3.update({ ...ly3state, selB: o });
  }

  /** Одоогийн map дээр хэсэгчилсэн засвар хийнэ (Layout.setSlots гэх мэт) */
  function lyEditMap(fn) {
    const y = lyState();
    const r = lyMut(fn);
    y.sel = null;
    y.saved = false;
    set({});
    if (r && r.msg) S.toast(r.ok ? 'Зураг засагдлаа' : 'Анхааруулга', r.msg, r.ok ? 'ok' : 'warn');
  }
  function layoutView() {
    const y = lyState();
    const L = y.L;
    const sp = lySpec();
    if (!y.view) y.view = '2d';
    const O = y.sel ? Layout.itemOf(L, y.sel) : null;
    const edited = Layout.isEdited(L.id);
    const manual = L.spec && L.spec.manual;
    const hasPark = (k) => L.parks.some((p) => p.kind === k);
    const num = (k, v, min, max, lbl) =>
      html`<label class="field"
        >${lbl}<input
          class="inp num"
          type="number"
          min="${min}"
          max="${max}"
          value="${v}"
          data-change="lyNum"
          data-k="${k}"
      /></label>`;
    const stat = [
      ['Байр', L.buildings.length],
      ['Айл', nf(Layout.units(L))],
      ['Зогсоол', Layout.slots(L)],
      ['Гараж', L.garage || '—'],
      ['Гэрэл', L.lights.length],
      ['Мод', L.trees.length],
    ];
    return html`<div class="col g4">
      <div class="cols c1 xl-side" style="--sw:400px">
        <section class="card p4 col g3">
          <div class="flex wrap g2 jb ic">
            <div>
              <b class="t20 b9">${L.n}</b>
              <p class="muted t12">
                ${L.d ? L.d + ' дүүрэг · ' : ''}${L.size[0] * 10}×${L.size[1] * 10} м ·
                ${manual ? 'гараар зурсан' : 'автоматаар үүсгэсэн'}
                ${y.saved ? '' : ' · хадгалаагүй өөрчлөлттэй'}
              </p>
            </div>
            <div class="flex wrap g1">
              ${stat.map(
                ([k, v]) => html`<span class="chip c-mute">${k} · <b class="num">${v}</b></span>`,
              )}
            </div>
          </div>
          <div class="flex wrap g2 jb ic">
            <div class="flex wrap g1">
              ${LY_PAL.map(
                ([k, l, icn]) =>
                  html`<button
                    class="ly-pal"
                    draggable="true"
                    data-add="${k}"
                    data-act="lyAdd"
                    data-arg="${k}"
                    title="Зураг руу чирж тавина, эсвэл дарахад хоосон газар нэмэгдэнэ"
                  >
                    ${ic(icn, 15)}${l}
                  </button>`,
              )}
            </div>
            ${seg(
              [
                ['2d', '2D · засах'],
                ['3d', '3D · харах'],
              ],
              y.view,
              'lyView',
            )}
          </div>
          <div class="flex wrap g2 ic ly-tools">
            <button
              class="btn s"
              data-act="lyUndo"
              ${y.hist.length ? '' : Nar.raw('disabled')}
              title="Буцаах (Ctrl+Z)"
            >
              ${ic('rotate-ccw', 14)}Буцаах
            </button>
            <button
              class="btn s"
              data-act="lyRedo"
              ${y.fut.length ? '' : Nar.raw('disabled')}
              title="Дахих (Ctrl+Y)"
            >
              ${ic('rotate-ccw', 14, 'flip')}Дахих
            </button>
            ${y.view === '2d'
              ? html`<span class="ly-sep"></span>
                  <button class="btn s sq" data-act="lyZoom" data-arg="in" aria-label="Томруулах">
                    ${ic('plus', 15)}
                  </button>
                  <button
                    class="btn s sq"
                    data-act="lyZoom"
                    data-arg="out"
                    aria-label="Жижигрүүлэх"
                  >
                    ${ic('minus', 15)}
                  </button>
                  <button class="btn s" data-act="lyZoom" data-arg="fit">Бүтэн харах</button>
                  <span class="ly-sep"></span>
                  <label class="btn s ly-file"
                    >${ic('camera', 14)}${L.bg ? 'Дэвсгэр солих' : 'Дэвсгэр зураг'}<input
                      type="file"
                      accept="image/*"
                      data-change="lyBgFile"
                  /></label>`
              : ''}
          </div>
          ${L.bg && y.view === '2d'
            ? html`<div class="soft-box p2 flex wrap g2 ic t12">
                <b>Дэвсгэр зураг</b>
                <label class="flex ic g1"
                  >Тунгалаг<input
                    type="range"
                    min="5"
                    max="100"
                    value="${Math.round(L.bg.op * 100)}"
                    data-change="lyBgOp"
                /></label>
                <button
                  class="btn s sq"
                  data-act="lyBgScale"
                  data-arg="0.9"
                  aria-label="Жижигрүүлэх"
                >
                  ${ic('minus', 15)}
                </button>
                <button class="btn s sq" data-act="lyBgScale" data-arg="1.1" aria-label="Томруулах">
                  ${ic('plus', 15)}
                </button>
                <button class="${cx('btn s', y.bgMove && 'p')}" data-act="lyBgMove">
                  ${ic(y.bgMove ? 'check' : 'move', 14)}${y.bgMove
                    ? 'Зургийг чирж байна'
                    : 'Зургийг зөөх'}
                </button>
                <button class="btn s" data-act="lyBgDel">${ic('x', 14)}Хасах</button>
              </div>`
            : ''}
          ${y.view === '3d'
            ? html`<div class="ly-3d card p0 ovh"><sokh-scene3d key="ly3d"></sokh-scene3d></div>`
            : html`<div class="ly-box">
                ${Nar.raw(Layout.svg(L, { drag: true, sel: y.sel, vb: y.vb }))}
              </div>`}
          <div class="flex wrap g3 t12 muted">
            <span><i class="ly-sw b"></i>Байр (тоо = дугаар, д = давхар)</span>
            <span><i class="ly-sw door"></i>Орц</span>
            <span><i class="ly-sw road"></i>Зам</span>
            <span><i class="ly-sw lot"></i>Зогсоол</span>
            <span><i class="ly-sw play"></i>Тоглоом / спорт</span>
            <span><i class="ly-sw light"></i>Гэрэл</span>
          </div>
          ${O
            ? html`<div class="soft-box p3 col g2 view-in">
                <div class="flex jb ic">
                  <b
                    >${O.t === 'b'
                      ? O.it.n + '-р байр · ' + O.it.units + ' айл'
                      : O.t === 'l'
                        ? 'Зогсоол · ' +
                          O.it.n +
                          ' байр (' +
                          O.it.aisles +
                          ' эгнээ × ' +
                          O.it.cols +
                          ')'
                        : O.t === 'r'
                          ? (O.it.z1 === O.it.z2 ? 'Хэвтээ' : 'Босоо') + ' зам · чирж зөөнө'
                          : O.it.kind === 'play'
                            ? 'Тоглоомын талбай'
                            : 'Спорт талбай'}</b
                  >
                  <button class="btn s sq" data-act="lySel" data-arg="" aria-label="Хаах">
                    ${ic('x', 14)}
                  </button>
                </div>
                ${O.t === 'b'
                  ? html`<div class="cols gs c2">
                        ${num('fl', O.it.fl, 1, 40, 'Давхар')}
                        ${num('per', O.it.per, 1, 30, 'Давхартаа айл')}
                      </div>
                      <span class="t12 muted">Хэлбэр</span>
                      ${seg(SHAPES, O.it.shape || 'rect', 'lyShape')}
                      <span class="t12 muted">Орцны хаалга аль тал руу харах вэ</span>
                      ${seg(DOORS, O.it.door, 'lyDoor')}
                      <span class="t12 muted">Орцны тоо</span>
                      ${seg(
                        [1, 2, 3, 4].map((n) => [n, n + ' орц']),
                        O.it.entr || 1,
                        'lyEntr',
                      )}`
                  : ''}
                ${O.t === 'l'
                  ? html`<div class="flex ic g2">
                      <button class="btn sq" data-act="lySlot" data-arg="-2" aria-label="Хасах">
                        −
                      </button>
                      <input
                        class="inp num grow center"
                        type="number"
                        min="1"
                        max="160"
                        value="${O.it.n}"
                        data-change="lyLotN"
                      />
                      <button class="btn sq" data-act="lySlot" data-arg="2" aria-label="Нэмэх">
                        +
                      </button>
                    </div>`
                  : ''}
                <div class="flex g2">
                  ${O.t === 'b' || O.t === 'p'
                    ? html`<button class="btn s grow" data-act="lyRot">
                        ${ic('history', 14)}90° эргүүлэх
                      </button>`
                    : ''}
                  <button class="btn s grow" data-act="lyDel">${ic('x', 14)}Устгах</button>
                </div>
              </div>`
            : html`<p class="muted t12">
                Чирж зөөнө · дарж сонгоод засна · буланг чирж хэмжээг өөрчилнө · Ctrl+Z буцаана
              </p>`}
        </section>
        <aside class="card p5 col g3 xl-sticky">
          <span class="h2">Үгээр зурах</span>
          <p class="muted t12">Хотхоноо энгийн үгээр бичвэл зураг автоматаар үүснэ.</p>
          <textarea
            class="inp ly-txt"
            rows="3"
            data-in="lyText"
            placeholder="Жишээ: 8 байр, 12-20 давхар, 60 зогсоол, тоглоомын талбай"
          >
${y.text}</textarea
          >
          <div class="flex wrap g1">
            ${LY_EX.map(
              (t, i) =>
                html`<button class="chip c-acc ly-ex" data-act="lyEx" data-arg="${i}" title="${t}">
                  Жишээ ${i + 1}
                </button>`,
            )}
          </div>
          <button class="btn p" data-act="lyGen">Зураг үүсгэх</button>
          ${y.got.length
            ? html`<div class="flex wrap g1 ic t12">
                <span class="muted">Ойлгосон:</span>${y.got.map(
                  (g) => html`<span class="chip c-ok">${g}</span>`,
                )}
              </div>`
            : ''}
          <button class="btn s self-start" data-act="lyMore">
            ${ui.lyMore ? 'Нэмэлт тохиргоог хаах' : 'Нэмэлт тохиргоо'}
          </button>
          ${ui.lyMore
            ? html`<div class="bt pt3 col g2">
                  <span class="th">Нарийн тохируулга</span>
                  <p class="faint t12">
                    Зөвхөн өөрчилсөн хэсэг нь өөрчлөгдөнө — бусад байр, зам, талбай байрандаа
                    үлдэнэ.
                  </p>
                  <div class="cols gs c2">
                    ${num('buildings', L.buildings.length, 1, 24, 'Байрны тоо')}
                    ${num('per', sp.per, 0, 24, 'Давхартаа айл (0=авто)')}
                    ${num('f0', sp.floors[0], 2, 40, 'Давхар · доод')}
                    ${num('f1', sp.floors[1], 2, 40, 'Давхар · дээд')}
                    ${num('slots', Layout.slots(L), 0, 160, 'Гадна зогсоол')}
                    ${num('garage', L.garage, 0, 120, 'Газар доорх гараж')}
                  </div>
                  <div class="flex jb ic t13">
                    Тоглоомын талбай
                    ${switchBtn(hasPark('play'), 'lyTgl', 'play', 'Тоглоомын талбай')}
                  </div>
                  <div class="flex jb ic t13">
                    Спорт талбай ${switchBtn(hasPark('sport'), 'lyTgl', 'sport', 'Спорт талбай')}
                  </div>
                </div>
                <div class="bt pt3 col g2">
                  <span class="th">Бүхэлд нь шинээр үүсгэх</span>
                  <p class="faint t12">Бүх байр, зам, зогсоолын байрлал шинээр зохиогдоно.</p>
                  ${seg(
                    [
                      ['grid', 'Замын хоёр талд'],
                      ['row', 'Нэг эгнээ'],
                    ],
                    sp.style,
                    'lyStyle',
                  )}
                  <button class="btn" data-act="lySeed">Бүхэлд нь шинээр үүсгэх</button>
                  <div class="flex g2">
                    <button class="btn s grow" data-act="lyDl">${ic('file', 14)}JSON татах</button>
                    <label class="btn s grow ly-file"
                      >${ic('plus', 14)}JSON оруулах<input
                        type="file"
                        accept=".json,application/json"
                        data-change="lyFile"
                    /></label>
                  </div>
                </div>`
            : ''}
          <div class="bt pt3 col g2">
            <button class="btn p" data-act="lySave" ${y.saved ? Nar.raw('disabled') : ''}>
              ${y.saved ? 'Хадгалагдсан' : 'Хадгалах'}
            </button>
            ${y.saved
              ? ''
              : html`<button class="btn" data-act="lyDiscard">Өөрчлөлтийг болих</button>`}
            ${edited && y.saved
              ? html`<button class="btn" data-act="lyReset">Анхны зураг руу буцаах</button>`
              : ''}
          </div>
        </aside>
      </div>
    </div>`;
  }
  /** Хадгалаад хуудсыг дахин ачаална → 3D map, зогсоол, айлын жагсаалт шинэ map-аар */
  const lyReload = (t, m) => {
    S.toast(t, m, 'ok');
    setTimeout(() => location.reload(), 600);
  };
  const lyActions = {
    lyEx: (i) => {
      lyState().text = LY_EX[i];
      lyActions.lyGen();
    },
    lyGen: () => {
      const y = lyState();
      if (!y.text.trim())
        return S.toast('Тайлбар хоосон', 'Хотхоныхоо байр, давхар, зогсоолыг бичнэ үү', 'warn');
      const sp = Layout.parse(y.text);
      y.got = sp.got;
      y.hist.push(JSON.stringify(y.L));
      y.fut = [];
      y.L = own(Layout.generate(sp));
      y.sel = null;
      y.saved = false;
      set({});
      S.toast('Зураг үүслээ', sp.got.length ? sp.got.join(' · ') : 'Анхны тохиргоогоор', 'ok');
    },
    lySeed: () => lyRegen({ seed: (lySpec().seed || 1) + 1 }),
    lyTgl: (k) => lyEditMap((L) => Layout.setPark(L, k, !L.parks.some((p) => p.kind === k))),
    lyStyle: (v) => {
      // зөвхөн дараагийн "бүхэлд нь шинээр үүсгэх"-д хэрэглэнэ — одоогийн map хөдлөхгүй
      lyState().L.spec = Object.assign(lySpec(), { style: v });
      set({});
    },
    lySel: (k) => {
      lyState().sel = k || null;
      set({});
    },
    lyUndo: () => lyUndo(true),
    lyRedo: () => lyUndo(false),
    lyZoom: (k) => {
      const y = lyState();
      if (k === 'fit') y.vb = null;
      else lyZoomAt(y, k === 'in' ? 1 / 1.25 : 1.25);
      set({});
    },
    lyShape: (v) => lyItem((L, k) => Layout.setShape(L, k, v)),
    lyEntr: (n) => lyItem((L, k) => Layout.setEntr(L, k, Number(n))),
    lyBgScale: (k) => {
      lyMut((L) => Layout.bgAdjust(L, { scale: Number(k) }));
      set({});
    },
    lyBgMove: () => {
      lyState().bgMove = !lyState().bgMove;
      set({});
    },
    lyBgDel: () => {
      lyMut((L) => Layout.setBg(L, null));
      lyState().bgMove = false;
      set({});
    },
    lyView: (v) => {
      lyState().view = v;
      set({});
    },
    lyAdd: (k) => lyAddAt(k), // дарвал хоосон газар автоматаар
    lyRot: () => lyItem((L, k) => Layout.rotateItem(L, k)),
    lyDel: () =>
      lyItem((L, k) => {
        lyState().sel = null;
        return Layout.removeItem(L, k);
      }),
    lySlot: (dlt) =>
      lyItem((L, k) => {
        const o = Layout.itemOf(L, k);
        return Layout.setLotSlots(L, o.i, Math.max(1, o.it.n + Number(dlt)));
      }),
    lyDoor: (v) =>
      lyItem((L, k) => {
        const o = Layout.itemOf(L, k);
        if (o && o.t === 'b') o.it.door = v;
      }),
    lySave: () =>
      Layout.save(own(lyState().L)).then((r) =>
        r.ok
          ? lyReload(
              'Зураг шинэчлэгдлээ',
              D.LAYOUT.n + (Api.online() ? ' · серверт хадгалагдлаа' : '') + ' · шинэчилж байна…',
            )
          : S.toast('Хадгалж чадсангүй', r.msg, 'bad'),
      ),
    lyDiscard: () => {
      ui.ly = null;
      set({});
    },
    lyReset: () =>
      Layout.reset(D.LAYOUT.id).then((r) =>
        r.ok
          ? lyReload('Анхны зураг сэргээгдлээ', D.LAYOUT.n)
          : S.toast('Сэргээж чадсангүй', r.msg, 'bad'),
      ),
    lyDl: () => {
      const L = lyState().L;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify(L, null, 2)], { type: 'application/json' }),
      );
      a.download = (L.id || 'hothon') + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
  };
  const lyInputs = {
    lyText: (v) => (lyState().text = v),
    lyBgOp: (v) => {
      lyMut((L) => Layout.bgAdjust(L, { op: Number(v) / 100 }));
      set({});
    },
    lyBgFile: (v, el) => {
      const f = el.files && el.files[0];
      if (f) lyBgFile(f);
      el.value = '';
    },
    lyLotN: (v) =>
      lyItem((L, k) => Layout.setLotSlots(L, Layout.itemOf(L, k).i, Math.max(1, Number(v) || 1))),
    lyNum: (v, el) => {
      const k = el.dataset.k,
        n = Math.max(0, Math.round(Number(v) || 0));
      const y = lyState();
      const O = y.sel && Layout.itemOf(y.L, y.sel);
      if (O && O.t === 'b' && (k === 'fl' || k === 'per') && el.closest('.soft-box')) {
        // сонгосон нэг байрыг гараар засах
        lyMut(() => {
          const b = O.it;
          b[k] = Math.max(1, n);
          b.units = b.fl * b.per;
        });
        return set({});
      }
      const sp = lySpec();
      const F = {
        buildings: (L) => Layout.setBuildings(L, n),
        per: (L) => Layout.setPer(L, n),
        f0: (L) => Layout.setFloors(L, n, sp.floors[1]),
        f1: (L) => Layout.setFloors(L, sp.floors[0], n),
        // нийт тоо → эхний зогсоолын талбайд (бусад талбай хэвээр)
        slots: (L) =>
          Layout.setSlots(
            L,
            Math.max(
              L.lots.length > 1 ? 1 : 0,
              n - (Layout.slots(L) - (L.lots[0] ? L.lots[0].n : 0)),
            ),
          ),
        garage: (L) => Layout.setGarage(L, n),
      }[k];
      if (F) lyEditMap(F);
    },
    lyFile: (v, el) => {
      const f = el.files && el.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const L = own(Layout.normalize(JSON.parse(rd.result)));
          const y = lyState();
          y.hist.push(JSON.stringify(y.L));
          Object.assign(y, { L, fut: [], sel: null, saved: false });
          set({});
          S.toast('Зураг оруулагдлаа', L.n + ' · ' + L.buildings.length + ' байр', 'ok');
        } catch (e) {
          S.toast('Файл буруу байна', e.message, 'bad');
        }
        el.value = '';
      };
      rd.readAsText(f);
    },
  };

  /* ------------------------------ boot ------------------------------ */
  // Камер (~75 KB) ба машин бүртгэлийн модулийг тухайн хуудсыг анх нээхэд л ачаална
  const camP = Shell.lazyPage(
    ['js/qr.js', 'js/cam-rtc.js', 'js/cameras-demo.js', 'js/cameras-admin.js'],
    () => window.CamPage,
    (P) => P.view,
  );
  const vehP = Shell.lazyPage(['js/vehicles.js'], () => window.VehPage, (P) => P.admin);
  Shell.boot({
    role: 'admin',
    brand: 'СӨХ Platform',
    sub: D.LAYOUT.n + ' · ' + NB + ' байр',
    nav: () => {
      const s = st();
      return [
        { h: '', label: 'Хянах самбар', icon: 'dashboard' },
        {
          h: 'requests',
          label: 'Хүсэлт',
          icon: 'wrench',
          badge: s.reqs.filter((q) => q.st === 0).length,
        },
        {
          h: 'leak',
          label: 'Ус алдалт',
          icon: 'droplet',
          badge: s.leaks.filter((x) => x.st !== 'fixed').length,
        },
        {
          h: 'payments',
          label: 'Санхүү',
          icon: 'wallet',
          badge: S.fund().short ? '!' : 0,
          kids: [
            { h: 'payments', label: 'Төлбөр ба өр' },
            { h: 'invoices', label: 'Нэхэмжлэл' },
            { h: 'finance', label: 'Орлого, зарлага' },
            { h: 'report', label: 'Ил тод тайлан' },
          ],
        },
        {
          h: 'map',
          label: 'Хотхон',
          icon: 'map',
          kids: [
            { h: 'map', label: 'Газрын зураг' },
            { h: 'residents', label: 'Орон сууц' },
            { h: 'parking', label: 'Зогсоол' },
            { h: 'vehicles', label: 'Машин' },
            { h: 'cameras', label: 'Камер' },
            { h: 'layout', label: 'Бүтэц засах' },
          ],
        },
        {
          h: 'staff',
          label: 'Хүмүүс',
          icon: 'users',
          badge: pendingN(),
          kids: [
            { h: 'staff', label: 'Ажилтан' },
            { h: 'accounts', label: 'Бүртгэл' },
          ],
        },
      ];
    },
    routes: {
      '': {
        title: 'Хянах самбар',
        topics: ['reqs', 'leaks', 'lights', 'slots', 'remind', 'pay', 'payments', 'fund', 'ledger'],
        view: dashboard,
        after: landAfter,
      },
      leak: { title: 'Ус алдалтын хяналт', topics: ['leaks'], view: leak },
      map: {
        title: 'Хотхоны зураг',
        topics: ['lights', 'leaks', 'pay', 'reqs', 'slots'],
        view: mapView,
        after: mapAfter,
      },
      invoices: { title: 'Автомат нэхэмжлэл', topics: ['invoice'], view: invoices },
      payments: { title: 'Төлбөр ба өр', topics: ['payments', 'remind', 'pay'], view: payments },
      finance: { title: 'Орлого, зарлага', view: finance },
      report: {
        title: 'Ил тод тайлан',
        topics: ['ledger', 'works', 'fund', 'pay', 'payments'],
        view: report,
      },
      residents: { title: 'Байр ба оршин суугч', topics: ['pay'], view: residents },
      parking: { title: 'Зогсоол', topics: ['slots'], view: parking, after: parkAfter },
      cameras: { title: 'Камер', topics: [], view: camP.view },
      vehicles: { title: 'Машин бүртгэл', topics: [], view: vehP.view },
      layout: { title: 'Хотхоны бүтэц', view: layoutView, after: lyAfter },
      requests: { title: 'Хүсэлт', topics: ['reqs', 'tick'], view: requests },
      staff: { title: 'Ажилтан', topics: ['reqs'], view: staffView },
      accounts: { title: 'Бүртгэл', view: accountsView },
    },
    onRoute: (p) => {
      camP.onRoute(p);
      vehP.onRoute(p);
    },
    actions: {
      ...lyActions,
      simOn: () => simSwitch(true),
      simOff: () => simSwitch(false),
      // табын хооронд маягт, шинэ бүртгэлийн мэдээлэл холилдохгүй
      accTab: (k) => set({ acc: Object.assign(ui.acc, { tab: k, f: {}, made: null }) }),
      accGo: () => {
        Object.assign(ui.acc, { tab: 'pending', f: {}, made: null });
        Nar.router.go('accounts');
      },
      accRes: () => accCreate('createResident'),
      accSet: async (a) => {
        const [id, status] = a.split(':');
        const r = await Api.accounts.decide(id, status);
        S.toast(r.ok ? r.msg : 'Алдаа', r.ok ? r.acc.name : r.msg, r.ok ? 'ok' : 'bad');
        if (r.ok) loadAccounts();
      },
      accStaff: () => accCreate('createStaff'),
      remind: (k) => {
        const [b, n] = k.split('-').map(Number);
        S.remind(b, n);
      },
      remindAll: () => S.remindAll(),
      closeLeak: (id) => S.closeLeak(id),
      fixLight: (id) => S.fixLight(id),
      breakLight: (id) => S.breakLight(id),
      task: (t) => S.toast('Даалгавар үүслээ', t),
      leakB: (n) => set({ leakB: n ? Number(n) : null }),
      urgAll: () => set({ urgAll: !ui.urgAll }),
      lightsAll: () => set({ lightsAll: !ui.lightsAll }),
      repPdf: () => Shell.lazy(['js/report-pdf.js']).then(() => ReportPDF.open(ui.repM)),
      demoLeak: () => {
        const bn = ui.leakB || BN[0];
        const B = BUILDINGS[bn - 1];
        S.newLeak(bn, Math.min(B.units, B.per * 8 + 6), 'Угаалгын өрөө');
      },
      leakHist: () => Nar.modal.open(leakHistory, { cls: 'wide' }),
      call: (k) =>
        S.toast('Айл руу залгаж байна…', String(k).replace('-', '-р байр, ') + ' тоот', 'acc'),
      night: () => set({ night: !ui.night }),
      mode: (m) => set({ mode: m }),
      selB: () => set({ selB: null }),
      selL: (id) => set({ selL: id }),
      invToggle: (k) => S.setInvoice({ [k]: !st().invoice[k] }),
      runInv: () => S.runInvoices(),
      payTab: (t) => set({ payTab: t }),
      resB: (n) => set({ b: Number(n), unit: null }),
      resF: (f) => set({ resF: f }),
      unit: (n) => set({ unit: Number(n) }),
      pickUnit: (k) => {
        const [b, n] = k.split('-').map(Number);
        set({ b, unit: n, q: '' });
      },
      zone: (z) => set({ zone: z, selSlot: null }),
      mcB: (n) => {
        set({ b: Number(n), unit: null, q: '' });
        Nar.router.go('residents');
      },
      mcUnit: (k) => {
        const [b, n] = k.split('-').map(Number);
        set({ b, unit: n, q: '' });
        Nar.router.go('residents');
      },
      slotAssign: (id) => {
        S.assignSlot(id, ui.asg.u, Number(String(ui.asg.f).replace(/[^\d]/g, '')));
        ui.asg.u = '';
      },
      slotUnassign: (id) => S.unassignSlot(id),
      sla: (m) => {
        set({ sla: Number(m) });
        if (S.setSla) S.setSla(Number(m));
      },
      slaNext: () => {
        const m = SLA_OPTS[(SLA_OPTS.indexOf(ui.sla) + 1) % SLA_OPTS.length];
        set({ sla: m });
        if (S.setSla) S.setSla(m);
        S.toast &&
          S.toast(
            'Хүлээн авах хугацаа: ' + slaName(m),
            'Хэтэрвэл ажилтнуудад сануулга очно',
            'acc',
          );
      },
      reqTab: (k) => set({ reqTab: k }),
      openReq: (id) => ReqUI.open(id, { extra: reqExtra }),
      reqToggle: (id) => ReqUI.toggle(id, { extra: reqExtra }),
      reqSt: (a) => {
        const [id, k] = a.split(':');
        S.setReqStatus(id, Number(k));
      },
      assign: (a) => {
        const [id, n] = a.split(':');
        S.takeRequest(id, n);
      },
      repM: (m) => set({ repM: m }),
      expOpen: () => set({ expOpen: !ui.expOpen }),
      wkOpen: () => set({ wkOpen: !ui.wkOpen }),
      lyMore: () => set({ lyMore: !ui.lyMore }),
      payOb: (id) => S.payObligation(id),
      pubReport: () => S.publishReport(ui.repM),
      addExp: () => {
        const e = ui.exp;
        const amt = Number(String(e.amt).replace(/[^\d]/g, ''));
        if (!e.t.trim() || !amt)
          return S.toast('Мэдээлэл дутуу', 'Юунд зарцуулсан, дүнгээ оруулна уу', 'warn');
        S.addExpense({ cat: e.cat, t: e.t.trim(), amt, vendor: e.v.trim() });
        Object.assign(e, { t: '', amt: '', v: '' });
        clearInputs('exp');
        set({ expOpen: false });
      },
      addWork: () => {
        const w = ui.wk;
        if (!w.t.trim()) return S.toast('Мэдээлэл дутуу', 'Юу хийснээ бичнэ үү', 'warn');
        S.addWork({ cat: w.cat, t: w.t.trim(), where: w.where.trim() });
        Object.assign(w, { t: '', where: '' });
        clearInputs('wk');
        set({ wkOpen: false });
      },
    },
    banner: () => html`${simBanner()}`,
    bannerTopics: ['fund', 'pay', 'payments', 'ledger', 'remind', 'ui'],
    inputs: {
      ...lyInputs,
      accF: (v, el) => (ui.acc.f[el.dataset.k] = v),
      mtrIn: (v, el) => (ui.mf[el.dataset.k] = v),
      impText: (v) => {
        ui.imp.text = v;
        Nar.modal.refresh();
      },
      setT: (v, el) => (ui.ts[el.dataset.k] = v),
      expCat: (v) => (ui.exp.cat = v),
      expAmt: (v) => (ui.exp.amt = v),
      expT: (v) => (ui.exp.t = v),
      expV: (v) => (ui.exp.v = v),
      wkCat: (v) => (ui.wk.cat = v),
      wkT: (v) => (ui.wk.t = v),
      wkWhere: (v) => (ui.wk.where = v),
      resQ: (v) => set({ q: v }),
      asgU: (v) => (ui.asg.u = v),
      asgF: (v) => (ui.asg.f = v),
      inv: (v, el) => {
        const k = el.dataset.k;
        S.setInvoice({ [k]: k === 'time' ? v : Number(v) });
      },
    },
  });
  loadAccounts();
  Api.accounts.watch(loadAccounts);
  // нээлттэй modal-ыг (хүсэлтийн дэлгэрэнгүй, алдалтын түүх) шинэ өгөгдлөөр шинэчилнэ
  S.on((T) => {
    if (T.includes('reqs') || T.includes('leaks') || T.includes('all')) Nar.modal.refresh();
  });
})();
