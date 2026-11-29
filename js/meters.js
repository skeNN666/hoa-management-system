/*
 * СӨХ Platform — ус · дулаан · цахилгааны тоолуур (client). data.js-ийн дараа ачаална.
 * Өгөгдөл зөвхөн серверээс (/api/meters/*) ирнэ — демо, санамсаргүй тоо байхгүй.
 *   Meters.install(S, { online })   store-д доорх функцуудыг нэмнэ (remote.js, store.js)
 *
 *   S.meters()                      { online, ready, err, months, cur, tariffs, high, billWater, residentSubmit }
 *   S.util(kind, b, n)              айлын сар бүрийн хэрэглээ · null = ачаалж байна
 *       { hist: [{ m, part, has, <хэсэг>, tot, cost }], cur, last, meter: { <хэсэг>: заалт|null }, readings }
 *   S.utilBld(kind, b, m)           байрны айл бүр (админ, ажилтан) · null = ачаалж байна
 *       { months, month, avg, rows: [{ n, owner, has, <хэсэг>, tot, cost, high }], high, read, units }
 *   S.utilAll(kind, m)              хотхоны байр бүрийн нэгтгэл (/summary)
 *   S.meterSave({ b, n, month, cold, hot, gcal, kwh }) · S.meterImport(month, rows) · S.meterSettings(p)
 * Хэрэглээ = тухайн сарын заалт − өмнөх заалт; анхны заалттай сард хэрэглээ тооцогдохгүй.
 */
(function () {
  const U = D.UTIL;
  const PARTS = ['cold', 'hot', 'gcal', 'kwh'];
  const addM = (m, k) => {
    const [y, mm] = m.split('-').map(Number);
    return new Date(Date.UTC(y, mm - 1 + k, 1)).toISOString().slice(0, 7);
  };
  /** cur-ээр төгссөн сүүлийн 6 сар (сервер хариу ирэхээс өмнө) */
  const win = (cur) => Array.from({ length: 6 }, (_, i) => addM(cur, i - 5));
  U.months = win(D.CUR_MONTH);

  function install(S, { online }) {
    U.months = win(D.CUR_MONTH); // remote.js D.CUR_MONTH-ыг серверийнхээр сольсон байж болно
    const st = {
      online,
      ready: false,
      err: '',
      sum: null,
      bld: {}, // b → /building/:b
      unit: {}, // 'b-n' → /unit
      busy: {},
    };
    const emit = () => S.emit(['water']);

    async function get(key, url, put) {
      if (!online || st.busy[key]) return;
      st.busy[key] = true;
      const r = await Api.call('GET', url);
      st.busy[key] = false;
      if (r.ok) put(r);
      else st.err = r.msg || 'Алдаа';
      emit();
    }
    const loadSum = () =>
      get('sum', '/meters/summary', (r) => {
        st.sum = r;
        st.ready = true;
        st.err = '';
        U.months = r.months;
        U.high = r.high;
        U.kinds.forEach((k) => U[k].parts.forEach((p) => (p.tariff = r.tariffs[p.k])));
      });
    const loadBld = (b) => get('b' + b, '/meters/building/' + b, (r) => (st.bld[b] = r));
    const loadUnit = (b, n, mine) =>
      get('u' + b + '-' + n, '/meters/unit' + (mine ? '' : '?b=' + b + '&n=' + n), (r) => (st.unit[b + '-' + n] = r));

    // бусдын өөрчлөлт (ver) → boot дахин ачаалагдахад ('all') тоолуурын кэшийг шинэчилнэ
    if (S.on)
      S.on((t) => {
        if (!t || !t.includes('all') || !st.sum) return;
        loadSum();
        Object.keys(st.bld).forEach((b) => loadBld(Number(b)));
        Object.keys(st.unit).forEach((k) => {
          const [b, n] = k.split('-').map(Number);
          loadUnit(b, n, S.role === 'resident');
        });
      });

    const tariff = (k) => (st.sum ? st.sum.tariffs[k] : 0);
    const ensure = () => {
      if (!st.sum && !st.busy.sum && !st.err) loadSum();
      return !!st.sum;
    };

    /** нэг айлын (val, use) → kind-ийн сар бүрийн мөр */
    function rowsOf(kind, s, months) {
      const K = U[kind];
      const cur = st.sum ? st.sum.month : months[months.length - 1];
      return months.map((m, i) => {
        const o = { m, part: m === cur, has: false, tot: 0, cost: 0 };
        K.parts.forEach((p) => {
          const v = s && s.use && s.use[p.k] ? s.use[p.k][i] : null;
          if (v != null) o.has = true;
          o[p.k] = v || 0;
          o.tot += v || 0;
          o.cost += (v || 0) * tariff(p.k);
        });
        o.read = K.parts.some((p) => s && s.val && s.val[p.k] && s.val[p.k][i] != null);
        o.cost = Math.round(o.cost);
        return o;
      });
    }

    const api = {
      meters() {
        ensure();
        const s = st.sum || {};
        return {
          online,
          ready: st.ready,
          err: st.err,
          months: U.months,
          cur: s.month || D.CUR_MONTH,
          tariffs: s.tariffs || {},
          high: s.high || U.high,
          billWater: !!s.billWater,
          residentSubmit: !!s.residentSubmit,
        };
      },
      util(kind, b, n) {
        if (!online || !ensure()) return null;
        const key = b + '-' + n;
        const mine = S.role === 'resident';
        let s = st.unit[key];
        if (!s && st.bld[b]) {
          const x = st.bld[b].units.find((u) => u.n === n);
          if (x) s = { months: st.bld[b].months, ...x, readings: null };
        }
        if (!s) {
          loadUnit(b, n, mine);
          return null;
        }
        const hist = rowsOf(kind, s, s.months);
        const meter = {};
        U[kind].parts.forEach((p) => (meter[p.k] = s.last && s.last[p.k] ? s.last[p.k].v : null));
        const L = hist.length - 1;
        return { kind, b, n, hist, cur: hist[L], last: hist[L - 1], meter, lastAt: s.last || {}, readings: s.readings };
      },
      /** айлын дэлгэрэнгүй (заалтын түүх) хэрэгтэй үед — админ айл сонгоход */
      utilDetail(b, n) {
        if (!online) return null;
        const s = st.unit[b + '-' + n];
        if (!s) loadUnit(b, n, S.role === 'resident');
        return s || null;
      },
      utilBld(kind, b, m) {
        if (!online || !ensure()) return null;
        const B = st.bld[b];
        if (!B) {
          loadBld(b);
          return null;
        }
        const months = B.months;
        const mi = Math.max(0, months.indexOf(m));
        const units = B.units.map((u) => ({ u, h: rowsOf(kind, u, months) }));
        const mon = months.map((mm, i) => {
          const o = { m: mm, part: mm === st.sum.month, tot: 0, cost: 0 };
          U[kind].parts.forEach((p) => (o[p.k] = 0));
          units.forEach(({ h }) => {
            U[kind].parts.forEach((p) => (o[p.k] += h[i][p.k]));
            o.tot += h[i].tot;
            o.cost += h[i].cost;
          });
          return o;
        });
        const withUse = units.filter(({ h }) => h[mi].has);
        const avg = withUse.length ? mon[mi].tot / withUse.length : 0;
        const rows = units.map(({ u, h }) => ({
          ...h[mi],
          n: u.n,
          owner: u.owner,
          high: h[mi].has && avg > 0 && h[mi].tot > avg * (st.sum.high || U.high),
        }));
        return {
          kind,
          b,
          m: months[mi],
          months: mon,
          month: mon[mi],
          avg,
          rows,
          high: rows.filter((r) => r.high),
          read: rows.filter((r) => r.read).length,
          used: withUse.length,
          units: rows.length,
        };
      },
      utilAll(kind, m) {
        if (!online || !ensure()) return [];
        const S0 = st.sum;
        const i = Math.max(0, S0.months.indexOf(m));
        return S0.buildings.map((B) => {
          let tot = 0,
            cost = 0;
          U[kind].parts.forEach((p) => {
            const v = B.use[p.k][i] || 0;
            tot += v;
            cost += v * tariff(p.k);
          });
          // хэт их хэрэглээ — зөвхөн ачаалсан байрны хувьд мэдэгдэнэ
          const det = st.bld[B.b] ? api.utilBld(kind, B.b, m) : null;
          return {
            b: B.b,
            units: B.units,
            read: B.read[i],
            tot,
            cost: Math.round(cost),
            avg: det ? det.avg : B.read[i] ? tot / B.read[i] : 0,
            high: det ? det.high.length : null,
          };
        });
      },
      water(b, n) {
        return api.util('water', b, n);
      },

      /* ---------- бичих ---------- */
      async meterSave(x) {
        const r = await Api.call('POST', '/meters', x);
        S.toast(r.ok ? 'Заалт хадгалагдлаа' : r.msg || 'Алдаа', r.ok ? x.b ? x.b + '-р байр ' + x.n + ' тоот' : '' : '', r.ok ? 'ok' : 'bad');
        if (r.ok) await reload(x.b, x.n);
        return r;
      },
      async meterImport(month, rows) {
        const r = await Api.call('POST', '/meters/import', { month, rows });
        S.toast(r.ok ? r.msg : r.msg || 'Алдаа', '', r.ok ? (r.errors && r.errors.length ? 'warn' : 'ok') : 'bad');
        if (r.ok) await reload();
        return r;
      },
      async meterSettings(p) {
        const r = await Api.call('PUT', '/settings', { util: p });
        S.toast(r.ok ? 'Тохиргоо хадгалагдлаа' : r.msg || 'Алдаа', '', r.ok ? 'ok' : 'bad');
        if (r.ok) await reload();
        return r;
      },
    };
    async function reload(b, n) {
      st.busy = {};
      await loadSum();
      await Promise.all(Object.keys(st.bld).map((x) => loadBld(Number(x))));
      if (b && n) delete st.unit[b + '-' + n];
      await Promise.all(
        Object.keys(st.unit).map((k) => {
          const [bb, nn] = k.split('-').map(Number);
          return loadUnit(bb, nn, S.role === 'resident');
        }),
      );
      if (b && n && !st.unit[b + '-' + n]) await loadUnit(b, n, S.role === 'resident');
    }

    Object.assign(S, api);
    return S;
  }

  window.Meters = { install, PARTS };
})();
