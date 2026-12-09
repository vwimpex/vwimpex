/* Admin data tabs: Quotes / Contact messages / Customers. Data comes from the Netlify Function /.netlify/functions/admin-data
   (secrets stay on the server). Login = Netlify Identity token. On localhost it talks to the mock server (scripts/admin-data-dev.mjs). */
(function () {
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var API = (LOCAL ? 'http://localhost:8889' : '') + '/.netlify/functions/admin-data';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmtDate = function (v) { if (!v) return '—'; var d = new Date(v); return isNaN(d) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };
  var fmtDT = function (v) { if (!v) return '—'; var d = new Date(v); return isNaN(d) ? '—' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  var cut = function (s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  var pill = function (txt, cls) { return '<span class="vwdt-pill ' + (cls || '') + '">' + esc(txt) + '</span>'; };

  var TABS = {
    quotes: { title: 'Quotes', empty: 'No quotes yet', cols: [
      ['Date', function (r) { return fmtDate(r.created_at); }], ['Name', function (r) { return esc(r.name || '—'); }, 'strong'], ['Email', function (r) { return esc(r.email || '—'); }],
      ['Product', function (r) { return esc(r.product || '—'); }], ['Qty', function (r) { return esc(r.qty || '—'); }], ['Company', function (r) { return esc(r.company || '—'); }],
      ['Country', function (r) { return esc(r.country || '—'); }], ['Items', function (r) { return r.items && r.items.length ? pill(r.items.length + (r.items.length === 1 ? ' item' : ' items')) : '—'; }], ['Source', function (r) { return pill(r.source, r.source === 'guest' ? 'guest' : ''); }]],
      fields: [['Date', 'created_at', fmtDT], ['Name', 'name'], ['Email', 'email'], ['Phone', 'phone'], ['Product', 'product'], ['Quantity', 'qty'], ['Items', 'items_text'], ['Company', 'company'], ['Registration no.', 'registration_number'],
        ['Country', 'country'], ['Address', 'address'], ['Message', 'message'], ['Source', 'source'], ['Status', 'status']] },
    contacts: { title: 'Contact messages', empty: 'No contact messages yet', cols: [
      ['Date', function (r) { return fmtDate(r.created_at); }], ['Name', function (r) { return esc(r.name || '—'); }, 'strong'], ['Email', function (r) { return esc(r.email || '—'); }],
      ['Phone', function (r) { return esc(r.phone || '—'); }], ['Country', function (r) { return esc(r.country || '—'); }], ['Message', function (r) { return esc(cut(r.message, 70)); }]],
      fields: [['Date', 'created_at', fmtDT], ['Name', 'name'], ['Email', 'email'], ['Phone', 'phone'], ['Country', 'country'], ['Message', 'message']] },
    customers: { title: 'Customers', empty: 'No customers yet', cols: [
      ['Joined', function (r) { return fmtDate(r.created_at); }], ['Name', function (r) { return esc(r.name || '—'); }, 'strong'], ['Email', function (r) { return esc(r.email || '—'); }],
      ['Company', function (r) { return esc(r.company || '—'); }], ['Country', function (r) { return esc(r.country || '—'); }],
      ['Verified', function (r) { return r.verified ? pill('Verified', 'ok') : pill('Not verified', 'warn'); }], ['Quotes', function (r) { return esc(r.quotes); }]],
      fields: [['Joined', 'created_at', fmtDT], ['Name', 'name'], ['Email', 'email'], ['Email verified', 'email_confirmed_at', function (v) { return v ? fmtDT(v) : 'Not verified'; }], ['Last sign-in', 'last_sign_in_at', function (v) { return v ? fmtDT(v) : 'Never'; }],
        ['Phone', 'phone'], ['Company', 'company'], ['Registration no.', 'registration_number'], ['Country', 'country'], ['Address', 'address'], ['Quotes', 'quotes']] }
  };

  var tab = 'quotes', page = 1, items = [], seq = 0, timer = null, shown = null;

  function token() {
    if (LOCAL) return Promise.resolve('');
    var u = window.netlifyIdentity && window.netlifyIdentity.currentUser();
    return u ? u.jwt() : Promise.resolve(null);
  }
  function params(extra) {
    var p = new URLSearchParams({ type: tab, q: $('t-q').value.trim(), from: $('t-from').value, to: $('t-to').value });
    if (LOCAL) p.set('mock', '1');
    Object.keys(extra || {}).forEach(function (k) { p.set(k, extra[k]); });
    return p.toString();
  }
  function call(qs) {
    return token().then(function (t) {
      if (t === null) { var e = new Error('login'); e.login = true; throw e; }
      return fetch(API + '?' + qs, { headers: t ? { Authorization: 'Bearer ' + t } : {}, cache: 'no-store' });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { var e = new Error('login'); e.login = true; throw e; }
        if (!r.ok) throw new Error(j.error || 'Request failed (HTTP ' + r.status + ').');
        return j;
      });
    });
  }

  function head() { $('t-head').innerHTML = '<tr>' + TABS[tab].cols.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr>'; }
  function state(html, cls) { $('t-state').innerHTML = html ? '<div class="vwdt-state ' + (cls || '') + '">' + html + '</div>' : ''; }
  function skeleton() {
    var n = TABS[tab].cols.length, row = '<tr class="vwdt-skel">' + new Array(n + 1).join('<td></td>') + '</tr>';
    $('t-body').innerHTML = new Array(9).join(row); state('');
  }
  function render(j) {
    var T = TABS[tab];
    $('t-count').textContent = j.total;
    $('t-body').innerHTML = j.items.map(function (r, i) {
      return '<tr data-i="' + i + '">' + T.cols.map(function (c) { return '<td' + (c[2] ? ' class="' + c[2] + '"' : '') + '>' + c[1](r) + '</td>'; }).join('') + '</tr>';
    }).join('');
    var filtered = $('t-q').value || $('t-from').value || $('t-to').value;
    state(j.items.length ? '' : '<b>' + (filtered ? 'Nothing matches your filters' : T.empty) + '</b>' + (filtered ? 'Try a different search or date range.' : 'New entries will show up here.'));
    var from = j.total ? (j.page - 1) * j.per_page + 1 : 0, to = Math.min(j.page * j.per_page, j.total);
    $('t-pager').innerHTML = '<span>' + from + '–' + to + ' of ' + j.total + '</span><div><button class="vwdt-btn ghost" id="p-prev" type="button"' + (j.page <= 1 ? ' disabled' : '') + '>← Prev</button><span style="align-self:center">Page ' + j.page + ' / ' + j.pages + '</span><button class="vwdt-btn ghost" id="p-next" type="button"' + (j.page >= j.pages ? ' disabled' : '') + '>Next →</button></div>';
  }
  function load() {
    var my = ++seq; skeleton(); $('t-pager').innerHTML = ''; $('t-csv').disabled = false;
    call(params({ page: page })).then(function (j) {
      if (my !== seq) return; items = j.items; page = j.page; render(j);
    }).catch(function (e) {
      if (my !== seq) return; $('t-body').innerHTML = ''; $('t-pager').innerHTML = ''; $('t-count').textContent = '–';
      if (e.login) {
        state('<b>Please log in</b>You need to be logged in to the CMS to see this data.<br><br><button class="vwdt-btn" id="t-login" type="button">Log in</button>');
        var b = $('t-login'); if (b) b.onclick = function () { window.netlifyIdentity && window.netlifyIdentity.open('login'); };
      } else state('<b>Could not load data</b>' + esc(e.message) + '<br><br><button class="vwdt-btn ghost" id="t-retry" type="button">Try again</button>', 'err');
      var r = $('t-retry'); if (r) r.onclick = load;
    });
  }

  function setTab(t) {
    if (!TABS[t]) t = 'quotes';
    tab = t; page = 1; closeDrawer();
    $('t-title').textContent = TABS[t].title; $('t-count').textContent = '…'; document.title = TABS[t].title + ' | VW Impex Content Manager';
    document.querySelectorAll('[data-tab]').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-tab') === t); a.classList.toggle('vwd-nav-active', a.getAttribute('data-tab') === t && !!a.closest('.vwd-nav')); });
    head(); load();
  }

  // drawer
  function openDrawer(r) {
    shown = r; var T = TABS[tab];
    $('d-title').textContent = r.name || r.email || T.title;
    $('d-body').innerHTML = '<dl>' + T.fields.map(function (f) {
      var v = r[f[1]]; if (v === '' || v == null) return '';
      return '<dt>' + f[0] + '</dt><dd>' + esc(f[2] ? f[2](v) : v) + '</dd>';
    }).join('') + '</dl>';
    if (tab === 'quotes' && r.items && r.items.length) {   // full quote list as a table
      $('d-body').innerHTML = $('d-body').innerHTML.replace(/<dt>Items<\/dt><dd>[\s\S]*?<\/dd>/, '') +
        '<h3 class="vwdt-h3">Quote list (' + r.items.length + ')</h3><table class="vwdt-items"><thead><tr><th>#</th><th>Part no.</th><th>Brand</th><th>Qty</th></tr></thead><tbody>' +
        r.items.map(function (i, n) { return '<tr><td>' + (n + 1) + '</td><td>' + esc(i.part_no) + '</td><td>' + esc(i.brand || '—') + '</td><td>' + esc(i.quantity) + '</td></tr>'; }).join('') + '</tbody></table>';
    }
    var mail = $('d-mail');
    mail.href = r.email ? 'mailto:' + encodeURIComponent(r.email).replace(/%40/g, '@') + (tab === 'quotes' ? '?subject=' + encodeURIComponent('Your quote request: ' + (r.product || '')) : tab === 'contacts' ? '?subject=' + encodeURIComponent('Re: your message to VW Impex') : '') : '#';
    mail.style.display = r.email ? '' : 'none'; $('d-copy').style.display = r.email ? '' : 'none'; $('d-copy').textContent = 'Copy email';
    $('d').classList.add('on'); $('d-shade').classList.add('on'); $('d').setAttribute('aria-hidden', 'false');
  }
  function closeDrawer() { $('d').classList.remove('on'); $('d-shade').classList.remove('on'); $('d').setAttribute('aria-hidden', 'true'); document.querySelectorAll('tr.sel').forEach(function (t) { t.classList.remove('sel'); }); }

  // CSV: all rows of the current filter
  function csvCell(v) { v = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }   // leading ' blocks spreadsheet formula injection
  function downloadCsv() {
    var b = $('t-csv'); b.disabled = true; b.textContent = 'Preparing…';
    call(params({ all: 1 })).then(function (j) {
      var f = TABS[tab].fields;
      var lines = [f.map(function (x) { return csvCell(x[0]); }).join(',')].concat(j.items.map(function (r) { return f.map(function (x) { return csvCell(r[x[1]]); }).join(','); }));
      var url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
      var a = document.createElement('a'); a.href = url; a.download = 'vwimpex-' + tab + '-' + new Date().toISOString().slice(0, 10) + '.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    }).catch(function (e) { alert(e.login ? 'Please log in first.' : e.message); }).then(function () { b.disabled = false; b.textContent = '⬇ Download CSV'; });
  }

  $('t-body').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-i]'); if (!tr) return;
    document.querySelectorAll('tr.sel').forEach(function (t) { t.classList.remove('sel'); }); tr.classList.add('sel'); openDrawer(items[+tr.getAttribute('data-i')]);
  });
  $('t-pager').addEventListener('click', function (e) { var id = e.target.id; if (id === 'p-prev') { page--; load(); } else if (id === 'p-next') { page++; load(); } });
  ['t-q', 't-from', 't-to'].forEach(function (id) { $(id).addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { page = 1; load(); }, 300); }); });
  $('t-filter').addEventListener('submit', function (e) { e.preventDefault(); });
  $('t-clear').onclick = function () { $('t-q').value = ''; $('t-from').value = ''; $('t-to').value = ''; page = 1; load(); };
  $('t-csv').onclick = downloadCsv;
  $('d-x').onclick = closeDrawer; $('d-shade').onclick = closeDrawer;
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });
  $('d-copy').onclick = function () {
    var b = this, em = shown && shown.email; if (!em) return;
    (navigator.clipboard ? navigator.clipboard.writeText(em) : Promise.reject()).catch(function () { var t = document.createElement('textarea'); t.value = em; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (x) {} t.remove(); }).then(function () { b.textContent = 'Copied ✓'; });
  };
  window.addEventListener('hashchange', function () { setTab(location.hash.slice(1)); });
  if (window.netlifyIdentity) { window.netlifyIdentity.on('login', function () { window.netlifyIdentity.close(); load(); }); window.netlifyIdentity.on('init', function () { /* session restored */ }); window.netlifyIdentity.init(); }
  try { localStorage.setItem('vw-editor', '1'); } catch (e) {}
  setTab(location.hash.slice(1));
})();
