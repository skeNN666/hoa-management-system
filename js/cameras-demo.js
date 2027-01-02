/*
 * СӨХ Platform — Хотхоны камерын ДЕМО дүрс.  cameras-admin.js-ээс өмнө ачаална.
 *
 * Бодит камергүй үед (server-гүй демо, эсвэл «Демо камер» горим) хотхоны 8 камерыг
 * <canvas data-demo="id">-д CCTV маягаар зурна: хаалга, зогсоол, орц, тоглоомын талбай,
 * лифтний танхим, арын хашаа. Цаг, REC, дуу чимээ (noise), шөнийн IR горим (19:00–07:00).
 *
 * Бэлэн видео:
 *   • media/cams/cam1.mp4 … cam8.mp4 — доорх PRESET-д дугаарыг нь бичсэн бол canvas-ын оронд
 *     тэр бичлэгийг (давтаж) харуулна
 *   • админ «Видео оруулах»-аар өөрийн компьютерээс бичлэг сонгож болно (зөвхөн энэ browser-т)
 * Видео дээр ч мөн цаг / REC / камерын дугаар давхарлаж зурна — шууд харж буй мэт.
 *
 *   CamDemo.items            — демо камерын жагсаалт (cameras-admin.js-ийн хэлбэрээр)
 *   CamDemo.setVideo(id, f)  — File → тухайн камерт бичлэг
 *   CamDemo.clearVideo(id)
 *   CamDemo.hasVideo(id)     — 'file' | 'preset' | ''
 */
(function () {
  const W = 640;
  const H = 360;
  const FPS = 15;
  const now = new Date().toISOString();

  const DEFS = [
    ['Гол хаалга', 'Гадна талбай', 'gate'],
    ['Зогсоол — хойд хэсэг', 'Гадна талбай', 'parking'],
    ['1-р байрны орц', 'Байрны орц', 'entrance'],
    ['Тоглоомын талбай', 'Гадна талбай', 'playground'],
    ['Лифтний танхим', 'Байрны орц', 'lobby'],
    ['Арын хашаа', 'Гадна талбай', 'fence'],
    // «Байрны орц» мөр дүүрэн харагдахаар (нэг мөрөнд 4) — ижил үзэгдэл, өөр цагийн шилжилттэй
    ['2-р байрны орц', 'Байрны орц', 'entrance'],
    ['2-р байрны лифтний танхим', 'Байрны орц', 'lobby'],
  ];
  const items = DEFS.map(([name, location, scene], i) => ({
    id: -(i + 1),
    demo: true,
    scene,
    code: 'CAM-0' + (i + 1),
    name,
    location,
    kind: 'demo',
    stream_url: '',
    image_url: '',
    image_file_id: null,
    image: '',
    enabled: true,
    status: 'online',
    status_note: 'Жишээ бичлэг · бодит камер биш',
    checked_at: now,
    last_ok_at: now,
    sort: i,
  }));

  /* ---------- бэлэн / оруулсан видео ---------- */
  const vids = {}; // id → { el, src: 'file'|'preset', ok }
  function mkVideo(src, kind) {
    const v = document.createElement('video');
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = src;
    const o = { el: v, src: kind, ok: false };
    v.addEventListener('loadeddata', () => {
      o.ok = true;
      v.play().catch(() => {});
    });
    return o;
  }
  // media/cams/camN.mp4 — зөвхөн PRESET-д бичсэн дугаартай камерт, тэр камер анх
  // дэлгэц дээр зурагдах үед ачаална. (Урьд нь 6 файлыг хуудас нээгдэх бүрт шалгаж,
  // байхгүй үед 6 ширхэг 404 + console алдаа гардаг байсан.)
  // Бичлэг нэмбэл энд дугаарыг нь бич: жишээ нь [1, 3] → cam1.mp4, cam3.mp4
  const PRESET = [];
  const tried = {};
  function preset(c) {
    tried[c.id] = true;
    const n = -c.id;
    if (!PRESET.includes(n) || vids[c.id]) return;
    const o = mkVideo('media/cams/cam' + n + '.mp4', 'preset');
    o.el.addEventListener('error', () => {
      if (vids[c.id] === o) delete vids[c.id];
    });
    vids[c.id] = o;
  }
  function setVideo(id, file) {
    clearVideo(id);
    vids[id] = mkVideo(URL.createObjectURL(file), 'file');
  }
  function clearVideo(id) {
    const o = vids[id];
    if (!o) return;
    o.el.pause();
    if (o.src === 'file') URL.revokeObjectURL(o.el.src);
    delete vids[id];
  }
  const hasVideo = (id) => (vids[id] && vids[id].ok ? vids[id].src : '');

  /* ---------- туслах ---------- */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (x) => x * x * (3 - 2 * x);
  const seg = (t, a, b) => ease(clamp((t - a) / (b - a), 0, 1));
  const lerp = (a, b, k) => a + (b - a) * k;
  const hash = (n) => {
    const x = Math.sin(n * 127.1) * 43758.5453;
    return x - Math.floor(x);
  };
  const CARS = ['#c9ccd1', '#2b3036', '#8a2f2a', '#34507a', '#e4e1da', '#5d6168', '#6b5a3a'];
  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  /** Машин (дээрээс харсан). dir: 1 баруун, -1 зүүн, 2 доош, -2 дээш */
  function car(g, x, y, color, dir, night) {
    const hz = Math.abs(dir) === 1;
    const L = 84;
    const S = 40;
    const w = hz ? L : S;
    const h = hz ? S : L;
    g.save();
    g.translate(x, y);
    if (night) {
      // гэрлийн туяа
      g.fillStyle = 'rgba(255,250,220,0.18)';
      g.beginPath();
      if (dir === 1)
        g.moveTo(w / 2, -12),
          g.lineTo(w / 2 + 150, -50),
          g.lineTo(w / 2 + 150, 50),
          g.lineTo(w / 2, 12);
      if (dir === -1)
        g.moveTo(-w / 2, -12),
          g.lineTo(-w / 2 - 150, -50),
          g.lineTo(-w / 2 - 150, 50),
          g.lineTo(-w / 2, 12);
      if (dir === 2)
        g.moveTo(-12, h / 2),
          g.lineTo(-50, h / 2 + 150),
          g.lineTo(50, h / 2 + 150),
          g.lineTo(12, h / 2);
      if (dir === -2)
        g.moveTo(-12, -h / 2),
          g.lineTo(-50, -h / 2 - 150),
          g.lineTo(50, -h / 2 - 150),
          g.lineTo(12, -h / 2);
      g.fill();
    }
    g.fillStyle = 'rgba(0,0,0,0.28)';
    rr(g, -w / 2 + 4, -h / 2 + 5, w, h, 9);
    g.fill();
    g.fillStyle = color;
    rr(g, -w / 2, -h / 2, w, h, 9);
    g.fill();
    // шил
    g.fillStyle = 'rgba(20,28,36,0.78)';
    if (hz) {
      const f = dir === 1 ? 1 : -1;
      g.fillRect(f * 14 - 7, -h / 2 + 5, 14, h - 10);
      g.fillRect(-f * 26 - 5, -h / 2 + 6, 10, h - 12);
    } else {
      const f = dir === 2 ? 1 : -1;
      g.fillRect(-w / 2 + 5, f * 14 - 7, w - 10, 14);
      g.fillRect(-w / 2 + 6, -f * 26 - 5, w - 12, 10);
    }
    g.restore();
  }
  /** Хүн (хажуугаас, өндрөөс). x,y — хөл; s — хэмжээ; ph — алхааны үе; c — хувцас */
  function person(g, x, y, s, ph, c) {
    const sw = Math.sin(ph) * 0.45;
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.ellipse(4, 0, 10, 3, 0, 0, 7);
    g.fill();
    g.strokeStyle = '#23262b';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, -16);
    g.lineTo(Math.sin(sw) * 9, 0);
    g.moveTo(0, -16);
    g.lineTo(-Math.sin(sw) * 9, 0);
    g.stroke();
    g.fillStyle = c || '#3b4452';
    rr(g, -6, -36, 12, 22, 5);
    g.fill();
    g.fillStyle = '#d9b99a';
    g.beginPath();
    g.arc(0, -42, 6, 0, 7);
    g.fill();
    g.fillStyle = '#2a2a2a';
    g.beginPath();
    g.arc(0, -44, 6.2, Math.PI, 0);
    g.fill();
    g.restore();
  }
  function tree(g, x, y, r, t, k) {
    const sway = Math.sin(t * 0.9 + k) * 2.5;
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.beginPath();
    g.ellipse(x + 10, y + 6, r * 0.9, r * 0.35, 0, 0, 7);
    g.fill();
    g.strokeStyle = '#4b3a2c';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + sway * 0.4, y - r * 0.9);
    g.stroke();
    // өвлийн нүцгэн мөчир + цас
    g.strokeStyle = '#5a4838';
    g.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + (i - 2.5) * 0.42;
      const bx = x + sway * 0.4;
      const by = y - r * 0.6 - i * 3;
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(bx + Math.cos(a) * r * 0.7 + sway, by + Math.sin(a) * r * 0.7);
      g.stroke();
    }
  }
  function snow(g, t, n) {
    g.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < n; i++) {
      const sp = 18 + hash(i) * 26;
      const x = (hash(i + 7) * W + Math.sin(t * 0.7 + i) * 14) % W;
      const y = (hash(i + 3) * H + t * sp) % H;
      g.fillRect(x, y, 2, 2);
    }
  }
  function lamp(g, x, y, night) {
    g.fillStyle = '#3a3d42';
    g.fillRect(x - 2, y - 70, 4, 70);
    g.fillRect(x - 2, y - 72, 16, 4);
    if (night) {
      const gr = g.createRadialGradient(x + 12, y - 66, 2, x + 12, y - 30, 90);
      gr.addColorStop(0, 'rgba(255,240,200,0.55)');
      gr.addColorStop(1, 'rgba(255,240,200,0)');
      g.fillStyle = gr;
      g.fillRect(x - 90, y - 160, 200, 200);
    }
  }

  /* ---------- зураглал ---------- */
  const SNOW = '#e6e8ea';
  const SC = {
    gate(g, t, N) {
      g.fillStyle = SNOW;
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#56595e';
      g.fillRect(0, 150, W, 130);
      g.fillStyle = '#d7d2b8';
      for (let x = (-t * 0) % 60; x < W; x += 60) g.fillRect(x, 213, 32, 4);
      // хашаа
      g.fillStyle = '#7d8187';
      g.fillRect(0, 128, 360, 8);
      g.fillRect(430, 128, W - 430, 8);
      for (let x = 0; x < W; x += 24) if (x < 360 || x > 430) g.fillRect(x, 104, 4, 30);
      // харуулын байр
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(476, 52, 92, 62);
      g.fillStyle = '#b9b2a4';
      g.fillRect(470, 44, 92, 62);
      g.fillStyle = N ? '#e8d9a0' : '#5b6670';
      g.fillRect(482, 56, 30, 22);
      g.fillRect(520, 56, 30, 22);
      g.fillStyle = '#8c8577';
      g.fillRect(466, 40, 100, 8);
      lamp(g, 600, 146, N);
      // машин 1: зүүнээс ирж зогсоод, хаалт өргөгдөхөд орно
      const p = t % 16;
      const xA =
        p < 4 ? lerp(-120, 300, seg(p, 0, 4)) : p < 6 ? 300 : lerp(300, 820, seg(p, 6, 9.5));
      const arm = Math.max(seg(p, 4.2, 5.6) - seg(p, 9.8, 11.2), 0);
      car(g, xA, 246, CARS[2], 1, N);
      // машин 2: эсрэг урсгал
      const q = (t + 7) % 22;
      if (q < 6) car(g, lerp(760, -120, q / 6), 182, CARS[4], -1, N);
      // хаалт
      g.save();
      g.translate(396, 280);
      g.fillStyle = '#2b2e33';
      g.fillRect(-8, -6, 16, 18);
      g.rotate(-Math.PI / 2 + arm * (Math.PI / 2));
      for (let i = 0; i < 5; i++) {
        g.fillStyle = i % 2 ? '#c3392f' : '#f1f1f1';
        g.fillRect(i * 16, -3, 16, 6);
      }
      g.restore();
      // харуул
      person(g, 455 + Math.sin(t * 0.3) * 6, 132, 0.9, Math.sin(t * 0.3) * 2, '#2f3d2e');
      snow(g, t, 70);
    },
    parking(g, t, N) {
      g.fillStyle = '#5a5d62';
      g.fillRect(0, 0, W, H);
      g.fillStyle = SNOW;
      g.fillRect(0, 0, W, 26);
      g.fillRect(0, H - 22, W, 22);
      g.strokeStyle = '#d9d7cc';
      g.lineWidth = 3;
      for (let x = 10; x < W; x += 62) {
        g.beginPath();
        g.moveTo(x, 30);
        g.lineTo(x, 128);
        g.moveTo(x, 232);
        g.lineTo(x, 334);
        g.stroke();
      }
      for (let i = 0; i < 10; i++) {
        if (i !== 3 && hash(i) > 0.12)
          car(g, 41 + i * 62, 80, CARS[Math.floor(hash(i + 1) * 7)], -2, false);
        if (i !== 7 && hash(i + 20) > 0.2)
          car(g, 41 + i * 62, 282, CARS[Math.floor(hash(i + 31) * 7)], 2, false);
      }
      // 4-р зогсоол руу орох машин
      const p = t % 20;
      if (p < 9) {
        const x = lerp(W + 90, 227, seg(p, 0, 5));
        if (p < 5) car(g, x, 180, CARS[3], -1, N);
        else car(g, 227, lerp(180, 82, seg(p, 5, 7.5)), CARS[3], -2, N);
      } else car(g, 227, 82, CARS[3], -2, false);
      // жолооч бууж явна
      if (p > 8 && p < 16) {
        const k = seg(p, 8.5, 15.5);
        person(g, lerp(250, 640, k), lerp(150, 200, k), 0.8, t * 8, '#5a2e2e');
      }
      // явган зорчигч
      const w = (t * 26) % (W + 200);
      person(g, W + 60 - w, 352, 0.85, t * 7, '#2c3e50');
      snow(g, t, 50);
    },
    entrance(g, t, N) {
      // байрны нүүр
      g.fillStyle = '#a49d90';
      g.fillRect(0, 0, W, 210);
      for (let r = 0; r < 3; r++)
        for (let i = 0; i < 8; i++) {
          if (i === 3 || i === 4) continue;
          const lit = N && hash(r * 9 + i) > 0.4;
          g.fillStyle = lit ? '#efdca0' : '#5d6873';
          g.fillRect(24 + i * 78, 16 + r * 62, 46, 38);
          g.fillStyle = '#c9c3b6';
          g.fillRect(22 + i * 78, 54 + r * 62, 50, 4);
        }
      // хаалга + саравч
      g.fillStyle = '#6e675c';
      g.fillRect(262, 92, 116, 118);
      const near = Math.max(0, 1 - Math.abs(((t % 12) - 6.4) / 1.4));
      g.fillStyle = '#273038';
      g.fillRect(274, 104, 92, 106);
      g.fillStyle = '#7e93a3';
      g.fillRect(276 - near * 40, 106, 44, 104);
      g.fillRect(320 + near * 40, 106, 44, 104);
      g.fillStyle = '#5e5850';
      g.fillRect(246, 84, 148, 12);
      g.fillStyle = N ? '#fff2c4' : '#d7d0c0';
      g.fillRect(310, 96, 20, 5);
      // шат, явган зам
      g.fillStyle = '#bdb8ae';
      g.fillRect(240, 210, 160, 14);
      g.fillStyle = '#cfcfcb';
      g.fillRect(0, 224, W, 70);
      g.fillStyle = SNOW;
      g.fillRect(0, 294, W, 66);
      // сандал
      g.fillStyle = '#5b4636';
      g.fillRect(470, 238, 90, 8);
      g.fillRect(470, 226, 90, 5);
      lamp(g, 120, 300, N);
      // хүмүүс: нэг нь орц руу орно
      const p = t % 12;
      if (p < 6.4) {
        const k = seg(p, 0, 6.4);
        person(
          g,
          lerp(-20, 320, Math.min(k * 1.15, 1)),
          lerp(280, 212, k),
          lerp(1.1, 0.95, k),
          t * 7,
          '#6a3d3d',
        );
      }
      const q = (t * 30) % (W + 120);
      person(g, W + 40 - q, 268, 1.05, t * 6.5, '#33475b');
      const r = ((t + 9) * 22) % (W + 160);
      person(g, r - 60, 250, 1, t * 6, '#4a5a3a');
      person(g, r - 30, 252, 0.7, t * 8, '#8a6d3b');
      snow(g, t, 60);
    },
    playground(g, t, N) {
      g.fillStyle = SNOW;
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#cdc4b2';
      rr(g, 150, 90, 340, 200, 30);
      g.fill();
      // дүүжин
      g.strokeStyle = '#3f6f8f';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(190, 230);
      g.lineTo(210, 110);
      g.lineTo(330, 110);
      g.lineTo(350, 230);
      g.stroke();
      [240, 300].forEach((sx, i) => {
        const a = Math.sin(t * 1.9 + i * 1.6) * (i ? 0.25 : 0.55);
        const ex = sx + Math.sin(a) * 80;
        const ey = 110 + Math.cos(a) * 80;
        g.strokeStyle = '#2b2b2b';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(sx, 112);
        g.lineTo(ex, ey);
        g.stroke();
        g.fillStyle = '#c0392b';
        g.fillRect(ex - 10, ey - 3, 20, 6);
        if (!i) person(g, ex, ey + 6, 0.55, 0, '#d35400');
      });
      // гулсуур
      g.fillStyle = '#e1b12c';
      g.save();
      g.translate(410, 140);
      g.rotate(0.5);
      g.fillRect(0, 0, 26, 120);
      g.restore();
      g.fillStyle = '#7f8c8d';
      g.fillRect(400, 130, 8, 70);
      // гүйж буй хүүхдүүд
      for (let i = 0; i < 3; i++) {
        const a = t * (0.5 + i * 0.17) + i * 2;
        person(
          g,
          320 + Math.cos(a) * (120 - i * 20),
          220 + Math.sin(a) * 45,
          0.6,
          t * 10 + i,
          ['#16a085', '#8e44ad', '#2980b9'][i],
        );
      }
      // эцэг эх сандал дээр
      g.fillStyle = '#5b4636';
      g.fillRect(540, 300, 80, 8);
      person(g, 570, 304, 0.9, 0, '#34495e');
      tree(g, 70, 120, 60, t, 1);
      tree(g, 100, 300, 50, t, 2);
      tree(g, 580, 120, 56, t, 3);
      if (N) lamp(g, 520, 90, true);
      snow(g, t, 80);
    },
    lobby(g, t, N) {
      // шал (перспектив)
      g.fillStyle = '#b9b3a8';
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#cfc9bd';
      g.beginPath();
      g.moveTo(170, 150);
      g.lineTo(470, 150);
      g.lineTo(W, H);
      g.lineTo(0, H);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.08)';
      g.lineWidth = 1;
      for (let i = 0; i <= 8; i++) {
        g.beginPath();
        g.moveTo(170 + i * 37.5, 150);
        g.lineTo(i * 80, H);
        g.stroke();
      }
      for (let j = 1; j < 6; j++) {
        const y = 150 + (H - 150) * Math.pow(j / 6, 1.6);
        g.beginPath();
        g.moveTo(170 - (170 * (y - 150)) / (H - 150), y);
        g.lineTo(470 + (170 * (y - 150)) / (H - 150), y);
        g.stroke();
      }
      // арын хана, лифт 2
      g.fillStyle = '#d8d2c6';
      g.fillRect(170, 20, 300, 130);
      [
        [215, 0],
        [345, 1],
      ].forEach(([x, i]) => {
        const cyc = (t + i * 9) % 18;
        const open = Math.max(seg(cyc, 2, 3.2) - seg(cyc, 8, 9.2), 0);
        g.fillStyle = '#6b6f75';
        g.fillRect(x - 4, 46, 88, 104);
        g.fillStyle = '#2b2f35';
        g.fillRect(x, 50, 80, 100);
        g.fillStyle = '#a7adb4';
        g.fillRect(x, 50, 40 - open * 36, 100);
        g.fillRect(x + 40 + open * 36, 50, 40 - open * 36, 100);
        g.fillStyle = open > 0 ? '#7cd67c' : '#e0e0e0';
        g.fillRect(x + 34, 34, 12, 6);
      });
      // шуудангийн хайрцаг
      g.fillStyle = '#8e8a82';
      g.fillRect(40, 120, 90, 110);
      g.fillStyle = '#6d6962';
      for (let r = 0; r < 4; r++)
        for (let c = 0; c < 3; c++) g.fillRect(46 + c * 28, 126 + r * 26, 22, 20);
      // хүн лифт рүү
      const p = t % 18;
      if (p < 8.2) {
        const k = seg(p, 0, 7.8);
        person(g, lerp(560, 255, k), lerp(350, 150, k), lerp(1.6, 0.9, k), t * 7, '#5b2c6f');
      }
      // гарч ирэх хүн
      const q = (t + 9) % 18;
      if (q > 3 && q < 10) {
        const k = seg(q, 3, 10);
        person(g, lerp(385, 120, k), lerp(150, 360, k), lerp(0.9, 1.7, k), t * 7, '#1f4e5f');
      }
      if (N) {
        g.fillStyle = 'rgba(255,245,210,0.08)';
        g.fillRect(0, 0, W, H);
      }
    },
    fence(g, t, N) {
      g.fillStyle = SNOW;
      g.fillRect(0, 0, W, H);
      // зам
      g.fillStyle = '#9b9a95';
      g.beginPath();
      g.moveTo(0, 40);
      g.lineTo(W, 10);
      g.lineTo(W, 70);
      g.lineTo(0, 110);
      g.fill();
      const p = t % 25;
      if (p < 5) car(g, lerp(-100, 740, p / 5), lerp(78, 36, p / 5), CARS[1], 1, N);
      // хашаа
      g.strokeStyle = '#4f5359';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, 150);
      g.lineTo(W, 120);
      g.moveTo(0, 175);
      g.lineTo(W, 145);
      g.stroke();
      for (let x = 0; x <= W; x += 32) {
        const y = 150 - (x / W) * 30;
        g.fillStyle = '#3e4247';
        g.fillRect(x - 2, y - 26, 5, 56);
      }
      tree(g, 90, 300, 70, t, 4);
      tree(g, 300, 250, 60, t, 5);
      tree(g, 520, 320, 80, t, 6);
      // эргүүл
      const w = (t * 16) % (W + 160);
      person(g, w - 80, 215 - ((w - 80) / W) * 26, 0.95, t * 6, '#2e3b2e');
      // мөр
      g.fillStyle = 'rgba(120,130,140,0.25)';
      for (let x = 0; x < w - 90; x += 22) g.fillRect(x, 220 - (x / W) * 26, 6, 3);
      lamp(g, 430, 200, N);
      snow(g, t, 90);
    },
  };

  /* ---------- CCTV давхарга ---------- */
  let noise = null;
  let vign = null;
  function prep() {
    noise = [0, 1, 2].map(() => {
      const c = document.createElement('canvas');
      c.width = W / 2;
      c.height = H / 2;
      const x = c.getContext('2d');
      const d = x.createImageData(c.width, c.height);
      for (let i = 0; i < d.data.length; i += 4) {
        const v = Math.random() * 255;
        d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
        d.data[i + 3] = 255;
      }
      x.putImageData(d, 0, 0);
      return c;
    });
    vign = document.createElement('canvas');
    vign.width = W;
    vign.height = H;
    const x = vign.getContext('2d');
    const gr = x.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,0.55)');
    x.fillStyle = gr;
    x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(0,0,0,0.10)';
    for (let y = 0; y < H; y += 3) x.fillRect(0, y, W, 1);
  }
  const p2 = (n) => String(n).padStart(2, '0');
  function overlay(g, c, f, night) {
    // өнгө: өдөр бүдэг, шөнө IR (хар цагаан)
    g.save();
    g.globalCompositeOperation = 'saturation';
    g.fillStyle = night ? 'rgba(128,128,128,1)' : 'rgba(128,128,128,0.55)';
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = night ? '#a3aeaa' : '#e9ecef';
    g.fillRect(0, 0, W, H);
    g.restore();
    g.save();
    g.imageSmoothingEnabled = false;
    g.globalAlpha = night ? 0.09 : 0.07;
    g.drawImage(noise[f % 3], 0, 0, W, H);
    g.restore();
    g.drawImage(vign, 0, 0);
    // хааяа хэвтээ гажуудал
    if (hash(f * 0.37 + c.id) > 0.985) {
      const y = Math.floor(hash(f) * H);
      g.drawImage(g.canvas, 0, y, W, 6, 6, y, W, 6);
    }
    const d = new Date();
    const ts =
      d.getFullYear() +
      '-' +
      p2(d.getMonth() + 1) +
      '-' +
      p2(d.getDate()) +
      ' ' +
      p2(d.getHours()) +
      ':' +
      p2(d.getMinutes()) +
      ':' +
      p2(d.getSeconds());
    g.save();
    g.font = '600 20px ui-monospace, Consolas, monospace';
    g.textBaseline = 'alphabetic';
    g.shadowColor = 'rgba(0,0,0,0.9)';
    g.shadowBlur = 3;
    g.fillStyle = '#fff';
    g.fillText(ts, 14, H - 14);
    const lbl = c.code + (night ? ' · IR' : '');
    g.textAlign = 'right';
    g.fillText(lbl, W - 14, H - 14);
    if (Math.floor(Date.now() / 600) % 2) {
      g.fillStyle = '#ff3b30';
      g.beginPath();
      g.arc(W - 74 - g.measureText(lbl).width, H - 21, 6, 0, 7);
      g.fill();
      g.fillStyle = '#fff';
      g.fillText('REC', W - 22 - g.measureText(lbl).width, H - 14);
    }
    g.restore();
  }

  /* ---------- зурах давталт ---------- */
  const t0 = performance.now();
  let last = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (document.hidden || ts - last < 1000 / FPS) return;
    last = ts;
    const els = document.querySelectorAll('canvas[data-demo]');
    if (!els.length) return;
    if (!noise) prep();
    const t = (ts - t0) / 1000;
    const f = Math.floor(t * FPS);
    const hr = new Date().getHours();
    const night = hr >= 19 || hr < 7;
    els.forEach((el) => {
      const c = items.find((x) => x.id === Number(el.dataset.demo));
      if (!c) return;
      if (el.width !== W) (el.width = W), (el.height = H);
      const g = el.getContext('2d');
      g.save();
      if (!tried[c.id]) preset(c);
      const v = vids[c.id];
      if (v && v.ok) {
        if (v.el.paused) v.el.play().catch(() => {});
        // contain → cover
        const vw = v.el.videoWidth || W;
        const vh = v.el.videoHeight || H;
        const s = Math.max(W / vw, H / vh);
        g.fillStyle = '#000';
        g.fillRect(0, 0, W, H);
        g.drawImage(v.el, (W - vw * s) / 2, (H - vh * s) / 2, vw * s, vh * s);
        g.restore();
        overlay(g, c, f, false);
        return;
      }
      SC[c.scene](g, t + c.id * -3.7, night);
      if (night) {
        g.fillStyle = 'rgba(0,10,20,0.12)';
        g.fillRect(0, 0, W, H);
      }
      g.restore();
      overlay(g, c, f, night);
    });
  }
  requestAnimationFrame(frame);

  window.CamDemo = { items, setVideo, clearVideo, hasVideo };
})();
