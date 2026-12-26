/*
 * 3D-ийн хөнгөн хэсэг: <sokh-scene3d> компонент + Scenes (lazy).
 *
 * Three.js (vendor/three.min.js ~600 KB) + js/nar/three-kit.js + js/scenes.js нь
 * хуудас нээгдэхэд БИШ, анх 3D үзэгдэл хэрэгтэй болоход л ачаалагдана.
 * Хуудсуудын код өөрчлөгдөхгүй — урьдын адил:
 *   const sc = el.use((host) => Scenes.complex(host, { onSelectB }));  sc.update({...})
 * Ачаалж дуусах хүртэл Scenes.* нь түр controller буцаана: сүүлийн update()-ийг санаж,
 * жинхэнэ үзэгдэл үүсмэгц түүнд дамжуулна.
 */
(function () {
  const SRC = ['vendor/three.min.js', 'js/nar/three-kit.js', 'js/scenes.js'];
  let loading = null;

  const script = (src) =>
    new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => fail(new Error('Ачаалж чадсангүй: ' + src));
      document.head.appendChild(s);
    });

  /** Three.js + үзэгдлүүдийг нэг л удаа (дарааллаар) ачаална → Promise<ScenesImpl> */
  function load() {
    if (window.ScenesImpl) return Promise.resolve(window.ScenesImpl);
    if (!loading)
      loading = SRC.reduce((p, src) => p.then(() => script(src)), Promise.resolve())
        .then(() => window.ScenesImpl)
        .catch((e) => {
          loading = null; // дараагийн удаа дахин оролдоно
          throw e;
        });
    return loading;
  }

  // Утас (эсвэл «Data saver»): ~600 KB Three.js-ийг өөрөө татахгүй — хэрэглэгч товч дарвал л.
  // Сул CPU дээр parse/compile нь хэдэн секунд хуудсыг гацаадаг. Нэг удаа нээвэл энэ сесст бүгд шууд.
  const SMALL = matchMedia('(max-width: 1023.98px)');
  let optIn = false;
  const askFirst = () =>
    !optIn && !loading && (SMALL.matches || !!(navigator.connection && navigator.connection.saveData));

  function lazy(kind) {
    return (host, o) => {
      if (window.ScenesImpl) return window.ScenesImpl[kind](host, o);
      let real = null,
        last = null,
        dead = false;
      const note = document.createElement('div');
      note.className = 's3-wait';
      host.appendChild(note);
      const start = () => {
        note.textContent = '3D ачаалж байна…';
        load().then(
          (I) => {
            note.remove();
            if (dead) return;
            real = I[kind](host, o);
            if (last) real.update(...last);
          },
          () => {
            note.textContent = '3D ачаалж чадсангүй — хуудсаа дахин ачаална уу';
          },
        );
      };
      if (askFirst()) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 's3-go';
        b.innerHTML = '<b>3D зураг нээх</b><small>Чирж эргүүлэх, сонгох боломжтой</small>';
        b.onclick = () => {
          optIn = true;
          start();
        };
        note.appendChild(b);
      } else start();
      return {
        update(...a) {
          if (real) return real.update(...a);
          last = a;
        },
        dispose() {
          dead = true;
          if (real && real.dispose) real.dispose();
        },
      };
    };
  }

  window.Scenes = { complex: lazy('complex'), parking: lazy('parking'), load };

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
