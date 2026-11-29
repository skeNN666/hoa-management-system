/*
 * СӨХ Platform — 3D үзэгдлүүд (Three.js core + өөрийн Nar3D).
 *   const sc = Scenes.complex(el, { onSelectB(i), onSelectLight(id) });
 *   sc.update({ lights, leaks, units, slots, mode, night, selB, selLight })
 *   const pk = Scenes.parking(el, { zone:'p', onPick(slot) });  pk.update({ slots, selected })
 * Хотхоны зураг нь D.LAYOUT (js/layout.js)-оос зурагдана — хотхон бүр өөрийн бүтэцтэй.
 *
 * Хурд, хүртээмж:
 *   • фасадын текстурыг хадгалж дахин ашиглана, шөнийн PointLight ≤ 8, утсан дээр сүүдэр 1024
 *   • "хөдөлгөөн багасгах" тохиргоотой үед анивчилт, лугшилт зогсоно; анивчилт < 3 Гц
 *
 * Хотхоны зураг дээрх зогсоол болон "Зогсоол" хуудасны 3D нь нэг өгөгдлөөр (S.state.slots) ажиллаж,
 * машин орох/гарах хөдөлгөөн хоёр газар ижил хугацаатай (T_MOVE) явагдана:
 *   • машин зогсоолд орж зогсмогц тухайн зогсоол улаан (эзэлсэн) болно
 *   • машин гарч явмагц зогсоол ногоон болж хэдэн секунд анивчина
 */
(function () {
  const { mat, box, carBody } = Nar3D;
  const FLOOR_H = 1.15;
  const T_MOVE = 7; // орох / гарах хөдөлгөөний нийт хугацаа (сек) — хоёр үзэгдэлд ижил

  /* ---------- нийтлэг тохиргоо ---------- */
  // Хэрэглэгч системдээ "хөдөлгөөн багасгах" сонгосон бол анивчилт, лугшилтыг зогсооно
  const calm = () => {
    try {
      return matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) {
      return false;
    }
  };
  // Утас, сул төхөөрөмж дээр сүүдрийн нарийвчлалыг бууруулж хурдан ажиллуулна
  const weak = () => {
    try {
      return matchMedia('(max-width: 768px)').matches || (navigator.hardwareConcurrency || 8) <= 4;
    } catch (e) {
      return false;
    }
  };
  const SHADOW = () => (weak() ? 1024 : 2048);
  /** CSS токеноос (nar.css) өнгө уншина → THREE-д ойлгогдох '#rrggbb'.
      Ингэснээр nar.css-ийн --brand-ийг солиход 3D-ийн өнгө ч солигдоно. */
  const TOK_CACHE = {};
  const TOK = (name, fb) => {
    // кэш: dark/light солигдох хүртэл DOM-оос дахин уншихгүй
    const de = document.documentElement,
      bd = document.body;
    const key = name + '|' + (de ? de.className : '') + '|' + (bd ? bd.className : '');
    if (TOK_CACHE[key]) return TOK_CACHE[key];
    return (TOK_CACHE[key] = tokRead(name, fb));
  };
  const tokRead = (name, fb) => {
    try {
      const el = document.createElement('i');
      el.style.cssText = 'position:absolute;display:none;color:var(' + name + ')';
      document.body.appendChild(el);
      const c = getComputedStyle(el).color;
      el.remove();
      const n = (c.match(/[\d.]+/g) || []).map(Number);
      if (n.length < 3) return fb;
      const k = c.startsWith('color(') ? 255 : 1; // color(srgb 0.1 0.2 0.3) | rgb(26 51 77)
      return (
        '#' +
        n
          .slice(0, 3)
          .map((v) =>
            Math.round(v * k)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
      );
    } catch (e) {
      return fb;
    }
  };
  const BAD = () => TOK('--bad-solid', '#E0525A');
  const MAX_LAMP_LIGHTS = 8; // шөнө гэрэлтүүлэх PointLight-ын дээд тоо (олон байвал маш удаан)
  /** Мэдрэгчийн өнгө: салсан → саарал, цэнэг бага → шар, бусад нь зогсоолын төлвөөр */
  const SENSOR_COL = {
    off: '#64748B',
    low: '#F0B03E',
    free: '#3DDC84',
    get busy() {
      return BAD();
    },
  };
  const sensorColor = (sens, stt) =>
    sens === 'off' || sens === 'low'
      ? SENSOR_COL[sens]
      : stt === 'free'
        ? SENSOR_COL.free
        : SENSOR_COL.busy;

  /* ======================================================================
     Машин зогсоол руу орох / гарах зам
     arrivePath: гарцаас эгнээгээр явж, 90° эргэж зогсоолд урдаараа орно.
     leavePath:  ухарч эгнээ рүү гараад, гарц руу урагшаа явна.
     ====================================================================== */
  const V3 = (x, z) => new THREE.Vector3(x, 0, z);
  const Ln = (a, b, rev) => ({
    c: new THREE.LineCurve3(V3(a[0], a[1]), V3(b[0], b[1])),
    rev: !!rev,
  });
  const Qd = (a, k, b, rev) => ({
    c: new THREE.QuadraticBezierCurve3(V3(a[0], a[1]), V3(k[0], k[1]), V3(b[0], b[1])),
    rev: !!rev,
  });
  const turnR = (z, az) => Math.min(3.2, Math.abs(z - az) * 0.6);
  function arrivePath(a, ex, pre) {
    const { x, z, az } = a;
    const sx = Math.sign(x - ex) || 1,
      d = Math.sign(z - az),
      R = turnR(z, az);
    return [
      ...pre,
      Ln([ex, az], [x - sx * R, az]),
      Qd([x - sx * R, az], [x, az], [x, az + d * R]),
      Ln([x, az + d * R], [x, z]),
    ];
  }
  function leavePath(a, xx, post) {
    const { x, z, az } = a;
    const e = Math.sign(xx - x) || 1,
      d = Math.sign(z - az),
      R = turnR(z, az);
    return [
      Ln([x, z], [x, az + d * R], 1),
      Qd([x, az + d * R], [x, az], [x - e * R, az], 1),
      Ln([x - e * R, az], [xx, az]),
      ...post,
    ];
  }
  const parkedRot = (a) => (-Math.sign(a.z - a.az) * Math.PI) / 2; // хамар нь зогсоолын гүн рүү

  /**
   * car-ыг segs замаар хөдөлгөнө. Урагш/ухрах үе шат бүр зөөлөн хурдасч, зогсоно.
   * o: { v (хурд) эсвэл T (нийт хугацаа), y(x,z), onPhase(i, last) }
   */
  function drive(car, segs, o) {
    const phases = [];
    segs.forEach((s) => {
      s.len = s.c.getLength();
      if (s.len < 1e-3) return;
      const p = phases[phases.length - 1];
      if (p && p.rev === s.rev) {
        p.segs.push(s);
        p.len += s.len;
      } else phases.push({ rev: s.rev, segs: [s], len: s.len });
    });
    const n = phases.length;
    const total = phases.reduce((a, p) => a + p.len, 0);
    const v = o.T ? total / Math.max(1, o.T - n * 0.6 - (n - 1) * 0.35) : o.v;
    let pi = 0,
      t = 0,
      pause = 0;
    const f = new THREE.Vector3();
    const put = (ph, dist) => {
      let i = 0;
      while (i < ph.segs.length - 1 && dist > ph.segs[i].len) {
        dist -= ph.segs[i].len;
        i++;
      }
      const s = ph.segs[i];
      const u = Math.min(1, Math.max(0, dist / s.len));
      const p = s.c.getPointAt(u);
      s.c.getTangentAt(u, f);
      if (ph.rev) f.negate();
      car.position.set(p.x, o.y ? o.y(p.x, p.z) : 0.02, p.z);
      car.rotation.y = Math.atan2(-f.z, f.x);
    };
    if (n) put(phases[0], 0);
    return (dt) => {
      if (pi >= n) return true;
      if (pause > 0) {
        pause -= dt;
        return false;
      }
      const ph = phases[pi];
      t += dt;
      const u = Math.min(1, t / (ph.len / v + 0.6));
      const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      put(ph, e * ph.len);
      if (u >= 1) {
        if (o.onPhase) o.onPhase(pi, pi === n - 1);
        pi++;
        t = 0;
        pause = 0.35;
      }
      return pi >= n;
    };
  }

  /** Машинуудыг хянана: sync(want: Map id→өнгө, animate) → { arr, dep } */
  function parker(B, group, o) {
    const cars = new Map(),
      moving = new Set();
    let last = 0;
    B.frames.push((t) => {
      const dt = Math.min(0.05, t - last);
      last = t;
      moving.forEach((m) => {
        if (m.step(dt)) {
          moving.delete(m);
          if (m.done) m.done();
        }
      });
    });
    const kill = (c) => {
      group.remove(c);
      c.traverse((x) => {
        if (x.geometry && !x.geometry.userData.keep) x.geometry.dispose();
      });
    };
    const stop = (c) =>
      moving.forEach((m) => {
        if (m.car === c) moving.delete(m);
      });
    const place = (c, a) => {
      c.position.set(a.x, o.y ? o.y(a.x, a.z) : 0.02, a.z);
      c.rotation.y = parkedRot(a);
    };
    function sync(want, animate) {
      const arr = new Set(),
        dep = new Set(),
        swapped = new Set();
      cars.forEach((c, id) => {
        if (want.get(id) === c.userData.look) return;
        cars.delete(id);
        stop(c);
        if (want.has(id) || !animate) {
          if (want.has(id)) swapped.add(id);
          kill(c);
          return;
        }
        c.userData.click = null;
        const a = o.at(id);
        dep.add(id);
        const step = drive(c, leavePath(a, o.xx, o.post ? o.post(a) : []), {
          v: o.v,
          T: o.T,
          y: o.y,
          onPhase: (i) => {
            if (i === 0 && o.onOut) o.onOut(id); // зогсоолоос бүрэн гарлаа
          },
        });
        moving.add({ car: c, step, done: () => kill(c) });
      });
      want.forEach((look, id) => {
        if (cars.has(id)) return;
        const c = o.make(id, look),
          a = o.at(id);
        c.userData.look = look;
        group.add(c);
        cars.set(id, c);
        if (animate && !swapped.has(id)) {
          arr.add(id);
          const step = drive(c, arrivePath(a, o.ex, o.pre ? o.pre(a) : []), {
            v: o.v,
            T: o.T,
            y: o.y,
            onPhase: (i, lastPh) => {
              if (lastPh && o.onParked) o.onParked(id); // зогсоолдоо зогслоо
            },
          });
          moving.add({ car: c, step });
        } else place(c, a);
      });
      return { arr, dep };
    }
    return { sync, cars };
  }

  /* ======================================================================
     Зогсоолын хянагч: зогсоол бүрийн өнгөт талбай + машин + харагдах төлөв.
     Машин ирж байхад зогсоол хуучин өнгөөрөө, зогсмогц улаан; гармагц ногоон болж анивчина.
     ====================================================================== */
  const ST_COL = {
    free: '#2EAE68',
    get occ() {
      return BAD();
    },
    guest: '#F0B03E',
    res: '#7C5CFC',
    get mine() {
      return TOK('--accent-bright', '#2F8FE0');
    },
    own: '#14B8A6', // айлд түрээслүүлсэн, одоо хоосон
  };
  const targetOf = (sl) =>
    sl.mine
      ? 'mine'
      : sl.st === 3
        ? 'res'
        : sl.st === 1
          ? 'occ'
          : sl.st === 2
            ? 'guest'
            : sl.own
              ? 'own'
              : 'free';
  function lotCtl(B, root, o) {
    const padG = new THREE.Group(),
      carG = new THREE.Group();
    root.add(padG, carG);
    const pads = {},
      disp = {},
      target = {},
      blink = {},
      busy = new Set();
    let now = 0;
    const padGeo = new THREE.PlaneGeometry(o.padW, o.padD).rotateX(-Math.PI / 2);
    padGeo.userData.keep = true;
    function pad(id) {
      if (pads[id]) return pads[id];
      const a = o.spots[id];
      const m = new THREE.MeshStandardMaterial({
        color: ST_COL.free,
        transparent: true,
        opacity: o.opacity,
        emissive: ST_COL.free,
        emissiveIntensity: 0.3,
        roughness: 0.8,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(padGeo, m);
      mesh.position.set(a.x, o.padY, a.z);
      mesh.receiveShadow = true;
      if (o.click) mesh.userData.click = ['s', id];
      padG.add(mesh);
      return (pads[id] = { mesh, m });
    }
    function paint(id, stt) {
      disp[id] = stt;
      const p = pad(id);
      const c = ST_COL[stt];
      p.m.color.set(c);
      p.m.emissive.set(c);
      p.m.emissiveIntensity = stt === 'occ' || stt === 'guest' ? 0.18 : 0.32;
      p.m.opacity = o.opacity;
      if (o.onPaint) o.onPaint(id, stt);
    }
    const pk = parker(B, carG, {
      T: T_MOVE,
      ex: o.ex,
      xx: o.xx,
      pre: o.pre,
      post: o.post,
      y: o.y,
      at: (id) => o.spots[id],
      make: (id, col) => {
        const c = carBody(col, o.carScale);
        if (o.click) c.userData.click = ['s', id];
        return c;
      },
      onParked: (id) => {
        busy.delete(id);
        paint(id, target[id]);
        blink[id] = { until: now + 1.2, red: true }; // зогсмогц улаан болж нэг гялсхийнэ
      },
      onOut: (id) => {
        busy.delete(id);
        paint(id, target[id]);
        if (target[id] === 'free') blink[id] = { until: now + 4.5 };
      },
    });
    B.frames.push((t) => {
      now = t;
      for (const id in blink) {
        const p = pads[id],
          b = blink[id];
        if (t > b.until) {
          delete blink[id];
          paint(id, disp[id]);
          continue;
        }
        // секундэд 3-аас цөөн удаа анивчина (гэрэлд мэдрэг хүмүүст аюулгүй)
        const on = calm() || Math.sin(t * (b.red ? 12 : 9)) > 0;
        p.m.emissiveIntensity = on ? 1.5 : 0.12;
        p.m.opacity = on ? Math.min(1, o.opacity + 0.35) : o.opacity * 0.55;
      }
    });
    function sync(list, animate) {
      const want = new Map();
      list.forEach((sl) => {
        target[sl.id] = targetOf(sl);
        if (sl.st === 1 || sl.st === 2) want.set(sl.id, sl.mine ? '#0A72B8' : sl.color);
      });
      const r = pk.sync(want, animate);
      r.arr.forEach((id) => busy.add(id));
      r.dep.forEach((id) => busy.add(id));
      list.forEach((sl) => {
        if (!busy.has(sl.id) && disp[sl.id] !== target[sl.id]) paint(sl.id, target[sl.id]);
      });
    }
    return { sync, pads, disp, cars: pk.cars };
  }

  const WALLS = ['#EEE9E0', '#E3E8EE', '#F0E6DA', '#E6EBE3', '#EDE3E5', '#E2E7F0'];
  const shade = (hex, k) => {
    const c = new THREE.Color(hex);
    c.offsetHSL(0, 0, k);
    return '#' + c.getHexString();
  };

  /** Орчин үеийн фасад: цонхны хүрээ, шилэнд тэнгэр тусна, шөнө зарим цонх асна */
  function makeFacade(night, wall) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = wall;
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        const x0 = i * 64,
          y0 = j * 64;
        g.fillStyle = shade(wall, -0.06);
        g.fillRect(x0, y0 + 58, 64, 6); // давхар хоорондын зурвас
        g.fillStyle = night ? '#2A3048' : '#55606E';
        g.fillRect(x0 + 8, y0 + 9, 48, 44);
        const lit = night && Math.random() < 0.62;
        const gr = g.createLinearGradient(0, y0 + 10, 0, y0 + 52);
        if (night) {
          gr.addColorStop(0, lit ? '#FFE3A3' : '#1A2140');
          gr.addColorStop(1, lit ? '#F4A93E' : '#121833');
        } else {
          gr.addColorStop(0, '#CFE3F2');
          gr.addColorStop(0.55, '#86A9C8');
          gr.addColorStop(1, '#5E7FA0');
        }
        g.fillStyle = gr;
        g.fillRect(x0 + 10, y0 + 11, 44, 40);
        g.fillStyle = night ? '#2A3048' : '#55606E';
        g.fillRect(x0 + 31, y0 + 11, 2, 40);
        g.fillRect(x0 + 10, y0 + 36, 44, 2);
      }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    return t;
  }
  // Байр бүрийг дахин зурах бүрт 2 шинэ canvas үүсгэдэг байсан (горим, сонголт солигдох бүрт).
  // Одоо өнгө + өдөр/шөнө бүрээр 3 хувилбар хадгалаад, хуулбарыг нь (зураг нь нэг) ашиглана.
  const facadeCache = new Map();
  function facadeTexture(night, wall, variant = 0) {
    const k = (night ? 'n' : 'd') + wall + ':' + (night ? variant % 3 : 0);
    if (!facadeCache.has(k)) facadeCache.set(k, makeFacade(night, wall));
    const t = facadeCache.get(k).clone();
    t.needsUpdate = true;
    return t;
  }

  /* ======================================================================
     Хотхоны 3D map — бүх зүйл D.LAYOUT (js/layout.js)-оос зурагдана:
     зам, бетон талбай, байр (хаалганы чиглэлтэй), тоглоом/спорт талбай,
     зогсоол (эгнээ, машин орох зам), гэрэл, мод. Хотхон бүр өөр map-тай.
     ====================================================================== */
  const isH = (rd) => rd.z1 === rd.z2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const DOOR = {
    n: [0, -1],
    s: [0, 1],
    w: [-1, 0],
    e: [1, 0],
  };

  function complex(host, opts) {
    const LY = opts.layout || D.LAYOUT; // builder-ийн 3D preview өөр layout өгч болно
    const [MW, MD] = LY.size;
    const K = Math.max(1, MW / 84, MD / 64); // том хотхонд камер холдоно
    const B = Nar3D.stage(host, [62 * K, 72 * K, 84 * K], {
      target: [0, 2, 2],
      min: 45,
      max: 180 * K,
      maxPolar: Math.PI / 2.25,
    });
    const { scene } = B;
    const fogC = new THREE.Color();
    scene.fog = new THREE.Fog(fogC, 110 * K, 220 * K);
    const hemi = new THREE.HemisphereLight('#fff', '#C9BFA8', 0.9);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight('#FFF4E2', 1.7);
    sun.position.set(34 * K, 52 * K, 18 * K);
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW(), SHADOW());
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    const SH = Math.max(MW, MD) / 2 + 8;
    Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, far: 200 * K });
    scene.add(sun);
    const ground = new THREE.Group(),
      blds = new THREE.Group(),
      lightsG = new THREE.Group(),
      deco = new THREE.Group();
    scene.add(ground, blds, lightsG, deco);

    // мод — дугуй титэмтэй ба шилмүүст
    LY.trees.forEach(([x, z, pine], i) => {
      const g = new THREE.Group();
      g.position.set(x, 0.3, z);
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.2, 6), mat('#6E5038'));
      tr.position.y = 0.6;
      tr.castShadow = true;
      g.add(tr);
      if (pine) {
        [
          [1.15, 1.6, 1.5],
          [0.9, 1.3, 2.3],
          [0.6, 1.0, 3.0],
        ].forEach(([r, h, y2]) => {
          const c = new THREE.Mesh(
            new THREE.ConeGeometry(r, h, 8),
            mat('#2F7D4A', { flatShading: true }),
          );
          c.position.y = y2;
          c.castShadow = true;
          g.add(c);
        });
      } else {
        [
          [0, 2.1, 0, 1.05],
          [0.5, 1.8, 0.3, 0.75],
          [-0.45, 1.85, -0.25, 0.7],
        ].forEach(([ox, oy, oz, r], k) => {
          const c = new THREE.Mesh(
            new THREE.IcosahedronGeometry(r, 1),
            mat(k ? '#6DB054' : '#5C9E48', { flatShading: true, roughness: 0.9 }),
          );
          c.position.set(ox, oy, oz);
          c.castShadow = true;
          g.add(c);
        });
      }
      g.rotation.y = i * 1.3;
      deco.add(g);
    });

    /* ---------- зогсоол (бодит P01…-тэй sync). Машин төв замын эгнээгээр орж ирнэ ---------- */
    const lots = LY.lots.map((l) => {
      const spots = {},
        ex = Layout.lotEx(l),
        lane = l.lane,
        span = Math.max(0.6, Math.abs(ex - lane) - 0.8);
      const ctl = lotCtl(B, deco, {
        spots,
        padW: 2.15,
        padD: 2.05,
        padY: 0.375,
        opacity: 0.8,
        carScale: 0.7,
        ex,
        xx: ex,
        // замаас зогсоолын талбай руу өгсөх налуу
        y: (x) => 0.03 + clamp((Math.abs(x - lane) - 0.8) / span, 0, 1) * 0.34,
        pre: (a) => {
          const sg = Math.sign(l.gate - a.az) || 1;
          return [
            Ln([lane, l.gate], [lane, a.az + sg * 2.5]),
            Qd([lane, a.az + sg * 2.5], [lane, a.az], [ex, a.az]),
          ];
        },
        post: (a) => {
          const sg = Math.sign(l.gate - a.az) || 1;
          return [
            Qd([ex, a.az], [lane, a.az], [lane, a.az + sg * 2.5]),
            Ln([lane, a.az + sg * 2.5], [lane, l.gate]),
          ];
        },
      });
      return { l, spots, ctl, pos: Layout.lotSpots(l) };
    });
    let lotInit = false;

    /* ---------- хөтөч: төлбөр төлөөгүй айлтай байр руу замаар дагуулж явна ---------- */
    const guide = Nar3D.person({ shirt: '#0A72B8', pants: '#24324A', hat: '#F5D130' });
    guide.scale.setScalar(1.35);
    const gRing = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.72, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: '#4FB0F5',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    gRing.position.y = 0.04;
    guide.add(gRing);
    deco.add(guide);
    const bubble = B.label(guide, '', 'g3-bubble', [0, 2.75, 0]);
    let bubbleHtml = '';
    const say = (h, cls = '') => {
      const el = bubble.userData.lbl.el.firstChild;
      if (h + cls === bubbleHtml) return;
      bubbleHtml = h + cls;
      el.className = 'g3-bubble ' + cls;
      el.innerHTML = h;
    };
    // зорилтот байрыг тодруулах цагираг + гэрлийн багана
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(1, 1.25, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: BAD(),
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.9, 14, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: TOK('--bad-mid', '#FF6B6B'),
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    halo.visible = beam.visible = false;
    deco.add(halo, beam);

    const D_B = LY.buildings;
    const hRoad = LY.roads.find(isH),
      vRoad = LY.roads.find((r) => !isH(r));
    const HOME = { x: vRoad ? vRoad.x1 + 3.2 : 0, z: hRoad ? hRoad.z1 + 2.8 : 0 };
    const target = (bi) => {
      const b = D_B[bi],
        d = Layout.doorOf(b);
      return { ...d, r: Math.max(b.w, b.d) / 2 + 1.2, h: b.fl * FLOOR_H + 0.6 };
    };
    const G = {
      x: HOME.x,
      z: HOME.z,
      dir: null,
      path: [],
      mode: 'idle',
      until: 0,
      bi: -1,
      q: -1,
      sel: null,
    };
    let debtInfo = [];
    const M1 = (n) => '₮' + (n / 1e6).toFixed(1) + 'M';
    function goTo(bi) {
      G.bi = bi;
      const dest = bi < 0 ? { ...HOME, dir: null } : Layout.doorOf(D_B[bi]);
      G.path = Layout.route(LY, G, dest, G.dir, dest.dir).slice(1);
      G.dir = null;
      G.mode = 'walk';
      halo.visible = beam.visible = false;
    }
    function nextTarget() {
      if (G.sel != null) return goTo(G.sel);
      const list = (debtInfo.order || []).filter((x) => x.n > 0); // хамгийн олон өртэйгээс
      if (!list.length) return goTo(-1);
      G.q = (G.q + 1) % list.length;
      goTo(list[G.q].i);
    }
    function showInfo(night) {
      if (G.bi < 0)
        return say(
          '<b>Бүх айл төлбөрөө төлсөн</b><span>Хотхон бүрэн санхүүжиж байна ✓</span>',
          'ok' + (night ? ' n' : ''),
        );
      const info = debtInfo[G.bi];
      if (G.mode === 'walk')
        return say(
          '<b>' +
            D_B[G.bi].n +
            '-р байр руу дагуулж байна…</b><span>' +
            (info.n ? info.n + ' айл төлбөрөө төлөөгүй' : 'Сонгосон байр') +
            '</span>',
          night ? 'n' : '',
        );
      say(
        '<b>' +
          D_B[G.bi].n +
          '-р байр · энд!</b><span>' +
          (info.n ? info.n + ' айл төлөөгүй · ' + M1(info.amt) : 'Бүх айл төлсөн ✓') +
          '</span>',
        (info.n ? 'bad' : 'ok') + (night ? ' n' : ''),
      );
    }
    let gLast = 0,
      curNight = false;
    B.frames.push((t) => {
      const dt = Math.min(0.05, t - gLast);
      gLast = t;
      const moving = G.mode === 'walk' && G.path.length > 0;
      if (moving) {
        const [tx, tz] = G.path[0];
        const dx = tx - G.x,
          dz = tz - G.z,
          dist = Math.hypot(dx, dz),
          stepLen = 4.2 * dt;
        if (dist <= stepLen) {
          G.x = tx;
          G.z = tz;
          G.path.shift();
        } else {
          G.x += (dx / dist) * stepLen;
          G.z += (dz / dist) * stepLen;
        }
        const want = Math.atan2(-dz, dx);
        let dr = want - guide.rotation.y;
        dr = Math.atan2(Math.sin(dr), Math.cos(dr));
        guide.rotation.y += dr * 0.25;
        if (!G.path.length) {
          // хүрлээ — байр руу эргэж, зааж харуулна
          G.mode = 'show';
          G.until = t + 6.5;
          if (G.bi >= 0) {
            const d = target(G.bi);
            G.dir = d.dir;
            guide.rotation.y = Math.atan2(d.dir[1], -d.dir[0]);
            const info = debtInfo[G.bi];
            const col = info && info.n ? BAD() : '#2EAE68';
            halo.material.color.set(col);
            beam.material.color.set(col);
            halo.position.set(d.cx, 0.34, d.cz);
            halo.scale.setScalar(d.r);
            beam.position.set(d.cx, d.h + 7.5, d.cz);
            halo.visible = beam.visible = true;
          } else guide.rotation.y = -Math.PI / 2;
          showInfo(curNight);
        }
      } else if (G.mode === 'show' && t > G.until && (G.sel == null || G.sel !== G.bi)) {
        nextTarget();
        showInfo(curNight);
      } else if (G.mode === 'idle') {
        nextTarget();
        showInfo(curNight);
      }
      guide.position.set(G.x, 0.3, G.z);
      Nar3D.walk(guide, t, moving, G.mode === 'show' && G.bi >= 0);
      const still = calm();
      gRing.scale.setScalar(still ? 1 : 1 + Math.sin(t * 4) * 0.12);
      if (halo.visible && still) {
        halo.material.opacity = 0.8;
        halo.scale.setScalar(target(G.bi).r);
        beam.material.opacity = 0.2;
      } else if (halo.visible) {
        const k = (t * 0.8) % 1;
        halo.material.opacity = 0.9 * (1 - k);
        halo.scale.setScalar(target(G.bi).r * (0.85 + k * 0.35));
        beam.material.opacity = 0.16 + Math.sin(t * 5) * 0.08;
      }
    });

    let alarm = [],
      bulbs = [];
    const prev = {};
    B.frames.push((t) => {
      const still = calm();
      alarm.forEach((m) => m.scale.set(1, still ? 1 : 1 + Math.sin(t * 7) * 0.04, 1));
      bulbs.forEach(([m, st]) => {
        if (still) return void (m.emissiveIntensity = st === 'off' ? 2.2 : 1.6);
        m.emissiveIntensity =
          st === 'off' ? (Math.sin(t * 6) > 0 ? 2.2 : 0.1) : Math.sin(t * 9) > 0 ? 1.6 : 0.3;
      });
    });
    B.onClick = (c) => {
      if (!c) return opts.onSelectB(null);
      if (c[0] === 'b') opts.onSelectB(c[1]);
      if (c[0] === 'l') opts.onSelectLight(c[1]);
    };
    const refreshClickables = () => {
      B.clickables.length = 0;
      blds.children.forEach((g) => B.clickables.push(g));
      lightsG.children.forEach((g) => B.clickables.push(g));
    };

    /* ---------- газар: зүлэг, бетон талбай, зам, тоглоом/спорт талбай, зогсоол ---------- */
    function buildGround(night) {
      B.clear(ground);
      const add = (m, x, y, z, flat) => {
        m.position.set(x, y, z);
        if (flat) m.rotation.x = -Math.PI / 2;
        m.receiveShadow = true;
        ground.add(m);
        return m;
      };
      const plane = (w, d, m) => new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
      const lawn = Nar3D.grainTexture(night ? '#1F3A2E' : '#A8C98A', 22, 10);
      const asphalt = Nar3D.grainTexture(night ? '#262C44' : '#50566A', 26, 12);
      const concrete = Nar3D.grainTexture(night ? '#2C3352' : '#ECE8E0', 10, 6);
      const white = mat('#F7F7F2', { roughness: 0.6 });
      const asphM = mat('#fff', { map: asphalt, roughness: 0.9 });
      add(plane(MW, MD, mat('#fff', { map: lawn, roughness: 1 })), 0, -0.01, 0, 1);
      // давхцсан талбайн дээд тал анивчихгүйн тулд өндрийг бага зэрэг ялгана
      LY.pads.forEach((p, i) =>
        add(
          box(p.w, 0.3 + i * 0.002, p.d, mat('#fff', { map: concrete, roughness: 0.95 })),
          p.x + p.w / 2,
          (0.3 + i * 0.002) / 2,
          p.z + p.d / 2,
        ),
      );
      // зам + голын тасархай зураас (уулзвар дээр тасарна)
      const cross = [];
      LY.roads.forEach((a) =>
        LY.roads.forEach((b) => {
          if (isH(a) && !isH(b)) cross.push({ x: b.x1, z: a.z1, hw: a.w, vw: b.w });
        }),
      );
      LY.roads.forEach((rd, i) => {
        const h = isH(rd);
        const len = h ? Math.abs(rd.x2 - rd.x1) : Math.abs(rd.z2 - rd.z1);
        const cx0 = (rd.x1 + rd.x2) / 2,
          cz0 = (rd.z1 + rd.z2) / 2;
        add(plane(h ? len : rd.w, h ? rd.w : len, asphM), cx0, 0.02 + i * 0.004, cz0, 1);
        const a0 = h ? Math.min(rd.x1, rd.x2) : Math.min(rd.z1, rd.z2);
        for (let u = a0 + 1.8; u < a0 + len - 1; u += 3.6) {
          const near = cross.some((c) =>
            h ? Math.abs(u - c.x) < c.vw / 2 + 1 : Math.abs(u - c.z) < c.hw / 2 + 1,
          );
          if (near) continue;
          if (h) add(plane(1.6, 0.16, white), u, 0.04 + i * 0.004, rd.z1, 1);
          else add(plane(0.16, 1.6, white), rd.x1, 0.04 + i * 0.004, u, 1);
        }
      });
      // явган хүний гарц (уулзвар бүрийн 4 талд)
      cross.forEach((c) => {
        for (let k = 0; k < 6; k++) {
          const o = -1.9 + k * 0.75;
          [-1, 1].forEach((sg) => {
            add(plane(0.45, 2.2, white), c.x + o, 0.06, c.z + sg * (c.hw / 2 + 1.8), 1);
            add(plane(2.2, 0.45, white), c.x + sg * (c.vw / 2 + 1.9), 0.06, c.z + o, 1);
          });
        }
      });
      // тоглоомын / спорт талбай
      LY.parks.forEach((p) => {
        const cx0 = p.x + p.w / 2,
          cz0 = p.z + p.d / 2;
        if (p.kind === 'sport') {
          add(
            box(p.w, 0.05, p.d, mat(night ? '#3A2F4A' : '#C8613F', { roughness: 0.9 })),
            cx0,
            0.33,
            cz0,
          );
          const lw = mat('#F7F7F2');
          [
            [p.w - 1, 0.12, cx0, p.z + 0.5],
            [p.w - 1, 0.12, cx0, p.z + p.d - 0.5],
            [0.12, p.d - 1, p.x + 0.5, cz0],
            [0.12, p.d - 1, p.x + p.w - 0.5, cz0],
            [0.12, p.d - 1, cx0, cz0],
          ].forEach(([w, d, x, z]) => add(plane(w, d, lw), x, 0.365, z, 1));
          [-1, 1].forEach((sg) => {
            const pole = box(0.15, 3, 0.15, mat('#3A3F48', { metalness: 0.5 }));
            pole.castShadow = true;
            add(pole, cx0 + sg * (p.w / 2 - 0.4), 1.8, cz0);
            add(
              box(0.08, 0.9, 1.4, mat('#F7F7F2')),
              cx0 + sg * (p.w / 2 - 0.6),
              3.2,
              cz0,
            ).castShadow = true;
          });
          return;
        }
        add(box(p.w, 0.05, p.d, mat(night ? '#21392F' : '#B7D39A')), cx0, 0.32, cz0);
        add(
          box(p.w * 0.48, 0.1, p.d * 0.38, mat(night ? '#5A3A3A' : '#E39A6C', { roughness: 0.95 })),
          p.x + p.w * 0.35,
          0.4,
          p.z + p.d * 0.31,
        );
        add(
          box(1.2, 1.8, 3, mat('#F5D130', { roughness: 0.5 })),
          p.x + p.w * 0.2,
          1.2,
          p.z + p.d * 0.27,
        ).castShadow = true;
        add(
          box(3.4, 0.4, 0.8, mat('#E85A4F', { roughness: 0.5 })),
          p.x + p.w * 0.4,
          1.6,
          p.z + p.d * 0.26,
        ).castShadow = true;
        const pr = Math.min(p.w, p.d) * 0.13;
        add(
          new THREE.Mesh(
            new THREE.CylinderGeometry(pr, pr, 0.3, 32),
            mat('#5FB8D6', {
              emissive: '#5FB8D6',
              emissiveIntensity: 0.3,
              roughness: 0.1,
              metalness: 0.2,
            }),
          ),
          p.x + p.w * 0.79,
          0.45,
          p.z + p.d * 0.73,
        );
      });
      // зогсоолын талбай: асфальт, хашлага (median), зураас
      LY.lots.forEach((l) => {
        const { w, d } = Layout.lotSize(l);
        add(box(w, 0.06, d, asphM), l.x + w / 2, 0.33, l.z + d / 2);
        for (let u = 0; u < l.aisles - 1; u++)
          add(
            box(w - 0.4, 0.12, 0.3, mat(night ? '#2F4A3A' : '#8DBA6F')),
            l.x + w / 2,
            0.37,
            l.z + 1.5 + u * 7.1 + 4.4 + 1.35,
          );
        for (let r = 0; r < l.aisles * 2; r++) {
          const z = l.z + 1.5 + Math.floor(r / 2) * 7.1 + (r % 2) * 4.4;
          for (let c = 0; c <= l.cols; c++)
            add(plane(0.08, 2.2, white), l.x + 0.4 + c * Layout.SPOT_W, 0.37, z, 1);
        }
      });
    }

    function buildBuildings(s) {
      B.clear(blds);
      alarm = [];
      const leakB = new Set(s.leaks.filter((x) => x.st !== 'fixed').map((x) => x.b));
      const night = s.night;
      D_B.forEach((b, i) => {
        const L = s.units[b.n - 1] || [];
        const paid = L.length ? L.filter((u) => u.st === 0).length / L.length : 0.9;
        let color = night ? '#59648A' : WALLS[i % WALLS.length],
          sub = '',
          tone = '';
        if (s.mode === 'pay') {
          color = paid >= 0.85 ? '#BFE3C8' : paid >= 0.7 ? '#F4DDA4' : TOK('--bad-tint', '#F2B8B1');
          sub = Math.round(paid * 100) + '% төлсөн';
          tone = paid >= 0.85 ? 'ok' : paid >= 0.7 ? 'warn' : 'bad';
        }
        if (s.mode === 'leak') {
          if (leakB.has(b.n)) {
            color = TOK('--bad-mid', '#F07C74');
            sub = 'Ус алдалт';
            tone = 'bad';
          } else {
            sub = 'Хэвийн';
            tone = 'ok';
          }
        }
        const sel = s.selB === i;
        const h = b.fl * FLOOR_H + 0.6,
          w = b.w,
          d = b.d;
        const wall = sel ? '#F4C536' : color;
        const side = (t) =>
          mat('#fff', {
            map: t,
            emissiveMap: night ? t : null,
            emissive: night ? '#fff' : '#000',
            emissiveIntensity: night ? 0.6 : 0,
            roughness: 0.55,
            metalness: 0.08,
          });
        const roofM = mat(night ? '#2E3555' : shade(wall, -0.18), { roughness: 0.9 });
        const podM = mat(night ? '#3A4468' : '#47505E', {
          roughness: 0.25,
          metalness: 0.4,
          emissive: night ? '#FFB860' : '#000',
          emissiveIntensity: night ? 0.12 : 0,
        });
        const par = mat(night ? '#3A4266' : shade(wall, -0.1));
        const g = new THREE.Group();
        const cx = b.x + w / 2,
          cz = b.z + d / 2;
        g.position.set(cx, 0.3, cz);
        g.userData.click = ['b', i];
        // байрны хэсэг бүр (тэгш өнцөгт 1, L 2, U 3) — фасад, суурь, дээврийн хашлагатай
        const parts = Layout.partsOf(b);
        let main = null;
        parts.forEach((q) => {
          const px = q.x + q.w / 2 - cx,
            pz = q.z + q.d / 2 - cz;
          const tx = facadeTexture(night, wall, i),
            tz = facadeTexture(night, wall, i + 1);
          tx.repeat.set(Math.max(1, Math.round(q.d / 1.2)), b.fl / 2);
          tz.repeat.set(Math.max(1, Math.round(q.w / 1.2)), b.fl / 2);
          const geo = new THREE.BoxGeometry(q.w, h, q.d);
          geo.translate(px, h / 2, pz);
          const m = new THREE.Mesh(geo, [side(tx), side(tx), roofM, roofM, side(tz), side(tz)]);
          m.castShadow = m.receiveShadow = true;
          g.add(m);
          if (!main || q.w * q.d > main.q.w * main.q.d) main = { m, q, px, pz };
          // доод давхар — бараан шилэн суурь
          const pod = box(q.w + 0.4, 1.25, q.d + 0.4, podM);
          pod.position.set(px, 0.62, pz);
          pod.castShadow = pod.receiveShadow = true;
          g.add(pod);
          [
            [q.w, 0.4, 0.16, 0, q.d / 2],
            [q.w, 0.4, 0.16, 0, -q.d / 2],
            [0.16, 0.4, q.d, q.w / 2, 0],
            [0.16, 0.4, q.d, -q.w / 2, 0],
          ].forEach(([a, bb, c, x, z]) => {
            const p = box(a, bb, c, par);
            p.position.set(px + x, h + 0.2, pz + z);
            g.add(p);
          });
        });
        // дээврийн тоног төхөөрөмж, нарны хавтан — хамгийн том хэсэг дээр
        {
          const { q, px, pz } = main;
          const mech = box(
            Math.min(2.2, q.w * 0.3),
            0.9,
            Math.min(1.8, q.d * 0.35),
            mat('#B9BEC6', { roughness: 0.6, metalness: 0.3 }),
          );
          mech.position.set(px - q.w * 0.2, h + 0.45, pz - q.d * 0.12);
          mech.castShadow = true;
          g.add(mech);
          const solarM = mat('#22406E', { roughness: 0.2, metalness: 0.5 });
          const nS = Math.max(1, Math.floor((q.w * 0.4) / 1.3));
          for (let k = 0; k < nS; k++) {
            const sp = box(1.1, 0.06, Math.min(1.6, q.d * 0.4), solarM);
            sp.position.set(
              px + q.w * 0.08 + k * 1.3 - (nS * 1.3) / 2 + q.w * 0.15,
              h + 0.35,
              pz + q.d * 0.15,
            );
            sp.rotation.x = -0.35;
            g.add(sp);
          }
        }
        // орц бүрт саравч + гэрэлтэй хаалга (layout-ын door тал руу, entr тоогоор)
        const [dx, dz] = DOOR[b.door] || DOOR.s;
        const canM = mat('#F2F2EE', { roughness: 0.4 }),
          doorM = mat('#FFE7B0', { emissive: '#FFD27A', emissiveIntensity: night ? 1.4 : 0.35 });
        Layout.doorsOf(b).forEach((q) => {
          const ox = q.x - cx - dx * 0.9,
            oz = q.z - cz - dz * 0.9; // ханан дээрх цэг
          const can = box(dx ? 1.3 : 2.6, 0.12, dx ? 2.6 : 1.3, canM);
          can.position.set(ox + dx * 0.85, 1.5, oz + dz * 0.85);
          can.castShadow = true;
          g.add(can);
          const door = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.1), doorM);
          door.position.set(ox + dx * 0.21, 0.62, oz + dz * 0.21);
          door.rotation.y = Math.atan2(dx, dz);
          g.add(door);
        });
        if (s.mode === 'leak' && leakB.has(b.n)) {
          alarm.push(main.m);
          const pl = new THREE.PointLight(BAD(), 30, 14);
          pl.position.set((dx * w) / 2 + dx, h / 2, (dz * d) / 2 + dz);
          g.add(pl);
        }
        blds.add(g);
        B.label(
          g,
          '<b class="b3-name' +
            (night ? ' n' : '') +
            (sel ? ' sel' : '') +
            '">' +
            b.n +
            '-р байр</b>' +
            (sub ? '<span class="b3-sub ' + tone + '">' + sub + '</span>' : ''),
          'b3-label',
          [0, h + 3.4, 0],
        );
      });
      refreshClickables();
    }

    /** Гэрлийн шонгийн гар хамгийн ойрын зам руу харна */
    function nearRoad(x, z) {
      let best = null,
        bd = 1e9;
      LY.roads.forEach((rd) => {
        const d = isH(rd) ? Math.abs(z - rd.z1) : Math.abs(x - rd.x1);
        if (d < bd) [bd, best] = [d, rd];
      });
      return best;
    }
    function buildLights(s) {
      B.clear(lightsG);
      bulbs = [];
      // Шөнө асаалттай гэрэл бүрт PointLight нэмбэл (48 хүртэл) дэлгэц маш удаан болно.
      // Жигд тараасан цөөн гэрэл л жинхэнэ гэрэл тусгана, бусад нь зөвхөн гэрэлтэнэ.
      const onIdx = s.lights.map((l, i) => (l.st === 'on' ? i : -1)).filter((i) => i >= 0);
      const every = Math.max(1, Math.ceil(onIdx.length / MAX_LAMP_LIGHTS));
      const glow = new Set(onIdx.filter((i, k) => k % every === 0));
      s.lights.forEach((l, li) => {
        const x = l.x,
          z = l.z;
        const g = new THREE.Group();
        g.position.set(x, 0.3, z);
        g.userData.click = ['l', l.id];
        const poleM = mat('#3A3F48', { roughness: 0.4, metalness: 0.6 });
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 3.4, 8), poleM);
        pole.position.y = 1.7;
        pole.castShadow = true;
        g.add(pole);
        const rd = nearRoad(x, z);
        const toMain = !rd || isH(rd);
        const dir = !rd ? 1 : toMain ? Math.sign(rd.z1 - z) || 1 : Math.sign(rd.x1 - x) || 1;
        const arm = box(toMain ? 0.06 : 0.9, 0.06, toMain ? 0.9 : 0.06, poleM);
        arm.position.set(toMain ? 0 : dir * 0.45, 3.35, toMain ? dir * 0.45 : 0);
        g.add(arm);
        const col = l.st === 'on' ? '#FFF1C8' : l.st === 'off' ? BAD() : '#F0B03E';
        const bm = mat(col, {
          emissive: col,
          emissiveIntensity: l.st === 'on' ? (s.night ? 3 : 0.9) : 1,
        });
        const r = s.selLight === l.id ? 0.36 : 0.24;
        const bulb = new THREE.Mesh(
          new THREE.BoxGeometry(toMain ? r * 1.4 : r * 2.2, 0.12, toMain ? r * 2.2 : r * 1.4),
          bm,
        );
        bulb.position.set(toMain ? 0 : dir * 0.9, 3.28, toMain ? dir * 0.9 : 0);
        g.add(bulb);
        if (s.selLight === l.id) {
          const sel = new THREE.Mesh(
            new THREE.RingGeometry(0.5, 0.65, 24).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: '#4FB0F5', transparent: true, opacity: 0.9 }),
          );
          sel.position.y = 0.02;
          g.add(sel);
        }
        const hit = new THREE.Mesh(
          new THREE.CylinderGeometry(0.9, 0.9, 4.2, 8),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        hit.position.y = 2;
        g.add(hit);
        if (l.st !== 'on') bulbs.push([bm, l.st]);
        if (s.night && glow.has(li)) {
          const pl = new THREE.PointLight('#FFD58A', 18, 9);
          pl.position.set(bulb.position.x, 3.0, bulb.position.z);
          g.add(pl);
        }
        lightsG.add(g);
        if (l.st === 'off') B.label(g, '!', 'b3-warn', [0, 4.4, 0]);
      });
      refreshClickables();
    }

    function update(s) {
      const night = !!s.night;
      if (prev.night !== night) {
        scene.background = Nar3D.skyTexture(
          night
            ? [
                [0, '#050A1F'],
                [0.6, '#14204A'],
                [1, '#2A2F55'],
              ]
            : [
                [0, '#8EC3EE'],
                [0.55, '#D7E9F5'],
                [1, '#F4F1EA'],
              ],
        );
        fogC.set(night ? '#1A2246' : '#E6EEF2');
        hemi.color.set(night ? '#3A4A80' : '#FFFFFF');
        hemi.groundColor.set(night ? '#101426' : '#C9BFA8');
        hemi.intensity = night ? 0.35 : 0.9;
        sun.color.set(night ? '#9DB4FF' : '#FFF4E2');
        sun.intensity = night ? 0.3 : 1.7;
        buildGround(night);
        curNight = night;
        bubbleHtml = ''; // хөтчийн бөмбөлгийг шөнө/өдрийн өнгөөр дахин зурна
        if (G.mode !== 'idle') showInfo(night);
      }
      const leakKey = s.leaks
        .filter((x) => x.st !== 'fixed')
        .map((x) => x.b)
        .join(',');
      const payKey = s.units.map((L) => L.filter((u) => u.st === 0).length).join(',');
      const bKey = [night, s.mode, s.selB, leakKey, s.mode === 'pay' ? payKey : ''].join('|');
      const lKey = [night, s.selLight, s.lights.map((l) => l.st).join('')].join('|');
      if (bKey !== prev.bKey) {
        prev.bKey = bKey;
        buildBuildings(s);
      }
      if (lKey !== prev.lKey) {
        prev.lKey = lKey;
        buildLights(s);
      }
      prev.night = night;
      // зогсоол — "Зогсоол" хуудастай ижил өгөгдөл; layout-ын зогсоол бүрт дарааллаар хуваарилна
      if (s.slots) {
        const all = s.slots.filter((x) => x.zone === 'p');
        let off = 0;
        lots.forEach((o) => {
          const list = all.slice(off, off + o.l.n);
          off += o.l.n;
          list.forEach((sl, i) => (o.spots[sl.id] = o.pos[i]));
          o.ctl.sync(list, lotInit);
        });
        lotInit = true;
      }
      // хөтөч — төлбөр төлөөгүй айлтай байрнууд
      debtInfo = D_B.map((b, i) => {
        const L = (s.units[b.n - 1] || []).filter((u) => u.st !== 0);
        return { i, n: L.length, amt: L.reduce((a, u) => a + u.amt + u.prev, 0) };
      });
      debtInfo.order = debtInfo.slice().sort((a, b) => b.n - a.n);
      if (s.selB !== G.sel) {
        G.sel = s.selB;
        if (G.sel != null) goTo(G.sel);
        else if (G.mode === 'show') G.until = 0;
        showInfo(night);
      } else if (G.mode === 'show') showInfo(night);
    }
    return { update, dispose: B.dispose };
  }

  /* ======================================================================
     Зогсоол: зогсоол бүрийн мэдрэгч, машин, сул/захиалсан шошго
     ====================================================================== */
  function parking(host, opts) {
    const zone = opts.zone || 'p';
    const garage = zone === 'g';
    // зогсоолын тоо хотхоноос хамаарна → багана, талбайн өргөн, камер үүнээс
    const count = garage ? D.LAYOUT.garage : Layout.slots(D.LAYOUT);
    // гадна зогсоол нь хотхоны map дээрх зогсоолтой яг ижил эгнээ, багана, дараалалтай
    const lotL = !garage && D.LAYOUT.lots[0];
    const U = lotL ? lotL.aisles : 2; // эгнээ (хоёр талдаа зогсоолтой)
    const rows = U * 2;
    const cols = Math.max(lotL ? lotL.cols : 4, Math.ceil(count / rows)),
      sw = garage ? 5.4 : 4.6,
      sd = garage ? 7.2 : 6.6;
    const gr = garage ? 14 : 13; // эгнээний хоёр талын зогсоолын хоорондох зай
    const total = (U - 1) * 24 + gr + sd;
    const rowsZ = [];
    for (let u = 0; u < U; u++) rowsZ.push(-total / 2 + u * 24, -total / 2 + u * 24 + gr);
    const FW = cols * sw + 19, // шалны өргөн
      FD = total + 12.4; // шалны гүн
    const K = Math.max(1, FW / 74, FD / 56);
    const B = Nar3D.stage(host, [40 * K, 62 * K, 72 * K], {
      target: [0, 0, 0],
      min: 40,
      max: 190 * K,
      maxPolar: Math.PI / 2.3,
      narrow: 2.05,
    });
    const { scene } = B;
    scene.background = Nar3D.skyTexture(
      garage
        ? [
            [0, '#1C2027'],
            [1, '#3A3F48'],
          ]
        : [
            [0, '#9CCBEE'],
            [0.6, '#DDEBF3'],
            [1, '#F1EEE6'],
          ],
    );
    scene.fog = new THREE.Fog(garage ? '#2E333B' : '#E9EEF0', 130 * K, 280 * K);
    scene.add(
      new THREE.HemisphereLight('#fff', garage ? '#22262C' : '#C9BFA8', garage ? 0.6 : 0.9),
    );
    const sun = new THREE.DirectionalLight(garage ? '#E8F0FF' : '#FFF4E2', garage ? 0.7 : 1.6);
    sun.position.set(20, 40, 15);
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW(), SHADOW());
    sun.shadow.bias = -0.0004;
    const SH = Math.max(40, FW / 2 + 4),
      SV = Math.max(40, FD / 2 + 4);
    Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SV, bottom: -SV });
    scene.add(sun);
    const x0 = -(cols * sw) / 2;
    const aisleZ = [],
      midsZ = []; // эгнээ бүрийн төв, эгнээ хоорондын хашлага
    for (let u = 0; u < U; u++) {
      aisleZ.push((rowsZ[2 * u] + sd + rowsZ[2 * u + 1]) / 2);
      if (u < U - 1) midsZ.push((rowsZ[2 * u + 1] + sd + rowsZ[2 * u + 2]) / 2);
    }
    const add = (m, x, y, z, flat) => {
      m.position.set(x, y, z);
      if (flat) m.rotation.x = -Math.PI / 2;
      m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    const floorTex = Nar3D.grainTexture(garage ? '#878B92' : '#5E636D', 24, 10);
    add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(FW, FD),
        mat('#fff', { map: floorTex, roughness: 0.92 }),
      ),
      0,
      0,
      0,
      1,
    );
    const lineM = mat('#F4F4EE', { roughness: 0.6 });
    const yellowM = mat('#F2C23A', { roughness: 0.6 });
    // зогсоолын зураас + дугуй тогтоогч
    const stopM = mat(garage ? '#C9CDD2' : '#D8D4CA', { roughness: 0.8 });
    rowsZ.forEach((z0, r) => {
      const back = r % 2 === 0 ? z0 + 0.15 : z0 + sd - 0.15;
      for (let c = 0; c <= cols; c++)
        add(
          new THREE.Mesh(new THREE.PlaneGeometry(0.14, sd), lineM),
          x0 + c * sw,
          0.012,
          z0 + sd / 2,
          1,
        );
      add(new THREE.Mesh(new THREE.PlaneGeometry(cols * sw, 0.14), lineM), 0, 0.012, back, 1);
      for (let c = 0; c < cols; c++) {
        const s = box(sw * 0.42, 0.14, 0.26, stopM);
        s.position.set(x0 + c * sw + sw / 2, 0.07, back + (r % 2 === 0 ? 0.55 : -0.55));
        s.castShadow = true;
        scene.add(s);
      }
    });
    aisleZ.forEach((z) => {
      for (let k = 0; k < Math.floor((FW - 4) / 4); k++)
        add(
          new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.2), garage ? yellowM : lineM),
          -FW / 2 + 3 + k * 4,
          0.012,
          z,
          1,
        );
      // гарц — "P" самбар, хаалт
      const post = box(0.25, 2.2, 0.25, mat('#3A3F48', { metalness: 0.5, roughness: 0.4 }));
      post.position.set(x0 - 8.6, 1.1, z - 2.4);
      post.castShadow = true;
      scene.add(post);
      const bar = box(0.12, 0.12, 4.2, mat(BAD()));
      bar.position.set(x0 - 8.6, 2.15, z - 0.3);
      bar.rotation.x = -1.2; // өргөгдсөн (нээлттэй) хаалт
      scene.add(bar);
    });
    if (garage) {
      const wallM = mat('#B9BDC3', { roughness: 0.85 });
      [
        [0, -FD / 2 + 0.5, FW, 1],
        [0, FD / 2 - 0.5, FW, 1],
        [FW / 2 - 0.5, 0, 1, FD],
      ].forEach(([x, z, w, d]) => {
        const m = box(w, 3.6, d, wallM);
        m.position.set(x, 1.8, z);
        m.castShadow = m.receiveShadow = true;
        scene.add(m);
        const st = box(w === 1 ? 1.02 : w, 0.4, d === 1 ? 1.02 : d, yellowM);
        st.position.set(x, 0.2, z);
        scene.add(st);
      });
      midsZ.forEach((z) => {
        const mid = box(cols * sw + 3, 2.8, 1, mat('#A5AAB1', { roughness: 0.85 }));
        mid.position.set(0, 1.4, z);
        mid.castShadow = true;
        scene.add(mid);
      });
      rowsZ.forEach((z, r) => {
        for (let k = 0; k <= cols / 2; k++) {
          const p = box(0.8, 4.4, 0.8, mat('#C9CDD2', { roughness: 0.8 }));
          p.position.set(x0 + k * 2 * sw, 2.2, r % 2 === 0 ? z - 0.7 : z + sd + 0.7);
          p.castShadow = true;
          scene.add(p);
        }
      });
      aisleZ.forEach((z) => {
        const nl = Math.min(4, Math.max(2, Math.round((cols * sw) / 13)));
        for (let k = 0; k < nl; k++) {
          const pl = new THREE.PointLight('#DDE8FF', 14, 18);
          pl.position.set(x0 + 2 + (k * (cols * sw - 4)) / (nl - 1), 4.2, z);
          scene.add(pl);
        }
      });
    } else
      midsZ.forEach((midZ) => {
        const m = box(cols * sw + 5, 0.5, 2.2, mat('#9CC47C', { roughness: 0.95 }));
        m.position.set(0, 0.25, midZ);
        m.receiveShadow = true;
        scene.add(m);
        for (let k = 0; k < Math.floor((cols * sw) / 9) + 1; k++) {
          const x = x0 + 0.6 + k * 9;
          const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1, 6), mat('#6E5038'));
          tr.position.set(x, 1, midZ);
          const top = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.95, 1),
            mat(k % 2 ? '#6DB054' : '#5C9E48', { flatShading: true }),
          );
          top.position.set(x, 2.1, midZ);
          tr.castShadow = top.castShadow = true;
          scene.add(tr, top);
        }
      });

    const spots = {},
      dots = {},
      senses = {};
    const dotGeo = new THREE.SphereGeometry(0.18, 10, 10);
    const ctl = lotCtl(B, scene, {
      spots,
      padW: sw - 0.5,
      padD: sd - 0.5,
      padY: 0.02,
      opacity: 0.5,
      carScale: garage ? 1.15 : 1.05,
      ex: x0 - 12.4,
      xx: x0 - 12.4, // гарц зүүн талд — хотхоны map дээрхтэй адил нэг хаалгаар орж, гарна
      click: true,
      onPaint: (id, stt) => {
        const dm = dots[id];
        if (!dm) return;
        const c = sensorColor(senses[id], stt);
        dm.color.set(c);
        dm.emissive.set(c);
      },
    });
    const labelsG = new THREE.Group();
    scene.add(labelsG);
    const selFrame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(sw - 0.2, sd - 0.2).rotateX(-Math.PI / 2)),
      new THREE.LineBasicMaterial({ color: '#ffffff' }),
    );
    selFrame.visible = false;
    scene.add(selFrame);
    B.frames.push((t) => {
      if (selFrame.visible) selFrame.scale.setScalar(1 + Math.sin(t * 5) * 0.015);
    });
    let key = '',
      cur = null,
      inited = false;
    B.onClick = (c) => {
      if (c && c[0] === 's') {
        const s = cur.slots.find((x) => x.id === c[1]);
        if (s) opts.onPick(s);
      }
    };
    function update(s) {
      cur = s;
      const list = s.slots.filter((x) => x.zone === zone);
      list.forEach((sl, i) => {
        const r = Math.floor(i / cols) % rows,
          c = i % cols,
          top = r % 2 === 0;
        const x = x0 + c * sw + sw / 2,
          z = rowsZ[r] + sd / 2;
        if (!spots[sl.id]) {
          spots[sl.id] = { x, z, az: aisleZ[Math.floor(r / 2)], top };
          const dm = mat(SENSOR_COL.free, { emissive: SENSOR_COL.free, emissiveIntensity: 1.4 });
          const dot = new THREE.Mesh(dotGeo, dm);
          dot.position.set(x, 0.14, top ? z + sd / 2 - 0.5 : z - sd / 2 + 0.5);
          scene.add(dot);
          dots[sl.id] = dm;
        }
        senses[sl.id] = sl.sens;
      });
      ctl.sync(list, inited);
      inited = true;
      const k =
        list.map((x) => x.st + (x.mine ? 'm' : '') + (x.own || '') + x.sens).join('') +
        '|' +
        s.selected;
      if (k !== key) {
        key = k;
        B.clear(labelsG);
        list.forEach((sl, i) => {
          const a = spots[sl.id];
          const g = new THREE.Group();
          labelsG.add(g);
          const ownFree = sl.own && sl.st === 0 && !sl.mine;
          if ((sl.st === 0 && !sl.own && i % 2 === 0) || sl.st === 3 || sl.mine || ownFree) {
            const t = sl.mine
              ? sl.st === 1
                ? 'Таны машин'
                : 'Таны захиалга'
              : sl.st === 3
                ? 'Захиалсан'
                : ownFree
                  ? 'Түрээс · ' + sl.own
                  : 'P';
            const tc = sl.mine ? 'mine' : sl.st === 3 ? 'res' : ownFree ? 'own' : 'free';
            B.label(g, t, 'p3-tag ' + tc, [a.x, sl.st === 1 ? 3 : 1.6, a.z]);
          }
          B.label(g, sl.id, 'p3-id', [a.x, 0.05, a.top ? a.z - sd / 2 + 0.9 : a.z + sd / 2 - 0.9]);
          // мэдрэгчийн өнгө (харагдах төлөвөөр)
          const dm = dots[sl.id];
          const c = sensorColor(sl.sens, ctl.disp[sl.id] || 'free');
          dm.color.set(c);
          dm.emissive.set(c);
        });
        const sel = s.selected && spots[s.selected];
        selFrame.visible = !!sel;
        if (sel) selFrame.position.set(sel.x, 0.06, sel.z);
      }
      B.clickables.length = 0;
      Object.values(ctl.pads).forEach((p) => B.clickables.push(p.mesh));
      ctl.cars.forEach((c) => B.clickables.push(c));
    }
    return { update };
  }

  window.Scenes = { complex, parking };

  /* ======================================================================
     <sokh-scene3d key="complex3d"> — 3D үзэгдлийн Web Component (Shadow DOM).
     WebGL үзэгдэл үнэтэй тул key бүрт НЭГ л удаа үүсгэж, хуудас солигдоход хадгална:
     element дахин үүсэхэд (route солих, morph) өмнөх canvas-аа shadow root-доо буцааж авна.
       const sc = el.use((host) => Scenes.complex(host, { onSelectB }));  sc.update({...})
       el.reset()  — үзэгдлийг устгаж (WebGL чөлөөлж) дараагийн use()-д шинээр үүсгэнэ
     ====================================================================== */
  const slots = {};
  const slotOf = (key) => {
    if (!slots[key]) {
      const host = document.createElement('div');
      host.className = 'keep-host';
      slots[key] = { host, scene: null };
    }
    return slots[key];
  };
  const attach = (el) => {
    const k = el.getAttribute('key');
    if (!k || !el.root) return null;
    const s = slotOf(k);
    Array.from(el.root.children).forEach((c) => c !== s.host && c.remove()); // өмнөх key-ийн host
    if (s.host.parentNode !== el.root) el.root.appendChild(s.host);
    return s;
  };
  Nar.define('sokh-scene3d', {
    attrs: ['key'],
    shadow: true,
    styles: ['css/components/scene3d.css'],
    css: '.root{position:absolute;inset:0}',
    connected: attach,
    changed: attach,
    methods: {
      use(make) {
        const s = attach(this);
        if (!s) return null;
        if (!s.scene) s.scene = make(s.host, this);
        return s.scene;
      },
      reset() {
        const s = attach(this);
        if (!s) return;
        if (s.scene && s.scene.dispose) s.scene.dispose();
        s.scene = null;
        s.host.innerHTML = '';
      },
    },
  });
})();
