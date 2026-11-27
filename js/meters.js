/*
 * СӨХ Platform — ус · дулаан · цахилгааны тоолуур (D.UTIL). data.js-ийн дараа ачаална.
 * Сервер тоолуурын өгөгдөл хадгалдаггүй тул демо store (store.js) болон server-тэй үеийн
 * store (remote.js) хоёулаа эндээс авна:  Object.assign(S, Meters(() => st.live))
 *   getLive — оршин суугчийн (D.ME) явагдаж буй сарын шууд нэмэгдэл { cold, hot, gcal, kwh } | null
 */
(function () {
  const ME = D.ME;
  const BL = D.BUILDINGS;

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

  window.Meters = function (getLive) {
    const S = {
    /**
     * Айлын тоолуур (kind: 'water' | 'heat' | 'elec'): сар бүрийн хэрэглээ, төлбөр, заалт.
     * { hist: [{ m, part, <хэсэг>: тоо, tot, cost }], cur, last, meter: { <хэсэг>: заалт }, area }
     *   cur — явагдаж буй сар (шууд), last — өмнөх бүтэн сар
     */
    util(kind, b, n) {
      const base = utilBase(b, n);
      const K = D.UTIL[kind];
      if (!base || !K) return null;
      const live = b === ME.b && n === ME.n ? (getLive && getLive()) || {} : null;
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
    };
    return S;
  };
})();
