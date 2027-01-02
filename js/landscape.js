/* СӨХ Platform — хотын ландшафт: «зурсан, гэхдээ бодит» хэв маяг.
   Тэнгэр, үүл (fractal noise), уулс, алс хот, тэнгэрийг тусгадаг шилэн цамхагууд,
   урд талын байрнууд, зам, машины гэрлийн туяа, манан, гэрлийн гялбаа, кино ширхэглэг.
   Нэвтрэх хуудас, хянах самбарын hero, sidebar-ын хотхоны карт гуравт ашиглана.
   window.SokhScene(L, { cityX, orbX, k, id, vb, phase, lite }) → SVG мөр.
   window.SokhPhase() → 'morning' | 'day' | 'evening' | 'night' (компьютерийн цагаар).
   Өглөө 05–10, өдөр 10–17, орой 17–21, шөнө 21–05. Туршихад: ?phase=night */
(function () {
  'use strict';
  const rnd = (a, b) => {
    const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const f = (n) => String(Math.round(n * 10) / 10);
  const pick = (arr, v) => arr[Math.floor(v * arr.length) % arr.length];

  function phase(d) {
    const q =
      !d && typeof location !== 'undefined' && /[?&]phase=(morning|day|evening|night)/.exec(location.search);
    if (q) return q[1];
    const h = (d || new Date()).getHours();
    if (h >= 5 && h < 10) return 'morning';
    if (h >= 10 && h < 17) return 'day';
    if (h >= 17 && h < 21) return 'evening';
    return 'night';
  }

  /* ---------- Цаг бүрийн өнгө, гэрэл ---------- */
  const P = {
    morning: {
      sky: ['#2b4479', '#566b9f', '#c48ea2', '#f4b08a', '#ffe0b4'],
      orb: '#fff3d6', halo: '#ffc98f', orbR: 46, orbX: 330, orbY: 540, hzO: 0.75,
      cl: { band: [250, 560], base: '#9c88ad', edge: '#ffd3ae', dx: 16, dy: -12, o: 0.85, freq: '0.0018 0.007' },
      mt: [['#b7a3c4', '#8e83ab'], ['#8a7ea6', '#6a6590'], ['#5f5b84', '#3f4166']],
      haze: '#f4c3a6', hazeO: 0.55,
      cityFar: '#8c86aa', city: '#4d5079', lit: 0.12,
      glass: ['#98abd9', '#d99ea8', '#3a3d6a'], side: '#262a50', shade: ['#ffd9b0', 0.32, '#0a0c24', 0.35], lightLeft: true,
      slab: '#ead7c6', slabWin: '#4d557f', sheen: 0.18,
      roof: '#8a7f9c', face: '#4a4a6e', fwin: '#2b2d4d', street: '#262842', tree: '#2c3346', road: '#2a2d47',
      trails: ['#fff1c4', '#ff6b5a'], trailO: 0.45, stars: 0, vig: 0.28, grain: 0.07,
    },
    day: {
      sky: ['#1c58ad', '#3a7fcd', '#76b0e5', '#b8daf3', '#e6f2fa'],
      orb: '#ffffff', halo: '#fff4d2', orbR: 40, orbX: 1240, orbY: 170, hzO: 0.35,
      cl: { band: [60, 470], base: '#ffffff', edge: '#b9cbe0', dx: 0, dy: -14, o: 0.95, freq: '0.0016 0.006' },
      mt: [['#a9c0d8', '#8fa9c4'], ['#88a2bb', '#6d89a3'], ['#7d8d78', '#5a6b58']],
      haze: '#e6f1fa', hazeO: 0.7,
      cityFar: '#9fb3c8', city: '#647a92', lit: 0,
      glass: ['#d9eefc', '#80b0da', '#2c4f78'], side: '#28435f', shade: ['#ffffff', 0.18, '#0b1a2e', 0.4], lightLeft: false,
      slab: '#f2ede5', slabWin: '#5f7f9f', sheen: 0.3,
      roof: '#a9aeb3', face: '#bdb7ad', fwin: '#4f6680', street: '#46504a', tree: '#3d5638', road: '#4b5058',
      trails: ['#eef1f5', '#c94a3c'], trailO: 0.3, stars: 0, vig: 0.14, grain: 0.05,
    },
    evening: {
      sky: ['#131845', '#3a2b6c', '#a04a7a', '#ef7b52', '#ffc372'],
      orb: '#ffd08a', halo: '#ff9a5a', orbR: 58, orbX: 1250, orbY: 560, hzO: 0.9,
      cl: { band: [180, 540], base: '#5d3b6c', edge: '#ffb07a', dx: -16, dy: -12, o: 0.9, freq: '0.0019 0.0075' },
      mt: [['#6d4a80', '#53406f'], ['#4b3868', '#3a2c58'], ['#33274f', '#251d3e']],
      haze: '#f08a62', hazeO: 0.45,
      cityFar: '#4a3a66', city: '#241e44', lit: 0.4,
      glass: ['#4d3f80', '#c66c70', '#24193a'], side: '#191230', shade: ['#ffb070', 0.25, '#05030f', 0.45], lightLeft: false,
      slab: '#b39497', slabWin: '#2f2747', sheen: 0.1,
      roof: '#5a4766', face: '#3a2c4b', fwin: '#211933', street: '#181327', tree: '#1c172a', road: '#17132a',
      trails: ['#fff0c0', '#ff4a3d'], trailO: 0.9, stars: 14, vig: 0.35, grain: 0.07,
    },
    night: {
      sky: ['#02040d', '#060d24', '#0d1c44', '#1b3262', '#2c4677'],
      orb: '#f3f5ff', halo: '#a9bdff', orbR: 30, orbX: 1210, orbY: 200, hzO: 0.55,
      cl: { band: [120, 470], base: '#18223f', edge: '#53689a', dx: 0, dy: 10, o: 0.55, freq: '0.002 0.008' },
      mt: [['#1f2c52', '#16213f'], ['#16213f', '#101932'], ['#0f172e', '#0b1124']],
      haze: '#33528f', hazeO: 0.4,
      cityFar: '#121c38', city: '#0b1229', lit: 0.45,
      glass: ['#1f2d55', '#131d3a', '#070c1d'], side: '#050914', shade: ['#9fb6ff', 0.08, '#000000', 0.5], lightLeft: false,
      slab: '#3c3a42', slabWin: '#141b30', sheen: 0,
      roof: '#1a2238', face: '#0e1428', fwin: '#070b18', street: '#05080f', tree: '#060a14', road: '#0a0f1f',
      trails: ['#fff2c8', '#ff3b3b'], trailO: 1, stars: 140, vig: 0.42, grain: 0.08,
    },
  };
  const WARM = ['#ffd98a', '#ffe7b0', '#fff3d8', '#ffc66b', '#ffdca0', '#f4f0ff'];

  /* ---------- нарийн хэлбэртэй уулын нуруу (fractal noise) ---------- */
  function vn(seed, x) {
    const i = Math.floor(x),
      t = x - i,
      s = t * t * (3 - 2 * t);
    return rnd(seed, i) * (1 - s) + rnd(seed, i + 1) * s;
  }
  function fbm(seed, x) {
    let a = 0,
      amp = 1,
      fr = 1,
      n = 0;
    for (let o = 0; o < 5; o++) {
      a += vn(seed + o * 7, x * fr) * amp;
      n += amp;
      amp *= 0.5;
      fr *= 2.2;
    }
    return a / n;
  }
  function ridge(seed, y0, amp, scale, step) {
    let d = 'M0 1000';
    for (let x = 0; x <= 1600; x += step) d += ' L' + x + ' ' + f(y0 - (fbm(seed, x / scale) - 0.3) * amp);
    return d + ' L1600 1000 Z';
  }

  /* ---------- алс хот ---------- */
  function farCity(base, seed, hMax, lit, lite) {
    let out = '',
      win = '',
      x = -10,
      i = 0;
    while (x < 1610) {
      const w = 12 + rnd(i, seed) * 30,
        h = 10 + Math.pow(rnd(i, seed + 1), 2.2) * hMax;
      out += '<rect x="' + f(x) + '" y="' + f(base - h) + '" width="' + f(w) + '" height="' + f(h + 3) + '"/>';
      if (rnd(i, seed + 5) < 0.18)
        out += '<rect x="' + f(x + w / 2 - 0.6) + '" y="' + f(base - h - 10) + '" width="1.2" height="10"/>';
      if (lit && !lite)
        for (let r = 0; r < Math.floor((h - 4) / 6); r++)
          for (let c = 0; c < Math.floor((w - 3) / 5); c++) {
            const v = rnd(i * 17 + r + seed, c + 3);
            if (v < lit * 0.6)
              win +=
                '<rect x="' + f(x + 2 + c * 5) + '" y="' + f(base - h + 3 + r * 6) + '" width="2" height="2.2" fill="' +
                pick(WARM, v * 7) + '"/>';
          }
      x += w + 1 + rnd(i, seed + 2) * 5;
      i++;
    }
    return { out, win };
  }

  /* ---------- хотхоны байрнууд → шилэн цамхагууд ---------- */
  function towers(L, C, base, cx, k, u) {
    const bs = (
      L && L.buildings && L.buildings.length
        ? L.buildings
        : [14, 22, 30, 26, 18, 12].map((fl, i) => ({ n: i + 1, fl }))
    )
      .slice(0, 9)
      .slice()
      .sort((a, b) => (b.fl || 9) - (a.fl || 9));
    const order = [];
    bs.forEach((b, i) => (i % 2 ? order.push(b) : order.unshift(b)));
    const maxF = Math.max(...order.map((b) => b.fl || 9));
    const ws = order.map((b) => (70 + rnd(b.n, 1) * 36) * k);
    const gap = 12 * k;
    let x = cx - (ws.reduce((a, b) => a + b, 0) + gap * (order.length - 1)) / 2;
    const tallest = order.indexOf(bs[0]);
    const LL = C.lightLeft;
    const R = (X, Y, W, H, fill, extra) =>
      '<rect x="' + f(X) + '" y="' + f(Y) + '" width="' + f(W) + '" height="' + f(H) + '" fill="' + fill + '"' + (extra || '') + '/>';
    let out = '';
    order.forEach((b, i) => {
      const w = ws[i],
        h = Math.round((160 + ((b.fl || 9) / maxF) * 300) * k),
        y = base - h,
        fw = w * 0.72,
        sw = w - fw,
        kind = b.n % 3; // 0 шилэн, 1 шаталсан оройтой, 2 цагаан фасадтай (зочид буудал маягийн)
      // гэрлийн эсрэг тал нь хажуу (сүүдэртэй) тал болно
      const fx = LL ? x : x + sw,
        sx = LL ? x + fw : x;
      let g = '<g class="lgx-b" style="--i:' + i + '">';
      g += R(sx, y + 5 * k, sw, h, C.side) + R(sx, y + 5 * k, sw, h, u('Sd'));
      let win = '';
      if (kind === 2) {
        g += R(fx, y, fw, h + 2, C.slab);
        const cols = Math.max(3, Math.floor((fw - 8 * k) / (7 * k))),
          rows = Math.floor((h - 26 * k) / (9 * k)),
          cw = (fw - 8 * k) / cols;
        let dark = '';
        for (let r = 0; r < rows; r++) {
          const rowLit = C.lit * (0.7 + rnd(b.n, r) * 0.9);
          for (let c = 0; c < cols; c++) {
            const v = rnd(b.n * 31 + r, c);
            const a =
              ' x="' + f(fx + 4 * k + c * cw + cw * 0.16) + '" y="' + f(y + 22 * k + r * 9 * k) + '" width="' + f(cw * 0.68) +
              '" height="' + f(5.5 * k) + '"';
            if (v < rowLit) win += '<rect' + a + ' fill="' + pick(WARM, v * 11) + '"/>';
            else dark += '<rect' + a + '/>';
          }
        }
        g += '<g fill="' + C.slabWin + '" opacity=".85">' + dark + '</g>' + R(fx, y, fw, h + 2, u('Sx'));
        if (C.lit > 0.3) g += R(fx, y + h * 0.55, fw, h * 0.45, u('Up'));
        g += R(fx + fw / 2 - 7 * k, y + 7 * k, 14 * k, 10 * k, C.lit > 0.3 ? '#ffd23f' : '#c9a227', ' rx="2"');
      } else {
        if (kind === 1) {
          const ch = 34 * k;
          g +=
            R(fx + fw * 0.16, y - ch, fw * 0.68, ch + 2, u('Gl')) +
            R(fx + fw * 0.16, y - ch, fw * 0.68, ch + 2, u('Sx')) +
            R(fx + fw / 2 - 1, y - ch - 30 * k, 2, 30 * k, C.side);
        }
        g += R(fx, y, fw, h + 2, u('Gl')) + R(fx, y, fw, h + 2, u('Mu')) + R(fx, y, fw, h + 2, u('Sx'));
        // нарны гялбаа шилэн дээр
        if (C.sheen)
          g +=
            '<path d="M' + f(fx) + ' ' + f(y + h * 0.1) + ' L' + f(fx + fw) + ' ' + f(y - h * 0.05) + ' L' + f(fx + fw) + ' ' +
            f(y + h * 0.22) + ' L' + f(fx) + ' ' + f(y + h * 0.42) + 'Z" fill="' + u('Sh') + '" opacity="' + C.sheen + '"/>';
        // асаалттай цонх — давхраар бөөгнөрнө
        if (C.lit) {
          const cols = Math.floor((fw - 6 * k) / (8 * k)),
            rows = Math.floor((h - 14 * k) / (10 * k));
          for (let r = 0; r < rows; r++) {
            const rowLit = C.lit * (0.35 + rnd(b.n * 3, r) * 1.3);
            for (let c = 0; c < cols; c++) {
              const v = rnd(b.n * 31 + r, c >> 1); // хоёр цонх нэг өрөө
              if (v < rowLit)
                win +=
                  '<rect x="' + f(fx + 4 * k + c * 8 * k) + '" y="' + f(y + 8 * k + r * 10 * k) + '" width="' + f(6.5 * k) +
                  '" height="' + f(7 * k) + '" fill="' + pick(WARM, v * 13) + '" opacity="' + f(0.65 + rnd(c, r) * 0.35) + '"/>';
            }
          }
        }
        // ирмэгийн LED гэрэл
        if (C.lit > 0.3) {
          const ex = kind === 1 ? fx + fw * 0.5 - 1.2 * k : LL ? fx + fw - 2 * k : fx;
          g +=
            R(ex - 3 * k, y, 8 * k, h, '#ffe9c0', ' filter="' + u('Gw') + '" opacity=".55"') +
            R(ex, y, 2.2 * k, h, '#fff9ec') +
            R(fx, y - 1, fw, 2.4 * k, '#ffefd0');
        }
      }
      // хажуу талын бүдэг цонх
      if (C.lit) {
        const rows = Math.floor((h - 14 * k) / (10 * k));
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < 2; c++) {
            const v = rnd(b.n * 53 + r, c + 9);
            if (v < C.lit * 0.6)
              win += R(sx + 3 * k + c * sw * 0.48, y + 12 * k + r * 10 * k, sw * 0.3, 6 * k, pick(WARM, v * 5), ' opacity=".45"');
          }
      }
      if (win) g += '<g filter="' + u('Wg') + '">' + win + '</g>';
      g += R(fx + fw * 0.2, y - 4 * k, fw * 0.22, 4 * k, C.side); // дээвэр дээрх тоноглол
      if (i === tallest && C.lit)
        g +=
          '<circle class="lgx-beacon" cx="' + f(fx + fw / 2) + '" cy="' + f(y - (kind === 1 ? 64 * k : 6 * k)) + '" r="' +
          f(2.6 * k) + '" fill="#ff3b3b"/>';
      out += g + '</g>';
      x += w + gap;
    });
    return out;
  }

  /* ---------- урд талын байрнууд (дээрээс харагдах дээвэртэй) ---------- */
  function front(C, y0, y1, seed, n, lite, u) {
    let out = '',
      win = '',
      dark = '';
    for (let i = 0; i < n; i++) {
      const w = 70 + rnd(i, seed) * 90,
        x = (i / n) * 1700 - 60 + rnd(i, seed + 1) * 40,
        top = y0 + rnd(i, seed + 2) * (y1 - y0),
        roof = 10 + rnd(i, seed + 3) * 12;
      out +=
        '<path d="M' + f(x) + ' ' + f(top + roof) + ' L' + f(x + 14) + ' ' + f(top) + ' L' + f(x + w + 14) + ' ' + f(top) + ' L' +
        f(x + w) + ' ' + f(top + roof) + 'Z" fill="' + C.roof + '"/>' +
        '<rect x="' + f(x) + '" y="' + f(top + roof) + '" width="' + f(w) + '" height="' + f(1000 - top) + '" fill="' + C.face + '"/>' +
        '<path d="M' + f(x + w) + ' ' + f(top + roof) + ' L' + f(x + w + 14) + ' ' + f(top) + ' V1000 H' + f(x + w) + 'Z" fill="' +
        C.face + '" opacity=".7"/>';
      if (!lite)
        for (let r = 0; r < 6; r++)
          for (let c = 0; c < Math.floor((w - 10) / 11); c++) {
            const v = rnd(i * 41 + r + seed, c);
            const a = '<rect x="' + f(x + 6 + c * 11) + '" y="' + f(top + roof + 7 + r * 12) + '" width="6" height="7"';
            if (v < C.lit * 0.7) win += a + ' fill="' + pick(WARM, v * 9) + '"/>';
            else dark += a + '/>';
          }
    }
    return (
      out +
      '<g fill="' + C.fwin + '" opacity=".8">' + dark + '</g>' +
      (win ? '<g filter="' + u('Wg') + '">' + win + '</g>' : '')
    );
  }

  /* ---------- машинууд (хажуугаас харсан). Урд тал нь +x, газар y=0 ---------- */
  const CAR = {
    sedan: {
      len: 40, r: 3.2, wh: [-12, 12], hy: -7.5, ty: -7.5,
      body: 'M-20 -3 L-20 -7 Q-20 -8.5 -18 -8.8 L-12 -9.5 L-7 -13.5 Q-6 -14 -4 -14 L5 -14 Q7 -14 8 -13 L12 -9.5 L18 -8.8 Q20 -8.5 20 -6.5 L20 -3 Q20 -2 19 -2 L-19 -2 Q-20 -2 -20 -3Z',
      win: ['M-10.5 -9.8 L-6.5 -13 L-0.5 -13 L-0.5 -9.8Z', 'M0.5 -9.8 L0.5 -13 L5 -13 Q6.5 -13 7.2 -12.3 L10.3 -9.8Z'],
    },
    suv: {
      len: 40, r: 3.8, wh: [-12, 12], hy: -10, ty: -11,
      body: 'M-20 -3 L-20 -12 Q-20 -14 -18 -14.5 L-15 -18 Q-14 -19 -12 -19 L6 -19 Q8 -19 9 -18 L13 -13 L18 -12 Q20 -11.5 20 -9 L20 -3 Q20 -2 19 -2 L-19 -2 Q-20 -2 -20 -3Z',
      win: ['M-17.5 -13.5 L-14.5 -17.5 L-7 -17.5 L-7 -13.5Z', 'M-6 -13.5 L-6 -17.5 L1 -17.5 L1 -13.5Z', 'M2 -13.5 L2 -17.5 L6.5 -17.5 Q7.5 -17.5 8.2 -16.8 L11.5 -13.5Z'],
    },
    hatch: {
      len: 34, r: 3, wh: [-10.5, 10.5], hy: -7.5, ty: -10,
      body: 'M-17 -3 L-17 -11 Q-17 -15 -14 -15.5 L-8.5 -16 L3 -16 Q5 -16 6 -15 L10 -10.5 L15 -9.5 Q17 -9 17 -7 L17 -3 Q17 -2 16 -2 L-16 -2 Q-17 -2 -17 -3Z',
      win: ['M-15 -11 L-14 -14.6 L-6 -14.6 L-6 -11Z', 'M-5 -11 L-5 -14.6 L3 -14.6 Q4.5 -14.6 5.2 -14 L8 -11Z'],
    },
    pickup: {
      len: 44, r: 3.8, wh: [-14, 14], hy: -9.5, ty: -9.5,
      body: 'M-22 -3 L-22 -11 L-4 -11 L-3 -18 Q-2.5 -19 -1 -19 L7 -19 Q8.5 -19 9.5 -18 L13 -12.5 L20 -11.5 Q22 -11 22 -9 L22 -3 Q22 -2 21 -2 L-21 -2 Q-22 -2 -22 -3Z',
      win: ['M-1.5 -12.5 L-1.2 -17.6 L3.5 -17.6 L3.5 -12.5Z', 'M4.5 -12.5 L4.5 -17.6 L7.5 -17.6 Q8.5 -17.6 9 -17 L11.8 -12.5Z'],
      x: '<path d="M-21.5 -10.4 H-4.5" stroke="#000" stroke-opacity=".35" stroke-width=".8"/>',
    },
    van: {
      len: 44, r: 3.5, wh: [-14, 14], hy: -9, ty: -12,
      body: 'M-22 -3 L-22 -19 Q-22 -21 -20 -21 L8 -21 Q10 -21 11 -19.5 L16 -12 L20 -11 Q22 -10.5 22 -8 L22 -3 Q22 -2 21 -2 L-21 -2 Q-22 -2 -22 -3Z',
      win: ['M-19 -13 L-19 -19 L-9 -19 L-9 -13Z', 'M-8 -13 L-8 -19 L2 -19 L2 -13Z', 'M3 -13 L3 -19 L8.5 -19 Q9.5 -19 10 -18.3 L13.5 -13Z'],
    },
    sport: {
      len: 40, r: 3.3, wh: [-12.5, 12.5], hy: -6, ty: -7,
      body: 'M-20 -3 L-20 -6.5 Q-20 -8 -18 -8.5 L-11 -9.5 L-5 -12.5 Q-4 -13 -2 -13 L3 -13 Q5 -13 7 -11.5 L11 -9 L19 -7.5 Q20.5 -7 20.5 -5 L20 -3 Q20 -2 19 -2 L-19 -2 Q-20 -2 -20 -3Z',
      win: ['M-9.5 -9.6 L-4.5 -12.2 L2 -12.2 L2 -9.6Z', 'M3 -9.6 L3 -12.2 Q5 -12.2 6.5 -11 L9.3 -9.6Z'],
    },
    bus: {
      len: 80, r: 4.2, wh: [-27, 26], hy: -8, ty: -8,
      body: 'M-40 -3 L-40 -26 Q-40 -28 -38 -28 L37 -28 Q40 -28 40 -25 L40 -3 Q40 -2 39 -2 L-39 -2 Q-40 -2 -40 -3Z',
      win: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => 'M' + (-37 + i * 8.6) + ' -24h7v9h-7Z').concat('M32.5 -24 H39 V-12 H32.5Z'),
      x: '<rect x="-40" y="-11" width="80" height="2" fill="#fff" opacity=".55"/>',
    },
  };
  CAR.taxi = Object.assign({}, CAR.sedan, {
    x: '<rect x="-3.5" y="-16.2" width="7" height="2.4" rx=".8" fill="#fff6c8"/><rect x="-2.5" y="-15.6" width="5" height="1" fill="#222" opacity=".6"/>',
  });
  // үйлдвэрийн түгээмэл өнгө: цагаан, хар, мөнгөлөг, саарал, улаан, хөх, ногоон, бор, хүрэн улаан...
  const PAINT = ['#eceef0', '#16181d', '#a3aab3', '#5b6470', '#b5202b', '#1f4fa3', '#2f5f4a', '#c9b79a', '#6e1d35', '#26344f', '#e0e3e6', '#2a2c31', '#d9661f', '#8d969f'];
  const FLEET = ['sedan', 'suv', 'hatch', 'suv', 'sedan', 'pickup', 'hatch', 'van', 'sport', 'taxi', 'suv', 'sedan'];

  function carSvg(t, col, lit, dim, u) {
    const T = CAR[t],
      h = T.len / 2;
    let s = '<ellipse cx="0" cy="-.4" rx="' + f(T.len * 0.5) + '" ry="1.8" fill="#000" opacity=".4"/>';
    if (lit)
      s +=
        '<path d="M' + f(h - 1) + ' ' + f(T.hy - 1) + ' L' + f(h + 75) + ' ' + f(T.hy - 8) + ' L' + f(h + 75) + ' 1 Z" fill="' + u('Hb') + '"/>' +
        '<circle cx="' + f(-h) + '" cy="' + f(T.ty) + '" r="8" fill="' + u('Tg') + '"/>';
    s += '<path d="' + T.body + '" fill="' + col + '"/><path d="' + T.body + '" fill="' + u('Cb') + '"/>';
    if (dim) s += '<path d="' + T.body + '" fill="#000" opacity="' + dim + '"/>';
    s += '<g fill="' + (lit ? '#10162a' : u('Cg')) + '">' + T.win.map((p) => '<path d="' + p + '"/>').join('') + '</g>';
    if (T.x) s += T.x;
    T.wh.forEach((x) => {
      s +=
        '<circle cx="' + x + '" cy="' + f(-T.r) + '" r="' + T.r + '" fill="#111216"/>' +
        '<circle cx="' + x + '" cy="' + f(-T.r) + '" r="' + f(T.r * 0.55) + '" fill="#9aa1aa" opacity="' + f(1 - dim) + '"/>' +
        '<circle cx="' + x + '" cy="' + f(-T.r) + '" r="' + f(T.r * 0.18) + '" fill="#2a2c31"/>';
    });
    s +=
      '<rect x="' + f(h - 2) + '" y="' + f(T.hy - 1.2) + '" width="2.2" height="2.2" rx=".6" fill="' + (lit ? '#fffbe6' : '#e8e4d8') + '"/>' +
      '<rect x="' + f(-h - 0.2) + '" y="' + f(T.ty - 1.3) + '" width="2" height="2.6" fill="' + (lit ? '#ff2a2a' : '#8a1c1c') + '"/>';
    return s;
  }

  // хоёр эгнээ: хойд эгнээ баруун тийш, урд эгнээ зүүн тийш. Нэг эгнээний машинууд ижил хурдтай → давхцахгүй.
  function traffic(C, ph, lite, u, bez) {
    const dim = { morning: 0.18, day: 0, evening: 0.35, night: 0.5 }[ph];
    const lit = !!C.lit;
    const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lanes = [
      { dy: -6, sc: 0.8, n: lite ? 3 : 7, dur: 30, rev: false, seed: 5 },
      { dy: 10, sc: 0.95, n: lite ? 3 : 6, dur: 22, rev: true, seed: 9 },
    ];
    let out = '';
    lanes.forEach((ln) => {
      const Y = [862, 826, 905, 842].map((y) => y + ln.dy);
      const path = 'M-120 ' + Y[0] + ' C 380 ' + Y[1] + ', 900 ' + Y[2] + ', 1720 ' + Y[3];
      for (let i = 0; i < ln.n; i++) {
        const v = rnd(i, ln.seed);
        const t = ln.rev && i === 2 && !lite ? 'bus' : pick(FLEET, rnd(i, ln.seed + 1));
        const col = t === 'taxi' ? '#f2c230' : t === 'bus' ? (v < 0.5 ? '#2a7fd1' : '#e6e1d3') : pick(PAINT, rnd(i, ln.seed + 2));
        const car = '<g transform="scale(' + (ln.rev ? -ln.sc : ln.sc) + ',' + ln.sc + ')">' + carSvg(t, col, lit, dim, u) + '</g>';
        const frac = (i + 0.2 + v * 0.6) / ln.n; // эгнээн дээрх байрлал (0..1)
        if (still) {
          const p = ln.rev ? 1 - frac : frac;
          const X = [-120, 380, 900, 1720];
          const x = bez(p, X[0], X[1], X[2], X[3]),
            y = bez(p, Y[0], Y[1], Y[2], Y[3]),
            e = 0.001,
            a = (Math.atan2(bez(p + e, Y[0], Y[1], Y[2], Y[3]) - y, bez(p + e, X[0], X[1], X[2], X[3]) - x) * 180) / Math.PI;
          out += '<g transform="translate(' + f(x) + ' ' + f(y) + ') rotate(' + f(a) + ')">' + car + '</g>';
        } else {
          out +=
            '<g>' + car + '<animateMotion dur="' + ln.dur + 's" begin="' + f(-frac * ln.dur) + 's" repeatCount="indefinite" rotate="auto" path="' + path + '"' +
            (ln.rev ? ' keyPoints="1;0" keyTimes="0;1" calcMode="linear"' : '') + '/></g>';
        }
      }
    });
    return out;
  }

  function sceneSvg(L, o) {
    o = o || {};
    const ph = o.phase || phase(),
      C = P[ph],
      cityX = o.cityX || 800,
      k = o.k || 1,
      id = o.id || 'lg',
      lite = !!o.lite,
      vb = o.vb || '0 0 1600 1000',
      vbY = parseFloat(vb.split(/\s+/)[1]) || 0,
      BASE = 760;
    const ox = o.orbX || C.orbX;
    const oy = Math.max(C.orbY, vbY + C.orbR + 40);
    const u = (n) => 'url(#' + id + n + ')';
    const stops = (arr, offs) => arr.map((c, i) => '<stop offset="' + offs[i] + '" stop-color="' + c + '"/>').join('');
    const lin = (n, inner, attrs) =>
      '<linearGradient id="' + id + n + '" ' + (attrs || 'x1="0" y1="0" x2="0" y2="1"') + '>' + inner + '</linearGradient>';
    const s0 = (c, a, off) => '<stop offset="' + off + '" stop-color="' + c + '" stop-opacity="' + a + '"/>';
    const cl = C.cl;
    const lx = C.lightLeft ? 'x1="0" x2="1"' : 'x1="1" x2="0"';

    const defs =
      lin('Sky', stops(C.sky, [0, 0.3, 0.55, 0.7, 0.78])) +
      lin('Gl', stops(C.glass, [0, 0.55, 1])) +
      // гэрэл тусах ирмэг → сүүдэр тал
      lin('Sx', s0(C.shade[0], C.shade[1], 0) + s0(C.shade[0], 0, 0.45) + s0(C.shade[2], C.shade[3] * 0.4, 0.7) +
        s0(C.shade[2], C.shade[3], 1), lx + ' y1="0" y2="0"') +
      lin('Sd', s0('#000', 0, 0) + s0('#000', 0.35, 1)) +
      lin('Sh', s0('#fff', 0, 0) + s0('#fff', 1, 0.5) + s0('#fff', 0, 1), 'x1="0" y1="0" x2="1" y2="0"') +
      lin('Up', s0('#ffcf8a', 0, 0) + s0('#ffcf8a', 0.38, 1)) +
      lin('Hz', s0(C.haze, 0, 0) + s0(C.haze, C.hazeO, 1)) +
      lin('Cm', s0('#fff', 0, 0) + s0('#fff', 1, 0.25) + s0('#fff', 1, 0.7) + s0('#fff', 0, 1)) +
      lin('Gd', s0('#000', 0, 0) + s0('#000', 1, 1)) +
      // машин: биеийн гэрэл-сүүдэр, шил, урд гэрлийн туяа, арын гэрлийн гялбаа
      lin('Cb', s0('#fff', 0.38, 0) + s0('#fff', 0, 0.35) + s0('#000', 0, 0.6) + s0('#000', 0.42, 1)) +
      lin('Cg', s0('#d6e7f6', 1, 0) + s0('#45607f', 1, 1)) +
      lin('Hb', s0('#fff4cf', 0.5, 0) + s0('#fff4cf', 0, 1), 'x1="0" y1="0" x2="1" y2="0"') +
      '<radialGradient id="' + id + 'Tg">' + s0('#ff2a2a', 0.55, 0) + s0('#ff2a2a', 0, 1) + '</radialGradient>' +
      C.mt.map((m, i) => lin('M' + i, stops(m, [0, 1]))).join('') +
      '<radialGradient id="' + id + 'Or">' + s0(C.halo, 0.6, 0) + s0(C.halo, 0.22, 0.25) + s0(C.halo, 0.06, 0.6) + s0(C.halo, 0, 1) + '</radialGradient>' +
      '<radialGradient id="' + id + 'Hg">' + s0(C.halo, C.hzO, 0) + s0(C.halo, C.hzO * 0.35, 0.5) + s0(C.halo, 0, 1) + '</radialGradient>' +
      '<radialGradient id="' + id + 'Lp">' + s0('#ff9d4d', 0.35, 0) + s0('#ff9d4d', 0, 1) + '</radialGradient>' +
      '<radialGradient id="' + id + 'Lm">' + s0('#ffd98a', 0.55, 0) + s0('#ffd98a', 0, 1) + '</radialGradient>' +
      '<radialGradient id="' + id + 'Vg" cx=".5" cy=".45" r=".75">' + s0('#000', 0, 0.55) + s0('#000', C.vig, 1) + '</radialGradient>' +
      '<pattern id="' + id + 'Mu" width="' + f(8 * k) + '" height="' + f(10 * k) + '" patternUnits="userSpaceOnUse"><path d="M0 0.5H' +
      f(8 * k) + 'M0.5 0V' + f(10 * k) + '" stroke="' + C.side + '" stroke-opacity=".5" stroke-width="' + f(1.1 * k) + '" fill="none"/></pattern>' +
      '<filter id="' + id + 'Gw" x="-200%" y="-20%" width="500%" height="140%"><feGaussianBlur stdDeviation="' + f(4 * k) + '"/></filter>' +
      // цонхны гэрлийн гялбаа: бүдгэрүүлсэн хуулбар + хурц цонх
      '<filter id="' + id + 'Wg" x="-10%" y="-5%" width="120%" height="110%"><feGaussianBlur stdDeviation="' + f(2.2 * k) +
      '" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '<filter id="' + id + 'Tr" x="-5%" y="-50%" width="110%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>' +
      // үүл: fractal noise → хэлбэр; гэрэл тусах ирмэг нь өөр өнгөтэй → эзэлхүүнтэй харагдана
      '<filter id="' + id + 'Cl" filterUnits="userSpaceOnUse" x="0" y="0" width="1600" height="700">' +
      '<feTurbulence type="fractalNoise" baseFrequency="' + cl.freq + '" numOctaves="5" seed="' + (ph.length * 3 + 1) + '" result="n"/>' +
      '<feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  3 0 0 0 -1.45" result="a0"/>' +
      '<feComposite in="a0" in2="SourceGraphic" operator="in" result="m"/>' +
      '<feOffset in="m" dx="' + cl.dx + '" dy="' + cl.dy + '" result="mo"/>' +
      '<feComposite in="m" in2="mo" operator="out" result="e0"/><feGaussianBlur in="e0" stdDeviation="4" result="e"/>' +
      '<feFlood flood-color="' + cl.base + '"/><feComposite in2="m" operator="in" result="cb"/>' +
      '<feFlood flood-color="' + cl.edge + '"/><feComposite in2="e" operator="in" result="ce"/>' +
      '<feMerge result="c"><feMergeNode in="cb"/><feMergeNode in="ce"/></feMerge><feGaussianBlur in="c" stdDeviation="1.2"/></filter>' +
      // сарны гадаргуу
      '<filter id="' + id + 'Mn"><feTurbulence type="fractalNoise" baseFrequency=".06" numOctaves="3" seed="4"/>' +
      '<feColorMatrix type="matrix" values="0 0 0 0 .55  0 0 0 0 .58  0 0 0 0 .68  1.4 0 0 0 -.6"/><feComposite in2="SourceGraphic" operator="in"/></filter>' +
      // кино ширхэглэг
      '<filter id="' + id + 'Gn" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch"/>' +
      '<feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope="' + C.grain + '"/></feComponentTransfer></filter>';

    // одод
    let stars = '';
    for (let i = 0; i < C.stars; i++) {
      const r = Math.pow(rnd(i, 4), 3) * 1.8 + 0.35;
      stars +=
        '<circle class="lgx-star" style="--d:' + f(rnd(i, 3) * 6) + 's" cx="' + f(rnd(i, 1) * 1600) + '" cy="' + f(rnd(i, 2) * 560) +
        '" r="' + f(r) + '" opacity="' + f(0.35 + rnd(i, 5) * 0.65) + '"' + (r > 1.4 ? ' fill="#dfe8ff"' : '') + '/>';
    }

    // нар / сар (гялбаатай)
    const moon =
      ph === 'night'
        ? '<circle cx="' + f(ox) + '" cy="' + f(oy) + '" r="' + C.orbR + '" fill="#fff" filter="' + u('Mn') + '" opacity=".55"/>' +
          '<circle cx="' + f(ox) + '" cy="' + f(oy) + '" r="' + (C.orbR + 3) + '" fill="none" stroke="#fff" stroke-opacity=".15" stroke-width="5"/>'
        : '';
    const orb =
      '<g class="lgx-orb"><circle cx="' + f(ox) + '" cy="' + f(oy) + '" r="' + C.orbR * 9 + '" fill="' + u('Or') + '"/>' +
      '<circle cx="' + f(ox) + '" cy="' + f(oy) + '" r="' + C.orbR + '" fill="' + C.orb + '"/>' + moon + '</g>';

    const far1 = farCity(728, 21, 55, 0, true),
      far2 = farCity(748, 31, 120, C.lit, lite);

    // зам, машины гэрлийн туяа, гудамжны гэрэл, мод
    const road = 'M-40 862 C 380 826, 900 905, 1640 842';
    const bez = (t, a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
    let lamps = '';
    if (C.lit)
      for (let i = 0; i <= 18; i++) {
        const t = i / 18,
          lx2 = bez(t, -40, 380, 900, 1640),
          ly = bez(t, 862, 826, 905, 842) - 30;
        lamps +=
          '<circle cx="' + f(lx2) + '" cy="' + f(ly) + '" r="22" fill="' + u('Lm') + '"/><circle cx="' + f(lx2) + '" cy="' + f(ly) + '" r="1.8" fill="#fff6dc"/>';
      }
    let trees = '';
    for (let i = 0; i < 70; i++) {
      const t = rnd(i, 61),
        tx = bez(t, -40, 380, 900, 1640),
        ty = bez(t, 862, 826, 905, 842) + 34 + rnd(i, 62) * 12,
        tr = 6 + rnd(i, 63) * 9;
      trees +=
        '<circle cx="' + f(tx) + '" cy="' + f(ty) + '" r="' + f(tr) + '"/><circle cx="' + f(tx + tr * 0.6) + '" cy="' + f(ty + 2) + '" r="' + f(tr * 0.7) + '"/>';
    }

    return (
      '<svg class="lgx lgx-' + ph + '" data-phase="' + ph + '" viewBox="' + vb + '" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' +
      '<defs>' + defs + '</defs>' +
      '<rect width="1600" height="1000" fill="' + u('Sky') + '"/>' +
      stars +
      '<ellipse cx="' + f(ox) + '" cy="660" rx="1100" ry="300" fill="' + u('Hg') + '"/>' +
      orb +
      '<g class="lgx-clouds" opacity="' + cl.o + '"><rect y="' + cl.band[0] + '" width="1600" height="' + (cl.band[1] - cl.band[0]) +
      '" fill="' + u('Cm') + '" filter="' + u('Cl') + '"/></g>' +
      // уулс: алсаас ойр, агаарын манантай
      '<path d="' + ridge(3, 585, 210, 260, 6) + '" fill="' + u('M0') + '"/>' +
      '<path d="' + ridge(7, 640, 150, 190, 6) + '" fill="' + u('M1') + '"/>' +
      '<rect y="520" width="1600" height="240" fill="' + u('Hz') + '" opacity=".6"/>' +
      '<path d="' + ridge(11, 690, 95, 150, 6) + '" fill="' + u('M2') + '"/>' +
      '<g fill="' + C.cityFar + '" opacity=".85">' + far1.out + '</g>' +
      '<rect y="600" width="1600" height="160" fill="' + u('Hz') + '" opacity=".7"/>' +
      '<g fill="' + C.city + '">' + far2.out + '</g>' +
      (far2.win ? '<g filter="' + u('Wg') + '" opacity=".85">' + far2.win + '</g>' : '') +
      (C.lit > 0.3 ? '<ellipse cx="' + cityX + '" cy="740" rx="900" ry="140" fill="' + u('Lp') + '"/>' : '') +
      '<rect y="640" width="1600" height="125" fill="' + u('Hz') + '" opacity=".55"/>' +
      towers(L, C, BASE, cityX, k, u) +
      '<rect y="' + (BASE - 2) + '" width="1600" height="' + (1002 - BASE) + '" fill="' + C.street + '"/>' +
      front(C, 770, 800, 91, 18, lite, u) +
      '<path d="' + road + '" stroke="' + C.road + '" stroke-width="40" fill="none"/>' +
      // эгнээ тусгаарлах цагаан тасархай шугам
      '<path d="' + road + '" transform="translate(0 2)" stroke="#e8e6dc" stroke-width="1.2" stroke-dasharray="14 18" fill="none" opacity="' + f(0.25 + (1 - C.trailO) * 0.25) + '"/>' +
      traffic(C, ph, lite, u, bez) +
      lamps +
      '<g fill="' + C.tree + '">' + trees + '</g>' +
      front(C, 905, 950, 71, 14, lite, u) +
      '<rect y="880" width="1600" height="120" fill="' + u('Gd') + '" opacity=".45"/>' +
      '<rect width="1600" height="1000" fill="' + u('Vg') + '"/>' +
      (lite ? '' : '<rect width="1600" height="1000" filter="' + u('Gn') + '"/>') +
      '</svg>'
    );
  }
  window.SokhScene = sceneSvg;
  window.SokhPhase = phase;
  // Утас, таблет, reduced-motion: SVG доторх SMIL (машины <animateMotion>)-ийг зогсооно.
  // CSS-ийн animation:none түүнд хүрдэггүй — хуудас секунд бүр дахин зурагдаж, сул CPU-г
  // ачаалдаг байсан (Lighthouse mobile: Rendering ~2 сек). SokhCalm(root) — root доторх svg-үүд.
  const CALM = window.matchMedia
    ? matchMedia('(max-width: 1023.98px), (prefers-reduced-motion: reduce)')
    : { matches: false };
  window.SokhCalm = (root) => {
    if (!CALM.matches || !root) return;
    root.querySelectorAll('svg').forEach((s) => s.pauseAnimations && s.pauseAnimations());
  };
})();
