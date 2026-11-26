/*
 * СӨХ Platform — store (төлөв + үйлдлүүд).
 * • Төлөв localStorage-д хадгалагдана → admin.html, staff.html, resident.html-ийг өөр өөр табд нээвэл
 *   өгөгдөл нь шууд солилцоно (оршин суугчийн хүсэлт ажилтан, удирдлага дээр тэр дороо гарна).
 * • Секунд тутмын "шууд" симуляцыг зөвхөн нэг таб (leader) ажиллуулна.
 * Backend холбохдоо action-уудыг fetch('/api/...')-аар, tick()-ийг WebSocket/SSE-ээр солино.
 */
(function () {
  if (window.S) return; // server-тэй үед js/remote.js store-ыг үүсгэсэн
  const KEY = 'sokh-v1',
    LEAD = 'sokh-leader';
  const ROOMS = ['Угаалгын өрөө', 'Гал тогоо', 'Бойлер'];
  const WORKER = {
    Лифт: 'Ж. Нарантуяа',
    Сантехник: 'С. Мөнхзул',
    Цахилгаан: 'Н. Тунгалаг',
    Дулаан: 'С. Мөнхзул',
  };
  const ME = D.ME;
  const hm = D.hm;
  let nid = Date.now() % 100000;
  let inTick = false;
  const CUR = D.CUR_MONTH;
  // хотхоны бүтцээс: байрны тоо, байр бүрийн айлын тоо
  const BL = D.BUILDINGS;
  const NB = BL.length;
  const unitOf = (b, k) => 1 + ((k - 1) % BL[b - 1].units);

  /** Жишээ: гадна зогсоолын хэдийг айлд сар бүр түрээслүүлсэн (нэг нь Батынх) */
  function seedRent(list) {
    const P = list.filter((x) => x.zone === 'p');
    const meKey = ME.b + '-' + ME.n;
    [6, 13, 20, 27, 34, 41].forEach((i, k) => {
      const s = P[i];
      if (!s) return;
      const b = (k % NB) + 1;
      s.own = k === 0 ? meKey : b + '-' + unitOf(b, 11 + k * 23);
      s.fee = 60000;
      if (k === 0) Object.assign(s, { st: 0, plate: '' }); // Батын зогсоол одоогоор хоосон
    });
    return list;
  }
  function fresh() {
    return {
      sec: 0,
      theme: null,
      slots: seedRent(D.makeSlots()),
      lights: D.LIGHTS.map((l) => ({ ...l })),
      leaks: [
        {
          id: 'LK-0430',
          b: 2,
          u: 57,
          room: 'Гал тогоо',
          st: 'fixing',
          t0: -10,
          times: ['16:21', '16:21', '16:22', '16:31', ''],
          by: 'С. Мөнхзул',
        },
        {
          id: 'LK-0429',
          b: 6,
          u: 140,
          room: 'Угаалгын өрөө',
          st: 'fixed',
          t0: -400,
          times: ['09:12', '09:12', '09:12', '09:20', '10:05'],
          by: 'Ц. Эрдэнэ',
        },
      ].filter((x) => x.b <= NB && x.u <= BL[x.b - 1].units),
      reqs: D.REQUESTS.map((q) => ({ ...q })),
      incoming: D.INCOMING.map((q) => ({ ...q })),
      payments: Array.from({ length: 8 }, (_, i) => ({
        time: hm(Date.now() - i * 7 * 60000),
        inv: 'INV-2026-' + (2400 - i * 7),
        unit: (i % NB) + 1 + '-р байр ' + unitOf((i % NB) + 1, 30 + i * 19),
        name: D.PAY_NAMES[i],
        ch: D.CHANNELS[i % 5],
        amt: 65000 + (i % 4) * 10000,
      })),
      reminded: {},
      paidUnits: [],
      invoice: {
        auto: true,
        day: 1,
        time: '09:00',
        due: 10,
        remBefore: true,
        remAfter: true,
        remSms: true,
      },
      notifs: {
        admin: [
          {
            id: nid++,
            k: 'warn',
            t: 'SLA хэтэрсэн хүсэлт',
            s: 'REQ-1040 · 48 мин хүлээн аваагүй',
            time: '10:02',
            unread: true,
          },
        ],
        staff: [
          {
            id: nid++,
            k: 'acc',
            t: 'Та хүсэлт хүлээн авлаа',
            s: 'REQ-1042 · Лифтний эвдрэл · 5-р байр',
            time: '07:58',
            unread: true,
          },
        ],
        resident: [
          {
            id: nid++,
            k: 'bad',
            t: 'Төлбөрийн хугацаа дуусах гэж байна',
            s: '10/10 хүртэл 5 хоног · ₮97,000',
            time: '08:00',
            unread: true,
          },
          {
            id: nid++,
            k: 'acc',
            t: 'Ус тасрах тухай мэдэгдэл',
            s: '10/21 09:00–12:00 · бүх оршин суугч',
            time: '09:40',
            unread: true,
          },
        ],
      },
      staff: D.STAFF.map((x) => ({ ...x })),
      paid: false,
      wilt: 0.3,
      park: { stage: 'idle', slot: '', hold: 0, pos: 0 },
      // ил тод тайлан
      fund: { opening: D.FUND_OPEN, inflow: 0 },
      ledger: D.LEDGER.map((x) => ({ ...x })),
      works: D.WORKS.map((x) => ({ ...x })),
      obligations: D.OBLIGATIONS.map((x) => ({ ...x, paid: false })),
      reportPub: { '2026-09': '10/01 09:00' },
      // оршин суугчийн (Бат) тоолуурт энэ сар шууд нэмэгдсэн хэрэглээ (м³, Гкал, кВт·ц)
      live: { cold: 0, hot: 0, gcal: 0, kwh: 0 },
    };
  }

  // хотхон солигдох эсвэл бүтэц нь өөрчлөгдвөл өгөгдөл шинээр үүснэ (theme хадгалагдана)
  const store = Nar.createStore({
    key: KEY,
    version: '8:' + Layout.rev(D.LAYOUT),
    init: fresh,
    keep: ['theme'],
  });
  let st = store.state;
  if (!st.theme)
    st.theme =
      window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  let units = D.makeUnits();
  const applyPaid = () => {
    units = D.makeUnits();
    st.paidUnits.forEach((k) => {
      const [b, n] = k.split('-').map(Number);
      if (units[b - 1] && units[b - 1][n - 1])
        units[b - 1][n - 1] = { ...units[b - 1][n - 1], st: 0, prev: 0 };
    });
  };
  applyPaid();
  // өөр табаас өөрчлөлт ирвэл: theme-ээ хадгалаад, айлуудын төлбөрийг шинэчилнэ
  store.onExternal = (n, old) => {
    n.theme = n.theme || old.theme;
    st = n;
    applyPaid();
  };
  const emit = (t) => {
    st = store.state;
    store.emit(t);
  };

  /**
   * Айлын тоолуурын жишээ өгөгдөл: ус (хүйтэн, халуун м³), дулаан (Гкал), цахилгаан (кВт·ц).
   * Айл бүрт тогтмол seed-тэй тул бүх таб, бүх эрхэд ижил харагдана.
   */
  const uCache = {};
  function utilBase(b, n) {
    const B = BL[b - 1];
    if (!B || n < 1 || n > B.units) return null;
    const k = b + '-' + n;
    if (uCache[k]) return uCache[k];
    const r = D.rng(b * 7919 + n * 104729);
    r();
    const U = D.UTIL;
    const ppl = 1 + Math.floor(r() * 5); // айлд хэдэн хүн
    const area = 38 + Math.floor(r() * 5) * 12; // айлын талбай м²
    // цөөн айлд сүүлийн 2 сард хэвийн бус их хэрэглээ
    const leaky = r() < 0.03,
      heatLoss = r() < 0.03,
      elecHigh = r() < 0.03;
    const SW = [1.0, 1.05, 1.12, 1.08, 1.0, 1.0]; // ус: зун арай их
    const SH = [0.35, 0, 0, 0, 0.5, 1.0]; // дулаан: 5/15 – 9/15 хооронд зогсоно
    const SE = [0.95, 0.85, 0.85, 0.9, 1.0, 1.1]; // цахилгаан: өвөл их
    const last = U.months.length - 1;
    const hist = U.months.map((m, i) => {
      const p = i === last ? U.progress : 1;
      const nz = () => 0.85 + r() * 0.3;
      const h = {
        m,
        part: i === last,
        cold: ppl * 1.15 * SW[i] * nz() * p,
        hot: ppl * 0.6 * SW[i] * nz() * p,
        gcal: area * 0.022 * SH[i] * nz() * p,
        kwh: (70 + ppl * 32) * SE[i] * nz() * p,
      };
      if (i >= last - 1) {
        if (leaky) h.cold *= 2.6 + r();
        if (heatLoss) h.gcal *= 2.2 + r();
        if (elecHigh) h.kwh *= 2.4 + r();
      }
      return h;
    });
    if (b === ME.b && n === ME.n) {
      // Бат: 9-р сарын ус 4 м³ хүйтэн + 2 м³ халуун = ₮12,000 (10-р сарын нэхэмжлэлд)
      const mine = [
        [4.3, 2.2, 0.46, 205],
        [4.6, 2.3, 0, 182],
        [4.9, 2.4, 0, 176],
        [4.5, 2.2, 0, 190],
        [4.0, 2.0, 0.66, 214],
        [2.3, 1.15, 0.79, 141],
      ];
      hist.forEach((h, i) =>
        Object.assign(h, { cold: mine[i][0], hot: mine[i][1], gcal: mine[i][2], kwh: mine[i][3] }),
      );
    }
    const start = {
      cold: 120 + Math.floor(r() * 300),
      hot: 60 + Math.floor(r() * 150),
      gcal: 20 + Math.floor(r() * 60),
      kwh: 8000 + Math.floor(r() * 20000),
    };
    return (uCache[k] = { hist, start, area });
  }

  /** хийсэн ажлыг энэ сарын тайланд бүртгэнэ */
  function logWork({ cat, t, where, by, req, src = 'staff' }) {
    st.works.unshift({
      id: 'WK-' + (201 + st.works.length),
      month: CUR,
      date: D.md(),
      cat,
      t,
      where: where || '',
      by,
      src,
      req,
    });
  }

  const S = {
    get state() {
      return store.state;
    },
    get units() {
      return units;
    },
    on: store.on,
    emit,
    store,
    toast: (t, s, k) => Nar.toast(t, s, k),
    role: '',
    notify(r, k, t, s) {
      const from = inTick ? 'sys' : S.role;
      st.notifs[r] = [{ id: nid++, k, t, s, time: hm(), unread: true, from }]
        .concat(st.notifs[r])
        .slice(0, 30);
    },
    readAll(r) {
      st.notifs[r].forEach((n) => (n.unread = false));
      emit(['notifs']);
    },
    setTheme(t) {
      st.theme = t;
      emit(['theme']);
    },
    toggleTheme() {
      S.setTheme(st.theme === 'dark' ? 'light' : 'dark');
    },
    reset() {
      store.reset();
      st = store.state;
      applyPaid();
    },

    pay() {
      const k = ME.b + '-' + ME.n;
      if (!st.paidUnits.includes(k)) st.paidUnits.push(k);
      applyPaid();
      st.paid = true;
      st.payments = [
        {
          time: hm(),
          inv: 'INV-2026-1024',
          unit: '5-р байр 34',
          name: 'Бат',
          ch: 'QPay',
          amt: ME.bill,
        },
      ]
        .concat(st.payments)
        .slice(0, 20);
      S.notify('resident', 'ok', 'Төлбөр амжилттай', '₮97,000 · eBarimt имэйлээр очлоо');
      S.notify('admin', 'ok', 'Төлбөр орлоо', '5-р байр 34 тоот · ₮97,000');
      emit(['pay', 'notifs', 'payments', 'fund']);
    },
    remind(b, n) {
      st.reminded[b + '-' + n] = true;
      emit(['remind']);
      S.toast('Сануулга илгээгдлээ', b + '-р байр ' + n + ' · SMS + push');
    },
    remindAll() {
      let c = 0;
      units.flat().forEach((u) => {
        if (u.st !== 0) {
          st.reminded[u.b + '-' + u.n] = true;
          c++;
        }
      });
      emit(['remind']);
      S.toast('Сануулга илгээгдлээ', c + ' айлд SMS + push явлаа');
    },

    newRequest({ title, cat, p, desc }) {
      const id = 'REQ-' + (1052 + st.reqs.length);
      const t = Date.now();
      st.reqs.unshift({
        id,
        title,
        cat,
        p,
        b: ME.b,
        u: ME.n,
        st: 0,
        createdAt: t,
        stAt: t,
        desc,
        photos: 0,
        from: 'resident',
      });
      S.notify('admin', 'acc', 'Шинэ хүсэлт · ' + cat, id + ' · ' + title);
      S.notify('staff', 'acc', 'Шинэ хүсэлт ирлээ · ' + cat, id + ' · 5-р байр 34 тоот');
      emit(['reqs', 'notifs']);
      return id;
    },
    takeRequest(id, by) {
      const q = st.reqs.find((x) => x.id === id);
      if (!q) return;
      Object.assign(q, { st: 1, by, stAt: Date.now() });
      if (q.b === ME.b && q.u === ME.n)
        S.notify('resident', 'acc', 'Хүсэлтийг хүлээн авлаа', id + ' · ' + by);
      emit(['reqs', 'notifs']);
    },
    setReqStatus(id, s, by) {
      const q = st.reqs.find((x) => x.id === id);
      if (!q) return;
      Object.assign(q, { st: s, by: by || q.by, stAt: Date.now() });
      const own = q.b === ME.b && q.u === ME.n;
      if (s === 2)
        S.notify(
          'admin',
          'acc',
          'Ажил эхэллээ · ' + q.cat,
          id + ' · ' + q.title + ' · ' + (q.by || ''),
        );
      if (s === 4) {
        const where = q.b + '-р байр';
        S.notify(
          'admin',
          'ok',
          'Ажил дууслаа · ' + q.cat,
          id + ' · ' + q.title + ' · ' + (q.by || ''),
        );
        if (!own)
          S.notify(
            'resident',
            'ok',
            'Хийгдсэн ажил · ' + q.cat,
            q.title + ' · ' + where + ' · ' + (q.by || ''),
          );
        logWork({ cat: q.cat, t: q.title, where, by: q.by || 'Ажилтан', req: id });
      }
      if (own)
        S.notify(
          'resident',
          s === 4 ? 'ok' : 'acc',
          s === 4
            ? 'Таны хүсэлт шийдэгдлээ'
            : s === 2
              ? 'Засвар эхэллээ'
              : 'Хүсэлтийн төлөв өөрчлөгдлөө',
          id + ' · ' + (q.by || ''),
        );
      emit(s === 4 ? ['reqs', 'notifs', 'works'] : ['reqs', 'notifs']);
    },
    addPhoto(id) {
      const q = st.reqs.find((x) => x.id === id);
      if (q) {
        q.photos++;
        emit(['reqs']);
      }
    },

    newLeak(b, u, room) {
      if (st.leaks.some((x) => x.st === 'active')) return;
      const id = 'LK-0' + (431 + st.leaks.length);
      st.leaks.unshift({
        id,
        b,
        u,
        room,
        st: 'active',
        t0: st.sec,
        times: [hm(), hm(), '', '', ''],
      });
      S.notify(
        'admin',
        'bad',
        'Ус алдаж байна · ' + b + '-р байр ' + u + ' тоот',
        room + ' · чип илрүүлэв',
      );
      if (b === ME.b && u === ME.n)
        S.notify(
          'resident',
          'bad',
          'Танай ' + room.toLowerCase() + 'нд ус алдаж байна!',
          'Хавхлага автоматаар хаагдана',
        );
      emit(['leaks', 'notifs']);
      S.toast('Ус алдаж байна!', b + '-р байр · ' + u + ' тоот · ' + room, 'bad');
    },
    closeLeak(id, auto) {
      const x = st.leaks.find((y) => y.id === id);
      if (!x || x.st !== 'active') return;
      Object.assign(x, { st: 'closed', t0: st.sec });
      x.times[2] = hm();
      emit(['leaks']);
      if (!auto) S.toast('Хавхлага хаагдлаа', 'Ус зогслоо · сантехникч дуудагдсан');
    },
    breakLight(id) {
      st.lights.find((l) => l.id === id).st = 'off';
      emit(['lights']);
    },
    fixLight(id) {
      st.lights.find((l) => l.id === id).st = 'fixing';
      emit(['lights']);
      S.toast('Засварын хүсэлт үүслээ', id + ' · Н. Тунгалаг-д оноогдлоо');
      setTimeout(() => {
        const l = st.lights.find((x) => x.id === id);
        if (l) l.st = 'on';
        S.notify('admin', 'ok', 'Гэрэл засагдлаа · ' + id, 'Н. Тунгалаг');
        S.notify(
          'resident',
          'ok',
          'Хийгдсэн ажил · Цахилгаан',
          'Гадна гэрэл ' + id + ' засагдлаа · ' + (l ? l.loc : ''),
        );
        logWork({
          cat: 'Цахилгаан',
          t: 'Гадна гэрэл ' + id + ' засав',
          where: l ? l.loc : '',
          by: 'Н. Тунгалаг',
        });
        emit(['lights', 'notifs', 'works']);
      }, 9000);
    },

    reserveSlot(id) {
      const s = st.slots.find((x) => x.id === id);
      if (!s || s.st !== 0) return;
      if (s.own && s.own !== ME.b + '-' + ME.n)
        return S.toast(
          id + ' түрээсийн зогсоол',
          'Өөр айлд хуваарилагдсан тул захиалах боломжгүй',
          'warn',
        );
      Object.assign(s, { st: 3, mine: true, plate: ME.plate, unit: ME.b + '-' + ME.n });
      st.park = { stage: 'reserved', slot: id, hold: 600, pos: 0 };
      emit(['slots', 'park']);
      S.toast(id + ' захиалагдлаа', '10 минутын дотор очиж зогсоно уу', 'acc');
    },
    /** Зогсоолыг айлд сар бүрийн төлбөртэй хуваарилах ("5-34" = 5-р байр 34 тоот) */
    assignSlot(id, key, fee) {
      const s = st.slots.find((x) => x.id === id);
      const m = /^(\d+)\s*-\s*(\d+)$/.exec(String(key).trim());
      if (!s || !m) return S.toast('Буруу тоот', 'Жишээ нь 5-34 гэж бичнэ үү', 'warn');
      const b = Number(m[1]),
        n = Number(m[2]);
      if (!units[b - 1] || !units[b - 1][n - 1])
        return S.toast('Ийм айл алга', b + '-р байр ' + n + ' тоот бүртгэлгүй байна', 'warn');
      if (st.slots.some((x) => x.own === b + '-' + n && x.id !== id))
        return S.toast('Давхардсан', 'Энэ айл аль хэдийн зогсоол түрээсэлсэн', 'warn');
      Object.assign(s, { own: b + '-' + n, fee: Math.max(0, Number(fee) || 0) });
      if (b === ME.b && n === ME.n)
        S.notify('resident', 'ok', id + ' танд хуваарилагдлаа', 'Сарын төлбөр ' + D.money(s.fee));
      emit(['slots', 'notifs']);
      S.toast(
        id + ' хуваарилагдлаа',
        b + '-р байр ' + n + ' тоот · ' + D.money(s.fee) + '/сар',
        'ok',
      );
    },
    unassignSlot(id) {
      const s = st.slots.find((x) => x.id === id);
      if (!s) return;
      delete s.own;
      delete s.fee;
      emit(['slots']);
      S.toast(id + ' чөлөөлөгдлөө', 'Түрээсийн хуваарилалт цуцлагдлаа', 'warn');
    },
    /** Түрээсийн нийт сарын орлого */
    rentIncome() {
      const L = st.slots.filter((x) => x.own);
      return { n: L.length, sum: L.reduce((a, x) => a + (x.fee || 0), 0) };
    },
    /** Тухайн айлын түрээсийн зогсоол */
    slotOf(b, n) {
      return st.slots.find((x) => x.own === b + '-' + n) || null;
    },
    /* ---------- Ус · дулаан · цахилгааны тоолуур (D.UTIL) ---------- */
    /**
     * Айлын тоолуур (kind: 'water' | 'heat' | 'elec'): сар бүрийн хэрэглээ, төлбөр, заалт.
     * { hist: [{ m, part, <хэсэг>: тоо, tot, cost }], cur, last, meter: { <хэсэг>: заалт }, area }
     *   cur — явагдаж буй сар (шууд), last — өмнөх бүтэн сар
     */
    util(kind, b, n) {
      const base = utilBase(b, n);
      const K = D.UTIL[kind];
      if (!base || !K) return null;
      const live = b === ME.b && n === ME.n ? st.live || {} : null;
      const L = base.hist.length - 1;
      const hist = base.hist.map((h, i) => {
        const o = { m: h.m, part: h.part, tot: 0, cost: 0 };
        K.parts.forEach((p) => {
          let v = h[p.k] + (live && i === L ? live[p.k] || 0 : 0);
          v = Math.round(v * 100) / 100;
          o[p.k] = v;
          o.tot += v;
          o.cost += v * p.tariff;
        });
        o.cost = Math.round(o.cost);
        return o;
      });
      const meter = {};
      K.parts.forEach((p) => {
        const sum = hist.reduce((a, h) => a + h[p.k], 0);
        meter[p.k] = Math.round((base.start[p.k] + sum) * 100) / 100;
      });
      return { kind, b, n, hist, cur: hist[L], last: hist[L - 1], meter, area: base.area };
    },
    /** Ус (нэхэмжлэлд ашиглана) */
    water(b, n) {
      return S.util('water', b, n);
    },
    /** Байрны сар бүрийн нийт хэрэглээ, айл бүрийн тухайн сарын хэрэглээ */
    utilBld(kind, b, m) {
      const B = BL[b - 1];
      const K = D.UTIL[kind];
      if (!B || !K) return null;
      const MS = D.UTIL.months;
      const units = [];
      for (let n = 1; n <= B.units; n++) units.push(S.util(kind, b, n));
      const months = MS.map((mm, i) => {
        const o = { m: mm, part: i === MS.length - 1, tot: 0, cost: 0 };
        K.parts.forEach((p) => (o[p.k] = 0));
        units.forEach((u) => {
          const h = u.hist[i];
          K.parts.forEach((p) => (o[p.k] += h[p.k]));
          o.tot += h.tot;
          o.cost += h.cost;
        });
        return o;
      });
      const mi = Math.max(0, MS.indexOf(m));
      const M = months[mi];
      const avg = M.tot / units.length;
      const rows = units.map((u) => {
        const h = u.hist[mi];
        return { ...h, n: u.n, high: avg > 0 && h.tot > avg * D.UTIL.high };
      });
      return { kind, b, m: MS[mi], months, month: M, avg, rows, high: rows.filter((r) => r.high) };
    },
    /** Хотхоны бүх байрны тухайн сарын нэгтгэл */
    utilAll(kind, m) {
      return BL.map((B) => {
        const w = S.utilBld(kind, B.n, m);
        return {
          b: B.n,
          units: B.units,
          tot: w.month.tot,
          cost: w.month.cost,
          avg: w.avg,
          high: w.high.length,
        };
      });
    },
    parkNotify() {
      st.park = { stage: 'waiting', slot: '', hold: 0, pos: 2 };
      emit(['park']);
      S.toast('Дараалалд бүртгэгдлээ', 'Сул зогсоол гармагц мэдэгдэнэ', 'acc');
    },
    parkCancel() {
      const p = st.park;
      const s = st.slots.find((x) => x.id === p.slot && x.mine);
      if (s) Object.assign(s, { st: 0, mine: false, plate: '' });
      st.park = { stage: 'idle', slot: '', hold: 0, pos: 0 };
      emit(['slots', 'park']);
    },
    parkArrive() {
      const p = st.park;
      if (p.stage !== 'reserved') return;
      const s = st.slots.find((x) => x.id === p.slot);
      Object.assign(s, { st: 1, mine: true, color: '#0A72B8' });
      p.stage = 'parked';
      S.notify('resident', 'ok', 'Мэдрэгч машиныг бүртгэлээ', p.slot + ' · ' + ME.plate);
      emit(['slots', 'park', 'notifs']);
    },
    parkLeave() {
      const p = st.park;
      const s = st.slots.find((x) => x.id === p.slot);
      if (s) Object.assign(s, { st: 0, mine: false, plate: '' });
      st.park = { stage: 'idle', slot: '', hold: 0, pos: 0 };
      emit(['slots', 'park']);
    },

    /* ---------- Ил тод тайлан ---------- */
    /** СӨХ-ийн сангийн байдал (энэ сар) */
    fund() {
      const u = units.flat();
      const collected = u.filter((x) => x.st === 0).reduce((a, x) => a + x.amt, 0) + st.fund.inflow;
      const debtUnits = u.filter((x) => x.st !== 0);
      const debt = debtUnits.reduce((a, x) => a + x.amt + x.prev, 0);
      const billed = u.reduce((a, x) => a + x.amt, 0);
      const spent = st.ledger.filter((x) => x.month === CUR).reduce((a, x) => a + x.amt, 0);
      const due = st.obligations.filter((o) => !o.paid).reduce((a, o) => a + o.amt, 0);
      const balance = st.fund.opening + collected - spent;
      const short = Math.max(0, due - balance);
      return {
        opening: st.fund.opening,
        collected,
        billed,
        rate: billed ? (billed - debtUnits.reduce((a, x) => a + x.amt, 0)) / billed : 1,
        spent,
        due,
        balance,
        short,
        cover: due ? Math.min(1, Math.max(0, balance / due)) : 1,
        debt,
        debtors: debtUnits.length,
      };
    },
    addExpense({ cat, t, amt, vendor }) {
      const id = 'EX-' + (301 + st.ledger.length);
      st.ledger.unshift({ id, month: CUR, date: D.md(), cat, t, amt, vendor: vendor || '—' });
      S.notify('resident', 'acc', 'СӨХ шинэ зарлага нийтэллээ', t + ' · ' + D.money(amt));
      emit(['ledger', 'fund', 'notifs']);
      S.toast('Зарлага нийтлэгдлээ', 'Оршин суугчид шууд харагдана', 'ok');
    },
    addWork({ cat, t, where }) {
      logWork({ cat, t, where, by: 'Удирдлага', src: 'admin' });
      S.notify('resident', 'ok', 'Хийгдсэн ажил · ' + cat, t + (where ? ' · ' + where : ''));
      emit(['works', 'notifs']);
      S.toast('Ажил тайланд нэмэгдлээ', 'Оршин суугчдад мэдэгдэл очлоо', 'ok');
    },
    payObligation(id) {
      const o = st.obligations.find((x) => x.id === id);
      if (!o || o.paid) return;
      if (S.fund().balance < o.amt)
        return S.toast('Сангийн үлдэгдэл хүрэлцэхгүй', 'Өр барагдуулж байж төлөх боломжтой', 'bad');
      o.paid = true;
      st.ledger.unshift({
        id: 'EX-' + (301 + st.ledger.length),
        month: CUR,
        date: D.md(),
        cat: o.cat,
        t: o.t,
        amt: o.amt,
        vendor: 'Төлөвлөсөн зардал',
      });
      S.notify('resident', 'acc', 'СӨХ шинэ зарлага нийтэллээ', o.t + ' · ' + D.money(o.amt));
      emit(['ledger', 'fund', 'notifs']);
      S.toast('Зардал төлөгдлөө', o.t, 'ok');
    },
    publishReport(month) {
      const label = (D.MONTHS.find((m) => m[0] === month) || [0, month])[1];
      const spent = st.ledger.filter((x) => x.month === month).reduce((a, x) => a + x.amt, 0);
      const n = st.works.filter((x) => x.month === month).length;
      st.reportPub[month] = D.md() + ' ' + hm();
      S.notify(
        'resident',
        'acc',
        label + 'ын тайлан нийтлэгдлээ',
        'Зарлага ' + D.money(spent) + ' · хийсэн ажил ' + n,
      );
      emit(['ledger', 'notifs']);
      S.toast('Тайлан нийтлэгдлээ', '1,248 айлд мэдэгдэл очлоо', 'ok');
    },

    setSla() {},
    setInvoice(p) {
      Object.assign(st.invoice, p);
      emit(['invoice']);
    },
    runInvoices() {
      S.notify('resident', 'acc', 'Шинэ нэхэмжлэл', '11-р сар · ₮97,000');
      emit(['notifs']);
      S.toast('Нэхэмжлэл илгээгдлээ', '1,248 айлд апп + SMS-ээр очлоо');
    },

    tick() {
      inTick = true;
      try {
        S._tick();
      } finally {
        inTick = false;
      }
    },
    _tick() {
      const sec = ++st.sec;
      const T = ['tick'];
      if (!st.paid) {
        st.wilt = Math.min(1, st.wilt + 0.006);
        T.push('wilt');
      }
      if (sec % 9 === 0) {
        const i = sec % D.PAY_NAMES.length;
        st.payments = [
          {
            time: hm(),
            inv: 'INV-2026-' + (2400 + sec),
            unit: (sec % NB) + 1 + '-р байр ' + unitOf((sec % NB) + 1, 10 + ((sec * 7) % 190)),
            name: D.PAY_NAMES[i],
            ch: D.CHANNELS[sec % 5],
            amt: 65000 + (sec % 4) * 10000,
          },
        ]
          .concat(st.payments)
          .slice(0, 20);
        st.fund.inflow += st.payments[0].amt;
        T.push('payments', 'fund');
      }
      if ((sec === 12 || sec === 45 || sec === 90) && st.incoming.length) {
        const q = st.incoming.shift();
        const t = Date.now();
        st.reqs.unshift({ ...q, createdAt: t, stAt: t });
        S.notify(
          'staff',
          'acc',
          'Шинэ хүсэлт ирлээ · ' + q.cat,
          q.id + ' · ' + q.title + ' · ангиллын бүх ажилтанд зэрэг очлоо',
        );
        S.notify('admin', 'acc', 'Шинэ хүсэлт · ' + q.cat, q.id + ' · ' + q.title);
        T.push('reqs', 'notifs');
      }
      st.reqs.forEach((q) => {
        if (q.from !== 'resident' || q.b !== ME.b || q.u !== ME.n || q.id === 'REQ-1042') return;
        const age = (Date.now() - q.stAt) / 1000;
        const w = WORKER[q.cat] || 'Б. Ганзориг';
        if (q.st === 0 && age > 8) S.takeRequest(q.id, w);
        else if (q.st === 1 && age > 8) S.setReqStatus(q.id, 2, w);
        else if (q.st === 2 && age > 25) {
          q.photos++;
          S.setReqStatus(q.id, 4, w);
        }
      });
      st.leaks.forEach((x) => {
        const age = sec - x.t0;
        if (x.st === 'active' && age >= 5) S.closeLeak(x.id, true);
        else if (x.st === 'closed' && age >= 8) {
          Object.assign(x, { st: 'fixing', t0: sec, by: 'С. Мөнхзул' });
          x.times[3] = hm();
          T.push('leaks');
        } else if (x.st === 'fixing' && age >= 30) {
          x.st = 'fixed';
          x.times[4] = hm();
          S.notify('admin', 'ok', 'Ус алдалт засагдлаа', x.b + '-р байр ' + x.u);
          S.notify(
            'resident',
            'ok',
            'Хийгдсэн ажил · Сантехник',
            'Ус алдалт засагдлаа · ' + x.b + '-р байр ' + x.u + ' тоот · ' + (x.by || ''),
          );
          logWork({
            cat: 'Сантехник',
            t: 'Ус алдалтыг засаж, хавхлагыг сэргээв · ' + x.u + ' тоот',
            where: x.b + '-р байр',
            by: x.by || 'С. Мөнхзул',
          });
          T.push('leaks', 'notifs', 'works');
        }
      });
      if (sec === 25 || (sec > 25 && sec % 90 === 0))
        S.newLeak(
          1 + (sec % NB),
          unitOf(1 + (sec % NB), BL[sec % NB].per * (2 + (sec % 12)) + 4),
          ROOMS[sec % 3],
        );
      if (sec % 5 === 0) {
        // Батын ухаалаг тоолуур: ус, дулаан, цахилгаан шууд нэмэгдэнэ
        const lv = st.live || (st.live = { cold: 0, hot: 0, gcal: 0, kwh: 0 });
        lv.cold += (1 + ((sec * 13) % 4)) / 1000;
        lv.hot += ((sec * 7) % 3) / 1000;
        lv.gcal += 0.0002 + ((sec * 3) % 4) / 20000;
        lv.kwh += 0.02 + ((sec * 11) % 5) / 100;
        T.push('water');
      }
      const p = st.park;
      if (p.stage === 'reserved') {
        if (p.hold <= 1) S.parkCancel();
        else {
          p.hold--;
          T.push('park');
        }
      }
      if (p.stage === 'waiting' && sec % 15 === 0) {
        const f = st.slots.find((x) => x.zone === 'p' && x.st === 1 && !x.mine);
        if (f) {
          Object.assign(f, { st: 0, plate: '' });
          st.park = { stage: 'found', slot: f.id, hold: 60, pos: 1 };
          S.notify(
            'resident',
            'ok',
            f.id + ' сул боллоо!',
            'Дараалалд 1-рт байсан тул танд санал болгож байна',
          );
          T.push('park', 'slots', 'notifs');
        }
      }
      if (sec % 4 === 0) {
        // demo: гадна зогсоол, гаражид ээлжлэн машин орж ирнэ / гарч явна
        const zone = sec % 8 === 0 ? 'p' : 'g';
        const outs = st.slots.filter(
          (x) => x.zone === zone && !x.mine && !x.own && x.st !== 3 && x.sens !== 'off',
        );
        const c = outs[(sec * 7) % Math.max(1, outs.length)]; // гаражгүй хотхонд хоосон
        if (c && c.st === 0)
          Object.assign(c, {
            st: sec % 3 === 0 ? 2 : 1,
            plate: 1000 + ((sec * 37) % 8999) + ' УБ' + 'АБВГДЕ'[sec % 6],
            color:
              D.CAR_COLORS[
                (Math.floor(sec / 8) * 3 + (zone === 'p' ? 1 : 5)) % D.CAR_COLORS.length
              ],
          });
        else if (c) Object.assign(c, { st: 0, plate: '' });
        if (c) T.push('slots');
      }
      emit(T);
    },
  };
  window.S = S;

  // Server-тэй (production) үед демо симуляц огт ажиллахгүй: энд ирсэн бол /api/boot амжилтгүй
  // болсон гэсэн үг → хуурамч өөрчлөлт үүсгэхгүй, хэрэглэгчид дахин ачаалахыг сануулна.
  if (window.Api && Api.online()) {
    setTimeout(() => Nar.toast('Сервертэй холбогдож чадсангүй', 'Хуудсаа дахин ачаална уу', 'bad'), 300);
    return;
  }
  // олон таб нээлттэй үед "шууд" симуляцыг зөвхөн нэг таб ажиллуулна
  Nar.leader(LEAD, () => S.tick(), 1000);
})();
