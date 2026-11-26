/*
 * СӨХ Platform — Ус · дулаан · цахилгааны UI туслах (Light DOM, admin + resident хоёулаа ашиглана).
 *   Util.chart(kind, hist, opts)  сар бүрийн хэрэглээний (stacked) багана, hover-т дэлгэрэнгүй
 *   Util.legend(kind)             өнгөний тайлбар (2+ хэсэгтэй үед)
 *   Util.fmt(kind, x, d)          '4.0 м³' / '1.32 Гкал' / '214 кВт·ц'
 *   Util.tabs(cur, act)           Ус / Дулаан / Цахилгаан сонгох
 *   Util.mLabel(m)                '9-р сар'
 * Өгөгдөл: S.util(kind, b, n), S.utilBld(kind, b, m), S.utilAll(kind, m) — js/store.js
 * Тохиргоо (нэгж, тариф, хэсэг): D.UTIL — js/data.js
 */
(function () {
  const { html, cx, raw } = Nar;
  const { money } = D;
  const U = D.UTIL;
  const MN = (m) => Number(String(m).slice(5)) + '-р сар';
  const num = (x, d) =>
    (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('en-US', {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    });
  const fmt = (kind, x, d) => {
    const K = U[kind];
    return num(x, d == null ? K.d : d) + ' ' + K.unit;
  };

  const legend = (kind) =>
    U[kind].parts.length < 2
      ? ''
      : html`<div class="flex wrap g3 t12 muted">
          ${U[kind].parts.map(
            (p) =>
              html`<span class="flex ic g1"><i class="${'w-key ' + p.k}"></i>${p.label}</span>`,
          )}
        </div>`;

  const tabs = (cur, act) =>
    html`<div class="seg" role="tablist">
      ${U.kinds.map(
        (k) =>
          html`<button
            class="${cx('flex ic g1', cur === k && 'on')}"
            role="tab"
            aria-selected="${cur === k ? 'true' : 'false'}"
            data-act="${act}"
            data-arg="${k}"
          >
            ${raw(Nar.icon(U[k].icon, 15))}${U[k].label}
          </button>`,
      )}
    </div>`;

  /**
   * hist: [{ m, part, <хэсэг>, tot, cost }] — part: явагдаж буй сар (бүдэг).
   * opts.sel — тодруулах сар, opts.act — дарахад дуудах action (data-arg = сар), opts.d — нарийвчлал
   */
  function chart(kind, hist, opts = {}) {
    const K = U[kind];
    const max = Math.max(1e-6, ...hist.map((h) => h.tot));
    const d = opts.d == null ? K.d : opts.d;
    const top = K.parts.slice().reverse(); // эхний хэсэг доор
    return html`<div class="w-chart" role="img" aria-label="${'Сар бүрийн ' + K.gen + ' хэрэглээ'}">
      ${hist.map((h) => {
        const tip =
          MN(h.m) +
          (h.part ? ' (явагдаж буй)' : '') +
          ' · ' +
          (K.parts.length > 1
            ? K.parts.map((p) => p.label.toLowerCase() + ' ' + fmt(kind, h[p.k], d)).join(' · ')
            : fmt(kind, h.tot, d)) +
          ' · ' +
          money(h.cost);
        const body = html`<span class="w-tip">${tip}</span>
          <b class="w-val num">${h.tot ? fmt(kind, h.tot, d) : '—'}</b>
          <span class="w-stack" style="${'height:' + (h.tot / max) * 100 + '%'}">
            ${top.map((p) => html`<i class="${p.k}" style="${'flex:' + h[p.k]}"></i>`)}
          </span>
          <span class="w-lbl">${MN(h.m)}</span>`;
        const cls = cx('w-col', h.part && 'part', opts.sel === h.m && 'sel');
        return opts.act
          ? html`<button
              class="${cls}"
              data-act="${opts.act}"
              data-arg="${h.m}"
              aria-label="${tip}"
            >
              ${body}
            </button>`
          : html`<div class="${cls}" tabindex="0" aria-label="${tip}">${body}</div>`;
      })}
    </div>`;
  }

  window.Util = { chart, legend, tabs, fmt, mLabel: MN };
})();
