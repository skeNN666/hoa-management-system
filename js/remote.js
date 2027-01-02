/*
 * СӨХ Platform — server-тэй үеийн store (data.js-ийн дараа, store.js-ээс өмнө ачаална).
 * Api.remote() (server + нэвтэрсэн) бол window.S-ийг энд үүсгэнэ, store.js өөрийгөө алгасна.
 *
 * • Хуудас ачаалахад GET /api/boot — нэвтэрсэн хэрэглэгчийн өгөгдлийг store.js-ийн төлвийн
 *   хэлбэрээр (reqs, slots, leaks, notifs …) авна; D.ME, D.ME_STAFF, D.CUR_MONTH-ыг бодитоор солино.
 * • Үйлдэл бүр (S.pay, S.newRequest, S.reserveSlot …) API руу явж, дараа нь boot-ыг дахин татна.
 * • /api/live (WebSocket → Cloudflare Durable Object): хотхонд өөрчлөлт гармагц шууд /api/sync.
 *   Холболт байхгүй үед (локал Node server г.м.) 5 сек тутам /api/sync — өмнөх шигээ.
 * • Симуляц (tick) байхгүй; зөвхөн захиалгын тоолуур секунд тутам шинэчлэгдэнэ.
 */
(function () {
  if (!window.Api || !Api.remote()) return;
  const PAGES = { admin: 'admin.html', staff: 'staff.html', resident: 'resident.html' };
  // Cloudflare /resident.html-г /resident руу шилжүүлдэг тул .html-гүй замыг ч таньна
  const page = (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '') + '.html';
  if (!Object.values(PAGES).includes(page)) return;

  /* ---------- эхний өгөгдөл: api.js урьдчилж татсан /api/boot (энэ script түүний дараа ажиллана) ---------- */
  let B = null;
  const boot = Api.pre('boot');
  if (boot && boot.status === 401) {
    Api.logout(); // session дууссан → guard() login руу шилжүүлнэ
    return;
  }
  if (boot && boot.status === 200) B = boot.data;
  if (!B) return; // server алдаа → демо store

  // localStorage-ийн session серверийнхээс зөрвөл серверийнхийг үнэн гэж үзнэ
  const sess = Api.session();
  if (sess.role !== B.role || sess.cx !== B.me.cx)
    Api.login(B.role, B.me.cx, B.me.login, B.me.name);

  const COLORS = D.CAR_COLORS;
  const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);

  function applyD(b) {
    D.CUR_MONTH = b.month;
    D.MONTHS.splice(0, D.MONTHS.length, ...b.months);
    if (b.staff) D.STAFF = b.staff;
    if (b.role === 'resident')
      Object.assign(D.ME, {
        name: b.me.name,
        b: b.me.b,
        n: b.me.n,
        plate: b.me.plate,
        bill: b.me.bill,
        phone: b.me.phone,
        fam: b.me.fam,
      });
    if (b.role === 'staff')
      Object.assign(D.ME_STAFF, { n: b.me.name, role: b.me.pos, cats: b.me.cats });
  }
  applyD(B);

  const store = Nar.createStore({
    key: 'sokh-v1',
    version: 'remote:' + B.role + ':' + B.me.cx,
    init: () => ({ theme: null }),
    keep: ['theme'],
  });
  let st = store.state;
  if (!st.theme)
    st.theme =
      window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  let units = [];
  let ver = B.ver;

  const KEYS = [
    'reqs',
    'leaks',
    'lights',
    'payments',
    'notifs',
    'ledger',
    'works',
    'obligations',
    'reportPub',
    'fund',
    'staff',
    'invoice',
    'invHist',
    'sla',
    'reminded',
    'paid',
    'wilt',
    'bill',
    'park',
    'payProvider',
  ];
  /**
   * boot-ын өгөгдлийг төлөвт буулгана. b.parts байвал хэсэгчилсэн (/api/boot?parts=…): зөвхөн
   * ирсэн түлхүүрүүдийг солино, бусад нь хэвээр.
   */
  function apply(b) {
    st = store.state;
    const o = b.parts
      ? {}
      : {
          sec: st.sec || 0,
          payments: [],
          staff: [],
          invoice: st.invoice || {},
          invHist: [],
          sla: 30,
          reminded: {},
          paid: true,
          wilt: 0,
          bill: null,
          park: { stage: 'idle', slot: '', hold: 0, pos: 0 },
          payProvider: null,
        };
    for (const k of KEYS) if (b[k] !== undefined && b[k] !== null) o[k] = b[k];
    if (b.bill === null && !b.parts) o.bill = null;
    if (b.slots)
      o.slots = b.slots.map((s) => ({
        ...s,
        color: s.st ? COLORS[Math.abs(hash(s.id + s.plate)) % COLORS.length] : undefined,
      }));
    Object.assign(st, o);
    if (b.units) units = b.units;
    if (b.parts) {
      if (b.staff) D.STAFF = b.staff;
      if (b.bill && b.role === 'resident') D.ME.bill = b.bill.total || b.bill.due;
    } else ver = b.ver;
  }
  apply(B);

  let loading = null,
    again = null; // дараагийн татах: null — байхгүй, true — бүтнээр, { parts, upto } — хэсэгчилсэн
  /**
   * boot-ыг дахин татаж хуудсыг шинэчилнэ. parts өгвөл зөвхөн тэр хэсгүүд (бусдын өөрчлөлт —
   * /api/sync хэлсэн), upto — тэр sync-ийн ver (дараагийн sync түүнээс хойшхийг л шалгана).
   */
  function refresh(parts, upto) {
    const part = parts && parts.length && !parts.includes('all');
    if (loading) {
      if (!part || again === true) again = true;
      else
        again = {
          parts: [...new Set([...((again && again.parts) || []), ...parts])],
          upto: Math.max(upto, (again && again.upto) || 0),
        };
      return loading;
    }
    const url = part ? 'api/boot?parts=' + parts.join(',') : 'api/boot';
    loading = fetch(url, { headers: { Accept: 'application/json' } })
      .then((r) => {
        if (r.status === 401) {
          Api.logout();
          location.replace('index.html');
          return;
        }
        return r.ok ? r.json() : null;
      })
      .then((b) => {
        if (!b) return;
        if (!b.parts) applyD(b);
        apply(b);
        if (b.parts && upto > ver) ver = upto;
        store.emit(['all']);
      })
      .catch(() => {})
      .finally(() => {
        loading = null;
        const a = again;
        again = null;
        if (a === true) refresh();
        else if (a) refresh(a.parts, a.upto);
      });
    return loading;
  }

  const toast = (t, s, k) => Nar.toast(t, s, k);
  /** API дуудаад, амжилттай бол мэдэгдэл харуулж, өгөгдлөө шинэчилнэ */
  async function act(method, url, body, okTitle, okSub) {
    const r = await Api.call(method, url, body);
    if (!r.ok) {
      toast(r.msg || 'Алдаа гарлаа', '', 'bad');
      return r;
    }
    if (okTitle !== false)
      toast(okTitle || r.msg || 'Хадгаллаа', okSub || (okTitle && r.msg) || '', 'ok');
    await refresh();
    return r;
  }
  const rq = (code) => st.reqs.find((q) => q.id === code) || {};
  const unitOf = (b, n) => units.flat().find((u) => u.b === b && u.n === n);

  /** Зураг сонгуулна (хэрэглэгчийн товшилтын дотор дуудна) → Promise<File|null> */
  function pickFile() {
    return new Promise((ok) => {
      const i = document.createElement('input');
      i.type = 'file';
      i.accept = 'image/png,image/jpeg,image/webp';
      i.onchange = () => ok(i.files[0] || null);
      i.click();
    });
  }
  /**
   * Зургийг илгээхээс өмнө browser дотор багасгана: урт тал ≤ 1600px, WebP 0.8
   * (WebP дэмжихгүй browser → JPEG 0.82). Утасны 4–12MB зураг ~200–400KB болно.
   * EXIF эргэлтийг тооцно. Аль хэдийн жижиг (≤ 300KB, ≤ 1600px) эсвэл үр дүн томорвол анхныхаар нь.
   */
  const MAX_PX = 1600;
  async function shrink(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const long = Math.max(bmp.width, bmp.height);
      if (file.size <= 300 * 1024 && long <= MAX_PX) return file;
      const k = Math.min(1, MAX_PX / long);
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      const g = c.getContext('2d');
      const enc = (type, qty) => new Promise((ok) => c.toBlob(ok, type, qty));
      g.drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      let blob = await enc('image/webp', 0.8);
      if (!blob || blob.type !== 'image/webp') {
        // WebP-гүй browser (хуучин Safari): тунгалаг хэсгийг цагаан болгоод JPEG
        g.globalCompositeOperation = 'destination-over';
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        blob = await enc('image/jpeg', 0.82);
      }
      if (!blob || blob.size >= file.size) return file;
      const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
      return new File([blob], 'photo.' + ext, { type: blob.type });
    } catch (e) {
      return file;
    }
  }
  async function upload(url, file) {
    if (!file) return { ok: false };
    file = await shrink(file);
    if (file.size > 4 * 1024 * 1024) {
      toast('Зураг 4MB-аас бага байна', '', 'warn');
      return { ok: false };
    }
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'image/jpeg' },
        body: file,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) toast(j.error || 'Зураг хадгалагдсангүй', '', 'bad');
      return { ok: r.ok, ...j };
    } catch (e) {
      toast('Сервертэй холбогдож чадсангүй', '', 'bad');
      return { ok: false };
    }
  }
  let reqPhoto = null; // хүсэлт илгээхээс өмнө сонгосон зураг

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const S = {
    remote: true,
    get state() {
      return store.state;
    },
    get units() {
      return units;
    },
    on: store.on,
    emit: (t) => store.emit(t),
    store,
    toast,
    role: '',
    notify() {},
    readAll(r) {
      (st.notifs[r] || []).forEach((n) => (n.unread = false));
      store.emit(['notifs']);
      Api.call('POST', '/notifications/read', {});
    },
    setTheme(t) {
      st.theme = t;
      store.emit(['theme']);
    },
    toggleTheme() {
      S.setTheme(st.theme === 'dark' ? 'light' : 'dark');
    },
    reset: () => refresh(),

    /* ---------- төлбөр ---------- */
    /** Оршин суугч төлөх → Promise<boolean> (QPay: банкны апп/QR шинэ цонхонд, төлөгдтөл хүлээнэ) */
    async pay(channel) {
      const qpay = st.payProvider === 'qpay';
      const win = qpay ? window.open('', '_blank') : null; // товшилтын дотор нээнэ (popup blocker)
      const r = await Api.call('POST', '/payments', { channel: channel || 'QPay' });
      if (!r.ok) {
        if (win) win.close();
        toast(r.msg || 'Төлбөр үүсгэж чадсангүй', '', 'bad');
        return false;
      }
      if (r.provider === 'mock') {
        const c = await Api.call('POST', '/payments/' + r.id + '/mock-confirm', {});
        if (!c.ok || c.status !== 'paid')
          return toast(c.msg || 'Төлбөр батлагдсангүй', '', 'bad'), false;
      } else {
        const q = r.qr || {};
        const link =
          (q.urls || []).find((u) => (u.description || u.name || '').includes(channel)) ||
          (q.urls || [])[0];
        if (win) win.location = (link && link.link) || q.short_url || 'about:blank';
        // төлөгдсөн эсэхийг 10 минут хүртэл шалгана
        let paid = false;
        for (let i = 0; i < 200 && !paid; i++) {
          await wait(3000);
          const s = await Api.call('GET', '/payments/' + r.id);
          paid = s.ok && s.status === 'paid';
        }
        if (!paid)
          return (
            toast('Төлбөр баталгаажаагүй байна', 'Төлсөн бол хэсэг хүлээгээд шинэчилнэ үү', 'warn'),
            false
          );
      }
      await refresh();
      return true;
    },
    remind(b, n) {
      const u = unitOf(b, n);
      if (u)
        act(
          'POST',
          '/reminders',
          { unit_id: u.id },
          'Сануулга илгээгдлээ',
          b + '-р байр ' + n + ' · SMS + апп',
        );
    },
    remindAll() {
      act('POST', '/reminders', { all: true }, 'Сануулга илгээгдлээ');
    },
    setInvoice(p) {
      Object.assign(st.invoice, p);
      store.emit(['invoice']);
      act('PUT', '/settings', { invoice: p }, false);
    },
    runInvoices() {
      act('POST', '/invoices/run', {});
    },
    setSla(m) {
      st.sla = m;
      act('PUT', '/settings', { sla: m }, false);
    },

    /* ---------- хүсэлт ---------- */
    /** → Promise<код | { dup: мессеж } | null>. force — давхардлын анхааруулгыг үл тоох */
    async newRequest({ title, cat, p, desc, force }) {
      const r = await Api.call('POST', '/requests', {
        title,
        cat,
        priority: p,
        descr: desc,
        force: !!force,
      });
      if (!r.ok && r.http === 409) return { dup: r.msg };
      if (!r.ok) {
        toast(r.msg || 'Хүсэлт илгээгдсэнгүй', '', 'bad');
        return null;
      }
      if (reqPhoto) await upload('api/requests/' + r.id + '/photos?kind=before', reqPhoto);
      reqPhoto = null;
      await refresh();
      return r.code;
    },
    /** Хүсэлтэд хавсаргах зураг сонгох (илгээхээс өмнө) → Promise<boolean> */
    async pickRequestPhoto() {
      reqPhoto = await pickFile();
      return !!reqPhoto;
    },
    takeRequest(code, by) {
      const q = rq(code);
      if (B.role === 'staff') return act('POST', '/requests/' + q.rid + '/take', {}, false);
      const s = st.staff.find((x) => x.n === by);
      if (!s) return toast('Ажилтан олдсонгүй', '', 'warn');
      return act(
        'POST',
        '/requests/' + q.rid + '/assign',
        { staff_id: s.aid },
        'Ажилтан оноогдлоо',
        code + ' · ' + s.n,
      );
    },
    setReqStatus(code, s) {
      return act('POST', '/requests/' + rq(code).rid + '/status', { status: s }, false);
    },
    /** Шийдсэн ажлын зураг (ажилтан) → Promise<boolean> */
    async addPhoto(code) {
      const f = await pickFile();
      if (!f) return false;
      const r = await upload(
        'api/requests/' +
          rq(code).rid +
          '/photos?kind=' +
          (B.role === 'resident' ? 'before' : 'after'),
        f,
      );
      if (r.ok) await refresh();
      return r.ok;
    },

    /* ---------- хүсэлтийн дэлгэрэнгүй, хаах, архив (js/requests-ui.js) ---------- */
    /** → Promise<{ ok, ...detail }> — үйл явдал, зураг, эрх (can) */
    reqDetail(rid) {
      return Api.call('GET', '/requests/' + rid);
    },
    /** Хаах: kind 'completed' | 'cancelled' (админ сонгоно) → Promise<{ ok, ...detail }> */
    async closeRequest(rid, kind, note) {
      const r = await Api.call('POST', '/requests/' + rid + '/close', { kind, note });
      if (!r.ok) toast(r.msg || 'Хаах үед алдаа гарлаа', '', 'bad');
      else {
        toast(
          r.close_kind === 'cancelled' ? 'Хүсэлт цуцлагдлаа' : 'Хүсэлт хаагдлаа',
          r.code + ' · архивт шилжлээ',
          'ok',
        );
        await refresh();
      }
      return r;
    },
    /** Давхардсан хүсэлтүүдийг нэг дор хаах (админ) → Promise<{ ok, ...detail, closedDups }> */
    async closeDups(rid) {
      const r = await Api.call('POST', '/requests/' + rid + '/close-dups', {});
      if (!r.ok) toast(r.msg || 'Давхардлыг хааж чадсангүй', '', 'bad');
      else {
        toast('Давхардал хаагдлаа', r.closedDups + ' хүсэлт ' + r.code + '-д нэгтгэгдлээ', 'ok');
        await refresh();
      }
      return r;
    },
    async reopenRequest(rid, note) {
      const r = await Api.call('POST', '/requests/' + rid + '/reopen', { note });
      if (!r.ok) toast(r.msg || 'Дахин нээж чадсангүй', '', 'bad');
      else {
        toast('Хүсэлт дахин нээгдлээ', r.code, 'acc');
        await refresh();
      }
      return r;
    },
    /** Архив: { scope, q, page, kind } → Promise<{ ok, items, total, page, pages }> */
    reqArchive(p) {
      const qs = new URLSearchParams();
      Object.entries(p || {}).forEach(
        ([k, v]) => v !== undefined && v !== '' && v !== null && qs.set(k, v),
      );
      return Api.call('GET', '/requests?' + qs);
    },
    /** Хүсэлтэд зураг: kind 'before' | 'after' → Promise<{ ok }> (файл сонгуулна) */
    async uploadReqPhoto(rid, kind) {
      const f = await pickFile();
      if (!f) return { ok: false, cancel: true };
      const r = await upload(
        'api/requests/' + rid + '/photos?kind=' + (kind === 'after' ? 'after' : 'before'),
        f,
      );
      if (r.ok) {
        toast(
          'Зураг нэмэгдлээ',
          kind === 'after' ? 'Засварын дараах зураг' : 'Хүсэлтийн зураг',
          'ok',
        );
        await refresh();
      }
      return r;
    },

    /* ---------- камер (зөвхөн админ, /api/cameras) ---------- */
    cams: {
      list: () =>
        fetch('api/cameras', { headers: { Accept: 'application/json' } }).then(
          async (r) => {
            const j = await r.json().catch(() => null);
            return r.ok && Array.isArray(j)
              ? { ok: true, items: j }
              : { ok: false, msg: (j && j.error) || 'Камерын жагсаалт ачаалагдсангүй' };
          },
          () => ({ ok: false, msg: 'Сервертэй холбогдож чадсангүй' }),
        ),
      save: (x) =>
        x.id ? Api.call('PATCH', '/cameras/' + x.id, x) : Api.call('POST', '/cameras', x),
      remove: (id) => Api.call('DELETE', '/cameras/' + id),
      check: (id) => Api.call('POST', '/cameras/' + id + '/check', {}),
      checkAll: () => Api.call('POST', '/cameras/check', {}),
      /** Камерын зураг (snapshot) оруулах → Promise<{ ok, id, url }> */
      async uploadImage() {
        const f = await pickFile();
        if (!f) return { ok: false, cancel: true };
        return upload('api/files', f);
      },
    },

    /* ---------- ус алдалт, гэрэл ---------- */
    newLeak(b, u, room) {
      act(
        'POST',
        '/leaks',
        { b, n: u, room },
        'Ус алдалт бүртгэгдлээ',
        b + '-р байр · ' + u + ' тоот · ' + room,
      );
    },
    closeLeak(code) {
      const l = st.leaks.find((x) => x.id === code);
      if (l) act('POST', '/leaks/' + l.lid + '/close', {});
    },
    breakLight(id) {
      act('POST', '/lights/' + id + '/report', {}, false);
    },
    fixLight(id) {
      act('POST', '/lights/' + id + '/fix', {});
    },

    /* ---------- зогсоол ---------- */
    reserveSlot(id) {
      const s = st.slots.find((x) => x.id === id);
      if (!s || s.st !== 0) return;
      const mine = D.ME.b + '-' + D.ME.n;
      if (s.own && s.own !== mine)
        return toast(
          id + ' түрээсийн зогсоол',
          'Өөр айлд хуваарилагдсан тул захиалах боломжгүй',
          'warn',
        );
      act(
        'POST',
        '/parking/reserve',
        { slot_id: id },
        id + ' захиалагдлаа',
        'Хугацаандаа очиж зогсоно уу',
      );
    },
    parkNotify() {
      act('POST', '/parking/queue', {}, 'Дараалалд бүртгэгдлээ', 'Сул зогсоол гармагц мэдэгдэнэ');
    },
    parkCancel() {
      if (st.park.stage === 'reserved') act('POST', '/parking/cancel', {}, false);
      else act('DELETE', '/parking/queue', undefined, false);
    },
    parkArrive() {
      act('POST', '/parking/arrive', {}, false);
    },
    parkLeave() {
      act('POST', '/parking/leave', {}, false);
    },
    assignSlot(id, key, fee) {
      act('POST', '/slots/' + encodeURIComponent(id) + '/rental', { unit: key, fee });
    },
    unassignSlot(id) {
      act('DELETE', '/slots/' + encodeURIComponent(id) + '/rental');
    },
    rentIncome() {
      const L = st.slots.filter((x) => x.own);
      return { n: L.length, sum: L.reduce((a, x) => a + (x.fee || 0), 0) };
    },
    slotOf(b, n) {
      return st.slots.find((x) => x.own === b + '-' + n) || null;
    },

    /* ---------- санхүү ---------- */
    fund: () => st.fund,
    addExpense({ cat, t, amt, vendor }) {
      act(
        'POST',
        '/finance/ledger',
        { cat, title: t, amount: amt, vendor },
        'Зарлага нийтлэгдлээ',
        'Оршин суугчид шууд харагдана',
      );
    },
    addWork({ cat, t, where }) {
      act(
        'POST',
        '/works',
        { cat, title: t, location: where },
        'Ажил тайланд нэмэгдлээ',
        'Оршин суугчдад мэдэгдэл очлоо',
      );
    },
    payObligation(id) {
      act('POST', '/finance/obligations/' + id + '/pay', {});
    },
    publishReport(month) {
      act('POST', '/reports/' + month + '/publish', {});
    },

    /** Секунд тутам: захиалгын тоолуур (симуляц байхгүй) */
    tick() {
      st.sec = (st.sec || 0) + 1;
      // «12 мин хүлээж байна» гэх мэт бичиг минутын нарийвчлалтай → 'tick'-ээр хуудсыг 10 сек тутам
      // л дахин зурна, нуугдсан табд огт зурахгүй. Захиалгын тоолуур ('park') секунд тутам хэвээр.
      const T = st.sec % 10 === 0 && !document.hidden ? ['tick'] : [];
      const p = st.park;
      if (p && p.until) {
        const h = Math.max(0, Math.round((p.until - Date.now()) / 1000));
        if (h !== p.hold) {
          p.hold = h;
          T.push('park');
        }
        if (!h) {
          p.until = 0;
          refresh();
        }
      }
      if (T.length) store.emit(T, false);
    },
  };
  // таб руу буцаж ирэхэд хугацааны бичгийг шууд шинэчилнэ
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) store.emit(['tick'], false);
  });
  // өөр таб (ижил хэрэглэгч) өөрчилбөл
  store.onExternal = (n, old) => {
    n.theme = n.theme || old.theme;
    st = n;
  };
  Meters.install(S, { online: true }); // ус · дулаан · цахилгаан (js/meters.js → /api/meters)
  window.S = S;

  setInterval(() => S.tick(), 1000);
  // бусдын өөрчлөлт: WebSocket (DO) дохио ирвэл шууд, эс бөгөөс 5 сек тутам ver шалгана.
  // Live холбогдсон үед polling нь зөвхөн нөөц (30 сек; таб нуугдсан үед 60 сек).
  let lastPoll = 0,
    live = false;
  (function connect(wait) {
    if (!window.WebSocket) return;
    let ws,
      ping = 0;
    try {
      ws = new WebSocket(location.href.replace(/^http/, 'ws').replace(/[^/]*$/, '') + 'api/live');
    } catch (e) {
      return;
    }
    ws.onopen = () => {
      live = true;
      wait = 1000;
      lastPoll = 0; // холбогдох хооронд алдсан өөрчлөлтийг нөхнө
      ping = setInterval(() => ws.readyState === 1 && ws.send('ping'), 30000);
    };
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      try {
        if (JSON.parse(e.data).type === 'sync') lastPoll = 0; // дараагийн секундэд /api/sync
      } catch (err) {}
    };
    ws.onclose = () => {
      live = false;
      clearInterval(ping);
      // server WebSocket дэмжихгүй (локал Node) эсвэл тасарсан → дахин оролдоно (≤ 60 сек)
      setTimeout(() => connect(Math.min(wait * 2, 60000)), wait);
    };
  })(2000);
  setInterval(() => {
    const gap = live ? (document.hidden ? 60000 : 30000) : document.hidden ? 30000 : 5000;
    if (Date.now() - lastPoll < gap || loading) return;
    lastPoll = Date.now();
    const top = ((st.notifs[B.role] || [])[0] || {}).id || 0;
    fetch('api/sync?since=' + top + '&ver=' + ver)
      .then((r) =>
        r.status === 401 ? (Api.logout(), location.replace('index.html')) : r.ok ? r.json() : null,
      )
      .then((s) => {
        if (!s) return;
        // delta: энэ хэрэглэгчид хамаатай хэсгүүд л (parts); хуучин server parts-гүй → бүтнээр
        const parts = s.parts ? s.parts.slice() : s.ver !== ver ? ['all'] : [];
        if (s.notifs.length && !parts.includes('notifs')) parts.push('notifs');
        if (parts.length) refresh(parts, s.ver);
        else if (s.ver > ver) ver = s.ver; // өөр хүний, надад хамааралгүй өөрчлөлт → юу ч татахгүй
      })
      .catch(() => {});
  }, 1000);
})();
