import { bearingSvg } from './bearing-ill.js';
import { guardNative, NATIVE_FORMS } from './form-busy.js';
import { initQuoteList, initQuotePage, initThankYou, aqButton as aq } from './quote-list.js';
// VW Impex – site interactions (no dependencies)

// Sticky header shadow
const header = document.querySelector('[data-header]');
if (header) {
  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
}

// Mobile menu
const menuBtn = document.querySelector('[data-menu-toggle]');
menuBtn?.addEventListener('click', () => {
  // place the panel right under the header, wherever the page is scrolled
  document.documentElement.style.setProperty('--nav-top', header.getBoundingClientRect().bottom + 'px');
  const open = document.body.classList.toggle('menu-open');
  menuBtn.setAttribute('aria-expanded', String(open));
  menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
});

// Products mega menu (click / keyboard; hover handled in CSS on desktop)
document.querySelectorAll('[data-mega-toggle]').forEach((btn) => {
  const item = btn.closest('.has-mega');
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = item.classList.toggle('is-open');
    btn.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', (e) => {
    if (!item.contains(e.target)) { item.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { item.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); }
  });
});

// Menu numbers and late sub-categories come from /data/menu.json (layouts/_partials/menu-data.html), not from the page HTML
const megaData = document.querySelector('[data-menu-src]');
if (megaData) {
  const side = document.querySelector('[data-side-subs]');
  let asked = false;
  const fill = async () => {
    if (asked) return;
    asked = true;
    try {
      const menu = await (await fetch(megaData.dataset.menuSrc)).json();
      document.querySelectorAll('[data-sub-count]').forEach((el) => {
        const c = menu[el.dataset.subCount];
        if (c) el.textContent = `${c.n} sub-categories`;
      });
      const base = side?.dataset.base;
      (side && menu[side.dataset.sideSubs]?.late || []).forEach(([slug, name]) => {
        const href = `${base}/${slug}`;
        if ([...side.querySelectorAll('a')].some((a) => a.getAttribute('href') === href)) return;
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = href;
        a.textContent = name;
        li.append(a);
        side.append(li);
      });
    } catch { asked = false; }
  };
  const mega = megaData.closest('.has-mega');
  ['pointerenter', 'focusin', 'click'].forEach((ev) => mega.addEventListener(ev, fill));
  document.querySelector('[data-menu-toggle]')?.addEventListener('click', fill);
  if (side) fill();
}

// Footer year (the HTML keeps a fixed one, so the new year does not change every page)
document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });

// Brands: search + A–Z filter
const grid = document.querySelector('[data-brand-grid]');
if (grid) {
  const items = [...grid.children];
  const search = document.querySelector('[data-brand-search]');
  const count = document.querySelector('[data-brand-count]');
  const empty = document.querySelector('[data-brand-empty]');
  const letters = document.querySelectorAll('[data-letter]:is(button)');
  let letter = 'all';

  const apply = () => {
    const q = (search?.value || '').trim().toLowerCase();
    let shown = 0;
    items.forEach((li) => {
      const ok = (letter === 'all' || li.dataset.letter === letter) && (!q || li.dataset.name.includes(q));
      li.hidden = !ok;
      if (ok) shown++;
    });
    if (count) count.textContent = shown;
    if (empty) empty.hidden = shown !== 0;
  };

  search?.addEventListener('input', apply);
  letters.forEach((b) => b.addEventListener('click', () => {
    letters.forEach((x) => x.classList.remove('is-active'));
    b.classList.add('is-active');
    letter = b.dataset.letter;
    apply();
  }));
}

// Product browser (sub-category + brand pages): JSON rows → old-site style cards, search + brand filter + pages of 15
// row = slug \t brand \t part \t type \t dims \t specs(a|b) \t image \t price
document.querySelectorAll('[data-product-browser]').forEach(async (box) => {
  const listEl = box.querySelector('[data-list]'), pager = box.querySelector('[data-pager]');
  const q = box.querySelector('[data-q]'), brandSel = box.querySelector('[data-brand]'), countEl = box.querySelector('[data-count]');
  const PER = 15, quote = box.dataset.quote, ph = box.dataset.placeholder || '/images/product-placeholder.svg', sub = box.dataset.sub || '';
  let page = 1, rows = [], view = [], active = false, loaded = false;
  // Server-rendered page with real <a href> pagination; JS only takes over while the search box is used (JSON is loaded on first use).
  const pagerWrap = box.querySelector('[data-pager-wrap]');
  const origList = listEl.innerHTML, origCount = countEl ? countEl.textContent : '';
  async function load() {
    if (loaded) return true;
    try { rows = (await (await fetch(box.dataset.src)).json()).map((r) => r.split('\t')); } catch (e) { return false; }
    if (brandSel) [...new Set(rows.map((r) => r[1]))].sort().forEach((b) => brandSel.add(new Option(b, b)));
    return (loaded = true);
  }
  const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const icon = (n) => { const u = document.querySelector('use[href*="#i-"]'); const sp = u ? u.getAttribute('href').split('#')[0] : ''; return `<svg class="icon" width="15" height="15" aria-hidden="true"><use href="${sp}#i-${n}"/></svg>`; };
  const card = (r) => {
    const [slug, brand, part, type, dims, specs, img, price] = r, url = '/product/' + slug, src = img || ph;
    const title = `${brand} - ${part}${(r[9] || sub) ? ' | ' + (r[9] || sub) : ''}${dims ? ' | ' + dims : ''}`;
    return `<article class="pcard"><a class="pcard-media" href="${url}">${img && !img.endsWith("/") ? `<img src="${esc(src)}" alt="${esc(brand + ' ' + part)}" loading="lazy" decoding="async" width="240" height="240">` : bearingSvg(r[9] || r[3] || sub, part, 150)}</a>` +
      `<div class="pcard-body"><h3><a href="${url}">${esc(title)}</a></h3>${type ? `<p class="pcard-type">${esc(type)}</p>` : ''}` +
      (specs ? `<ul class="spec-list">${specs.split('|').map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '') +
      (price ? `<p class="price" data-inr="${esc(price)}">₹${Number(price).toLocaleString('en-IN')}</p>` : '') +
      `<ul class="pcard-points"><li>${icon('check')} Availability: <strong>Sourced to Order</strong></li><li>${icon('truck')} <strong>Standard Dispatch:</strong> 7–9 Business Days</li><li>${icon('tag')} <strong>Get a Quote</strong> for Exact Pricing &amp; Lead Time</li></ul>` +
      `<div class="pcard-act"><a class="btn btn-accent" href="${quote}?product=${encodeURIComponent(brand + ' ' + part)}" rel="nofollow">Get A Quote</a>${aq(slug, brand, part)}</div></div></article>`;
  };
  async function filter() {
    const t = norm(q && q.value), b = brandSel ? brandSel.value : '';
    if (!t && !b) {
      if (active) { listEl.innerHTML = origList; if (countEl) countEl.textContent = origCount; pager.innerHTML = ''; if (pagerWrap) pagerWrap.hidden = false; active = false; }
      return;
    }
    if (!(await load())) return;
    active = true; if (pagerWrap) pagerWrap.hidden = true;
    view = rows.filter((r) => (!b || r[1] === b) && (!t || norm(r[1] + r[2] + r[4]).includes(t) || norm(r[2]).includes(t)));
    if (countEl) countEl.textContent = view.length.toLocaleString('en-IN');
    page = 1; render(false);
  }
  function render(scroll) {
    const pages = Math.max(1, Math.ceil(view.length / PER));
    listEl.innerHTML = view.slice((page - 1) * PER, page * PER).map(card).join('') || '<p class="muted">No products match.</p>';
    const cur = (localStorage.getItem && (() => { try { return localStorage.getItem('vw-cur'); } catch (e) { return null; } })());
    if (cur === 'USD') document.querySelector('[data-cur="USD"]')?.click();
    const btn = (p, label, c) => `<button type="button" data-p="${p}"${c ? ' aria-current="page" class="is-active"' : ''}>${label}</button>`;
    let h = '';
    if (pages > 1) {
      if (page > 1) h += btn(page - 1, '‹ Prev');
      const s = Math.max(1, page - 2), e = Math.min(pages, page + 2);
      if (s > 1) h += btn(1, '1') + (s > 2 ? '<span>…</span>' : '');
      for (let i = s; i <= e; i++) h += btn(i, i, i === page);
      if (e < pages) h += (e < pages - 1 ? '<span>…</span>' : '') + btn(pages, pages);
      if (page < pages) h += btn(page + 1, 'Next ›');
    }
    pager.innerHTML = h;
    if (scroll) box.scrollIntoView({ behavior: 'smooth' });
  }
  pager.addEventListener('click', (e) => { const p = e.target.closest('[data-p]'); if (!p) return; page = +p.dataset.p; render(true); });
  let tmr; q && q.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(filter, 150); });
  brandSel && brandSel.addEventListener('change', filter);
});

// One quote form (/getQuote): product name pre-filled from ?product=<brand part>, quantity from ?qty= (positive whole number, else 1)
const qProduct = document.getElementById('q-product'), qQty = document.getElementById('q-qty');
if (qProduct) {
  const sp = new URLSearchParams(location.search), v = sp.get('product'), n = (sp.get('qty') || '').trim();
  if (v && !qProduct.value) qProduct.value = v;
  if (qQty && !qQty.value && (v || sp.has('qty'))) qQty.value = /^\d{1,6}$/.test(n) && +n > 0 ? String(+n) : '1';
}

// Quote list (cart): Add-to-quote buttons, header badge, /getQuote list editor (must init BEFORE the busy-button guard below), /thank-you
initQuoteList(); initQuotePage(); initThankYou();

// Native POST forms (Netlify Forms /thank-you, or own-server /api/form), found by form name (list in form-busy.js): busy button + no double send
document.querySelectorAll(NATIVE_FORMS).forEach((f) => guardNative(f, { text: 'Sending…' }));

// Lead forms (POST /api/form): keep typed data in sessionStorage so a server-side error (redirect back with ?error=) never loses it
(function () {
  const f = document.querySelector('form[data-lead-form]');
  if (!f) return;
  const key = 'vw-lead-' + f.name, params = new URLSearchParams(location.search), err = params.get('error');
  const store = (fn) => { try { return fn(sessionStorage); } catch (e) {} };
  const els = () => [...f.elements].filter((e) => e.name && e.name !== 'company_website' && e.name !== 'form' && e.type !== 'submit');
  f.addEventListener('submit', () => store((s) => s.setItem(key, JSON.stringify(Object.fromEntries(els().map((e) => [e.name, e.value]))))));
  if (!err) { store((s) => s.removeItem(key)); return; }
  const saved = JSON.parse(store((s) => s.getItem(key)) || '{}');
  els().forEach((e) => { if (saved[e.name]) e.value = saved[e.name]; });   // only non-empty: never blank a pre-filled field
  const bad = (params.get('fields') || '').split(',').filter(Boolean);
  bad.forEach((n) => { const e = f.elements[n]; if (e) e.setAttribute('aria-invalid', 'true'); });
  const box = f.querySelector('[data-form-error]');
  box.textContent = { invalid: 'Please check the highlighted fields and try again.', rate: 'Too many requests from your connection. Please wait a few minutes and try again.' }[err]
    || 'Sorry, we could not send your request. Your details are kept below, please try again or email us.';
  box.hidden = false; box.scrollIntoView({ block: 'center' });
})();

// Editors: visiting /admin sets this flag, which reveals "Edit in CMS" links on the site
try { if (localStorage.getItem('vw-editor')) document.querySelectorAll('[data-editor-only]').forEach((a) => (a.hidden = false)); } catch (e) {}

// Currency switch (prices are stored in INR; USD = INR × rate from Settings)
(function () {
  const box = document.querySelector('[data-usd-rate]');
  if (!box) return;
  const rate = parseFloat(box.dataset.usdRate) || 0;
  const fmt = (n, cur) => cur === 'USD'
    ? '$' + (n * rate).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const apply = (cur) => {
    document.querySelectorAll('[data-inr]').forEach((el) => (el.textContent = fmt(parseFloat(el.dataset.inr), cur)));
    box.querySelectorAll('[data-cur]').forEach((b) => b.classList.toggle('is-active', b.dataset.cur === cur));
    try { localStorage.setItem('vw-cur', cur); } catch (e) {}
  };
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-cur]'); if (b) apply(b.dataset.cur); });
  let saved = 'INR'; try { saved = localStorage.getItem('vw-cur') || 'INR'; } catch (e) {}
  if (saved !== 'INR') apply(saved);
})();

// Site search (/search?q=…): brands + categories from meta.json, products from small index files by part-number prefix
(function () {
  const box = document.querySelector('[data-site-search]');
  if (!box) return;
  const base = box.dataset.base, input = box.querySelector('[data-sq]');
  const metaEl = box.querySelector('[data-s-meta]'), prodEl = box.querySelector('[data-s-products]'), status = box.querySelector('[data-s-status]');
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cache = {};
  const getJSON = async (f) => { if (!(f in cache)) { try { cache[f] = await (await fetch(base + f + '.json')).json(); } catch (e) { cache[f] = []; } } return cache[f]; };
  let meta = null, seq = 0, cms = null;
  async function run(q) {
    const my = ++seq; q = q.trim();
    history.replaceState(null, '', q ? '?q=' + encodeURIComponent(q) : location.pathname);
    if (!q) { metaEl.innerHTML = prodEl.innerHTML = status.textContent = ''; return; }
    meta = meta || await getJSON('meta');
    // products added in the CMS: one small file made at build time (layouts/search.html), same rows as the shards
    cms = cms || await fetch(box.dataset.cms).then((r) => r.json()).catch(() => []);
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    // a word that is a brand name filters products by that brand
    let brandFilter = null, partWords = [];
    for (const w of words) { const own = cms.find((r) => norm(r[1]) === norm(w)); const b = meta.brands.find((x) => norm(x[0]) === norm(w)) || (own && [own[1], '', 0]); if (b && !brandFilter) brandFilter = b; else partWords.push(w); }
    const nq = norm(q);
    const brands = meta.brands.filter((b) => norm(b[0]).includes(nq) || (brandFilter && norm(b[0]) === norm(brandFilter[0]))).slice(0, 8);
    const cats = meta.categories.filter((c) => words.every((w) => c[0].toLowerCase().includes(w))).slice(0, 8);
    let html = '';
    if (brands.length) html += '<div class="sg"><h3>Brands</h3><div class="chip-list">' + brands.map((b) => `<a class="chip" href="/brand/${esc(b[1])}">${esc(b[0])}${b[2] ? ` <span class="muted">${b[2].toLocaleString('en-IN')}</span>` : ''}</a>`).join('') + '</div></div>';
    if (cats.length) html += '<div class="sg"><h3>Categories</h3><div class="chip-list">' + cats.map((c) => `<a class="chip" href="${esc(c[1])}">${esc(c[0])}${c[2] ? ` <span class="muted">· ${esc(c[2])}</span>` : ''}</a>`).join('') + '</div></div>';
    metaEl.innerHTML = html;
    // products: by part number prefix (2–3 characters pick the index file)
    const part = norm(partWords.join(''));
    let rows = [], short = false;
    if (part.length >= 1) {
      // 1 character (e.g. part number "6"): the index file <c>_ holds the parts that are exactly that one character.
      // 2 characters in a split prefix: <k2>_ holds the parts that are exactly those two characters.
      const k2 = part.slice(0, 2), isSplit = part.length >= 2 && meta.split.includes(k2);
      const file = part.length === 1 ? part + '_' : isSplit ? (part.length >= 3 ? part.slice(0, 3) : k2 + '_') : k2;
      short = part.length === 1 || (isSplit && part.length === 2);
      const own = new Set(cms.map((r) => r[0]));   // a CMS product replaces the catalog one with the same address
      rows = (await getJSON(file)).filter((r) => !own.has(r[0])).concat(cms);
      rows = rows.filter((r) => norm(r[2]).startsWith(part) && (!brandFilter || norm(r[1]) === norm(brandFilter[0])));
    } else if (brandFilter) {
      if (!brandFilter[1]) { status.textContent = 'Add a part number to search this brand.'; prodEl.innerHTML = ''; return; }
      status.innerHTML = `Open the <a href="/brand/${esc(brandFilter[1])}">${esc(brandFilter[0])} page</a> to browse all its products, or add a part number.`;
      prodEl.innerHTML = ''; return;
    }
    if (my !== seq) return;
    rows.sort((a, b) => a[2].length - b[2].length);
    const shown = rows.slice(0, 100);
    prodEl.innerHTML = shown.length ? '<h3 class="sg-title">Products</h3><ul class="browser-list">' + shown.map((r) =>
      `<li class="browser-item"><a class="browser-name" href="/product/${esc(r[0])}"><strong>${esc(r[1])}</strong> ${esc(r[2])} <span class="muted">· ${esc(r[3])}</span></a>` +
      `<span class="browser-dims">${r[4] ? esc(r[4]) : ''}</span><a class="btn btn-ghost btn-sm" href="${box.dataset.quote}?product=${encodeURIComponent(r[1] + ' ' + r[2])}" rel="nofollow">Get a Quote</a>${aq(r[0], r[1], r[2], 'btn-sm')}</li>`).join('') + '</ul>' : '';
    status.textContent = rows.length ? (rows.length > 100 ? `Showing 100 of ${rows.length.toLocaleString('en-IN')} parts – type more of the part number to narrow down.` : `${rows.length} part${rows.length > 1 ? 's' : ''} found.`)
      : (part.length >= 1 ? 'No part number matches “' + q + '”.' : '');
    if (rows.length && short) status.textContent += ' Type one more character of the part number to see longer part numbers.';
  }
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => run(input.value), 200); });
  box.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); run(input.value); });
  const q0 = new URLSearchParams(location.search).get('q') || '';
  input.value = q0; if (q0) run(q0); input.focus();
})();

// Scroll reveal (IntersectionObserver, no library)
(function () {
  const els = document.querySelectorAll('.reveal');
  if (!els.length) return;
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) { els.forEach((e) => e.classList.add('in')); return; }
  const io = new IntersectionObserver((list) => list.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  els.forEach((e) => io.observe(e));
})();

// ---------- Product page ----------
// Copy part number
document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); } catch (e) {
    const t = document.createElement('textarea'); t.value = b.dataset.copy; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (e2) {} t.remove();
  }
  const s = b.querySelector('span'), old = s.textContent; s.textContent = 'Copied'; b.classList.add('is-done');
  setTimeout(() => { s.textContent = old; b.classList.remove('is-done'); }, 1500);
}));

// Gallery thumbnails (illustration / category photo)
document.querySelectorAll('[data-thumb]').forEach((t) => t.addEventListener('click', () => {
  const g = t.closest('.pd-gallery');
  g.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== t.dataset.thumb));
  g.querySelectorAll('[data-thumb]').forEach((x) => x.classList.toggle('is-on', x === t));
}));

// Quantity stepper → &qty= on every quote link (+ WhatsApp text)
(function () {
  const box = document.querySelector('[data-qty]');
  if (!box) return;
  const input = box.querySelector('[data-qty-input]');
  const get = () => Math.min(999999, Math.max(1, parseInt(input.value, 10) || 1));
  const apply = () => {
    const q = get(); input.value = q;
    document.querySelectorAll('[data-quote]').forEach((a) => (a.href = a.dataset.quote + '&qty=' + q));
    document.querySelectorAll('[data-wa]').forEach((a) => (a.href = a.href.split('?')[0] + '?text=' + encodeURIComponent(a.dataset.wa.replace('{qty}', q))));
  };
  box.querySelector('[data-qty-dec]').addEventListener('click', () => { input.value = get() - 1; apply(); });
  box.querySelector('[data-qty-inc]').addEventListener('click', () => { input.value = get() + 1; apply(); });
  input.addEventListener('change', apply);
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, ''); });
  apply();
})();

// "+N more sizes"
document.querySelectorAll('[data-more-toggle]').forEach((b) => b.addEventListener('click', () => {
  const more = document.getElementById(b.getAttribute('aria-controls'));
  const open = more.hidden; more.hidden = !open; b.setAttribute('aria-expanded', String(open));
  b.textContent = open ? 'Show fewer' : b.dataset.label;
}));
document.querySelectorAll('[data-more-toggle]').forEach((b) => (b.dataset.label = b.textContent));

// Sticky bottom bar (once the buy row has scrolled out of view) + tab bar scroll-spy
(function () {
  const bar = document.querySelector('[data-bar]'), buy = document.querySelector('[data-buyrow]');
  if (bar && buy) {
    let on = null, raf;
    const check = () => {
      const show = buy.getBoundingClientRect().bottom < 0;   // buy row has scrolled up out of view
      if (show === on) return; on = show;
      bar.classList.toggle('is-on', show); bar.setAttribute('aria-hidden', String(!show));
      bar.querySelectorAll('a').forEach((a) => (a.tabIndex = show ? 0 : -1));
    };
    addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(check); }, { passive: true });
    addEventListener('resize', check); check();
  }
  const tabs = document.querySelector('[data-tabs]');
  if (tabs) {
    // active tab = the last section whose top has passed just under the sticky header + tab bar
    const links = [...tabs.querySelectorAll('a')];
    const secs = links.map((a) => [a, document.querySelector(a.getAttribute('href'))]).filter((x) => x[1]);
    let raf;
    const spy = () => {
      const line = tabs.getBoundingClientRect().bottom + 24;
      let cur = secs[0];
      secs.forEach((x) => { if (x[1].getBoundingClientRect().top <= line) cur = x; });
      links.forEach((a) => a.classList.toggle('is-on', a === cur[0]));
    };
    addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(spy); }, { passive: true });
    addEventListener('resize', spy); spy();
  }
})();

// Carousels: [data-carousel] > [data-track] (scroll-snap), [data-prev] [data-next]; "Page X of Y" in the section header [data-cpage]
document.querySelectorAll('[data-carousel]').forEach((car) => {
  const track = car.querySelector('[data-track]'), prev = car.querySelector('[data-prev]'), next = car.querySelector('[data-next]');
  const label = car.closest('section')?.querySelector('[data-cpage]');
  const geom = () => {
    const items = track.children, n = items.length;
    const step = n > 1 ? items[1].offsetLeft - items[0].offsetLeft : track.clientWidth;
    // cards per page comes from the CSS (--per: 5 / 3 / 1.6), not from the width, so showing/hiding the arrows can't change the layout
    const per = Math.max(1, Math.floor(parseFloat(getComputedStyle(car).getPropertyValue('--per')) || 1));
    return { n, per, pages: Math.max(1, Math.ceil(n / per)), step };
  };
  const update = () => {
    const g = geom(), max = track.scrollWidth - track.clientWidth - 1;
    car.classList.toggle('no-nav', g.pages < 2);
    prev.disabled = track.scrollLeft <= 1; next.disabled = track.scrollLeft >= max;
    if (label) {
      const page = track.scrollLeft >= max ? g.pages : Math.min(g.pages, Math.round(track.scrollLeft / (g.step * g.per)) + 1);
      label.textContent = g.pages > 1 ? `Page ${page} of ${g.pages}` : '';
    }
  };
  const go = (dir) => { const g = geom(); track.scrollBy({ left: dir * g.step * g.per, behavior: 'smooth' }); };
  prev.addEventListener('click', () => go(-1)); next.addEventListener('click', () => go(1));
  let raf; track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }, { passive: true });
  addEventListener('resize', update); update();
});
