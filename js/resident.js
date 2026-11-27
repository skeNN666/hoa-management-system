/* СӨХ Platform — Оршин суугч (resident.html) */
(function () {
  if (!Api.guard('resident')) return; // өөр эрхтэй хэрэглэгч → өөрийнх нь хуудас
  const { html, cx } = Nar;
  const { ic, seg } = Shell;
  const { ME, REQ_STATUS } = D;
  const ROOMS = ['Угаалгын өрөө', 'Гал тогоо', 'Бойлер'];
  const ui = { guide: 'hello', mini: true, gk: 0, repM: D.CUR_MONTH, ut: 'water' };
  const set = (p) => {
    Object.assign(ui, p);
    Shell.refresh(['ui']);
  };
  const st = () => S.state;
  const money = D.money;
  /** Төлбөрийн мэдээлэл: server-ээс (st().bill), демо горимд жишээ өгөгдөл */
  function bill() {
    const s = st();
    if (s.bill) return s.bill;
    return {
      due: s.paid ? 0 : ME.bill,
      total: ME.bill,
      label: '10-р сар',
      code: 'INV-2026-1024',
      dueDate: '10/10',
      days: 5,
      items: [
        ['СӨХ-ийн хураамж', 50000],
        ['Лифт', 10000],
        ['Дундын цахилгаан', 5000],
        ['Ус', 12000],
        ['Өмнөх өр', 20000],
      ],
      history: (s.paid ? [['10/19', 'СӨХ · QPay', 97000]] : []).concat([
        ['09/05', 'СӨХ · QPay', 82000],
        ['08/04', 'СӨХ · Хаан банк', 80000],
        ['07/03', 'СӨХ · SocialPay', 80000],
      ]),
    };
  }
  const amt = () => money(bill().total || bill().due);
  const dueLine = () => {
    const b = bill();
    if (!b.dueDate) return '';
    return (
      'Төлөх хугацаа: ' +
      b.dueDate +
      ' · ' +
      (b.days >= 0 ? b.days + ' хоног үлдсэн' : Math.abs(b.days) + ' хоног хэтэрсэн')
    );
  };

  /* ------------------------------ Нүүр ------------------------------ */
  function home() {
    const s = st();
    const mine = s.reqs.filter((q) => q.b === ME.b && q.u === ME.n);
    const cur =
      mine.find((q) => q.st < 4) || mine.find((q) => q.st === 4 && Date.now() - q.stAt < 45000);
    const kind = cur ? W.kindOf(cur.cat, cur.st) : null;
    const pslots = s.slots.filter((x) => x.zone === 'p');
    const free = pslots.filter((x) => x.st === 0).length;
    // жижиг зогсоол нь хотхоны map дээрх зогсоолтой ижил баганатай
    const lotCols = (D.LAYOUT.lots[0] || { cols: 12 }).cols;
    const myLeak = s.leaks.find((x) => x.b === ME.b && x.u === ME.n && x.st !== 'fixed');
    const life = Math.round((1 - (s.paid ? 0 : s.wilt)) * 100);
    const park = s.park;
    const rentSlot = S.slotOf(ME.b, ME.n); // СӨХ-өөс айлд хуваарилсан түрээсийн зогсоол
    const curMsg = cur
      ? [
          `Хүсэлт СӨХ-д илгээгдлээ, хүлээн авахыг хүлээж байна`,
          `${cur.by} хүлээн авч, танай байр руу явж байна`,
          `${cur.by} засвар хийж байна`,
          'Материал хүлээж байна',
          `${cur.by} шийдвэрлэв · зурагтай`,
        ][cur.st]
      : '';
    return html`<div class="cols c1 xl-side" style="--sw:380px">
      <div class="col g4">
        <section class="card pad-l col g3">
          <div class="flex ie g3">
            <div class="grow col g2 self-center">
              <span class="muted t13 b">Таны төлөх дүн · ${bill().label}</span>
              <span class="${'chip self-start ' + (s.paid ? 'c-ok' : 'c-bad')}"
                ><span class="${cx('dot', s.paid ? 'ok' : 'bad pulse2')}"></span>${s.paid
                  ? 'Төлөгдсөн'
                  : 'Төлөгдөөгүй'}</span
              >
              <b class="${cx('num t40 tight', s.paid && 'okc')}">${amt()}</b
              ><span class="muted t13"
                >${s.paid
                  ? 'Баярлалаа! eBarimt имэйлээр очсон.'
                  : dueLine()}</span
              >
            </div>
            <sokh-flower wilt="${s.wilt}" ${Nar.flag('paid', s.paid)} size="130"></sokh-flower>
          </div>
          <div class="flex ic g3">
            <span class="t12 b muted nowrap">Цэцгийн амь</span>
            <div class="bar grow">
              <i
                class="${life > 60 ? 'okbg' : life > 30 ? 'warnbg' : 'badbg'}"
                style="${'width:' + life + '%'}"
              ></i>
            </div>
            <b class="num t12 right" style="width:36px">${life}%</b>
          </div>
          ${s.paid
            ? ''
            : html`<p class="t13 semi muted">
                  Төлбөрөө төлөөгүй хугацаанд цэцэг тань аажмаар хатна
                </p>
                <button class="btn p lg shine" data-act="pay">
                  Төлөх ${ic('arrow-right', 16)}
                </button>`}
        </section>
        ${fundCard(s)}
        <div class="cols c1 md-c2 st">
          <a href="#/parking" class="card p4 col g3 jb"
            ><div class="flex jb">
              <span class="th">Зогсоол · шууд</span><span class="link">3D зураг →</span>
            </div>
            <div class="flex ic g3">
              <span class="${cx('free-box', free ? 'ok' : 'bad')}"
                ><b class="num t24">${free}</b><span class="t11 b">сул</span></span
              >
              <div class="mini-lot grow" style="${'--cols:' + lotCols}">
                ${pslots.map(
                  (x, i) =>
                    html`<i
                      class="${(Math.floor(i / lotCols) % 2 ? 'dn ' : '') +
                      (x.mine ? 'accbg' : x.st === 0 ? 'okbg' : x.st === 2 ? 'warnbg' : 'occ')}"
                    ></i>`,
                )}
              </div>
            </div>
            <b class="t14"
              >${park.stage === 'parked'
                ? park.slot + '-д зогссон'
                : park.stage === 'reserved'
                  ? park.slot + ' танд хадгалагдаж байна'
                  : free
                    ? free + ' сул зогсоол байна'
                    : 'Сул зогсоол алга'}</b
            >${rentSlot
              ? html`<span class="chip rent-chip self-start"
                  >Таны түрээсийн зогсоол · <b class="num">${rentSlot.id}</b> ·
                  ${D.money(rentSlot.fee || 0)}/сар</span
                >`
              : ''}</a
          >
          <section class="${cx('card p4 col g3 jb', myLeak && myLeak.st === 'active' && 'hot')}">
            <div class="flex jb ic">
              <span class="flex ic g2 b t14"
                ><span class="chip icon s c-acc">${ic('droplet', 15)}</span>Ус мэдрэгч чип</span
              >
              <span
                class="${'chip ' +
                (myLeak ? (myLeak.st === 'active' ? 'c-bad' : 'c-warn') : 'c-ok')}"
                >${myLeak
                  ? myLeak.st === 'active'
                    ? 'Ус алдаж байна'
                    : myLeak.st === 'closed'
                      ? 'Хавхлага хаалттай'
                      : 'Засварлаж байна'
                  : 'Хэвийн'}</span
              >
            </div>
            <div class="cols gs c3">
              ${ROOMS.map((r) => {
                const wet = myLeak && myLeak.room === r;
                const a = wet && myLeak.st === 'active';
                return html`<div class="${cx('room', wet && (a ? 'wet-a' : 'wet'))}">
                  ${r}${wet ? html`<span class="room-water pulse2"></span>` : ''}<i
                    class="${cx('room-dot', wet ? (a ? 'badbg ping-dot' : 'warnbg') : 'okbg')}"
                  ></i>
                </div>`;
              })}
            </div>
            <div class="flex jb ic g2">
              <span class="muted t12">Ус мэдэрмэгц 1 секундэд мэдэгдэж, хавхлагыг хаана</span
              ><button class="txt-btn" data-act="demoLeak">Демо</button>
            </div>
          </section>
        </div>
      </div>
      <aside class="col g4">
        ${cur
          ? html`<section class="card p4 col g3">
              <div class="flex jb ic">
                <span class="th">Миний хүсэлт · шууд</span
                ><span
                  class="${'chip ' + (cur.st === 4 ? 'c-ok' : cur.st === 2 ? 'c-warn' : 'c-acc')}"
                  >${REQ_STATUS[cur.st]}</span
                >
              </div>
              <b>#${cur.id} ${cur.title}</b>
              ${kind
                ? html`<sokh-worker-scene kind="${kind}"></sokh-worker-scene>`
                : html`<div class="wscene ph">
                    ${cur.st === 4
                      ? html`<b class="okc t18">✓ Шийдэгдлээ</b>`
                      : html`<span class="bob accc">${ic('wrench', 26)}</span>`}
                  </div>`}
              <span class="t13 b">${curMsg}</span>
              <div class="track">
                ${[0, 1, 2, 4].map(
                  (k, i) =>
                    html`<span class="${cx('tr-dot', cur.st >= k && 'on')}"></span>${i < 3
                        ? html`<span class="${cx('tr-line', cur.st > k && 'on')}"></span>`
                        : ''}`,
                )}
              </div>
              <div class="flex jb t10 b muted">
                <span>Илгээсэн</span><span>Хүлээн авсан</span><span>Хийгдэж байна</span
                ><span>Шийдэгдсэн</span>
              </div>
            </section>`
          : html`<section class="card p4 col g1">
              <div class="flex jb ic mb1">
                <span class="th">Мэдэгдэл</span><a href="#/notifications" class="link">Бүгд →</a>
              </div>
              <div class="list">
                ${s.notifs.resident
                  .slice(0, 4)
                  .map(
                    (n) =>
                      html`<div class="py2" data-key="${'n' + n.id}">
                        <b class="t13 block">${n.t}</b><span class="muted t12">${n.s}</span>
                      </div>`,
                  )}
              </div>
            </section>`}
        <button class="btn p" data-act="req">${ic('plus', 17)}Хүсэлт гаргах</button>
        <div class="card p3 cols gs c4 quick">
          ${[
            ['Төлөх', 'card', 'pay'],
            ['Хүсэлт', 'plus', 'req'],
            ['Зогсоол', 'car', 'go:parking'],
            ['Ус', 'droplet', 'go:water'],
          ].map(
            ([l, i, a]) =>
              html`<button
                class="col ic g1 p2"
                data-act="${a.startsWith('go:') ? 'go' : a}"
                data-arg="${a.slice(3)}"
              >
                <span class="q-ic">${ic(i, 21)}</span><span class="t11 b">${l}</span>
              </button>`,
          )}
        </div>
      </aside>
    </div>`;
  }

  function payPage() {
    const s = st();
    const b = bill();
    const hist = b.history;
    return html`<div class="cols c1 lg-c2 max-5">
      <section class="card p5 col g3 ic center">
        <sokh-flower wilt="${s.wilt}" ${Nar.flag('paid', s.paid)} size="150"></sokh-flower
        ><span class="muted t14">${b.label}ын нэхэмжлэл${b.code ? ' · ' + b.code : ''}</span
        ><b class="${cx('num t40', s.paid && 'okc')}">${amt()}</b>
        ${s.paid
          ? html`<span class="chip lg c-ok">${ic('ok', 15)}Төлөгдсөн · баярлалаа!</span>`
          : html`<button class="btn p lg w100 shine" data-act="pay">Одоо төлөх</button>`}
        <div class="w100 col g2 t13 bt pt3" style="text-align:left">
          ${b.items.map(
            ([l, v]) =>
              html`<div class="flex jb"><span>${l}</span><b class="num">${D.money(v)}</b></div>`,
          )}
        </div>
      </section>
      <section class="card p5 col g3">
        <div class="flex jb ic">
          <h2 class="h2">Таны ${amt()} юунд зарцуулагдах вэ</h2>
          <a href="#/report" class="link t12">Тайлан →</a>
        </div>
        <p class="muted t12">Энэ сарын нийтлэгдсэн зарлагын бүтцээр тооцов (ойролцоогоор).</p>
        <sokh-bill-share
          bill="${ME.bill}"
          data="${Nar.json(s.ledger.filter((x) => x.month === D.CUR_MONTH))}"
        ></sokh-bill-share>
      </section>
      <section class="card p5 col g1">
        <h2 class="h2 mb2">Төлбөрийн түүх</h2>
        <div class="list">
          ${hist.map(
            ([d, t, a]) =>
              html`<div class="flex ic g3 py2 t13" data-key="${d}">
                <span class="chip icon s round c-ok">${ic('ok', 15)}</span
                ><span class="grow"
                  ><b class="block">${t}</b><span class="muted num t12">${d}</span></span
                ><b class="num">${D.money(a)}</b>
              </div>`,
          )}
        </div>
      </section>
    </div>`;
  }

  /* ------------------------------ Ус · дулаан · цахилгаан ------------------------------ */
  // Тоолуурын заалт серверээс (js/meters.js → /api/meters). Демо өгөгдөл байхгүй.
  const MLBL = { cold: 'Хүйтэн ус', hot: 'Халуун ус', gcal: 'Дулаан', kwh: 'Цахилгаан' };
  const MUNIT = { cold: 'м³', hot: 'м³', gcal: 'Гкал', kwh: 'кВт·ц' };
  const SRC = { manual: 'СӨХ', resident: 'Та', device: 'Ухаалаг тоолуур', import: 'СӨХ' };
  const r3 = (v) => (v == null ? '—' : Math.round(v * 1000) / 1000);
  const mf = {}; // заалт илгээх маягт
  function waterMsg(t, s) {
    return html`<section class="card p5 col g2 ic center max-5">
      ${ic('droplet', 28)}<b class="t18">${t}</b><span class="muted t13">${s}</span>
    </section>`;
  }
  function waterPage() {
    const MI = S.meters();
    if (!MI.online)
      return waterMsg('Сервертэй холбогдоогүй байна', 'Тоолуурын заалт нэвтэрч орсны дараа харагдана.');
    if (!ME.b) return waterMsg('Айл холбогдоогүй байна', 'Таны бүртгэлийг айлтай холбохыг СӨХ-өөс хүснэ үү.');
    if (!MI.ready || MI.err)
      return MI.err ? waterMsg('Ачаалж чадсангүй', MI.err) : waterMsg('Ачаалж байна…', '');
    const kind = ui.ut;
    const K = D.UTIL[kind];
    const w = S.util(kind, ME.b, ME.n);
    const det = S.utilDetail(ME.b, ME.n);
    if (!w) return waterMsg('Ачаалж байна…', '');
    const all = S.utilAll(kind, w.last.m).find((x) => x.b === ME.b);
    const l = w.last,
      c = w.cur;
    const avg = all && all.avg;
    const diff = avg && l.has ? Math.round(((l.tot - avg) / avg) * 100) : null;
    const fm = (x, d) => Util.fmt(kind, x, d);
    const d2 = kind === 'elec' ? 1 : 2;
    const readCur = det && det.readings ? det.readings.filter((r) => r.month === MI.cur) : [];
    return html`<div class="col g4">
      <div class="cols gs c1 md-c3">
        ${D.UTIL.kinds.map((k) => {
          const u = S.util(k, ME.b, ME.n);
          return html`<button
            class="${cx('card p4 col g1 u-pick', k === kind && 'on')}"
            data-act="ut"
            data-arg="${k}"
            data-key="${'up' + k}"
          >
            <span class="flex ic g2 t13 b"
              ><span class="${'chip icon s u-ic ' + k}">${ic(D.UTIL[k].icon, 15)}</span>${D.UTIL[k]
                .label}<span class="ml-auto muted t12 num"
                >${u && u.last.has ? Util.fmt(k, u.last.tot, k === 'elec' ? 0 : 2) : '—'}</span
              ></span
            >
            <b class="num t20">${u && u.last.has ? D.money(u.last.cost) : '—'}</b>
            <span class="muted t12">${Util.mLabel(MI.months[MI.months.length - 2])}</span>
          </button>`;
        })}
      </div>
      <div class="cols c1 xl-side" style="--sw:380px">
        <div class="col g4">
          <section class="card pad-l col g3">
            <div class="flex jb ic wrap g2">
              <span class="muted t13 b">${K.label} · ${Util.mLabel(l.m)}</span>
            </div>
            ${l.has
              ? html`<div class="col g1">
                    <b class="num t40 tight">${fm(l.tot, d2)}</b>
                    <span class="muted t13">Төлбөр <b class="num">${D.money(l.cost)}</b></span>
                  </div>
                  <div class="${'cols gs c1 ' + (K.parts.length > 1 ? 'sm-c2' : '')}">
                    ${K.parts.map(
                      (p) =>
                        html`<div class="soft-box p3 col g1">
                          <span class="flex ic g1 t12 b"><i class="${'w-key ' + p.k}"></i>${p.label}</span>
                          <b class="num t20">${fm(l[p.k], d2)}</b>
                          <span class="muted t12 num"
                            >${D.money(l[p.k] * p.tariff)} · ${D.money(p.tariff)}/${K.unit}</span
                          >
                        </div>`,
                    )}
                  </div>`
              : html`<p class="muted t13">
                  ${Util.mLabel(l.m)}-д хэрэглээ тооцогдоогүй байна. Хэрэглээ нь тухайн сар болон
                  өмнөх сарын заалтын зөрүүгээр гарна.
                </p>`}
            <div class="flex wrap g3 t12 faint">
              ${K.parts.map(
                (p) =>
                  html`<span
                    >Сүүлийн заалт · ${p.label.toLowerCase()}
                    <b class="w-meter num">${w.meter[p.k] == null ? '—' : r3(w.meter[p.k])}</b
                    >${w.lastAt[p.k] ? ' (' + Util.mLabel(w.lastAt[p.k].m) + ')' : ''}</span
                  >`,
              )}
            </div>
          </section>
          <section class="card pad col g3">
            <div class="flex jb ic wrap g2">
              <h2 class="h2">${K.label} · сүүлийн 6 сар</h2>
              ${Util.legend(kind)}
            </div>
            ${Util.chart(kind, w.hist)}
            <div class="list t13">
              <div class="flex g2 py2 t12 b muted">
                <span class="grow">Сар</span>${K.parts.map(
                  (p) => html`<span class="w-td">${K.parts.length > 1 ? p.label : K.unit}</span>`,
                )}<span class="w-td">Төлбөр</span>
              </div>
              ${w.hist
                .slice()
                .reverse()
                .map(
                  (h) =>
                    html`<div class="flex g2 py2" data-key="${kind + h.m}">
                      <span class="grow">${Util.mLabel(h.m)}${h.part ? ' · явагдаж буй' : ''}</span
                      >${K.parts.map(
                        (p) => html`<span class="w-td num">${h.has ? fm(h[p.k], d2) : '—'}</span>`,
                      )}<b class="w-td num">${h.has ? D.money(h.cost) : '—'}</b>
                    </div>`,
                )}
            </div>
          </section>
        </div>
        <aside class="col g4">
          ${MI.residentSubmit
            ? html`<section class="card p5 col g2">
                <span class="th">Тоолуурын заалт илгээх · ${Util.mLabel(MI.cur)}</span>
                <span class="muted t12">Тоолуур дээрх тоог бүтнээр нь бичнэ үү. Хоосон талбарыг алгасна.</span>
                <div class="cols gs c2">
                  ${['cold', 'hot', 'gcal', 'kwh'].map(
                    (k) =>
                      html`<label class="field"
                        >${MLBL[k]} (${MUNIT[k]})<input
                          class="inp num"
                          inputmode="decimal"
                          data-in="mtrIn"
                          data-k="${k}"
                          placeholder="${det && det.last && det.last[k] ? String(det.last[k].v) : '0'}"
                      /></label>`,
                  )}
                </div>
                <button class="btn p self-start" data-act="mtrSend">${ic('ok', 15)}Илгээх</button>
                ${readCur.length
                  ? html`<span class="okc t12"
                      >${ic('ok', 13)}Энэ сард илгээсэн: ${readCur.map((r) => MLBL[r.part] + ' ' + r3(r.value)).join(' · ')}</span
                    >`
                  : ''}
              </section>`
            : ''}
          <section class="card p5 col g2">
            <span class="th">Байрны дундажтай харьцуулбал · ${Util.mLabel(l.m)}</span>
            ${diff != null
              ? html`<b class="${cx('t18', diff > 20 ? 'badc' : diff < 0 ? 'okc' : '')}"
                    >${diff === 0 ? 'Дундажтай ижил' : diff > 0 ? 'Дунджаас ' + diff + '% их' : 'Дунджаас ' + -diff + '% бага'}</b
                  >
                  <span class="muted t13">Та ${fm(l.tot)} · ${ME.b}-р байрны айлын дундаж ${fm(avg)}</span>
                  ${diff > 50 ? html`<p class="t13 badc">${K.tip}</p>` : ''}`
              : html`<span class="muted t13">Харьцуулах мэдээлэл хангалтгүй</span>`}
          </section>
          ${det && det.readings && det.readings.length
            ? html`<section class="card p4 col g1 t12">
                <span class="th">Заалтын түүх</span>
                ${det.readings.slice(0, 12).map(
                  (r) =>
                    html`<div class="flex jb g2 bb pb1" data-key="${'rh' + r.month + r.part}">
                      <span class="muted">${Util.mLabel(r.month)} · ${MLBL[r.part]}</span
                      ><span><b class="num">${r3(r.value)}</b> <span class="faint">· ${SRC[r.source] || ''}</span></span>
                    </div>`,
                )}
              </section>`
            : ''}
          <section class="card p4 col g1 t12 muted">
            <b class="t13" style="color:var(--ink)">Тариф · ${K.label}</b>
            ${K.parts.map((p) => html`<span>${p.label}: ${D.money(p.tariff)} / ${K.unit}${p.note ? ' ' + p.note : ''}</span>`)}
            <span>${kind === 'water' && MI.billWater ? 'Өмнөх сарын усны хэрэглээ дараа сарын СӨХ-ийн нэхэмжлэлд орно.' : K.bill}</span>
          </section>
        </aside>
      </div>
    </div>`;
  }

  /* ------------------------------ Хотхоны сан · ил тод тайлан ------------------------------ */
  // нүүр хуудсан дээрх сангийн сав — төлбөрөө төлөхийг урамшуулна
  function fundCard(s) {
    const f = S.fund();
    const pct = Math.round(f.cover * 100);
    return html`<section
      class="${cx('card p4 flex ic g4 fund-home', !s.paid && f.short && 'nudge')}"
    >
      <sokh-fund-jar cover="${f.cover}" ${Nar.flag('paid', s.paid)} size="96"></sokh-fund-jar>
      <div class="grow col g2">
        <span class="th">Хотхоны сан · ${Report.mLabel(D.CUR_MONTH)}</span>
        <b class="t18"
          >${f.short ? 'Сан ' + Report.M(f.short) + ' дутуу байна' : 'Сан хүрэлцээтэй байна'}</b
        >
        <p class="muted t13">
          ${s.paid
            ? 'Таны ' + amt() + ' сан руу орсон. Хотхоноо хамтдаа авч явж байгаад баярлалаа!'
            : 'Таны ' +
              amt() +
              ' лифтний засвар, өвлийн дулааны бэлтгэлд шууд зарцуулагдана. Зарлага бүр тайланд нийтлэгддэг.'}
        </p>
        <div class="flex ic g2">
          <div class="bar grow">
            <i
              class="${pct >= 100 ? 'okbg' : pct >= 80 ? 'warnbg' : 'badbg'}"
              style="${'width:' + pct + '%'}"
            ></i>
          </div>
          <b class="num t12">${pct}%</b>
        </div>
        <div class="flex wrap g2">
          ${s.paid
            ? ''
            : html`<button class="btn s p shine" data-act="pay">
                ${ic('coins', 15)}Хувь нэмрээ оруулах
              </button>`}
          <a href="#/report" class="btn s">${ic('chart', 15)}Юунд зарцуулсныг харах</a>
        </div>
      </div>
    </section>`;
  }

  function reportPage() {
    const s = st();
    const f = S.fund();
    const m = ui.repM;
    const L = s.ledger.filter((x) => x.month === m);
    const Wk = s.works.filter((x) => x.month === m);
    const pub = s.reportPub[m];
    return html`<div class="col g4">
      <section class="${cx('card pad flex wrap ic g4', !s.paid && f.short && 'nudge')}">
        <sokh-fund-jar cover="${f.cover}" ${Nar.flag('paid', s.paid)} size="84"></sokh-fund-jar>
        <div class="grow col g2" style="min-width:220px">
          <h2 class="h2">СӨХ-ийн мөнгө юунд зарцуулагдаж байна вэ</h2>
          <p class="muted t13">
            СӨХ орлого, зарлага, хийсэн ажил бүрээ энд нийтэлдэг. Ажилтан ажлаа дуусгамагц танд
            мэдэгдэл очиж, энд нэмэгдэнэ.
          </p>
          ${s.paid
            ? html`<span class="chip c-ok self-start"
                >${ic('ok', 13)}Та энэ сарын төлбөрөө төлсөн</span
              >`
            : html`<button class="btn p self-start shine" data-act="pay">
                ${ic('coins', 16)}${amt()} төлж сан руу нэмэх
              </button>`}
        </div>
      </section>
      <sokh-fund-stats data="${Nar.json(f)}"></sokh-fund-stats>
      <div class="flex wrap g2 jb ic">
        ${seg(D.MONTHS, m, 'repM')}
        ${pub
          ? html`<span class="chip c-ok">${ic('ok', 13)}Тайлан нийтлэгдсэн · ${pub}</span>`
          : html`<span class="chip c-acc">Сар дуусаагүй · шууд шинэчлэгдэж байна</span>`}
      </div>
      <div class="cols c1 xl-split2">
        <section class="card pad col g3">
          <div class="flex jb ic">
            <h2 class="h2">Зарлага</h2>
            <b class="num badc">−${D.money(Report.sum(L))}</b>
          </div>
          <sokh-cat-bars data="${Nar.json(L)}"></sokh-cat-bars>
          <sokh-ledger data="${Nar.json(L)}"></sokh-ledger>
        </section>
        <section class="card pad col g3">
          <div class="flex jb ic">
            <h2 class="h2">Хийсэн ажил</h2>
            <span class="chip c-acc num">${Wk.length} ажил</span>
          </div>
          <sokh-work-timeline data="${Nar.json(Wk)}"></sokh-work-timeline>
        </section>
      </div>
      <section class="card pad col g3">
        <div class="flex wrap jb ic g2">
          <h2 class="h2">Төлбөрийн гүйцэтгэл · байраар</h2>
          <span class="muted t12">★ — таны байр</span>
        </div>
        <sokh-bld-rates data="${Nar.json(Report.rates(S.units))}" mine="${ME.b}"></sokh-bld-rates>
      </section>
    </div>`;
  }

  function parkPage() {
    const s = st();
    const p = s.park;
    const free = s.slots.filter((x) => x.zone === 'p' && x.st === 0).length;
    const mm = Math.floor(p.hold / 60),
      ss = String(p.hold % 60).padStart(2, '0');
    let side = '';
    const rs = S.slotOf(ME.b, ME.n);
    if (p.stage === 'idle' && rs && rs.st === 0)
      side = html`<span class="chip icon xl rent-chip t18 b9">${rs.id}</span
        ><b class="t18">Таны түрээсийн зогсоол сул байна</b>
        <p class="muted t13">
          ${rs.id} нь танд сар бүр ${D.money(rs.fee || 0)}-өөр хуваарилагдсан. Шууд очиж зогсоно уу
          — мэдрэгч машиныг өөрөө бүртгэнэ.
        </p>
        <button class="btn p" data-act="reserve" data-arg="${rs.id}">Одоо ашиглах</button>`;
    else if (p.stage === 'idle')
      side = free
        ? html`<span class="chip icon xl c-ok t20 b9">P</span
            ><b class="t18">${free} сул зогсоол байна</b>
            <p class="muted t13">3D зураг дээрх ногоон зогсоол дээр дарж захиална.</p>`
        : html`<b class="t18">Сул зогсоол алга</b>
            <p class="muted t13">Хэн нэгэн гармагц танд түрүүлж мэдэгдэнэ.</p>
            <button class="btn p w100" data-act="parkNotify">
              ${ic('bell', 17)}Зогсоол гарвал мэдэгдэх
            </button>`;
    if (p.stage === 'waiting')
      side = html`<span class="big-ic accbg pulse2">${ic('bell', 26)}</span
        ><b class="t18">Сул зогсоол хүлээж байна…</b
        ><span class="chip c-acc">Дараалалд ${p.pos}-рт</span
        ><button class="btn s" data-act="parkCancel">Дараалалаас гарах</button>`;
    if (p.stage === 'found')
      side = html`<b class="t18">${p.slot} сул боллоо!</b>
        <p class="muted t13">Таныг дараалалд 1-рт байсан тул эхэлж санал болгож байна.</p>
        <div class="flex g2 w100">
          <button class="btn grow" data-act="parkCancel">Татгалзах</button
          ><button class="btn p grow" style="flex:2" data-act="reserve" data-arg="${p.slot}">
            Захиалах
          </button>
        </div>`;
    if (p.stage === 'reserved')
      side = html`<span class="big-ic sq resbg t18 b9">${p.slot}</span
        ><b class="t18">Таны нэр дээр захиалагдсан</b
        ><span class="chip c-acc num">${ic('timer', 14)}${mm}:${ss} хадгална</span>
        <p class="muted t13">Мэдрэгч машин ирэхийг өөрөө бүртгэнэ — та юу ч дарах шаардлагагүй.</p>
        <button class="txt-btn" data-act="parkArrive">Демо: машиныг зогсоолд оруулах</button
        ><button class="btn s" data-act="parkCancel">Захиалга цуцлах</button>`;
    if (p.stage === 'parked')
      side = html`<span class="big-ic okbg">${ic('ok', 32)}</span
        ><b class="t18">${p.slot}-д зогссон</b>
        <p class="muted t13">${ME.plate} · мэдрэгчээр автоматаар бүртгэгдсэн</p>
        <button class="txt-btn" data-act="parkLeave">Демо: машин гарах</button>`;
    return html`<div class="col g4">
      <section class="card p5 col g3 ic center">${side}</section>
      <section class="card p0 ovh park-box">
        <sokh-scene3d key="lot3d"></sokh-scene3d>
        <div class="map-title">
          <b class="t18 b9">Гадна зогсоол · ${Layout.slots(D.LAYOUT)} байр</b>
          <p class="t12 b" style="color:#7A7365">Ногоон P — сул. Дарж 10 минут захиална.</p>
        </div>
      </section>
    </div>`;
  }
  function parkAfter(view) {
    const lot = view.querySelector('sokh-scene3d').use((host) =>
      Scenes.parking(host, {
        zone: 'p',
        onPick: (sl) => {
          if (sl.st === 0 && st().park.stage === 'idle') S.reserveSlot(sl.id);
        },
      }),
    );
    lot.update({ slots: st().slots, selected: st().park.slot });
  }

  function profile() {
    const s = st();
    const hist = s.reqs.filter((q) => q.b === ME.b && q.u === ME.n);
    return html`<div class="cols c1 lg-c2 max-5">
      <section class="card p5 col g3">
        <div class="flex ic g3">
          <span class="avatar t20" style="width:56px;height:56px">${ME.name.slice(0, 1)}</span>
          <div>
            <b class="t18">${ME.name}</b>
            <p class="muted t14 num">${ME.b}-р байр · ${ME.n} тоот</p>
          </div>
        </div>
        ${[
          ['Утас', ME.phone || '9911 2233'],
          ['Оршин суугч', (ME.fam || 4) + ' хүн'],
          ['Автомашин', ME.plate || '—'],
        ].map(
          ([k, v]) =>
            html`<div class="flex jb t13 bt pt2"><span class="muted">${k}</span><b>${v}</b></div>`,
        )}
        <div class="flex ic g3 bt pt3">
          <div class="grow">
            <span class="th">Харагдац</span
            ><b class="block t14">${s.theme === 'dark' ? 'Харанхуй горим' : 'Гэрэлтэй горим'}</b>
          </div>
          ${Shell.themeBtn('alt')}
        </div>
        ${S.remote
          ? ''
          : html`<button class="txt-btn self-start" data-act="reset">
              Демо өгөгдлийг анхны байдалд оруулах
            </button>`}
      </section>
      <section class="card p5 col g1">
        <h2 class="h2 mb2">Хүсэлтийн түүх</h2>
        <div class="list">
          ${hist.map(
            (q) =>
              html`<div class="flex ic g3 py2 t13" data-key="${q.id}">
                <span class="${'chip icon s round ' + (q.st === 4 ? 'c-ok' : 'c-acc')}"
                  >${ic('ok', 15)}</span
                ><span class="grow"
                  ><b class="block">#${q.id} ${q.title}</b
                  ><span class="muted t12">${q.by || '—'}</span></span
                ><span class="chip c-mute">${REQ_STATUS[q.st]}</span>
              </div>`,
          )}
        </div>
      </section>
    </div>`;
  }

  /* ------------------------------ Төлбөр / хүсэлтийн sheet ------------------------------ */
  const CH = [
    ['QPay', '#E2382A'],
    ['SocialPay', '#1F8AE5'],
    ['Хаан банк', '#0E7A4A'],
    ['Голомт банк', '#2B4C9B'],
  ];
  const pay = { ch: 0, stage: 'choose', p: 0 };
  function paySheet() {
    if (pay.stage === 'process')
      return html`<div class="col ic g4 py2" style="padding:24px 0">
        <b>${CH[pay.ch][0]}-д холбогдож байна…</b>
        <div class="bar w100" style="height:12px"><i style="${'width:' + pay.p + '%'}"></i></div>
      </div>`;
    if (pay.stage === 'done')
      return html`<div class="col ic g3 center">
        <span class="big-ic okbg bob" style="width:80px;height:80px">${ic('ok', 40)}</span
        ><b class="t20">Төлбөр амжилттай!</b>
        <p class="muted t14">${amt()} · төлбөр баталгаажлаа. Цэцэг тань дахин цэцэглэлээ.</p>
        <button class="btn p w100" data-act="__close">Болсон</button>
      </div>`;
    return html`<div class="flex jb ic">
        <h2 class="t20 b">Төлбөр төлөх</h2>
        <button data-act="__close" aria-label="Хаах">${ic('x', 22)}</button>
      </div>
      <div class="card p4 flex jb ib">
        <span class="muted t14">${bill().label}ын СӨХ төлбөр</span
        ><b class="num t24">${money(bill().due || bill().total)}</b>
      </div>
      <div class="cols gs c2">
        ${CH.map(
          ([l, c], i) =>
            html`<button
              class="${cx('card p3 flex ic g2', pay.ch === i && 'sel')}"
              data-act="payCh"
              data-arg="${i}"
            >
              <span class="bank" style="${'background:' + c}">${l.slice(0, 2)}</span
              ><b class="t13">${l}</b>
            </button>`,
        )}
      </div>
      <button class="btn p lg" data-act="payGo">${CH[pay.ch][0]}-аар төлөх</button>`;
  }
  function openPay() {
    Object.assign(pay, { stage: 'choose', p: 0 });
    Nar.modal.open(paySheet, {
      lock: () => pay.stage === 'process',
      onClose: () => {
        if (pay.stage === 'done' && ui.guide === 'pay') set({ guide: 'thanks', mini: false });
      },
    });
  }

  const req = { cat: 'Лифт', title: '', p: 'MED', desc: '', photo: false };
  function reqSheet() {
    return html`<div class="flex jb ic">
        <h2 class="t20 b">Хүсэлт илгээх</h2>
        <button data-act="__close" aria-label="Хаах">${ic('x', 22)}</button>
      </div>
      <div class="flex wrap g1">
        ${['Лифт', 'Сантехник', 'Цахилгаан', 'Дулаан', 'Ариун цэвэр', 'Бусад'].map(
          (c) =>
            html`<button
              class="${cx('pill', req.cat === c && 'on')}"
              data-act="reqCat"
              data-arg="${c}"
            >
              ${c}
            </button>`,
        )}
      </div>
      <label class="field"
        >Гарчиг<input
          class="inp"
          data-in="reqTitle"
          value="${req.title}"
          placeholder="Жишээ: Лифт ажиллахгүй байна"
      /></label>
      <label class="field"
        >Дэлгэрэнгүй<textarea class="inp" data-in="reqDesc">${req.desc}</textarea>
      </label>
      ${seg(
        [
          ['LOW', 'Бага'],
          ['MED', 'Дунд'],
          ['HIGH', 'Яаралтай'],
        ],
        req.p,
        'reqP',
      )}
      <button class="${cx('btn', req.photo && 'c-ok')}" data-act="reqPhoto">
        ${ic('camera', 16)}${req.photo ? 'Зураг хавсаргасан ✓' : 'Зураг хавсаргах'}
      </button>
      <button class="btn p lg" data-act="reqSend" ${req.title.trim() ? '' : Nar.raw('disabled')}>
        Илгээх
      </button>`;
  }
  function openReq(cat = 'Лифт', title = '') {
    Object.assign(req, { cat, title, p: 'MED', desc: '', photo: false });
    Nar.modal.open(reqSheet);
  }

  /* ------------------------------ Хөтөч "Сараа" ------------------------------ */
  const CATS = [
    ['Лифт', 'Лифт ажиллахгүй байна'],
    ['Сантехник', 'Ус гоожиж байна'],
    ['Цахилгаан', 'Гэрэл, цахилгаан тасарсан'],
    ['Дулаан', 'Халаалт хүйтэн байна'],
    ['Бусад', 'Бусад асуудал'],
  ];
  function guideSteps() {
    const paid = st().paid;
    return {
      hello: {
        msg: paid
          ? 'Сайн байна уу, ' + ME.name + '! Энэ сарын төлбөр тань төлөгдсөн байна. Өөр юугаар туслах вэ?'
          : 'Сайн байна уу, ' +
            ME.name +
            '! Би Сараа — таны СӨХ хөтөч. Танд ' +
            amt() +
            ' төлбөр байна. Одоо төлөх үү, эсвэл ямар нэг асуудал байна уу?',
        opts: (paid ? [] : [['Төлбөр төлөх', 'g:pay', 1]]).concat([
          ['Асуудал мэдэгдэх', 'g:issue'],
          ['Зогсоол хайх', 'g:park'],
          ['Дараа', 'g:mini', 0, 1],
        ]),
      },
      pay: {
        msg: 'Энэ бол таны төлбөрийн хэсэг. ' + amt() + '-ийг QPay, SocialPay эсвэл банкны аппаар нэг товшилтоор төлнө. Төлмөгц цэцэг тань дахин цэцэглэнэ.',
        opts: [
          ['Төлөх →', 'g:payNow', 1],
          ['Буцах', 'g:hello', 0, 1],
        ],
      },
      thanks: {
        msg: 'Баярлалаа! Төлбөр амжилттай төлөгдлөө. eBarimt имэйлээр очсон, цэцэг тань дахин цэцэглэлээ.',
        opts: [['Нүүр хуудас', 'g:home', 1]],
      },
      issue: {
        msg: 'Ямар асуудал гарсан бэ? Төрлөө сонговол хүсэлтийн маягтыг би бөглөөд өгье.',
        opts: CATS.map(([c], i) => [c, 'g:cat' + i]).concat([['Буцах', 'g:hello', 0, 1]]),
      },
      sent: {
        msg: 'Хүсэлт тань илгээгдлээ! Ажилтан хүлээн авмагц, засвар эхлэх, дуусах бүрт танд мэдэгдэл очно.',
        opts: [['Ойлголоо', 'g:done', 1]],
      },
      park: {
        msg: 'Ногоон "P" тэмдэгтэй зогсоол сул байна. Дээр нь дарвал 10 минут танд хадгална. Хулганаар чирж 3D зургийг эргүүлж болно.',
        opts: [
          ['Ойлголоо', 'g:mini', 1],
          ['Буцах', 'g:back', 0, 1],
        ],
      },
    };
  }
  function guide() {
    if (ui.mini)
      return html`<button
        class="guide-mini view-in"
        data-act="guide"
        data-arg="g:open"
        aria-label="СӨХ хөтөч Сараа-г нээх"
      >
        <sokh-avatar size="50"></sokh-avatar><span class="guide-dot"></span>
      </button>`;
    const cur = guideSteps()[ui.guide];
    return html`<div class="guide view-in" role="dialog" aria-label="СӨХ хөтөч Сараа">
      <div class="bob no-shrink guide-av"><sokh-avatar></sokh-avatar></div>
      <div class="card guide-bubble col g2">
        <div class="flex ic g2">
          <b class="t13">Сараа</b><span class="muted t11 b">СӨХ хөтөч</span
          ><button class="ml-auto faint" data-act="guide" data-arg="g:mini" aria-label="Нуух">
            ${ic('x', 16)}
          </button>
        </div>
        <p class="t14 semi view-in" data-key="${'gm' + ui.gk}">${cur.msg}</p>
        <div class="flex wrap g1">
          ${cur.opts.map(
            ([l, a, p, q]) =>
              html`<button
                class="${cx('pill', p && 'on', q && 'ghost')}"
                data-act="guide"
                data-arg="${a}"
              >
                ${l}
              </button>`,
          )}
        </div>
      </div>
    </div>`;
  }
  const go = (g) => set({ guide: g, gk: ui.gk + 1 });
  function guideAct(a) {
    const k = a.slice(2);
    if (k === 'open') return set({ mini: false });
    if (k === 'mini') return set({ mini: true });
    if (k === 'pay') {
      Nar.router.go('pay');
      return go('pay');
    }
    if (k === 'payNow') {
      openPay();
      return set({ mini: true });
    }
    if (k === 'home') {
      Nar.router.go('');
      return set({ mini: true, guide: 'hello' });
    }
    if (k === 'park') {
      Nar.router.go('parking');
      return go('park');
    }
    if (k === 'back') {
      Nar.router.go('');
      return go('hello');
    }
    if (k === 'done') return set({ guide: 'hello', mini: true });
    if (k.startsWith('cat')) {
      const [c, t] = CATS[Number(k.slice(3))];
      openReq(c, t);
      return set({ guide: 'sent', mini: true, gk: ui.gk + 1 });
    }
    go(k);
  }
  setTimeout(() => set({ mini: false }), 900);

  Shell.boot({
    role: 'resident',
    brand: 'СӨХ Platform',
    sub: D.LAYOUT.n + ' · ' + D.ME.b + '-р байр ' + D.ME.n + ' тоот',
    profile: () =>
      html`<div class="side-profile">
        <span class="avatar">${ME.name.slice(0, 1)}</span>
        <div>
          <b class="t14">${ME.name}</b
          ><span class="block t12 side-mu num">${ME.b}-р байр · ${ME.n} тоот</span>
        </div>
      </div>`,
    nav: () => {
      const s = st();
      return [
        { h: '', label: 'Нүүр', icon: 'home' },
        { h: 'pay', label: 'Төлбөр', icon: 'card', badge: s.paid ? 0 : 1 },
        { h: 'water', label: 'Тоолуур', icon: 'droplet' },
        { h: 'report', label: 'Тайлан', icon: 'chart' },
        { h: 'parking', label: 'Зогсоол', icon: 'car' },
        {
          h: 'notifications',
          label: 'Мэдэгдэл',
          icon: 'bell',
          badge: s.notifs.resident.filter((n) => n.unread).length,
          bn: false, // гар утсанд дээд мөрний хонхоор нээнэ
        },
        { h: 'profile', label: 'Профайл', icon: 'user' },
      ];
    },
    routes: {
      '': {
        title: 'Сайн байна уу, ' + ME.name,
        topics: ['pay', 'wilt', 'reqs', 'slots', 'park', 'leaks', 'notifs', 'fund', 'ledger'],
        view: home,
      },
      pay: { title: 'Төлбөр', topics: ['pay', 'wilt', 'ledger'], view: payPage },
      water: { title: 'Ус · Дулаан · Цахилгаан', topics: ['water', 'pay'], view: waterPage },
      report: {
        title: 'Ил тод тайлан',
        topics: ['ledger', 'works', 'fund', 'pay', 'payments'],
        view: reportPage,
      },
      parking: { title: 'Зогсоол', topics: ['slots', 'park'], view: parkPage, after: parkAfter },
      profile: { title: 'Профайл', topics: ['reqs', 'theme'], view: profile },
    },
    extra: guide,
    extraTopics: ['ui', 'pay'],
    actions: {
      pay: openPay,
      req: () => openReq(),
      go: (h) => Nar.router.go(h),
      repM: (m) => set({ repM: m }),
      ut: (k) => set({ ut: k }),
      mtrSend: async () => {
        const v = {};
        Object.entries(mf).forEach(([k, x]) => String(x || '').trim() && (v[k] = String(x).trim()));
        if (!Object.keys(v).length) return S.toast('Заалт оруулна уу', '', 'warn');
        const r = await S.meterSave(v);
        if (r.ok) {
          Object.keys(mf).forEach((k) => delete mf[k]);
          document.querySelectorAll('[data-in="mtrIn"]').forEach((el) => (el.value = ''));
        }
      },
      demoLeak: () => S.newLeak(ME.b, ME.n, ROOMS[0]),
      reserve: (id) => S.reserveSlot(id),
      parkNotify: () => S.parkNotify(),
      parkCancel: () => S.parkCancel(),
      parkArrive: () => S.parkArrive(),
      parkLeave: () => S.parkLeave(),
      reset: () => {
        S.reset();
        S.toast('Демо өгөгдөл шинэчлэгдлээ', 'Анхны байдалд орлоо', 'acc');
      },
      payCh: (i) => {
        pay.ch = Number(i);
        Nar.modal.refresh();
      },
      payGo: () => {
        pay.stage = 'process';
        pay.p = 0;
        Nar.modal.refresh();
        // server-ийн хариу ирэх хүртэл 90%-д хүлээнэ (демо горимд S.pay() шууд дуусна)
        let done = null;
        Promise.resolve(S.pay(CH[pay.ch][0])).then((ok) => (done = ok !== false));
        const t = setInterval(() => {
          if (pay.p < 90 || done !== null) pay.p = Math.min(100, pay.p + 5);
          if (pay.p >= 100 && done !== null) {
            clearInterval(t);
            pay.stage = done ? 'done' : 'choose';
          }
          Nar.modal.refresh();
        }, 70);
      },
      reqCat: (c) => {
        req.cat = c;
        Nar.modal.refresh();
      },
      reqP: (p) => {
        req.p = p;
        Nar.modal.refresh();
      },
      reqPhoto: () => {
        if (!S.remote) {
          req.photo = true;
          return Nar.modal.refresh();
        }
        S.pickRequestPhoto().then((ok) => {
          req.photo = ok;
          Nar.modal.refresh();
        });
      },
      reqSend: () => {
        if (!req.title.trim()) return;
        Promise.resolve(
          S.newRequest({
            title: req.title,
            cat: req.cat,
            p: req.p,
            desc: req.desc || req.title,
          }),
        ).then((id) => {
          if (!id) return;
          S.toast('Хүсэлт илгээгдлээ', id + ' · ангиллын бүх ажилтанд очлоо', 'acc');
          Nar.modal.close(true);
        });
      },
      guide: guideAct,
    },
    inputs: {
      mtrIn: (v, el) => (mf[el.dataset.k] = v),
      reqTitle: (v) => {
        req.title = v;
        Nar.modal.refresh();
      },
      reqDesc: (v) => {
        req.desc = v;
      },
    },
  });
  // төлбөр амжилттай болмогц хөтөч "баярлалаа" гэж хэлнэ
  S.on((T) => {
    if (T.includes('pay') && st().paid && ui.guide === 'pay') set({ guide: 'thanks', mini: false });
  });
})();
