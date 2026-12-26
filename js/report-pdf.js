/*
 * СӨХ Platform — Сарын тайлан PDF.  ReportPDF.open('2026-10')
 *
 * Гадны сан ашиглахгүй: хэвлэхэд зориулсан A4 документ үүсгэж, нуугдмал iframe-д ачаалаад
 * browser-ийн хэвлэх цонхыг нээнэ → «Save as PDF / PDF болгон хадгалах».
 * Файлын нэр нь документын гарчиг: «СӨХ-тайлан-<хотхон>-2026-10».
 *
 * Өгөгдөл: server-тэй үед GET /api/reports/:month (тухайн сарын сан, төлөлт зөв тооцоологдоно),
 * демо горимд S.state-ээс (сан, байрны төлөлт нь одоогийн байдлаар).
 */
(function () {
  const esc = (s) =>
    String(s == null ? '' : s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const money = (n) => '₮' + Math.round(Number(n) || 0).toLocaleString('en-US');
  const pct = (x) => Math.round((Number(x) || 0) * 100) + '%';
  const nf = (n) => Number(n || 0).toLocaleString('en-US');
  const day = (d) => {
    const s = String(d || '');
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(5, 10).replace('-', '/') : s;
  };
  const stamp = () => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };
  const mLabel = (m) => (window.Report && Report.mLabel ? Report.mLabel(m) : m);

  /* ---------- өгөгдөл ---------- */
  async function data(month) {
    if (window.S && S.remote && window.Api) {
      const r = await Api.call('GET', '/reports/' + month);
      if (!r.ok) throw new Error(r.msg || 'Тайлангийн өгөгдөл ачаалагдсангүй');
      return r;
    }
    // демо горим: client-ийн өгөгдлөөс
    const s = S.state;
    const f = S.fund();
    const inM = (t) => {
      if (!t) return false;
      const d = new Date(t);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') === month;
    };
    const reqs = s.reqs.concat(s.reqArc || []);
    const cats = {};
    reqs.filter((q) => inM(q.createdAt)).forEach((q) => (cats[q.cat] = (cats[q.cat] || 0) + 1));
    return {
      demo: true,
      month,
      label: mLabel(month),
      complex: (D.LAYOUT && D.LAYOUT.n) || 'Хотхон',
      published_at: null,
      fund: f,
      ledger: s.ledger.filter((x) => x.month === month),
      works: s.works.filter((x) => x.month === month),
      buildings: (Report.rates(S.units) || []).map(([b, rate]) => {
        const L = S.units[b - 1] || [];
        return { b, units: L.length, paid: L.filter((u) => u.st === 0).length, rate };
      }),
      requests: {
        created: reqs.filter((q) => inM(q.createdAt)).length,
        resolved: reqs.filter((q) => q.st === 4 && inM(q.stAt)).length,
        open: s.reqs.filter((q) => q.st < 4 && !q.closed).length,
        avg_h: null,
        cats: Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 6),
      },
      leaks: { n: s.leaks.length, fixed: s.leaks.filter((x) => x.st === 'fixed').length },
    };
  }

  /* ---------- документ ---------- */
  const CSS = `
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 10.5pt/1.45 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #16181d; }
  h1 { font-size: 19pt; margin: 0; letter-spacing: -0.01em; }
  h2 { font-size: 12pt; margin: 0 0 6px; padding-bottom: 4px; border-bottom: 1.5px solid #16181d; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 14px; }
  .mu { color: #5f6570; }
  .sm { font-size: 8.5pt; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 10px 0 16px; }
  .kpi { border: 1px solid #d5d8de; border-radius: 6px; padding: 8px 10px; }
  .kpi b { display: block; font-size: 13.5pt; font-variant-numeric: tabular-nums; }
  .kpi span { font-size: 8.5pt; color: #5f6570; }
  section { margin-bottom: 16px; break-inside: avoid-page; }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 4px 6px; border-bottom: 1px solid #e3e5e9; vertical-align: top; }
  th { font-size: 8.5pt; font-weight: 600; color: #5f6570; text-transform: none; }
  td.r, th.r { text-align: right; white-space: nowrap; }
  tfoot td { font-weight: 700; border-top: 1.5px solid #16181d; border-bottom: 0; }
  tr { break-inside: avoid; }
  .bar { height: 7px; background: #e9ebef; border-radius: 4px; overflow: hidden; min-width: 80px; }
  .bar i { display: block; height: 100%; background: #0a72b8; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .note { border-left: 3px solid #d08a00; background: #fff7e6; padding: 6px 10px; font-size: 9pt; margin-bottom: 12px; }
  .foot { margin-top: 18px; padding-top: 8px; border-top: 1px solid #d5d8de; display: flex; justify-content: space-between; }
  .empty { color: #8a9099; font-style: italic; }
  `;

  function doc(d) {
    const f = d.fund || {};
    const L = d.ledger || [];
    const W = d.works || [];
    const B = d.buildings || [];
    const R = d.requests || {};
    const spent = L.reduce((a, x) => a + (x.amt || 0), 0);
    const cats = {};
    L.forEach((x) => (cats[x.cat] = (cats[x.cat] || 0) + x.amt));
    const catRows = Object.entries(cats).sort((a, b) => b[1] - a[1]);
    const maxCat = catRows.length ? catRows[0][1] : 1;
    const title = 'СӨХ-тайлан-' + String(d.complex || '').replace(/\s+/g, '-') + '-' + d.month;
    const kpi = (v, l) => `<div class="kpi"><b>${v}</b><span>${esc(l)}</span></div>`;

    return `<!doctype html><html lang="mn"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>${CSS}</style></head><body>
<div class="head">
  <div>
    <div class="mu sm">${esc(d.complex)} · СӨХ</div>
    <h1>${esc(d.label || mLabel(d.month))}ын санхүү, үйл ажиллагааны тайлан</h1>
  </div>
  <div class="mu sm" style="text-align:right">
    ${d.published_at ? 'Нийтэлсэн: ' + esc(day(d.published_at)) + '<br>' : 'Нийтлээгүй (ноорог)<br>'}
    Хэвлэсэн: ${esc(stamp())}
  </div>
</div>
${d.demo ? '<div class="note">Демо горим — сан, байрны төлөлт одоогийн байдлаар харагдаж байна.</div>' : ''}

<div class="kpis">
  ${kpi(money(f.collected), 'Цугларсан төлбөр')}
  ${kpi(money(spent || f.spent), 'Зарлага')}
  ${kpi(money(f.balance), 'Сангийн үлдэгдэл')}
  ${kpi(pct(f.rate), 'Төлбөр цуглуулалт')}
</div>

<section>
  <h2>Сангийн хөдөлгөөн</h2>
  <table>
    <tbody>
      <tr><td>Сарын эхний үлдэгдэл</td><td class="r">${money(f.opening)}</td></tr>
      <tr><td>Нэхэмжилсэн</td><td class="r">${money(f.billed)}</td></tr>
      <tr><td>Цугларсан төлбөр (+)</td><td class="r">${money(f.collected)}</td></tr>
      <tr><td>Зарлага (−)</td><td class="r">${money(spent || f.spent)}</td></tr>
      <tr><td>Төлөгдөөгүй өр (${nf(f.debtors)} айл)</td><td class="r">${money(f.debt)}</td></tr>
    </tbody>
    <tfoot><tr><td>Сарын эцсийн үлдэгдэл</td><td class="r">${money(f.balance)}</td></tr></tfoot>
  </table>
</section>

<section>
  <h2>Зарлага ангиллаар</h2>
  ${
    catRows.length
      ? `<table><thead><tr><th>Ангилал</th><th style="width:45%"></th><th class="r">Дүн</th><th class="r">Хувь</th></tr></thead><tbody>
      ${catRows
        .map(
          ([c, v]) =>
            `<tr><td>${esc(c)}</td><td><div class="bar"><i style="width:${Math.round((v / maxCat) * 100)}%"></i></div></td><td class="r">${money(v)}</td><td class="r">${pct(v / spent)}</td></tr>`,
        )
        .join('')}
      </tbody></table>`
      : '<p class="empty">Энэ сард зарлага бүртгэгдээгүй</p>'
  }
</section>

<section>
  <h2>Зарлагын жагсаалт</h2>
  ${
    L.length
      ? `<table><thead><tr><th>Огноо</th><th>Юунд</th><th>Ангилал</th><th>Хэнд</th><th class="r">Дүн</th></tr></thead><tbody>
      ${L.map(
        (x) =>
          `<tr><td>${esc(day(x.date))}</td><td>${esc(x.t)}</td><td>${esc(x.cat)}</td><td>${esc(x.vendor || '—')}</td><td class="r">${money(x.amt)}</td></tr>`,
      ).join('')}
      </tbody><tfoot><tr><td colspan="4">Нийт</td><td class="r">${money(spent)}</td></tr></tfoot></table>`
      : '<p class="empty">Бүртгэл алга</p>'
  }
</section>

<section>
  <h2>Хийсэн ажил (${W.length})</h2>
  ${
    W.length
      ? `<table><thead><tr><th>Огноо</th><th>Ажил</th><th>Ангилал</th><th>Хаана</th><th>Хэн</th></tr></thead><tbody>
      ${W.map(
        (x) =>
          `<tr><td>${esc(day(x.date))}</td><td>${esc(x.t)}</td><td>${esc(x.cat)}</td><td>${esc(x.where || '—')}</td><td>${esc(x.by || '—')}</td></tr>`,
      ).join('')}
      </tbody></table>`
      : '<p class="empty">Бүртгэл алга</p>'
  }
</section>

<div class="two">
  <section>
    <h2>Төлбөр байраар</h2>
    ${
      B.length
        ? `<table><thead><tr><th>Байр</th><th class="r">Төлсөн</th><th style="width:40%"></th><th class="r">Хувь</th></tr></thead><tbody>
        ${B.map(
          (x) =>
            `<tr><td>${esc(x.b)}-р байр</td><td class="r">${nf(x.paid)}/${nf(x.units)}</td><td><div class="bar"><i style="width:${Math.round(x.rate * 100)}%"></i></div></td><td class="r">${pct(x.rate)}</td></tr>`,
        ).join('')}
        </tbody></table>`
        : '<p class="empty">Нэхэмжлэл алга</p>'
    }
  </section>
  <section>
    <h2>Засварын хүсэлт · ус алдалт</h2>
    <table><tbody>
      <tr><td>Ирсэн хүсэлт</td><td class="r">${nf(R.created)}</td></tr>
      <tr><td>Шийдэгдсэн</td><td class="r">${nf(R.resolved)}</td></tr>
      <tr><td>Дундаж шийдвэрлэх хугацаа</td><td class="r">${R.avg_h == null ? '—' : R.avg_h + ' цаг'}</td></tr>
      <tr><td>Нээлттэй хэвээр</td><td class="r">${nf(R.open)}</td></tr>
      <tr><td>Ус алдалт (засагдсан)</td><td class="r">${nf(d.leaks && d.leaks.n)} (${nf(d.leaks && d.leaks.fixed)})</td></tr>
    </tbody></table>
    ${
      (R.cats || []).length
        ? `<p class="mu sm" style="margin:6px 0 0">Ангиллаар: ${R.cats.map(([c, n]) => esc(c) + ' ' + n).join(' · ')}</p>`
        : ''
    }
  </section>
</div>

<div class="foot mu sm">
  <span>${esc(d.complex)} СӨХ · Ил тод тайлан</span>
  <span>Удирдлагын гарын үсэг: ____________________</span>
</div>
</body></html>`;
  }

  /* ---------- хэвлэх ---------- */
  let busy = false;
  async function open(month) {
    if (busy) return;
    busy = true;
    try {
      S.toast('Тайлан бэлдэж байна…', mLabel(month), 'acc');
      const d = await data(month);
      let fr = document.getElementById('rep-pdf');
      if (fr) fr.remove();
      fr = document.createElement('iframe');
      fr.id = 'rep-pdf';
      fr.setAttribute('aria-hidden', 'true');
      fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      document.body.appendChild(fr);
      const w = fr.contentWindow;
      w.document.open();
      w.document.write(doc(d));
      w.document.close();
      // шрифт, layout бэлэн болсны дараа хэвлэнэ
      await new Promise((r) => setTimeout(r, 250));
      // зарим browser гаднах документын гарчгийг файлын нэр болгодог
      const t = document.title;
      document.title = w.document.title;
      w.focus();
      w.print();
      setTimeout(() => (document.title = t), 1000);
    } catch (e) {
      S.toast('Тайлан гаргаж чадсангүй', e.message || '', 'bad');
    } finally {
      busy = false;
    }
  }

  window.ReportPDF = { open, doc, data };
})();
