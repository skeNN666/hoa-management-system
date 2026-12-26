/*
 * СӨХ Platform — нийтлэг UI Web Component-ууд (Light DOM).
 * nar.css / app.css-ийн class-уудыг шууд ашиглана; host нь `display: contents` тул
 * layout (flex / grid) өмнөх шигээ ажиллана. data-act товчнууд Nar.app-ийн event
 * delegation-оор ажилладаг тул component дотор ч, гадна ч ижил.
 *
 *   <nar-icon name="bell" size="18"></nar-icon>
 *   <sokh-switch on act="invToggle" arg="auto" label="Автомат"></sokh-switch>
 *   <sokh-seg value="p" act="zone" options='[["p","Гадна"],["g","Гараж"]]'></sokh-seg>
 *   <sokh-prio p="HIGH"></sokh-prio>
 *   <sokh-theme-btn dark variant="alt"></sokh-theme-btn>
 *   <sokh-stat label="Үлдэгдэл" value="₮12.4M" sub="..." tone="okc"></sokh-stat>
 *   <sokh-alert tone="bad" icon="droplet" heading="..." sub="..." cta="Хаах" act="closeLeak" arg="L1">
 *   <sokh-bar value="82" tone="okbg"></sokh-bar>
 */
(function () {
  const { html, raw, cx, define } = Nar;
  const ic = (n, s) => raw(Nar.icon(n, s));

  /** SVG icon. Хуучин ic('bell', 18) туслах нь энэ tag-ыг буцаана. */
  define('nar-icon', {
    attrs: ['name', 'size', 'cls'],
    render: (el) => raw(Nar.icon(el.str('name', 'info'), el.num('size', 18), el.str('cls'))),
  });
  /** html`` дотор: ${Nar.ic('bell', 18)} → <nar-icon> */
  Nar.ic = (name, size = 18, cls = '') =>
    html`<nar-icon name="${name}" size="${size}" ${cls ? html`cls="${cls}"` : ''}></nar-icon>`;

  /** Асаах / унтраах товч */
  define('sokh-switch', {
    attrs: ['on', 'act', 'arg', 'label'],
    render: (el) => {
      const on = el.bool('on');
      return html`<button
        role="switch"
        aria-checked="${String(!!on)}"
        aria-label="${el.str('label')}"
        data-act="${el.str('act')}"
        data-arg="${el.str('arg')}"
        class="${cx('switch', on && 'on')}"
      ></button>`;
    },
  });

  /** Segmented control: options = [[value, label], ...] */
  define('sokh-seg', {
    attrs: ['value', 'act', 'options', 'variant'],
    render: (el) => {
      const cur = el.str('value');
      return html`<div class="${cx('seg', el.str('variant'))}">
        ${(el.data('options') || []).map(
          ([v, l]) =>
            html`<button
              class="${String(v) === cur ? 'on' : ''}"
              data-act="${el.str('act')}"
              data-arg="${v}"
            >
              ${l}
            </button>`,
        )}
      </div>`;
    },
  });

  /** Хүсэлтийн ач холбогдол: HIGH / MED / LOW */
  define('sokh-prio', {
    attrs: ['p'],
    render: (el) => {
      const p = el.str('p');
      return html`<span
        class="${'chip ' + (p === 'HIGH' ? 'c-bad' : p === 'MED' ? 'c-warn' : 'c-mute')}"
        >${p}</span
      >`;
    },
  });

  /** Light / dark горим солих товч (data-act="theme") */
  define('sokh-theme-btn', {
    attrs: ['dark', 'variant'],
    render: (el) => {
      const dark = el.bool('dark');
      return html`<button
        data-act="theme"
        class="${cx('theme-btn', el.str('variant'))}"
        title="${dark ? 'Харанхуй горим · гэрэлтэй болгох' : 'Гэрэлтэй горим · харанхуй болгох'}"
        aria-label="Горим солих"
      >
        ${ic(dark ? 'moon' : 'sun', 18)}
      </button>`;
    },
  });

  /** Үзүүлэлтийн карт: шошго, том тоо, тайлбар */
  define('sokh-stat', {
    attrs: ['label', 'value', 'sub', 'tone'],
    render: (el) =>
      html`<div class="card p4 col g1">
        <span class="muted t12 semi">${el.str('label')}</span
        ><b class="${'num t24 ' + el.str('tone')}">${el.str('value')}</b
        ><span class="faint t12">${el.str('sub')}</span>
      </div>`,
  });

  /**
   * Мэдэгдэл / анхааруулгын мөр: tone-тэй icon, гарчиг, тайлбар, баруун талд товч эсвэл цаг.
   * cta + act → товч · time → цаг · unread → цэг
   */
  define('sokh-alert', {
    attrs: ['tone', 'icon', 'heading', 'sub', 'cta', 'act', 'arg', 'time', 'unread'],
    render: (el) => {
      const cta = el.str('cta');
      return html`<div class="${cx('trow flex g3 p2', cta ? 'ic' : 'is')}">
        <span class="${'chip icon c-' + el.str('tone', 'acc')}"
          >${ic(el.str('icon', 'info'), 16)}</span
        >
        <div class="grow">
          <b class="t13 block">${el.str('heading')}</b
          ><span class="muted t12">${el.str('sub')}</span>
        </div>
        ${cta
          ? html`<button
              class="btn s no-shrink"
              data-act="${el.str('act')}"
              data-arg="${el.str('arg')}"
            >
              ${cta}
            </button>`
          : html`<div class="col ie g1">
              <span class="num faint t11">${el.str('time')}</span>${el.bool('unread')
                ? html`<span class="dot acc"></span>`
                : ''}
            </div>`}
      </div>`;
    },
  });

  /** Хэвтээ progress bar: value = 0..100, tone = okbg | warnbg | badbg | өнгө (#hex) */
  define('sokh-bar', {
    attrs: ['value', 'tone', 'variant'],
    render: (el) => {
      const t = el.str('tone');
      const col = t.startsWith('#') ? ';background:' + t : '';
      return html`<div class="${cx('bar', el.str('variant'))}">
        <i
          class="${t.startsWith('#') ? '' : t}"
          style="${'width:' + el.num('value') + '%' + col}"
        ></i>
      </div>`;
    },
  });
  /**
   * Төлбөрийн эцсийн хугацааны тоолуур — хугацаа ойртох тусам өнгө, хөдөлгөөн нь эрчимждэг.
   *   <sokh-due days="5" date="10/10" amt="₮97,000" [paid]></sokh-due>
   *   days: хугацаа хүртэл үлдсэн хоног (сөрөг = хэтэрсэн), date: «10/10» хэлбэрийн огноо
   * Түвшин: calm (>7 хоног) · soon (4–7) · hot (1–3) · today (өнөөдөр) · late (хэтэрсэн) · paid
   * Өнөөдөр дуусах бол үлдсэн цаг, минутыг 30 сек тутам шинэчилнэ.
   */
  const DUE_MSG = {
    calm: 'Хугацаа хангалттай байна',
    soon: 'Хугацаа ойртож байна',
    hot: 'Удахгүй дуусна — өнөөдөртөө төлөөрэй',
    today: 'Өнөөдөр эцсийн өдөр!',
    late: 'Хугацаа хэтэрсэн — аль болох хурдан төлнө үү',
    paid: 'Энэ сарын төлбөр төлөгдсөн. Баярлалаа!',
  };
  define('sokh-due', {
    attrs: ['days', 'date', 'paid', 'amt'],
    connected(el) {
      el._born = Date.now();
      el._tick = setInterval(() => el.refresh(), 30000);
    },
    disconnected(el) {
      clearInterval(el._tick);
    },
    render(el) {
      const paid = el.bool('paid');
      const days = Math.round(el.num('days', 0));
      const lvl = paid
        ? 'paid'
        : days < 0
          ? 'late'
          : days === 0
            ? 'today'
            : days <= 3
              ? 'hot'
              : days <= 7
                ? 'soon'
                : 'calm';
      // өнөөдрийн үлдсэн цаг (шөнө дунд хүртэл)
      const d = new Date();
      const left = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) - d;
      const hh = Math.floor(left / 3600000),
        mm = Math.floor((left % 3600000) / 60000);
      // цагираг: 30 хоногийн хэдэн хувь үлдсэн
      const R = 52,
        C = +(2 * Math.PI * R).toFixed(1);
      const frac =
        lvl === 'paid' || lvl === 'late'
          ? 1
          : lvl === 'today'
            ? Math.max(0.03, left / 864e5 / 30)
            : Math.min(1, days / 30);
      const off = +(C * (1 - frac)).toFixed(1);
      const big =
        lvl === 'paid'
          ? html`<span class="due-ok">${ic('check', 34)}</span>`
          : lvl === 'today'
            ? html`<b class="due-n num">${hh}<small>ц</small> ${mm}<small>м</small></b>`
            : html`<b class="due-n num">${Math.abs(days)}</b>`;
      const cap =
        lvl === 'paid'
          ? 'Төлөгдсөн'
          : lvl === 'today'
            ? 'үлдсэн'
            : lvl === 'late'
              ? 'хоног хэтэрсэн'
              : 'хоног үлдсэн';
      // сүүлийн 7 хоногийн «ширхэг»: үлдсэн өдрүүд асаалттай
      const lit = lvl === 'paid' ? 7 : Math.max(0, Math.min(7, days));
      return html`<section class="${'card due due-' + lvl}" aria-live="polite">
        <div class="due-ring" role="img" aria-label="${cap === 'Төлөгдсөн' ? cap : Math.abs(days) + ' ' + cap}">
          <span class="due-halo" aria-hidden="true"></span>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle class="due-bg" cx="60" cy="60" r="${R}"></circle>
            <circle
              class="due-fg"
              cx="60"
              cy="60"
              r="${R}"
              style="${'stroke-dasharray:' + C + ';stroke-dashoffset:' + off + ';--c0:' + C}"
            ></circle>
          </svg>
          <div class="due-mid">${big}<span class="due-cap">${cap}</span></div>
        </div>
        <div class="due-txt">
          <span class="due-k">Төлбөрийн эцсийн хугацаа</span>
          <b class="due-date num">${el.str('date') || '—'}${lvl === 'paid' ? '' : ' хүртэл'}</b>
          <span class="due-msg">${DUE_MSG[lvl]}</span>
          ${lvl === 'paid'
            ? ''
            : html`<div class="due-week" aria-hidden="true">
                ${[0, 1, 2, 3, 4, 5, 6].map(
                  (i) => html`<i class="${cx(i < lit && 'on')}" style="${'--i:' + i}"></i>`,
                )}
              </div>`}
          ${lvl === 'paid'
            ? ''
            : html`<button class="btn p due-pay" data-act="pay">
                ${el.str('amt') ? 'Төлөх · ' + el.str('amt') : 'Төлөх'} ${ic('arrow-right', 16)}
              </button>`}
        </div>
      </section>`;
    },
  });
})();
