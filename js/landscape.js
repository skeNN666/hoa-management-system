/* СӨХ Platform — ландшафт зураг (уул, хотхоны байрнууд, нар/сар, нуурын тусгал).
   Нэвтрэх хуудас болон удирдлагын хянах самбарын hero хоёуланд ашиглана.
   window.SokhScene(L, { cityX, orbX, orbY, k, id, vb }) → SVG мөр.
   Өнгө нь бүгд nar.css-ийн --brand-аас (CSS: .lgs-* классууд, app.css). */
(function () {
  'use strict';
  /* ---------- Арын зураг: уул, хотхоны байрнууд, нуурын тусгал ----------
     SVG-ээр зурсан тул зураг татахгүй, хурдан. Өнгө нь nar.css-ийн --brand-аас.
     Хотхон сонгосны дараа тэр хотхоны жинхэнэ байрнууд (давхрын тоогоор) зурагдана. */
  const rnd = (a, b) => {
    const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const mix = (a, b, p) => 'color-mix(in srgb, ' + a + ' ' + p + '%, ' + b + ')';
  function ridge(seed, y0, amp, n) {
    // уулын нуруу: санамсаргүй оройтой polygon
    let d = 'M0 1000 L0 ' + y0;
    for (let i = 0; i <= n; i++) {
      const x = (1600 / n) * i;
      const y = y0 - rnd(seed, i) * amp - (i % 2 ? 0 : amp * 0.35);
      d += ' L' + x.toFixed(0) + ' ' + y.toFixed(0);
    }
    return d + ' L1600 1000 Z';
  }
  function skylineSvg(L, base, cx, k) {
    const bs = (
      L && L.buildings && L.buildings.length
        ? L.buildings
        : [9, 12, 16, 22, 14, 9].map((fl, i) => ({ n: i + 1, fl }))
    )
      .slice(0, 9)
      .slice()
      .sort((a, b) => b.fl - a.fl);
    const order = [];
    bs.forEach((b, i) => (i % 2 ? order.push(b) : order.unshift(b)));
    const maxF = Math.max(...order.map((b) => b.fl || 9));
    const bw = 52 * k,
      gap = 16 * k;
    let x = cx - (order.length * (bw + gap) - gap) / 2;
    let out = '';
    order.forEach((b, i) => {
      const h = Math.round((90 + ((b.fl || 9) / maxF) * 170) * k);
      const y = base - h;
      out +=
        '<g class="lgs-b" style="--i:' +
        i +
        '"><rect x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        bw +
        '" height="' +
        (h + 2) +
        '" rx="5"/>';
      for (let r = 0; r < Math.floor((h - 20 * k) / (18 * k)); r++)
        for (let c = 0; c < 3; c++) {
          const v = rnd(b.n * 13 + r, c);
          if (v < 0.3)
            out +=
              '<rect class="lgs-w' +
              (v < 0.05 ? ' tw' : '') +
              '" style="--d:' +
              (v * 90).toFixed(1) +
              's" x="' +
              (x + (9 + c * 13) * k).toFixed(1) +
              '" y="' +
              (y + (14 + r * 18) * k).toFixed(1) +
              '" width="' +
              (8 * k).toFixed(1) +
              '" height="' +
              (9 * k).toFixed(1) +
              '" rx="1.5"/>';
        }
      out += '</g>';
      x += bw + gap;
    });
    return out;
  }
  // o: { cityX, orbX, orbY, k (байрны хэмжээ), id, vb (viewBox — зургийн аль хэсгийг харуулах) }
  function sceneSvg(L, o) {
    o = o || {};
    const cityX = o.cityX || 800,
      ox = o.orbX || 760,
      oy = o.orbY || 250,
      k = o.k || 1,
      id = o.id || 'lg',
      vb = o.vb || '0 0 1600 1000';
    const hr = new Date().getHours();
    const night = hr < 7 || hr >= 19;
    const BASE = 760;
    const top = night ? 'var(--deep)' : mix('var(--brand)', 'var(--deep)', 45);
    const bot = night
      ? mix('var(--brand)', 'var(--deep)', 55)
      : mix('var(--brand-3)', '#ffffff', 75);
    let stars = '';
    if (night)
      for (let i = 0; i < 70; i++)
        stars +=
          '<circle class="lgs-star" style="--d:' +
          (rnd(i, 3) * 6).toFixed(1) +
          's" cx="' +
          (rnd(i, 1) * 1600).toFixed(0) +
          '" cy="' +
          (rnd(i, 2) * 480).toFixed(0) +
          '" r="' +
          (rnd(i, 4) * 1.6 + 0.6).toFixed(1) +
          '"/>';
    const far = ridge(3, 560, 150, 9),
      mid = ridge(7, 640, 120, 12),
      near = ridge(11, 720, 70, 16);
    const city = skylineSvg(L, BASE, cityX, k);
    let trees = '';
    for (let i = 0; i < 46; i++) {
      const x = (i / 45) * 1600 + rnd(i, 9) * 20,
        h = 26 + rnd(i, 8) * 40;
      if (Math.abs(x - cityX) < 260 * k) continue; // байрнуудын урд мод тавихгүй
      trees +=
        '<path d="M' +
        x.toFixed(0) +
        ' ' +
        (BASE - h).toFixed(0) +
        ' l' +
        (h * 0.32).toFixed(0) +
        ' ' +
        h.toFixed(0) +
        ' h-' +
        (h * 0.64).toFixed(0) +
        'z"/>';
    }
    const land = (cls) =>
      '<path class="lgs-far ' +
      cls +
      '" d="' +
      far +
      '"/><path class="lgs-mid ' +
      cls +
      '" d="' +
      mid +
      '"/><path class="lgs-near ' +
      cls +
      '" d="' +
      near +
      '"/>' +
      '<g class="lgs-city">' +
      city +
      '</g><g class="lgs-tree">' +
      trees +
      '</g>';
    return (
      '<svg viewBox="' +
      vb +
      '" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' +
      '<defs><linearGradient id="' +
      id +
      'Sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:' +
      top +
      '"/><stop offset="1" style="stop-color:' +
      bot +
      '"/></linearGradient>' +
      '<linearGradient id="' +
      id +
      'Lake" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:' +
      mix('var(--brand-3)', 'var(--deep)', night ? 30 : 70) +
      '"/><stop offset="1" style="stop-color:var(--deep)"/></linearGradient></defs>' +
      '<rect width="1600" height="1000" fill="url(#' +
      id +
      'Sky)"/>' +
      stars +
      '<g class="lgs-orb">' +
      [260, 190, 130]
        .map((r) => '<circle cx="' + ox + '" cy="' + oy + '" r="' + r + '" class="lgs-halo"/>')
        .join('') +
      '<circle cx="' +
      ox +
      '" cy="' +
      oy +
      '" r="74" class="' +
      (night ? 'lgs-moon' : 'lgs-sun') +
      '"/></g>' +
      land('') +
      '<rect y="' +
      BASE +
      '" width="1600" height="' +
      (1000 - BASE) +
      '" fill="url(#' +
      id +
      'Lake)"/>' +
      // нуурын тусгал: газрын шугамаар толин тусгал
      '<g class="lgs-refl" transform="translate(0 ' +
      2 * BASE +
      ') scale(1 -1)">' +
      land('r') +
      '</g>' +
      '<g class="lgs-ripple">' +
      [0, 1, 2, 3, 4, 5]
        .map(
          (i) =>
            '<rect x="' +
            (180 + rnd(i, 5) * 1200).toFixed(0) +
            '" y="' +
            (BASE + 30 + i * 34) +
            '" width="' +
            (120 + rnd(i, 6) * 220).toFixed(0) +
            '" height="2" rx="1"/>',
        )
        .join('') +
      '</g></svg>'
    );
  }
  window.SokhScene = sceneSvg;
})();
