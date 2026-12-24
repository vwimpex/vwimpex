/* Bulk Upload page: the six screens. Logic is in core.js, writing in publish.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('en-IN');
  const isLocalHost = ['localhost', '127.0.0.1'].includes(location.hostname);
  const json = async (url) => {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`Could not load ${url} (${r.status}). It is made when the site is built (scripts/build_bulk_index.py).`);
    return r.json();
  };

  let RULES, B, backend, local = false, S = null;   // S = the current sheet

  function show(id, step) {
    for (const x of ['s-wait', 's-login', 's-upload', 's-preview', 's-publish', 's-done']) $(x).hidden = x !== id;
    setStep(step);
  }
  const setStep = (n) => [...$('steps').children].forEach((li, i) => li.classList.toggle('on', i + 1 === n));

  function branchName() { return ($('branch').value || RULES.branch).trim(); }
  function makeBackend() {
    if (local) return backend;
    return VWPublish.gateway({ branch: branchName(), baseBranch: RULES.branch, token: () => netlifyIdentity.currentUser().jwt() });
  }

  async function start() {
    RULES = await json('/admin/bulk/rules.json');
    B = VWBulk.create(RULES, XLSX, jsyaml);
    try { $('branch').value = localStorage.getItem('vw-bulk-branch') || RULES.branch; } catch (e) { $('branch').value = RULES.branch; }
    if (isLocalHost) {
      try {
        const l = VWPublish.local();
        await l.ping();
        backend = l; local = true;
        $('mode').hidden = false;
        $('mode').textContent = 'Local mode: decap-server is running, so Publish writes files into the folder on this computer. Nothing goes to GitHub.';
        $('branch-row').hidden = true;
        return show('s-upload', 1);
      } catch (e) { /* no decap-server: normal login */ }
    }
    if (!window.netlifyIdentity) throw new Error('The Netlify login script did not load. Check the internet connection and reload.');
    const signedIn = (user) => (user ? show('s-upload', 1) : show('s-login', 0));
    netlifyIdentity.on('init', signedIn);
    netlifyIdentity.on('login', (u) => { netlifyIdentity.close(); signedIn(u); });
    netlifyIdentity.on('logout', () => { restart(); show('s-login', 0); });
    netlifyIdentity.init();
  }

  function restart() {
    S = null;
    $('file').value = ''; $('upload-msg').textContent = ''; $('upload-msg').className = 'vwb-msg';
    if ($('check').open) $('check').close();
    show('s-upload', 1);
  }

  // ---------- 1. upload ----------
  async function load(file) {
    if (!file) return;
    const msg = $('upload-msg');
    msg.className = 'vwb-msg'; msg.textContent = 'Reading the file…';
    try {
      if (file.size > RULES.maxBytes) throw new Error(`The file is ${(file.size / 1048576).toFixed(1)} MB; the limit is ${RULES.maxBytes / 1048576} MB.`);
      const parsed = B.parse(file.name, new Uint8Array(await file.arrayBuffer()));
      msg.textContent = `Checking ${nf.format(parsed.data.length)} rows against the site…`;
      const meta = await json('/admin/bulk/site-index/meta.json');
      const site = B.siteFrom(meta);
      await Promise.all(B.brandsNeeded(site, parsed).map(async (k) => B.addBrand(site, k, await json(`/admin/bulk/site-index/brand/${k}.json`))));
      // products saved since the index was built (e.g. a publish a minute ago)
      const api = makeBackend();
      const existing = await api.listProducts();
      const fresh = [...existing].filter((s) => !site.cms.has(s));
      for (let i = 0; i < fresh.length; i += 6) {
        msg.textContent = `Reading new products ${i + 1} of ${fresh.length}…`;
        await Promise.all(fresh.slice(i, i + 6).map(async (slug) => {
          const src = await api.read(`content/product/${slug}.md`);
          if (src != null) B.addCms(site, slug, B.readMarkdown(src).fm);
        }));
      }
      B.dropStale(site, existing);
      S = { name: file.name, parsed, site, meta, parents: {}, approved: [], picked: new Set(), page: 0, existing };
      msg.textContent = '';
      recheck();
      $('check').showModal();
      setStep(2);
    } catch (e) {
      msg.className = 'vwb-msg vwb-bad';
      msg.textContent = (e.refused ? 'File refused: ' : '') + e.message;
      $('file').value = '';
    }
  }

  // ---------- 2. check popup ----------
  function recheck() {
    S.result = B.check(S.parsed, S.site, S.parents);
    const { counts, rows, file, subs } = S.result;
    // a new sub-category is listed once (the box at the top), not as a note on every row
    const perRow = rows.reduce((n, r) => n + r.found.filter((f) => f.code === 'new_subcategory').length, 0);
    $('check-sum').textContent = `${S.name}: ${nf.format(rows.length)} rows · ${counts.ERROR} errors · ${counts.WARNING} warnings · ${counts.NOTE - perRow + subs.length} notes` + (counts.ERROR ? '. Fix the errors in the sheet and upload it again.' : '');
    const all = [...file.map((f) => ({ ...f, row: null })), ...rows.flatMap((r) => r.found.filter((f) => f.code !== 'new_subcategory').map((f) => ({ ...f, row: r.row })))];
    let html = '';
    if (subs.length) {
      html += '<div class="vwb-group vwb-NOTE"><h3>New sub-categories: choose the parent category</h3><ul>' + subs.map((g) =>
        `<li><b>${esc(g.name)}</b> (row ${g.rows.slice(0, 20).join(', ')}${g.rows.length > 20 ? '…' : ''}) under <select data-group="${esc(g.key)}" aria-label="Parent category of ${esc(g.name)}">` +
        S.site.cats.map((c) => `<option value="${esc(c.slug)}"${c.slug === g.parent ? ' selected' : ''}>${esc(c.name)}</option>`).join('') + '</select></li>').join('') + '</ul></div>';
    }
    for (const [level, title] of [['ERROR', 'Errors'], ['WARNING', 'Warnings'], ['NOTE', 'Notes']]) {
      const list = all.filter((f) => f.level === level);
      if (!list.length) continue;
      const by = new Map();   // same message on many rows = one line
      for (const f of list) { if (!by.has(f.message)) by.set(f.message, []); if (f.row) by.get(f.message).push(f.row); }
      const lines = [...by];
      html += `<div class="vwb-group vwb-${level}"><h3>${title} (${list.length})</h3><ul>` + lines.slice(0, 100).map(([m, r]) =>
        `<li>${r.length ? `<b>Row ${r.slice(0, 20).join(', ')}${r.length > 20 ? ` and ${r.length - 20} more` : ''}:</b> ` : ''}${esc(m)}</li>`).join('') +
        (lines.length > 100 ? `<li>…and ${lines.length - 100} more lines (see the error report)</li>` : '') + '</ul></div>';
    }
    $('check-body').innerHTML = html || '<p>No problems found.</p>';
    $('b-continue').disabled = counts.ERROR > 0 || !rows.length;
  }

  function report() {
    const { rows, file } = S.result;
    const list = [['Row', 'Level', 'Column', 'Problem', 'Suggested fix']];
    for (const f of file) list.push(['', f.level, B.FIELDS[f.field] ? B.FIELDS[f.field].label : '', f.message, '']);
    for (const g of S.result.subs) list.push(['', 'NOTE', B.FIELDS.sub.label, `New sub-category "${g.name}" (${g.rows.length} rows)`, '']);
    for (const r of rows) {
      for (const f of r.found) if (f.code !== 'new_subcategory') list.push([r.row, f.level, B.FIELDS[f.field] ? B.FIELDS[f.field].label : '', f.message, '']);
      if (r.sugg.length) list.push([r.row, 'FIX', '', '', r.sugg.join('; ')]);
    }
    const wb = XLSX.utils.book_new();
    const a = XLSX.utils.aoa_to_sheet(list);
    a['!cols'] = [{ wch: 6 }, { wch: 10 }, { wch: 18 }, { wch: 70 }, { wch: 60 }];
    XLSX.utils.book_append_sheet(wb, a, 'Problems');
    const byRow = new Map(rows.map((r) => [r.row, r.found.filter((f) => f.code !== 'new_subcategory').map((f) => `${f.level}: ${f.message}`).join('\n')]));
    const width = S.parsed.rows.reduce((m, r) => Math.max(m, (r || []).length), 0);
    const copy = S.parsed.rows.map((r, i) => {
      const out = Array.from({ length: width }, (_, c) => (r && r[c] != null ? r[c] : ''));
      out.push(i === S.parsed.head ? 'Problems' : byRow.get(i + 1) || '');
      return out;
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(copy), 'Your file');
    XLSX.writeFile(wb, S.name.replace(/\.\w+$/, '') + '-report.xlsx');
  }

  // ---------- 3 + 4. preview and approve ----------
  const catName = (slug) => (S.site.cats.find((c) => c.slug === slug) || {}).name || slug;
  const items = () => S.result.rows.filter((r) => r.status !== 'error');

  /** ID × OD × W, only the parts that exist; mm once at the end (inch values keep their own unit) */
  function sizeText(rec) {
    const v = [rec.di, rec.do, rec.w].filter(Boolean);
    if (!v.length) return '';
    return v.every((x) => x.endsWith(' mm')) ? v.map((x) => x.slice(0, -3)).join(' × ') + ' mm' : v.join(' × ');
  }

  function preview() {
    const rows = S.result.rows, per = RULES.pageSize, pages = Math.max(1, Math.ceil(rows.length / per));
    S.page = Math.min(Math.max(S.page, 0), pages - 1);
    const page = rows.slice(S.page * per, (S.page + 1) * per);
    const n = (st) => rows.filter((r) => r.status === st).length;
    $('preview-sum').textContent = `${nf.format(n('new'))} new · ${nf.format(n('update'))} update · ${nf.format(n('error'))} error`;
    $('rows').innerHTML = page.map((r) => `<tr>
      <td>${r.status === 'error' ? '' : `<input type="checkbox" data-pick="${r.row}"${S.picked.has(r.row) ? ' checked' : ''} aria-label="Select row ${r.row}">`}</td>
      <td>${r.row}</td><td><span class="vwb-chip vwb-${r.status}">${r.status}</span></td><td>${esc(r.rec.brand)}</td><td>${esc(r.rec.part)}</td>
      <td>${esc(catName(r.rec.cat))} / ${esc(r.rec.subName)}</td><td class="vwb-size">${esc(sizeText(r.rec)) || '—'}</td><td>${r.rec.price ? '₹' + nf.format(r.rec.price) : '—'}</td>
      <td><button type="button" class="vwb-link" data-one="${r.row}">Preview</button></td></tr>`).join('');
    const selectable = page.filter((r) => r.status !== 'error');
    $('pick-page').checked = selectable.length > 0 && selectable.every((r) => S.picked.has(r.row));
    $('pager').innerHTML = pages > 1 ? `<button type="button" class="vwdt-btn ghost" data-page="-1"${S.page ? '' : ' disabled'}>‹ Previous</button><span>Page ${S.page + 1} of ${pages}</span><button type="button" class="vwdt-btn ghost" data-page="1"${S.page < pages - 1 ? '' : ' disabled'}>Next ›</button>` : '';
    $('b-approve-sel').textContent = `Approve selected (${S.picked.size})`;
    $('b-approve-sel').disabled = !S.picked.size;
    $('b-approve-all').textContent = `Approve all (${items().length})`;
    $('b-approve-all').disabled = !items().length;
  }

  const catalogRecord = async (slug) => {
    const r = await fetch(`/pdata/${B.pdataShard(slug)}.json`, { cache: 'no-store' });
    return r.ok ? (await r.json())[slug] || null : null;
  };

  async function openOne(row) {
    const r = S.result.rows.find((x) => x.row === row);
    $('one-body').innerHTML = '<p>Loading…</p>';
    $('one').showModal();
    let base = null, note = '';
    try {
      if (r.status === 'update') {
        if (S.existing.has(r.slug)) base = B.readMarkdown(await makeBackend().read(`content/product/${r.slug}.md`)).fm;
        else { const p = await catalogRecord(r.slug); if (p) base = B.fromCatalog(p); else note = 'The current values could not be loaded.'; }
      }
    } catch (e) { note = e.message; }
    const fm = r.status === 'error' ? { ...r.rec, name: r.rec.name || `${r.rec.brand} ${r.rec.part}` } : B.front(r.rec, r.slug, base);
    const rec = r.status === 'error' ? { ...r.rec, name: r.rec.name || `${r.rec.brand} ${r.rec.part}` } : B.front(r.rec, r.slug, base);
    const cat = S.site.cats.find((c) => c.slug === rec.cat);
    const known = cat && cat.subs.find((x) => x[0] === rec.sub);
    const group = S.result.subs.find((g) => g.key === r.group);
    const { bearingSvg } = await import('/admin/bulk/site-index/bearing-ill.js');
    const html = VWProductPreview({ p: rec, catName: catName(rec.cat), subTitle: (known && known[1]) || (group && group.name) || rec.subName || '', meta: S.meta, bearingSvg });
    $('one-body').innerHTML = `<p class="vwb-onehead"><span class="vwb-chip vwb-${r.status}">${r.status}</span> <span id="one-title">${r.slug ? '/product/' + esc(r.slug) : ''}</span> <span class="vwd-muted">${esc(note)}</span></p>`;
    const frame = document.createElement('iframe');
    frame.title = 'Product page preview';
    frame.className = 'vwb-frame';
    frame.setAttribute('sandbox', 'allow-same-origin');   // no scripts, no navigation away
    frame.srcdoc = html;
    $('one-body').append(frame);
  }

  // ---------- 5. publish ----------
  async function approve(list) {
    S.approved = list;
    show('s-publish', 4);
    await capacity();
  }

  async function capacity() {
    const msg = $('publish-msg'), block = $('block'), btn = $('b-publish');
    btn.disabled = true; block.hidden = true; msg.textContent = 'Counting the CMS products…'; $('facts').innerHTML = '';
    try {
      const existing = await makeBackend().listProducts();
      const add = S.approved.filter((r) => !existing.has(r.slug)).length;
      const free = Math.max(0, RULES.maxCmsProducts - existing.size);
      const subs = S.result.subs.filter((g) => !g.exists && S.approved.some((r) => r.group === g.key));
      $('facts').innerHTML = [
        ['Approved products', nf.format(S.approved.length)],
        ['CMS products now', nf.format(existing.size)],
        ['Safe limit', nf.format(RULES.maxCmsProducts)],
        ['Room left', nf.format(free)],
        ['This sheet adds', nf.format(add)],
        ['New sub-categories', subs.map((g) => `${g.name} (in ${catName(g.parent)})`).join(', ') || 'none'],
        ['Commits', String(Math.ceil(S.approved.length / RULES.commitSize))],
      ].map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
      msg.textContent = '';
      if (add > free) {
        block.hidden = false;
        block.textContent = `Cannot publish: this sheet adds ${nf.format(add)} products but there is room for only ${nf.format(free)} (safe limit ${nf.format(RULES.maxCmsProducts)} CMS products, because the Netlify test site cannot build more). Approve fewer rows, or remove products in Manage Products.`;
      } else btn.disabled = false;
      setStep(5);
    } catch (e) { msg.textContent = ''; block.hidden = false; block.textContent = e.message; }
  }

  async function publish() {
    const msg = $('publish-msg'), block = $('block');
    if (!local && !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branchName())) { block.hidden = false; block.textContent = 'That is not a valid branch name.'; return; }
    try { localStorage.setItem('vw-bulk-branch', branchName()); } catch (e) {}
    block.hidden = true; $('b-publish').disabled = true; $('b-back').disabled = true;
    const warn = (e) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    try {
      const api = makeBackend();
      const out = await VWPublish.publish({ B, rules: RULES, backend: api, items: S.approved, subs: S.result.subs, site: S.site, fileName: S.name, catalogRecord, progress: (t) => { msg.textContent = t; } });
      msg.textContent = '';
      $('done-sum').textContent = `${nf.format(out.products.length)} products published: ${nf.format(out.created)} new, ${nf.format(out.updated)} updated` +
        (out.brands.length ? ` · ${out.brands.length} new brand(s)` : '') + (out.categories.length ? ' · sub-category added' : '');
      $('done-note').textContent = local
        ? 'Files were written to the folder on this computer. hugo server shows them after it has rebuilt (this can take a few minutes).'
        : `Committed to branch "${api.branch}". Netlify now rebuilds the site; the new pages appear when that build finishes (about 10 minutes or more).` + (api.branch !== RULES.branch ? ' Open the branch deploy to check them. Manage Products shows the main branch only.' : '');
      const origin = !local && api.branch !== RULES.branch ? null : '';
      $('done-links').innerHTML = out.products.slice(0, 200).map((p) => {
        const slug = p.fm.slug, edit = `/admin/#/collections/products/entries/${encodeURIComponent(slug)}`;
        return origin === null ? `<li>/product/${esc(slug)}</li>` : `<li><a href="/product/${esc(slug)}" target="_blank" rel="noopener">${esc(p.fm.title)}</a> · <a href="${edit}" target="_blank" rel="noopener">edit</a></li>`;
      }).join('') + (out.products.length > 200 ? `<li>…and ${nf.format(out.products.length - 200)} more</li>` : '');
      show('s-done', 6);
    } catch (e) {
      msg.textContent = '';
      block.hidden = false; block.textContent = e.message + (e.status === 422 ? ' Someone else saved at the same time: press Publish again.' : '');
      $('b-publish').disabled = false;
    } finally {
      $('b-back').disabled = false;
      window.removeEventListener('beforeunload', warn);
    }
  }

  // ---------- events ----------
  $('b-login').addEventListener('click', () => netlifyIdentity.open('login'));
  $('file').addEventListener('change', (e) => load(e.target.files[0]));
  $('drop').addEventListener('dragover', (e) => e.preventDefault());
  $('drop').addEventListener('drop', (e) => { e.preventDefault(); load(e.dataTransfer.files[0]); });
  document.querySelectorAll('[data-restart]').forEach((b) => b.addEventListener('click', restart));
  $('check').addEventListener('cancel', (e) => { e.preventDefault(); restart(); });
  $('check-body').addEventListener('change', (e) => {
    const g = e.target.dataset.group;
    if (g) { S.parents[g] = e.target.value; recheck(); }
  });
  $('b-report').addEventListener('click', report);
  $('b-continue').addEventListener('click', () => { $('check').close(); S.picked = new Set(); S.page = 0; show('s-preview', 3); preview(); });
  $('b-recheck').addEventListener('click', () => { $('check').showModal(); setStep(2); });
  $('rows').addEventListener('change', (e) => {
    const row = +e.target.dataset.pick;
    if (!row) return;
    S.picked[e.target.checked ? 'add' : 'delete'](row);
    setStep(4);
    preview();
  });
  $('rows').addEventListener('click', (e) => { const row = +e.target.dataset.one; if (row) openOne(row); });
  $('pick-page').addEventListener('change', (e) => {
    const per = RULES.pageSize;
    for (const r of S.result.rows.slice(S.page * per, (S.page + 1) * per)) if (r.status !== 'error') S.picked[e.target.checked ? 'add' : 'delete'](r.row);
    preview();
  });
  $('pager').addEventListener('click', (e) => { const d = +e.target.dataset.page; if (d) { S.page += d; preview(); } });
  $('b-approve-all').addEventListener('click', () => approve(items()));
  $('b-approve-sel').addEventListener('click', () => approve(items().filter((r) => S.picked.has(r.row))));
  $('b-back').addEventListener('click', () => { show('s-preview', 3); preview(); });
  $('b-publish').addEventListener('click', publish);
  $('branch').addEventListener('change', capacity);
  $('b-close').addEventListener('click', () => $('one').close());

  start().catch((e) => { $('s-wait').hidden = false; $('s-wait').innerHTML = `<p class="vwb-msg vwb-bad">${esc(e.message)}</p>`; });
})();
