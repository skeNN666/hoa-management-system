/* СӨХ Platform — Оршин суугч (resident.html) */
(function () {
  if (!Api.guard('resident')) return; // өөр эрхтэй хэрэглэгч → өөрийнх нь хуудас
  const { html, cx } = Nar;
  const { ic, seg } = Shell;
  const { ME, REQ_STATUS } = D;
  const ROOMS = ['Угаалгын өрөө', 'Гал тогоо', 'Бойлер'];
  const ui = { guide: 'hello', mini: true, gk: 0, repM: D.CUR_MONTH, ut: 'water', rqTab: 'open' };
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
  // Нэг харахад: төлбөр → сан → хүсэлт → зогсоол. Ус алдвал хамгийн дээр гарна.
  const LEAK_NAME = {
    active: 'Ус алдаж байна',
    closed: 'Хавхлага хаагдсан',
    fixing: 'Засварлаж байна',
  };
  function home() {
    const s = st();
    const mine = s.reqs.filter((q) => q.b === ME.b && q.u === ME.n);
    const cur =
      mine.find((q) => q.st < 4) || mine.find((q) => q.st === 4 && Date.now() - q.stAt < 45000);
    const free = s.slots.filter((x) => x.zone === 'p' && x.st === 0).length;
    const myLeak = s.leaks.find((x) => x.b === ME.b && x.u === ME.n && x.st !== 'fixed');
    const park = s.park;
    const rentSlot = S.slotOf(ME.b, ME.n); // СӨХ-өөс айлд хуваарилсан түрээсийн зогсоол
    const curMsg = cur
      ? [
          'СӨХ хүлээн авахыг хүлээж байна',
          `${cur.by} хүлээн авч, танай руу явж байна`,
          `${cur.by} засвар хийж байна`,
          'Материал хүлээж байна',
          `${cur.by} засаж дууслаа`,
        ][cur.st]
      : '';
    const parkText =
      park.stage === 'parked'
        ? park.slot + '-д зогссон'
        : park.stage === 'reserved'
          ? park.slot + ' танд хадгалагдаж байна'
          : free
            ? free + ' сул зогсоол байна'
            : 'Сул зогсоол алга';
    return html`<div class="cols c1 xl-side" style="--sw:360px">
      <div class="col g4">
        ${myLeak
          ? html`<section
              class="${cx('card p4 flex wrap ic g3', myLeak.st === 'active' && 'hot')}"
              role="alert"
            >
              <span class="${'chip icon m ' + (myLeak.st === 'active' ? 'c-bad' : 'c-warn')}"
                >${ic('droplet', 20)}</span
              >
              <div class="grow col">
                <span class="t15">${LEAK_NAME[myLeak.st]} · ${myLeak.room}</span>
                <span class="muted t13"
                  >${myLeak.st === 'active'
                    ? 'Хавхлага автоматаар хаагдана. СӨХ, сантехникчид мэдэгдсэн.'
                    : 'Сантехникч удахгүй засна. Танаас юу ч шаардлагагүй.'}</span
                >
              </div>
            </section>`
          : ''}
        <section class="card pad-l flex ic g4">
          <div class="grow col g2">
            <span class="muted t13">${bill().label}ын төлбөр</span>
            <span class="${cx('num t40 tight', s.paid && 'okc')}">${amt()}</span>
            <span class="muted t13">${s.paid ? 'Төлөгдсөн. Баярлалаа!' : dueLine()}</span>
            ${s.paid
              ? ''
              : html`<button class="btn p lg self-start mt1" data-act="pay">
                  Төлөх ${ic('arrow-right', 16)}
                </button>`}
          </div>
          <sokh-flower wilt="${s.wilt}" ${Nar.flag('paid', s.paid)} size="120"></sokh-flower>
        </section>
        ${bill().dueDate || s.paid
          ? html`<sokh-due
              days="${bill().days || 0}"
              date="${bill().dueDate || ''}"
              amt="${amt()}"
              ${Nar.flag('paid', s.paid || !bill().due)}
            ></sokh-due>`
          : ''}
        ${fundCard(s)}
      </div>
      <aside class="col g4">
        ${cur
          ? html`<section class="card p4 col g3">
              <div class="flex jb ic">
                <a href="#/requests" class="th link-th">Миний хүсэлт ${ic('chevron-right', 13)}</a
                ><span
                  class="${'chip ' + (cur.st === 4 ? 'c-ok' : cur.st === 2 ? 'c-warn' : 'c-acc')}"
                  >${REQ_STATUS[cur.st]}</span
                >
              </div>
              <button class="rq-link t15" data-act="rqOpen" data-arg="${cur.id}">
                ${cur.title}
              </button>
              <span class="muted t13">${curMsg}</span>
              <div class="track">
                ${[0, 1, 2, 4].map(
                  (k, i) =>
                    html`<span class="${cx('tr-dot', cur.st >= k && 'on')}"></span>${i < 3
                        ? html`<span class="${cx('tr-line', cur.st > k && 'on')}"></span>`
                        : ''}`,
                )}
              </div>
              <div class="flex jb t11 muted">
                <span>Илгээсэн</span><span>Хүлээн авсан</span><span>Хийгдэж байна</span
                ><span>Дууссан</span>
              </div>
            </section>`
          : ''}
        <button class="btn p" data-act="req">${ic('plus', 17)}Хүсэлт гаргах</button>
        <a href="#/parking" class="card p4 flex ic g3">
          <span class="${cx('free-box', free ? 'ok' : 'bad')}"
            ><span class="num t24">${free}</span><span class="t11">сул</span></span
          >
          <div class="grow col">
            <span class="t14">${parkText}</span>
            <span class="muted t12"
              >${rentSlot ? 'Таны түрээсийн зогсоол: ' + rentSlot.id : 'Гадна зогсоол'}</span
            >
          </div>
          ${ic('arrow-right', 16)}
        </a>
        <section class="card p4 col g1">
          <div class="flex jb ic mb1">
            <span class="th">Мэдэгдэл</span><a href="#/notifications" class="link">Бүгд →</a>
          </div>
          <div class="list">
            ${s.notifs.resident
              .slice(0, 3)
              .map(
                (n) =>
                  html`<div class="py2" data-key="${'n' + n.id}">
                    <span class="t13 block">${n.t}</span><span class="muted t12">${n.s}</span>
                  </div>`,
              )}
          </div>
        </section>
        ${myLeak
          ? ''
          : html`<div class="flex ic jb g2 t12 muted">
              <span class="flex ic g2">${ic('droplet', 14)}Ус мэдрэгч хэвийн</span
              ><button class="txt-btn" data-act="demoLeak">Туршилт</button>
            </div>`}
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
          : html`<button class="btn p lg w100" data-act="pay">Одоо төлөх</button>`}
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
        <p class="muted t12">Энэ сарын зарлагаар ойролцоогоор тооцов.</p>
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
              html`<div
                class="flex ic g3 py2 t13"
                data-key="${d}"
                data-f=""
                data-date="${Filter.day(d)}"
              >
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
      return waterMsg(
        'Сервертэй холбогдоогүй байна',
        'Тоолуурын заалт нэвтэрч орсны дараа харагдана.',
      );
    if (!ME.b)
      return waterMsg(
        'Айл холбогдоогүй байна',
        'Таны бүртгэлийг айлтай холбохыг СӨХ-өөс хүснэ үү.',
      );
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
                          <span class="flex ic g1 t12 b"
                            ><i class="${'w-key ' + p.k}"></i>${p.label}</span
                          >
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
                    <b class="w-meter num">${w.meter[p.k] == null ? '—' : r3(w.meter[p.k])}</b>${w
                      .lastAt[p.k]
                      ? ' (' + Util.mLabel(w.lastAt[p.k].m) + ')'
                      : ''}</span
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
                <span class="muted t12"
                  >Тоолуур дээрх тоог бүтнээр нь бичнэ үү. Хоосон талбарыг алгасна.</span
                >
                <div class="cols gs c2">
                  ${['cold', 'hot', 'gcal', 'kwh'].map(
                    (k) =>
                      html`<label class="field"
                        >${MLBL[k]} (${MUNIT[k]})<input
                          class="inp num"
                          inputmode="decimal"
                          data-in="mtrIn"
                          data-k="${k}"
                          placeholder="${det && det.last && det.last[k]
                            ? String(det.last[k].v)
                            : '0'}"
                      /></label>`,
                  )}
                </div>
                <button class="btn p self-start" data-act="mtrSend">${ic('ok', 15)}Илгээх</button>
                ${readCur.length
                  ? html`<span class="okc t12"
                      >${ic('ok', 13)}Энэ сард илгээсэн:
                      ${readCur.map((r) => MLBL[r.part] + ' ' + r3(r.value)).join(' · ')}</span
                    >`
                  : ''}
              </section>`
            : ''}
          <section class="card p5 col g2">
            <span class="th">Байрны дундажтай харьцуулбал · ${Util.mLabel(l.m)}</span>
            ${diff != null
              ? html`<b class="${cx('t18', diff > 20 ? 'badc' : diff < 0 ? 'okc' : '')}"
                    >${diff === 0
                      ? 'Дундажтай ижил'
                      : diff > 0
                        ? 'Дунджаас ' + diff + '% их'
                        : 'Дунджаас ' + -diff + '% бага'}</b
                  >
                  <span class="muted t13"
                    >Та ${fm(l.tot)} · ${ME.b}-р байрны айлын дундаж ${fm(avg)}</span
                  >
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
                      ><span
                        ><b class="num">${r3(r.value)}</b>
                        <span class="faint">· ${SRC[r.source] || ''}</span></span
                      >
                    </div>`,
                )}
              </section>`
            : ''}
          <section class="card p4 col g1 t12 muted">
            <b class="t13" style="color:var(--ink)">Тариф · ${K.label}</b>
            ${K.parts.map(
              (p) =>
                html`<span
                  >${p.label}: ${D.money(p.tariff)} / ${K.unit}${p.note ? ' ' + p.note : ''}</span
                >`,
            )}
            <span
              >${kind === 'water' && MI.billWater
                ? 'Өмнөх сарын усны хэрэглээ дараа сарын СӨХ-ийн нэхэмжлэлд орно.'
                : K.bill}</span
            >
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
    return html`<a href="#/report" class="card p4 flex ic g4">
      <sokh-fund-jar cover="${f.cover}" ${Nar.flag('paid', s.paid)} size="72"></sokh-fund-jar>
      <div class="grow col g2">
        <span class="th">Хотхоны сан · ${Report.mLabel(D.CUR_MONTH)}</span>
        <span class="t15"
          >${f.short ? 'Сан ' + Report.M(f.short) + ' дутуу байна' : 'Сан хүрэлцээтэй байна'}</span
        >
        <div class="flex ic g2">
          <div class="bar grow">
            <i
              class="${pct >= 100 ? 'okbg' : pct >= 80 ? 'warnbg' : 'badbg'}"
              style="${'width:' + pct + '%'}"
            ></i>
          </div>
          <span class="num t12">${pct}%</span>
        </div>
        <span class="link">Мөнгө юунд зарцуулагдсаныг харах →</span>
      </div>
    </a>`;
  }

  function reportPage() {
    const s = st();
    const f = S.fund();
    const m = ui.repM;
    const L = s.ledger.filter((x) => x.month === m);
    const Wk = s.works.filter((x) => x.month === m);
    return html`<div class="col g4">
      <section class="${cx('card pad flex wrap ic g4', !s.paid && f.short && 'nudge')}">
        <sokh-fund-jar cover="${f.cover}" ${Nar.flag('paid', s.paid)} size="84"></sokh-fund-jar>
        <div class="grow col g2" style="min-width:220px">
          <h2 class="h2">СӨХ-ийн мөнгө юунд зарцуулагдаж байна вэ</h2>
          ${s.paid
            ? html`<span class="chip c-ok self-start"
                >${ic('ok', 13)}Та энэ сарын төлбөрөө төлсөн</span
              >`
            : html`<button class="btn p self-start" data-act="pay">
                ${ic('coins', 16)}${amt()} төлж сан руу нэмэх
              </button>`}
        </div>
      </section>
      <sokh-fund-stats data="${Nar.json(f)}"></sokh-fund-stats>
      <section class="card pad flex wrap ic jb g4">
        <div class="flex wrap g5">
          <div class="col g1">
            <span class="th">Зарлага</span>
            <span class="num t24">${D.money(Report.sum(L))}</span>
          </div>
          <div class="col g1">
            <span class="th">Хийсэн ажил</span>
            <span class="num t24">${Wk.length}</span>
          </div>
        </div>
        <div class="flex wrap ic g2">
          ${seg(D.MONTHS, m, 'repM')}
          <button class="btn s" data-act="repPdf" title="Хэвлэх цонхонд «PDF болгон хадгалах»-ыг сонгоно">
            ${ic('file', 15)}PDF
          </button>
        </div>
      </section>
      <section class="card pad col g3">
        <div class="flex wrap jb ic g2">
          <h2 class="h2">Төлбөрийн гүйцэтгэл · байраар</h2>
          <span class="muted t12">★ — таны байр</span>
        </div>
        <sokh-bld-rates data="${Nar.json(Report.rates(S.units))}" mine="${ME.b}"></sokh-bld-rates>
      </section>
    </div>`;
  }

  /* ------------------------------ Зогсоол ------------------------------ */
  // Зогсоолыг дээрээс харсан бодит байдлаар нь: асфальт, цагаан зураас, машин, мэдрэгчийн гэрэл.
  function parkStatus(s, p, free) {
    const rs = S.slotOf(ME.b, ME.n);
    const mm = Math.floor(p.hold / 60),
      ss = String(p.hold % 60).padStart(2, '0');
    const btn = (label, act, arg, primary) =>
      html`<button class="${cx('btn s', primary && 'p')}" data-act="${act}" data-arg="${arg || ''}">
        ${label}
      </button>`;
    if (p.stage === 'waiting')
      return {
        t: 'Сул зогсоол хүлээж байна',
        d: 'Та дараалалд ' + p.pos + '-рт байна. Гармагц танд мэдэгдэнэ.',
        a: btn('Дараалалаас гарах', 'parkCancel'),
      };
    if (p.stage === 'found')
      return {
        t: p.slot + ' сул боллоо',
        d: 'Та дараалалд эхэнд байсан тул танд санал болгож байна.',
        a: html`${btn('Татгалзах', 'parkCancel')}${btn('Захиалах', 'reserve', p.slot, 1)}`,
      };
    if (p.stage === 'reserved')
      return {
        t: p.slot + ' танд хадгалагдаж байна',
        d: mm + ':' + ss + ' үлдлээ · очиж зогсоход мэдрэгч өөрөө бүртгэнэ.',
        a: html`<button class="txt-btn" data-act="parkArrive">Туршилт: машин ирлээ</button>${btn(
            'Цуцлах',
            'parkCancel',
          )}`,
      };
    if (p.stage === 'parked')
      return {
        t: p.slot + '-д зогссон',
        d: (ME.plate || 'Таны машин') + ' · мэдрэгч автоматаар бүртгэсэн',
        a: html`<button class="txt-btn" data-act="parkLeave">Туршилт: машин гарлаа</button>`,
      };
    if (rs && rs.st === 0)
      return {
        t: 'Таны түрээсийн ' + rs.id + ' сул байна',
        d: 'Шууд очиж зогсоно уу. Мэдрэгч машиныг өөрөө бүртгэнэ.',
        a: btn('Одоо ашиглах', 'reserve', rs.id, 1),
      };
    return free
      ? {
          t: free + ' сул зогсоол байна',
          d: 'Ногоон гэрэлтэй зогсоол дээр дарвал 10 минут танд хадгална.',
          a: '',
        }
      : {
          t: 'Сул зогсоол алга',
          d: 'Хэн нэгэн гармагц танд түрүүлж мэдэгдэнэ.',
          a: btn('Гарвал мэдэгдэх', 'parkNotify', '', 1),
        };
  }

  function parkPage() {
    const s = st();
    const p = s.park;
    const all = s.slots.filter((x) => x.zone === 'p');
    const rent = S.slotOf(ME.b, ME.n);
    const canPick = p.stage === 'idle';
    const tone = (sl) =>
      sl.mine || p.slot === sl.id || (rent && rent.id === sl.id)
        ? 'mine'
        : sl.st === 3
          ? 'res'
          : sl.st === 1 || sl.st === 2
            ? 'occ'
            : sl.own
              ? 'own'
              : 'free';
    const free = all.filter((sl) => tone(sl) === 'free').length;
    const stat = parkStatus(s, p, free);

    return html`<section class="card p5 col g4">
      <div class="flex wrap jb ic g3">
        <div class="col g1">
          <h2 class="t20">${stat.t}</h2>
          <p class="muted t13">${stat.d}</p>
        </div>
        <div class="flex wrap ic g2">${stat.a}</div>
      </div>
      <div class="park-box park-r card p0 ovh">
        <sokh-scene3d key="park-p"></sokh-scene3d>
      </div>
      <p class="faint t12">
        ${canPick
          ? 'Ногоон гэрэлтэй зогсоол дээр дарвал 10 минут танд хадгална. Чирж эргүүлнэ, хуруугаар томруулна.'
          : 'Чирж эргүүлнэ, хуруугаар томруулна.'}
      </p>
    </section>`;
  }
  // 3D зогсоол (админтай ижил загвар): ногоон LED — сул, улаан — машинтай
  function parkAfter(view) {
    const el = view.querySelector('sokh-scene3d[key="park-p"]');
    if (!el) return;
    const s = st();
    const p = s.park;
    const rent = S.slotOf(ME.b, ME.n);
    const slots = s.slots.map((sl) =>
      p.slot === sl.id && !sl.mine && p.stage !== 'idle'
        ? Object.assign({}, sl, { mine: true })
        : sl,
    );
    el.use((host) =>
      Scenes.parking(host, {
        zone: 'p',
        onPick: (sl) => {
          const ps = st().park;
          const own = rent && rent.id === sl.id;
          if (ps.stage === 'idle' && sl.st === 0 && (!sl.own || own || sl.mine))
            S.reserveSlot(sl.id);
        },
      }),
    ).update({ slots, selected: p.stage !== 'idle' ? p.slot : null });
  }

  /* ------------------------------ Миний хүсэлт ------------------------------ */
  const RQ_MSG = [
    'СӨХ хүлээн авахыг хүлээж байна',
    'Ажилтан хүлээн авлаа',
    'Засвар хийгдэж байна',
    'Материал хүлээж байна',
    'Засвар дууссан — шалгаад хаана уу',
  ];
  function reqPage() {
    const s = st();
    const mine = s.reqs.filter((q) => q.b === ME.b && q.u === ME.n && !q.closed);
    const done = mine.filter((q) => q.st === 4).length;
    const tabs = [
      ['open', 'Идэвхтэй', mine.length],
      ['arc', 'Хаагдсан', 0],
    ];
    // dropdown: мөр дээр дарахад доошоо задарч зураг, түүх, хаах товч гарна
    const card = (q) =>
      html`<div class="${cx('card rq-acc', ReqUI.expanded(q.id) && 'open')}" data-key="${q.id}">
        <button
          class="p4 col g2 rq-card"
          data-act="rqToggle"
          data-arg="${q.id}"
          aria-expanded="${String(!!(ReqUI.expanded(q.id)))}"
        >
          <div class="flex jb ic g2">
            <span class="faint t12">#${q.id} · ${q.cat}</span>
            <span class="${'chip ' + (q.st === 4 ? 'c-ok' : q.st === 2 ? 'c-warn' : 'c-acc')}"
              >${REQ_STATUS[q.st]}</span
            >
          </div>
          <b class="t15">${q.title}</b>
          <span class="muted t13"
            >${q.st > 0 && q.st < 4 && q.by ? q.by + ' · ' : ''}${RQ_MSG[q.st]}</span
          >
          <div class="flex jb ic t12 faint">
            <span class="flex ic g1">${ic('calendar', 13)}${ReqUI.when(q.createdAt)}</span>
            <span class="flex ic g1"
              >${q.photos ? html`${ic('image', 13)}${q.photos} зураг` : ''}<span class="rq-chev"
                >${ic('chevron-down', 16)}</span
              ></span
            >
          </div>
        </button>
        ${ReqUI.panel(q.id)}
      </div>`;
    return html`<div class="col g4 max-4">
      <div class="flex wrap jb ic g2">
        <div class="seg" role="tablist" aria-label="Хүсэлт">
          ${tabs.map(
            ([k, l, n]) =>
              html`<button
                role="tab"
                aria-selected="${String(ui.rqTab === k)}"
                class="${cx(ui.rqTab === k && 'on')}"
                data-act="rqTab"
                data-arg="${k}"
              >
                ${l}${n ? ' · ' + n : ''}
              </button>`,
          )}
        </div>
        <button class="btn p s" data-act="req">${ic('plus', 16)}Хүсэлт гаргах</button>
      </div>
      ${ui.rqTab === 'arc'
        ? ReqUI.archive({
            scope: 'closed',
            title: 'Хаагдсан хүсэлт',
            intro: 'Хаасан болон цуцалсан хүсэлтүүд. Дарж засварын өмнө, дараах зургийг харна.',
          })
        : mine.length
          ? html`${done
                ? html`<p class="rq-hint">
                    ${ic('info', 15)}<span
                      >${done} хүсэлтийн засвар дууссан. Шалгаад «Засвар хийгдсэн — хаах»-ыг дарж
                      баталгаажуулна уу.</span
                    >
                  </p>`
                : ''}
              <div class="col g2">${mine.map(card)}</div>`
          : html`<div class="card empty col ic g2">
              ${ic('clipboard', 28)}<b class="t15">Идэвхтэй хүсэлт алга</b
              ><span class="muted t13">Эвдрэл, засвар гарвал «Хүсэлт гаргах»-аар илгээнэ үү.</span>
            </div>`}
    </div>`;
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
        ].map(
          ([k, v]) =>
            html`<div class="flex jb t13 bt pt2"><span class="muted">${k}</span><b>${v}</b></div>`,
        )}
        <button class="flex jb ic t13 bt pt2 w100" data-act="go" data-arg="cars">
          <span class="muted">Автомашин</span>
          <b class="flex ic g1">${ME.plate || 'Бүртгүүлэх'}${ic('chevron-right', 14)}</b>
        </button>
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
              Туршилтын өгөгдлийг анхны байдалд оруулах
            </button>`}
      </section>
      <section class="card p5 col g1">
        <div class="flex jb ic mb2">
          <h2 class="h2">Хүсэлтийн түүх</h2>
          <a href="#/requests" class="link t13">Бүгд →</a>
        </div>
        <div class="list">
          ${hist.map(
            (q) =>
              html`<button
                class="rq-hist-row"
                data-act="rqOpen"
                data-arg="${q.id}"
                data-key="${q.id}"
                data-f="${q.cat || ''}"
                data-date="${Filter.day(q.createdAt)}"
                data-by="${q.by || ''}"
              >
                <span class="${'chip icon s round ' + (q.st === 4 ? 'c-ok' : 'c-acc')}"
                  >${ic('ok', 15)}</span
                ><span class="grow"
                  ><b class="block">#${q.id} ${q.title}</b
                  ><span class="muted t12">${q.by || '—'}</span></span
                ><span class="${'chip ' + (q.closed ? 'c-ok' : 'c-mute')}"
                  >${q.closed ? 'Хаагдсан' : REQ_STATUS[q.st]}</span
                >
              </button>`,
          )}
          ${hist.length ? '' : html`<p class="muted t13 py2">Хүсэлт гаргаагүй байна.</p>`}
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

  const req = { cat: 'Лифт', title: '', p: 'MED', desc: '', photo: false, dupMsg: '' };
  /** Энэ айлд ижил ангиллаар нээлттэй (шийдэгдээгүй) хүсэлт байгаа эсэх */
  const openDup = (cat) =>
    st().reqs.find(
      (q) => q.b === ME.b && q.u === ME.n && q.cat === cat && q.st < 4 && !q.closed,
    );
  function reqSheet() {
    const dup = openDup(req.cat);
    const warn = dup
      ? html`Танд энэ асуудлаар нээлттэй хүсэлт байна:
          <b>#${dup.id} · ${dup.title}</b> (${REQ_STATUS[dup.st]})`
      : req.dupMsg;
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
        >Юу болсон бэ?<input
          class="inp"
          data-in="reqTitle"
          value="${req.title}"
          placeholder="${reqTitleOf(req.cat)}"
      /></label>
      <label class="field"
        >Дэлгэрэнгүй (заавал биш)<textarea class="inp" data-in="reqDesc">${req.desc}</textarea>
      </label>
      <span class="muted t12">Хэр яаралтай вэ?</span>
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
        ${ic(req.photo ? 'check' : 'camera', 16)}${req.photo
          ? 'Зураг хавсаргасан'
          : 'Зураг хавсаргах'}
      </button>
      ${warn
        ? html`<div class="rq-warn" role="alert">
            ${ic('alert', 16)}<span
              >${warn}. Шинэ хүсэлт илгээхийн оронд өмнөхөө хүлээнэ үү.</span
            >
          </div>
          ${dup
            ? html`<button class="btn" data-act="reqDupOpen" data-arg="${dup.id}">
                ${ic('eye', 16)}Өмнөх хүсэлтээ харах
              </button>`
            : ''}
          <button class="btn lg" data-act="reqSend" data-arg="force">Тэгсэн ч шинээр илгээх</button>`
        : html`<button class="btn p lg" data-act="reqSend">Илгээх</button>`}`;
  }
  /** Гарчиг бичээгүй бол ангиллаас нь гарчиг гаргана */
  const reqTitleOf = (cat) => (CATS.find((c) => c[0] === cat) || [cat, cat + ' асуудал'])[1];
  function openReq(cat = 'Лифт', title = '') {
    Object.assign(req, { cat, title, p: 'MED', desc: '', photo: false, dupMsg: '' });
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
          ? 'Сайн байна уу, ' +
            ME.name +
            '! Энэ сарын төлбөр тань төлөгдсөн байна. Өөр юугаар туслах вэ?'
          : 'Сайн байна уу, ' +
            ME.name +
            '! Би Сараа, таны СӨХ хөтөч. Танд ' +
            amt() +
            ' төлбөр байна. Юугаар туслах вэ?',
        opts: (paid ? [] : [['Төлбөр төлөх', 'g:pay', 1]]).concat([
          ['Асуудал мэдэгдэх', 'g:issue'],
          ['Зогсоол хайх', 'g:park'],
          ['Дараа', 'g:mini', 0, 1],
        ]),
      },
      pay: {
        msg: amt() + '-ийг QPay, SocialPay эсвэл банкны аппаар төлнө.',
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
        msg: 'Ногоон зогсоол сул байна. Дээр нь дарвал 10 минут танд хадгална.',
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
  // хөтөч зөвхөн анх орох үед өөрөө нээгдэнэ, дараа нь баруун доод буланд жижгээр хүлээнэ
  try {
    if (!localStorage.getItem('sokh-guide-seen')) {
      localStorage.setItem('sokh-guide-seen', '1');
      setTimeout(() => set({ mini: false }), 900);
    }
  } catch (e) {}

  // Машин бүртгэлийн модуль: «Миний машин» хуудсыг анх нээхэд л ачаална
  const vehP = Shell.lazyPage(['js/vehicles.js'], () => window.VehPage, (P) => P.resident);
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
        // доод цэсэнд 5 л багтана → хүсэлтийг нүүрний «Миний хүсэлт», профайлаас нээнэ
        {
          h: 'requests',
          label: 'Хүсэлт',
          icon: 'wrench',
          bn: false,
          badge: s.reqs.filter((q) => q.b === ME.b && q.u === ME.n && q.st === 4 && !q.closed)
            .length,
        },
        { h: 'pay', label: 'Төлбөр', icon: 'card', badge: s.paid ? 0 : 1 },
        { h: 'water', label: 'Тоолуур', icon: 'droplet' },
        { h: 'report', label: 'Тайлан', icon: 'chart' },
        { h: 'parking', label: 'Зогсоол', icon: 'car' },
        // Мэдэгдэл: дээд мөрний хонх болон нүүрний «Мэдэгдэл · Бүгд →»-ээр нээгдэнэ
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
      requests: { title: 'Миний хүсэлт', topics: ['reqs'], view: reqPage },
      cars: { title: 'Миний машин', topics: [], view: vehP.view },
    },
    onRoute: vehP.onRoute,
    extra: guide,
    extraTopics: ['ui', 'pay'],
    actions: {
      pay: openPay,
      req: () => openReq(),
      rqOpen: (id) => ReqUI.open(id),
      rqToggle: (id) => ReqUI.toggle(id),
      rqTab: (k) => set({ rqTab: k === 'arc' ? 'arc' : 'open' }),
      go: (h) => Nar.router.go(h),
      repM: (m) => set({ repM: m }),
      repPdf: () => Shell.lazy(['js/report-pdf.js']).then(() => ReportPDF.open(ui.repM)),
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
        S.toast('Туршилтын өгөгдөл шинэчлэгдлээ', 'Анхны байдалд орлоо', 'acc');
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
        req.dupMsg = '';
        Nar.modal.refresh();
      },
      reqDupOpen: (id) => {
        Nar.modal.close(true);
        ReqUI.open(id);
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
      reqSend: (arg) => {
        const title = req.title.trim() || reqTitleOf(req.cat);
        Promise.resolve(
          S.newRequest({
            title,
            cat: req.cat,
            p: req.p,
            desc: req.desc || title,
            force: arg === 'force',
          }),
        ).then((id) => {
          if (!id) return;
          // server давхардал илрүүлсэн (локал жагсаалт хоцорсон үед) → анхааруулгыг харуулна
          if (id.dup) {
            req.dupMsg = id.dup;
            return Nar.modal.refresh();
          }
          S.toast('Хүсэлт илгээгдлээ', 'Ажилтан хүлээн авмагц танд мэдэгдэнэ', 'acc');
          Nar.modal.close(true);
        });
      },
      guide: guideAct,
    },
    inputs: {
      mtrIn: (v, el) => (mf[el.dataset.k] = v),
      reqTitle: (v) => {
        req.title = v;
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
