/* Product preview for Bulk Upload: the same markup and class names as layouts/product/page.html (top section, specification
   cards, description, datasheet), with the site's CSS (/admin/preview.css). tests/e2e_bulk.mjs compares it with the built page.
   Keep in step with layouts/product/page.html, _partials/pd-specs.html, pd-norm.html and pd-availability.html. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => { const m = /^\s*([0-9]*\.?[0-9]+)\s*([a-zA-Z]*)/.exec(String(v || '')); return m ? { n: +m[1], s: m[1], u: m[2].toLowerCase().startsWith('in') ? 'in' : 'mm' } : {}; };
  const title = (s) => s.replace(/(^|\s)([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const availability = (v) => { v = String(v == null ? '' : v).trim(); return v === '1' || v === '1.0' ? 'In stock' : v === '0' || v === '0.0' ? 'On request' : v; };
  function clean(field, value) {   // _partials/pd-norm.html
    const v = String(value == null ? '' : value).trim();
    const l = v.toLowerCase().replace(/polymide/g, 'polyamide').replace(/cl[yi]+nd[a-z]*/g, 'cylindrical').replace(/stanrdard|standar\b/g, 'standard');
    if (!l) return '';
    const none = ['1', '0'].includes(l);
    if (field === 'bore') return /^(c\s*-\s*)?cylindrical|^straight|^standard/.test(l) ? 'Cylindrical (straight)' : /^taper/.test(l) ? 'Tapered 1:12' : ['yes', 'no', '1', '0'].includes(l) ? '' : title(l);
    if (field === 'seal') return ['no', 'no seal', 'none', 'open'].includes(l) ? 'Open, no seals' : l === 'yes' ? 'Sealed' : none ? '' : title(l);
    if (field === 'cage') return ['no', 'no cage', 'none'].includes(l) ? 'No cage' : l === 'yes' ? 'Cage fitted' : none ? '' : title(l);
    return ['no', 'none'].includes(l) ? 'Not pre-lubricated' : l === 'yes' ? 'Pre-lubricated' : none ? '' : l[0].toUpperCase() + l.slice(1);
  }
  const money = (n) => n.toLocaleString('en-US', Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const text = (s) => esc(String(s).replace(/polymide/gi, 'Polyamide')).replace(/\n+/g, '<br>');

  globalThis.VWProductPreview = function ({ p, catName, subTitle, meta, bearingSvg }) {
    const icon = (name, size) => `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${meta.icons[name] || ''}</svg>`;
    const dn = num(p.di), Dn = num(p.do), Bn = num(p.w), unit = dn.u || 'mm';
    const kg = +p.kg || 0;
    const wt = !kg ? '' : kg < 1 ? `${kg >= 0.1 ? (kg * 1000).toFixed(0) : (kg * 1000).toFixed(1).replace(/\.0$/, '')} g` : `${kg.toFixed(1).replace(/\.0$/, '')} kg`;
    const name = `${p.brand} ${p.part}`;
    const price = +p.price || 0, gstPct = p.gst ? +p.gst : 18, gst = Math.round(price * (100 + gstPct)) / 100;
    const img = !p.img || p.img.endsWith('/') ? '' : /^(https?:|\/images\/)/.test(p.img) ? p.img : meta.imageCDN + p.img;
    const art = (size) => (img ? `<img src="${esc(img)}" alt="${esc(name)}" width="${size}" height="${size}">` : bearingSvg(p.subName, p.part, size));
    const avail = availability(p.availability);
    const isBearing = /bearing/.test(String(p.subName || '').toLowerCase());
    const li = (label, v, u) => (v ? `<li><span class="l">${label}</span><div class="v"><b>${esc(v)}</b><i>${esc(u)}</i></div></li>` : '');
    const dims = li('Bore <em>d</em>', dn.s, unit) + li('Outer dia. <em>D</em>', Dn.s, unit) + li('Width <em>B</em>', Bn.s, unit) + (wt ? li('Weight', wt.split(' ')[0], wt.split(' ')[1]) : '');
    const len = num(p.l);
    const groups = [
      ['Dimensions', [['Bore diameter (d)', dn.s && `${dn.s} ${unit}`], ['Outer diameter (D)', Dn.s && `${Dn.s} ${unit}`], ['Width (B)', Bn.s && `${Bn.s} ${unit}`], ['Length', len.s ? `${len.s} ${len.u}` : p.l], ['Weight', wt]]],
      ['Design', [['Type', subTitle], ['Bore', clean('bore', p.bore)], ['Cage', clean('cage', p.cage)], ['Seal', isBearing ? clean('seal', p.seal) : ''], ['Lubrication', clean('lub', p.lub)]]],
      ['Commercial', [['Brand', p.brand], ['Part number', p.part], ['Category', catName], ['HSN code', p.hsn], ['GST', `${p.gst || 18}%`], ['Availability', avail], ['Minimum order', p.moq]]],
    ];
    const pdf = /^(https?:\/\/|\/)/.test(p.pdf || '') ? p.pdf : '';
    return `<!doctype html><html lang="en" class="js"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Sora:wght@600;700;800&display=swap">
<link rel="stylesheet" href="/admin/preview.css"><style>a, button { pointer-events: none; }</style></head><body>${meta.symbols}
<section class="page-hero page-hero-product"><div class="container"><nav class="breadcrumb"><a>Home</a> <span>/</span> <a>${esc(catName)}</a> <span>/</span> ${p.sub ? `<a>${esc(subTitle)}</a> <span>/</span>` : ''}<span aria-current="page">${esc(p.part)}</span></nav></div></section>
<section class="section-tight pd-top"><div class="container pd-layout">
  <div class="pd-gallery"><div class="pd-stage"><div class="pd-pane">${art(300)}</div><span class="pd-chip">${esc(p.brand)}</span></div>
    <div class="pd-thumbs"><button type="button" class="is-on">${art(48)}</button></div>${img ? '' : '<p class="pd-note">Illustration — actual product may vary</p>'}</div>
  <div class="pd-info">
    <div class="pd-badges"><a class="pd-pill">${esc(subTitle)}</a> <span class="pd-genuine">${icon('check', 14)} Genuine ${esc(p.brand)}</span></div>
    <h1 class="pd-title">${p.name ? esc(p.name) : `${esc(p.brand)} <span>${esc(p.part)}</span>`}</h1>
    <p class="pd-sub">Part no. <strong>${esc(p.part)}</strong> <button type="button" class="pd-copy">${icon('copy', 15)}<span>Copy</span></button>${p.hsn ? ` · HSN ${esc(p.hsn)}` : ''}</p>
    ${dims ? `<ul class="pd-dims">${dims}</ul>` : ''}
    <div class="pd-price"><span class="pd-price-l">${price > 0 ? 'Indicative price' : 'Price'}</span>${price > 0
      ? `<p class="price pd-price-v"><span>₹${money(price)}</span> <small>excl. GST</small></p><p class="pd-price-s"><span>₹${money(gst)}</span> incl. ${gstPct}% GST · Volume pricing on request</p>`
      : '<p class="pd-price-v pd-price-req">Price on request</p><p class="pd-price-s">Get exact price &amp; lead time within 1 business day</p>'}</div>
    <div class="pd-buy"><div class="pd-qty"><button type="button">${icon('minus', 16)}</button><input type="text" value="1" readonly><button type="button">${icon('plus', 16)}</button></div>
      <a class="btn btn-accent btn-lg pd-quote">Get a Quote</a><a class="pd-ico">${icon('mail', 20)}</a><a class="pd-ico pd-ico-wa">${icon('whatsapp', 20)}</a></div>
    <ul class="pd-tiles"><li>${icon('check', 18)}<span>Availability</span><b>${esc(avail || 'Sourced to order')}</b></li><li>${icon('truck', 18)}<span>Dispatch</span><b>7–9 business days</b></li><li>${icon('clock', 18)}<span>Quote reply within</span><b>1 business day</b></li></ul>
    <p class="pd-trust">${icon('shield', 16)} 100% genuine · GST invoice · Pan-India &amp; export</p>
  </div>
</div></section>
<section class="pd-details"><div class="container pd-spec-wrap"><div class="pd-spec-main"><h2 class="pd-h2">Specifications</h2><div class="pd-cards">${groups.map(([t, rows]) =>
      `<div class="pd-spec"><h3>${t}</h3><dl>${rows.filter((r) => r[1]).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>`).join('')}</div>
${p.desc || p.tech ? `<div class="pd-about">${p.desc ? `<p>${text(p.desc)}</p>` : ''}${p.tech ? `<h3>Technical details</h3><p>${text(p.tech)}</p>` : ''}</div>` : ''}
${pdf ? `<a class="link-arrow">Download datasheet (PDF) ${icon('arrow', 16)}</a>` : ''}
<p class="pd-note">Preview: the FAQ, related products and dimension drawing are added by the website.</p></div></div></section>
</body></html>`;
  };
})();
