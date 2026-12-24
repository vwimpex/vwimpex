// Quote list ("cart"): clients add products with "Add to quote" and send the whole list from /getQuote.
// Storage: localStorage "vw_quote_list" (in-memory fallback when the browser blocks storage), max 100 items, synced across tabs.
// Item = { id, part_no, brand, url, qty, added_at }. Buttons are plain static HTML: <button data-aq data-id data-part data-brand data-url>.
const KEY = 'vw_quote_list', SENT = 'vw_quote_sent', MAX = 100, QMAX = 99999;
let mem = [], useMem = false;

const clampQty = (n) => { n = parseInt(n, 10); return Number.isFinite(n) ? Math.min(QMAX, Math.max(1, n)) : 1; };
const valid = (i) => i && typeof i.id === 'string' && i.id && typeof i.part_no === 'string' && i.part_no;
export function getList() {
  if (useMem) return mem.slice();
  try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a.filter(valid).slice(0, MAX) : []; } catch (e) { useMem = true; return mem.slice(); }
}
function save(list) {
  mem = list.slice();
  if (!useMem) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { useMem = true; } }
  window.dispatchEvent(new CustomEvent('vwql'));
}
export const count = () => getList().length;
export const has = (id) => getList().some((i) => i.id === id);
export function add({ id, part_no, brand = '', url = '', qty = 1 }) {
  const list = getList(), q = clampQty(qty);
  const ex = list.find((i) => i.id === id);
  if (ex) { ex.qty = clampQty(ex.qty + q); save(list); return { status: 'updated', item: ex, n: list.length }; }   // same product again: quantity goes up, no duplicate row
  if (list.length >= MAX) return { status: 'full', n: list.length };
  const item = { id, part_no: String(part_no).slice(0, 200), brand: String(brand).slice(0, 100), url: String(url).slice(0, 300), qty: q, added_at: Date.now() };
  list.push(item); save(list); return { status: 'added', item, n: list.length };
}
export function setQty(id, qty) { const list = getList(), i = list.find((x) => x.id === id); if (i) { i.qty = clampQty(qty); save(list); } }
export function remove(id) { save(getList().filter((i) => i.id !== id)); }
export function clear() { save([]); }
export const total = (list = getList()) => list.reduce((s, i) => s + i.qty, 0);
export const itemsText = (list = getList()) => list.map((i, n) => `${n + 1}. ${i.part_no} | ${i.brand || '-'} | Qty ${i.qty}`).join('\n');
export const summary = (list = getList()) => (list.length ? list[0].part_no + (list.length > 1 ? ` (+${list.length - 1} more)` : '') : '');
export const itemsJson = (list = getList()) => list.map((i) => ({ part_no: i.part_no, brand: i.brand, qty: i.qty, url: i.url }));

// "Add to quote" button as an HTML string, for cards rendered by JS (same markup as the static one in the Hugo templates)
const escA = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const aqButton = (slug, brand, part, cls = '') => `<button type="button" class="btn btn-accent aq ${cls}" data-aq data-id="${escA(slug)}" data-part="${escA(part)}" data-brand="${escA(brand)}" data-url="/product/${escA(slug)}" aria-pressed="false"><span class="aq-t">Add to quote</span></button>`;

// ---------- buttons injected into existing HTML (no per-product template output: the 239k product pages stay untouched) ----------
const slugOf = (href) => { try { return decodeURIComponent(new URL(href, location.href).pathname.replace(/\/+$/, '').replace(/\.html$/, '').split('/').pop()); } catch (e) { return ''; } };
function mkBtn(slug, brand, part, url, cls) {
  const t = document.createElement('template'); t.innerHTML = aqButton(slug, brand, part, cls);
  const b = t.content.firstChild; b.dataset.url = url; return b;
}
function decorate(root = document) {
  // listing / search / brand cards: <article class="pcard"> … <h3><a href="/product/slug">BRAND - PART | type | dims</a></h3> … <a class="btn …">Get A Quote</a>
  root.querySelectorAll('.pcard:not([data-aq-done])').forEach((card) => {
    card.dataset.aqDone = '1';
    if (card.querySelector('[data-aq]')) return;
    const a = card.querySelector('h3 a[href*="/product/"]'), cta = card.querySelector('.pcard-body > a.btn');
    if (!a || !cta) return;
    const slug = slugOf(a.href); if (!slug) return;
    const m = a.textContent.trim().match(/^(.*?) - (.*?)(?: \| .*)?$/);
    const brand = m ? m[1].trim() : '', part = m ? m[2].trim() : a.textContent.trim();
    const wrap = document.createElement('div'); wrap.className = 'pcard-act';
    cta.replaceWith(wrap); wrap.append(cta, mkBtn(slug, brand, part, new URL(a.href, location.href).pathname, ''));
  });
  // product page: next to the big "Get a Quote" button (brand + part from the page title block)
  const q = root.querySelector && root.querySelector('.pd-buy a.pd-quote');
  if (q && !q.parentElement.querySelector('[data-aq]')) {
    const part = document.querySelector('.pd-title span')?.textContent.trim() || '', brand = (document.querySelector('.pd-title')?.firstChild?.textContent || '').trim();
    const slug = slugOf(location.pathname); if (!slug || !part) return;
    const b = mkBtn(slug, brand, part, location.pathname, 'btn-lg'); b.dataset.qtyFrom = '[data-qty-input]';
    q.after(b);
  }
}

// ---------- UI: buttons, badge, toast ----------
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
let toastEl, toastT;
function toast(msg, bad) {
  if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'ql-toast'; toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite'); document.body.appendChild(toastEl); }
  toastEl.textContent = msg; toastEl.classList.toggle('is-bad', !!bad); toastEl.classList.add('is-on');
  clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('is-on'), 2600);
}
function refreshUi() {
  const list = getList(), ids = new Set(list.map((i) => i.id)), n = list.length;
  $$('[data-ql-count]').forEach((b) => { const w = n > 99 ? '99+' : String(n); if (b.textContent !== w) b.textContent = w; b.hidden = n === 0; });
  $$('[data-ql-link]').forEach((a) => a.setAttribute('aria-label', `Quote list, ${n} ${n === 1 ? 'item' : 'items'}`));
  $$('[data-aq]').forEach((b) => {
    const on = ids.has(b.dataset.id), t = b.querySelector('.aq-t');
    b.classList.toggle('is-added', on); b.setAttribute('aria-pressed', String(on));
    if (t) { if (!b.dataset.label) b.dataset.label = t.textContent; const w = on ? 'In quote list ✓' : b.dataset.label; if (t.textContent !== w) t.textContent = w; }   // only when it changes: no mutation loop with the observer
  });
}
let raf;
const refreshSoon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { decorate(); refreshUi(); }); };

export function initQuoteList() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-aq]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();                       // never follows the card link
    const qs = b.dataset.qtyFrom && document.querySelector(b.dataset.qtyFrom);
    const r = add({ id: b.dataset.id, part_no: b.dataset.part, brand: b.dataset.brand, url: b.dataset.url, qty: qs ? qs.value : 1 });
    if (r.status === 'full') return toast(`Your quote list is full (max ${MAX} products). Please send this list first.`, true);
    toast(r.status === 'added' ? `Added to quote list (${r.n})` : `Already in your quote list: quantity is now ${r.item.qty}`);
  });
  window.addEventListener('vwql', refreshUi);
  window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { useMem = false; window.dispatchEvent(new CustomEvent('vwql')); } });   // other tab changed the list
  window.addEventListener('pageshow', refreshUi);
  // cards rendered later by JS (product lists, search): mark their buttons too
  new MutationObserver((m) => { if (m.some((x) => x.addedNodes.length)) refreshSoon(); }).observe(document.body, { childList: true, subtree: true });
  decorate(); refreshUi();
}

// ---------- /getQuote: the list editor + hidden form fields ----------
export function initQuotePage() {
  const form = document.querySelector('form[name="quote"]'), box = document.querySelector('[data-ql-box]');
  if (!form || !box) return;
  try { sessionStorage.removeItem(SENT); } catch (e) {}
  const ul = box.querySelector('[data-ql-items]'), err = box.querySelector('[data-ql-error]'), head = box.querySelector('[data-ql-head]');
  const f = (n) => form.elements[n], prodRow = f('product_name')?.closest('.form-row');
  const say = (m) => { err.textContent = m || ''; err.hidden = !m; };
  const el = (tag, cls, txt) => { const x = document.createElement(tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; };

  function sync(list) {   // hidden fields Netlify / admin read; the old single-product fields follow the list so old admin views keep working
    f('items').value = itemsText(list); f('items_json').value = JSON.stringify(itemsJson(list));
    if (list.length) { f('product_name').value = summary(list); f('quantity').value = String(total(list)); }
  }
  function render() {
    const list = getList(); say('');
    ul.textContent = '';
    list.forEach((it) => {
      const li = el('li', 'ql-item'), main = el('div', 'ql-main');
      const name = it.url ? el('a', 'ql-name', it.part_no) : el('strong', 'ql-name', it.part_no); if (it.url) name.href = it.url;
      main.append(name, el('small', 'ql-brand', it.brand || ''));
      const q = el('input', 'ql-qty'); q.type = 'number'; q.min = '1'; q.max = String(QMAX); q.step = '1'; q.inputMode = 'numeric'; q.value = it.qty; q.setAttribute('aria-label', `Quantity for ${it.part_no}`);
      q.addEventListener('change', () => { const v = Number(q.value); if (!Number.isInteger(v) || v < 1 || v > QMAX) { q.value = it.qty; say(`Quantity must be a whole number from 1 to ${QMAX.toLocaleString('en-IN')}.`); } else setQty(it.id, v); });
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); q.blur(); } });
      const x = el('button', 'ql-x', '×'); x.type = 'button'; x.setAttribute('aria-label', `Remove ${it.part_no}`); x.addEventListener('click', () => remove(it.id));
      li.append(main, q, x); ul.appendChild(li);
    });
    box.classList.toggle('has-items', list.length > 0);
    head.hidden = !list.length;
    box.querySelector('[data-ql-n]').textContent = list.length ? `(${list.length})` : '';
    if (prodRow) { prodRow.hidden = list.length > 0; f('product_name').required = f('quantity').required = !list.length; }   // old single-product row only when the list is empty
    sync(list);
  }
  window.addEventListener('vwql', render);

  box.querySelector('[data-ql-clear]').addEventListener('click', () => { if (confirm('Remove all products from your quote list?')) clear(); });
  const pIn = box.querySelector('[data-ql-part]'), qIn = box.querySelector('[data-ql-addqty]');
  const addRow = () => {
    const part = pIn.value.trim(), q = Number(qIn.value);
    if (!part) { say('Enter a part number or product name.'); return pIn.focus(); }
    if (!Number.isInteger(q) || q < 1 || q > QMAX) { say(`Quantity must be a whole number from 1 to ${QMAX.toLocaleString('en-IN')}.`); return qIn.focus(); }
    const r = add({ id: 'manual:' + part.toLowerCase().replace(/\s+/g, ' '), part_no: part, qty: q });
    if (r.status === 'full') return say(`Your quote list is full (max ${MAX} products).`);
    pIn.value = ''; qIn.value = '1'; pIn.focus();
  };
  box.querySelector('[data-ql-add]').addEventListener('click', addRow);
  [pIn, qIn].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addRow(); } }));

  // runs BEFORE the busy-button handler (registered later, same capture phase): a bad list stops the submit and the button never goes busy
  form.addEventListener('submit', (e) => {
    const list = getList();
    if (list.length) {
      let bad = '';
      if (list.length > MAX) bad = `A quote can have at most ${MAX} products.`;
      else if (list.some((i) => !Number.isInteger(i.qty) || i.qty < 1 || i.qty > QMAX)) bad = `Every quantity must be a whole number from 1 to ${QMAX.toLocaleString('en-IN')}.`;
      if (bad) { e.preventDefault(); e.stopImmediatePropagation(); say(bad); box.scrollIntoView({ block: 'center' }); return; }
    }
    sync(list);
    try { sessionStorage.setItem(SENT, JSON.stringify({ t: Date.now(), items: list })); } catch (x) {}   // thank-you page clears the list only if this exists
  }, true);
  render();
}

// ---------- /thank-you after a quote: clear the list (only now) and show what was sent ----------
export function initThankYou() {
  if (!/\/thank-you\/?$/.test(location.pathname)) return;
  let s; try { s = JSON.parse(sessionStorage.getItem(SENT) || 'null'); sessionStorage.removeItem(SENT); } catch (e) {}
  if (!s || Date.now() - s.t > 30 * 60 * 1000) return;
  if (s.items && s.items.length) clear();
  if (!s.items || !s.items.length) return;
  const host = document.querySelector('main .prose') || document.querySelector('main'); if (!host) return;
  const sec = document.createElement('section'); sec.className = 'ql-sent';
  const h = document.createElement('h2'); h.textContent = `Your quote request (${s.items.length} ${s.items.length === 1 ? 'product' : 'products'})`;
  const ol = document.createElement('ol');
  s.items.forEach((i) => { const li = document.createElement('li'); li.textContent = `${i.part_no}${i.brand ? ' · ' + i.brand : ''} × ${i.qty}`; ol.appendChild(li); });
  sec.append(h, ol); host.appendChild(sec);
}
