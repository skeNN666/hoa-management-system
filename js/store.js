/*
 * СӨХ Platform — store (төлөв + үйлдлүүд).
 * • Төлөв localStorage-д хадгалагдана → admin.html, staff.html, resident.html-ийг өөр өөр табд нээвэл
 *   өгөгдөл нь шууд солилцоно (оршин суугчийн хүсэлт ажилтан, удирдлага дээр тэр дороо гарна).
 * • Секунд тутмын "шууд" симуляцыг зөвхөн нэг таб (leader) ажиллуулна.
 * Сервертэй үед энэ файл ажиллахгүй — js/remote.js store-ыг үүсгэнэ (/api/boot, /api/live).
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

  const findReq = (key) =>
    st.reqs.concat(st.reqArc || []).find((x) => x.id === key || (x.rid && x.rid === key));
  /** Нэг айлын ижил гарчигтай, нээлттэй бусад хүсэлт (server-ийн R.dupsOf-той адил) */
  const dupsOf = (q) =>
    st.reqs.filter(
      (x) =>
        x !== q &&
        !x.closed &&
        x.st < 4 &&
        !x.ref &&
        x.title === q.title &&
        x.b === q.b &&
        x.u === q.u &&
        x.u != null,
    );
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

    /* ---------- хүсэлтийн дэлгэрэнгүй, хаах, архив — server-гүй демо горим ----------
       Server-тэй үед js/remote.js-ийн ижил нэртэй функцууд API руу явна. Энд зураг хадгалагдахгүй. */
    reqDetail(key) {
      const q = findReq(key);
      if (!q) return Promise.resolve({ ok: false, msg: 'Хүсэлт олдсонгүй' });
      const role = S.role;
      const own = q.b === ME.b && q.u === ME.n;
      const kinds = q.closed
        ? []
        : role === 'admin'
          ? q.st === 4
            ? ['completed']
            : ['completed', 'cancelled']
          : role === 'resident' && own
            ? q.st === 4
              ? ['completed']
              : q.st === 0
                ? ['cancelled']
                : []
            : [];
      const at = (t) => new Date(t || Date.now()).toISOString();
      const events = [
        { status: 0, name: D.REQ_STATUS[0], note: 'Үүсгэв', by: '', at: at(q.createdAt) },
      ];
      if (q.st > 0)
        events.push({
          status: q.st,
          name: D.REQ_STATUS[q.st],
          note: '',
          by: q.by || '',
          at: at(q.stAt),
        });
      if (q.closed)
        events.push({
          status: q.st,
          name: D.REQ_STATUS[q.st],
          note: 'Хаав',
          by: q.closedBy || '',
          at: at(q.closed),
        });
      return Promise.resolve({
        ok: true,
        demo: true,
        id: q.id,
        code: q.id,
        title: q.title,
        cat: q.cat,
        priority: q.p,
        descr: q.desc,
        b: q.b,
        n: q.u,
        source: q.from,
        status: q.st,
        statusName: D.REQ_STATUS[q.st],
        assignee: q.by || '',
        created_at: at(q.createdAt),
        status_at: at(q.stAt),
        resolved_at: q.st === 4 ? at(q.stAt) : null,
        closed_at: q.closed ? at(q.closed) : null,
        closed_by: q.closedBy || '',
        close_note: q.closeNote || '',
        close_kind: q.closeKind || null,
        events,
        photos: [],
        dups:
          role === 'admin' && !q.closed
            ? dupsOf(q).map((x) => ({ id: x.id, code: x.id, status: x.st }))
            : [],
        can: {
          close: kinds.length > 0,
          closeKinds: kinds,
          reopen: role === 'admin' && !!q.closed,
          before: false,
          after: false,
        },
      });
    },
    closeRequest(key, kind, note) {
      const q = findReq(key);
      if (!q || q.closed) return Promise.resolve({ ok: false, msg: 'Хүсэлт олдсонгүй' });
      const k =
        q.st === 4
          ? 'completed'
          : kind === 'cancelled' || S.role === 'resident'
            ? 'cancelled'
            : 'completed';
      if (k === 'completed' && q.st !== 4) S.setReqStatus(q.id, 4, q.by);
      Object.assign(q, {
        closed: Date.now(),
        closeKind: k,
        closeNote: note || '',
        closedBy: S.role === 'resident' ? ME.name : 'Админ',
      });
      // цуцалсан хүсэлт идэвхтэй жагсаалтаас гарна (server-ийн /api/boot-той адил)
      if (k === 'cancelled') {
        st.reqs.splice(st.reqs.indexOf(q), 1);
        (st.reqArc = st.reqArc || []).unshift(q);
      }
      emit(['reqs']);
      S.toast(
        k === 'cancelled' ? 'Хүсэлт цуцлагдлаа' : 'Хүсэлт хаагдлаа',
        q.id + ' · архивт шилжлээ',
        'ok',
      );
      return S.reqDetail(q.id);
    },
    /** Давхардсан хүсэлтүүдийг «цуцалсан · давхардсан» болгож архивт шилжүүлнэ (админ) */
    closeDups(key) {
      const q = findReq(key);
      if (!q || q.closed) return Promise.resolve({ ok: false, msg: 'Хүсэлт олдсонгүй' });
      const dups = dupsOf(q);
      const note = 'Давхардсан · ' + q.id;
      dups.forEach((x) => {
        Object.assign(x, { closed: Date.now(), closeKind: 'cancelled', closeNote: note, closedBy: 'Админ' });
        st.reqs.splice(st.reqs.indexOf(x), 1);
        (st.reqArc = st.reqArc || []).unshift(x);
      });
      emit(['reqs']);
      S.toast('Давхардал хаагдлаа', dups.length + ' хүсэлт ' + q.id + '-д нэгтгэгдлээ', 'ok');
      return S.reqDetail(q.id).then((d) => ({ ...d, closedDups: dups.length }));
    },
    reopenRequest(key) {
      const q = findReq(key);
      if (!q || !q.closed) return Promise.resolve({ ok: false, msg: 'Хүсэлт олдсонгүй' });
      const ai = (st.reqArc || []).indexOf(q);
      if (ai >= 0) {
        st.reqArc.splice(ai, 1);
        st.reqs.unshift(q);
      }
      Object.assign(q, {
        closed: null,
        closeKind: null,
        closeNote: '',
        closedBy: '',
        st: q.st === 4 ? (q.by ? 2 : 0) : q.st,
        stAt: Date.now(),
      });
      emit(['reqs']);
      S.toast('Хүсэлт дахин нээгдлээ', q.id, 'acc');
      return S.reqDetail(q.id);
    },
    reqArchive(p = {}) {
      const term = String(p.q || '').toLowerCase();
      const role = S.role;
      const list = st.reqs
        .concat(st.reqArc || [])
        .filter((q) => (p.scope === 'done' ? q.closed || q.st === 4 : q.closed))
        .filter((q) => role !== 'resident' || (q.b === ME.b && q.u === ME.n))
        .filter((q) => !p.kind || q.closeKind === p.kind)
        .filter(
          (q) =>
            !term ||
            (q.id + ' ' + q.title + ' ' + q.cat + ' ' + (q.by || '')).toLowerCase().includes(term),
        )
        .sort((a, b) => (b.closed || b.stAt) - (a.closed || a.stAt));
      const page = Math.max(1, Number(p.page) || 1);
      const at = (t) => (t ? new Date(t).toISOString() : null);
      return Promise.resolve({
        ok: true,
        total: list.length,
        page,
        pages: Math.max(1, Math.ceil(list.length / 20)),
        items: list.slice((page - 1) * 20, page * 20).map((q) => ({
          id: q.id,
          code: q.id,
          title: q.title,
          cat: q.cat,
          priority: q.p,
          b: q.b,
          n: q.u,
          status: q.st,
          statusName: D.REQ_STATUS[q.st],
          assignee: q.by || '',
          created_at: at(q.createdAt),
          resolved_at: q.st === 4 ? at(q.stAt) : null,
          closed_at: at(q.closed),
          closed_by: q.closedBy || '',
          close_kind: q.closeKind || null,
          photos: q.photos || 0,
          after_photos: 0,
        })),
      });
    },
    uploadReqPhoto() {
      S.toast(
        'Зураг серверт хадгалагдана',
        'Демо горимд зураг хадгалахгүй — server-тэй ажиллуулна уу',
        'warn',
      );
      return Promise.resolve({ ok: false });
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
      Object.assign(st.lights.find((l) => l.id === id), { st: 'off', at: new Date().toISOString() });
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
  // ус · дулаан · цахилгаан: заалт зөвхөн серверт хадгалагдана — сервергүй (демо) үед хоосон
  Meters.install(S, { online: false });
  window.S = S;

  // Server-тэй (production) үед демо симуляц огт ажиллахгүй: энд ирсэн бол /api/boot амжилтгүй
  // болсон гэсэн үг → хуурамч өөрчлөлт үүсгэхгүй, хэрэглэгчид дахин ачаалахыг сануулна.
  if (window.Api && Api.online()) {
    setTimeout(
      () => Nar.toast('Сервертэй холбогдож чадсангүй', 'Хуудсаа дахин ачаална уу', 'bad'),
      300,
    );
    return;
  }
  // олон таб нээлттэй үед "шууд" симуляцыг зөвхөн нэг таб ажиллуулна
  Nar.leader(LEAD, () => S.tick(), 1000);
})();
