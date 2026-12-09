// Customer accounts (Supabase Auth). Loaded on every page; does nothing until needed.
// supabase-js (pinned + integrity hash) is fetched from the CDN ONLY when the page needs it, and only the public anon key is used.
// All data access is protected by Row Level Security (supabase/schema.sql): a user can only ever read/write their own rows.
const SB_SRC = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js';
const SB_SRI = 'sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV';
const KEY = 'vw-auth';                                   // localStorage key of the session (also read by the inline script in <head>)
import { guardSubmit, guardClick } from './form-busy.js';
import { getList } from './quote-list.js';
const $ = (s, r = document) => r.querySelector(s);
const cfg = $('meta[name="vw-supabase"]');
const hasSession = () => { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } };
const home = () => (document.querySelector('.logo')?.getAttribute('href') || '/');
const path = (p) => home().replace(/\/$/, '') + p;
const HASH = location.hash;   // captured before supabase-js clears it (recovery / confirmation tokens)

// quote-form field name -> profiles column
const QMAP = { first_name: 'first_name', last_name: 'last_name', phone_number: 'phone', company_name: 'company', company_registration_number: 'company_registration_number', address: 'address', city: 'city', postal_code: 'postal_code', country: 'country' };

let clientP;
function client() {
  if (clientP) return clientP;
  clientP = new Promise((resolve, reject) => {
    if (!cfg) return reject(new Error('not-configured'));
    const make = () => resolve(window.supabase.createClient(cfg.content, cfg.dataset.key, {
      auth: { storageKey: KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
    }));
    if (window.supabase) return make();
    const s = document.createElement('script');
    s.src = SB_SRC; s.integrity = SB_SRI; s.crossOrigin = 'anonymous';
    s.onload = make; s.onerror = () => reject(new Error('load'));
    document.head.appendChild(s);
  });
  return clientP;
}
const flag = (on) => document.documentElement.classList.toggle('authed', on);
const show = (el, on = true) => { if (el) el.hidden = !on; };
const fail = (form, msg) => { const e = $('[data-auth-error]', form); if (e) { e.textContent = msg; e.hidden = false; e.scrollIntoView({ block: 'nearest' }); } };
const clear = (form) => show($('[data-auth-error]', form), false);
const nice = (err) => {
  const m = String(err?.message || err || '');
  if (/not-configured/.test(m)) return 'Accounts are not available on this site yet.';
  if (/load|fetch|network/i.test(m)) return 'Could not reach the sign-in service. Please check your connection and try again.';
  if (/rate|too many|seconds/i.test(m)) return 'Too many attempts. Please wait a minute and try again.';
  if (/password.*(short|least|weak)/i.test(m)) return 'Password is too weak. Use at least 8 characters.';
  return 'Something went wrong. Please try again.';
};
const safeNext = () => { const n = new URLSearchParams(location.search).get('next'); return n && /^\/[^/\\]/.test(n) ? n : null; };

// ---- Logout (header + account page) ----
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-logout]');
  if (!b) return;
  e.preventDefault();
  try { const sb = await client(); await sb.auth.signOut(); } catch (err) { try { localStorage.removeItem(KEY); } catch (x) {} }
  flag(false); location.href = home();
});

// ---- Sign up ----
const fSignup = $('form[data-auth="signup"]');
if (fSignup) guardSubmit(fSignup, async () => {
  clear(fSignup);
  const d = Object.fromEntries(new FormData(fSignup));
  try {
    const sb = await client();
    const { error } = await sb.auth.signUp({
      email: d.email.trim(), password: d.password,
      options: { data: { first_name: d.first_name.trim(), last_name: d.last_name.trim() }, emailRedirectTo: location.origin + path('/signin') + '?verified=1' },
    });
    if (error) throw error;
    // Same message whether or not the email already exists (does not reveal registered emails)
    $('[data-auth-email]').textContent = d.email.trim(); show(fSignup, false); show($('[data-auth-done]'));
    return true;
  } catch (err) { fail(fSignup, nice(err)); }
}, { text: 'Creating account…', pre: () => {
  clear(fSignup);
  const d = Object.fromEntries(new FormData(fSignup));
  if (!d.first_name.trim() || !d.last_name.trim()) return 'Please enter your first and last name.';
  if (d.password.length < 8) return 'Password must be at least 8 characters.';
  if (d.password !== d.confirm_password) return 'The two passwords do not match.';
} });

// ---- Sign in ----
const fSignin = $('form[data-auth="signin"]');
if (fSignin) {
  if (new URLSearchParams(location.search).has('verified')) show($('[data-auth-verified]'));
  const resend = $('[data-auth-resend]', fSignin);
  client().then((sb) => sb.auth.getSession()).then(({ data }) => { if (data?.session) location.replace(safeNext() || path('/account')); }).catch(() => {});
  guardSubmit(fSignin, async () => {
    clear(fSignin); show(resend, false);
    const d = Object.fromEntries(new FormData(fSignin));
    try {
      const sb = await client();
      const { error } = await sb.auth.signInWithPassword({ email: d.email.trim(), password: d.password });
      if (error) {
        if (/not confirmed/i.test(error.message)) { show(resend); return fail(fSignin, 'Please verify your email first. Check your inbox for the verification link.'); }
        if (/invalid login/i.test(error.message)) return fail(fSignin, 'Email or password is incorrect.');
        throw error;
      }
      flag(true); location.href = safeNext() || path('/account');
      return true;                                   // stays busy until the page changes
    } catch (err) { fail(fSignin, nice(err)); }
  }, { text: 'Signing in…' });
  if (resend) guardClick(resend, async () => {      // own busy state, separate from "Sign in"
    const email = fSignin.elements.email.value.trim(); if (!email) return fail(fSignin, 'Enter your email above first.');
    try {
      const sb = await client();
      const { error } = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: location.origin + path('/signin') + '?verified=1' } });
      if (error) throw error; clear(fSignin); resend.textContent = 'Verification email sent'; return true;
    } catch (err) { fail(fSignin, nice(err)); }
  }, { text: 'Sending…' });
}

// ---- Forgot password ----
const fForgot = $('form[data-auth="forgot"]');
if (fForgot) guardSubmit(fForgot, async () => {
  clear(fForgot);
  const email = fForgot.elements.email.value.trim();
  try {
    const sb = await client();
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + path('/reset-password') });
    if (error && /rate|seconds/i.test(error.message)) throw error;
    show(fForgot, false); show($('[data-auth-done]'));   // generic answer: never reveals whether the email exists
    return true;
  } catch (err) { fail(fForgot, nice(err)); }
}, { text: 'Sending reset link…', pre: () => { clear(fForgot); if (!fForgot.elements.email.value.trim()) return 'Please enter your email.'; } });

// ---- Reset password (landing page of the email link) ----
const fReset = $('form[data-auth="reset"]');
if (fReset) {
  const bad = $('[data-auth-invalid]');
  let ready = false;
  const ok = () => { ready = true; show(bad, false); show(fReset); };
  client().then((sb) => {
    sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') ok(); });
    if (/type=recovery/.test(HASH)) sb.auth.getSession().then(({ data }) => { if (data?.session) ok(); });
    setTimeout(() => { if (!ready) show(bad); }, 4000);
  }).catch((err) => { show(bad, false); show(fReset); fail(fReset, nice(err)); });
  guardSubmit(fReset, async () => {
    clear(fReset);
    const d = Object.fromEntries(new FormData(fReset));
    try {
      const sb = await client();
      const { error } = await sb.auth.updateUser({ password: d.password });
      if (error) throw error;
      flag(true); location.href = path('/account');
      return true;
    } catch (err) { fail(fReset, nice(err)); }
  }, { text: 'Updating…', pre: () => {
    clear(fReset);
    const d = Object.fromEntries(new FormData(fReset));
    if (d.password.length < 8) return 'Password must be at least 8 characters.';
    if (d.password !== d.confirm_password) return 'The two passwords do not match.';
  } });
}

// ---- My account ----
const account = $('[data-auth="account"]');
if (account) (async () => {
  const toSignin = () => location.replace(path('/signin') + '?next=' + encodeURIComponent(path('/account')));
  let sb, session;
  try { sb = await client(); session = (await sb.auth.getSession()).data.session; } catch (err) { return toSignin(); }
  if (!session) { flag(false); return toSignin(); }
  const uid = session.user.id;
  const form = $('form[data-auth="profile"]'), F = ['first_name', 'last_name', 'phone', 'company', 'company_registration_number', 'address', 'city', 'postal_code', 'country'];
  form.elements.email.value = session.user.email || '';
  show($('[data-auth-wait]'), false); show(account);
  const { data: p, error: pe } = await sb.from('profiles').select(F.join(',')).eq('id', uid).maybeSingle();
  if (pe) { console.error('profiles select failed:', pe); fail(form, 'Could not load your details. Please refresh the page.'); }
  const meta = session.user.user_metadata || {};
  F.forEach((k) => { form.elements[k].value = (p && p[k]) || (k === 'first_name' || k === 'last_name' ? meta[k] || '' : ''); });
  guardSubmit(form, async () => {
    clear(form); show($('[data-auth-saved]'), false);
    const row = Object.fromEntries(F.map((k) => [k, form.elements[k].value.trim() || null]));
    // upsert: also creates the row if the profile was never created (e.g. signed up before the trigger existed). Returns the saved row so a silent 0-row update is detected.
    const { data, error } = await sb.from('profiles').upsert({ id: uid, ...row }, { onConflict: 'id' }).select('id');
    if (error || !data || !data.length) { console.error('profiles save failed:', error || 'no row saved'); return fail(form, 'Could not save your details. Please try again, or contact us if it keeps failing.'); }
    show($('[data-auth-saved]'));
    return 'saved';                                  // button shows "Saved ✓" for 2 s
  }, { text: 'Saving…' });
  // with the items of each quote; falls back to the plain columns if quote_items does not exist yet (migration 003)
  let { data: q, error: qe } = await sb.from('quotes').select('id,product,qty,status,created_at,quote_items(part_no,brand,quantity,position)').order('created_at', { ascending: false }).limit(100);
  if (qe) ({ data: q, error: qe } = await sb.from('quotes').select('id,product,qty,status,created_at').order('created_at', { ascending: false }).limit(100));
  if (qe) return show($('[data-quotes-empty]'));
  if (!q.length) return show($('[data-quotes-empty]'));
  const tb = $('[data-quotes]');
  q.forEach((r) => {
    const tr = document.createElement('tr');
    const items = (r.quote_items || []).slice().sort((a, b) => a.position - b.position);
    [new Date(r.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), r.product, String(r.qty), r.status]
      .forEach((t, ci) => {
        const td = document.createElement('td'); td.textContent = t;   // textContent: never innerHTML
        if (ci === 1 && items.length) {                                // product cell = every item of the quote (old quotes without items keep the single product)
          td.textContent = '';
          const ul = document.createElement('ul'); ul.className = 'quote-items';
          items.forEach((i) => { const li = document.createElement('li'); li.textContent = `${i.part_no}${i.brand ? ' (' + i.brand + ')' : ''} × ${i.quantity}`; ul.appendChild(li); });
          td.appendChild(ul);
        }
        tr.appendChild(td);
      });
    tb.appendChild(tr);
  });
  show($('[data-quotes-wrap]'));
})();

// ---- Get Quote: prefill + also save to Supabase when logged in (the Netlify Form keeps working either way) ----
const fQuote = $('form[name="quote"]');
if (fQuote && hasSession()) (async () => {
  let sb, session;
  try { sb = await client(); session = (await sb.auth.getSession()).data.session; } catch (err) { return; }
  if (!session) { flag(false); return; }
  const uid = session.user.id;
  const { data: p, error: pe } = await sb.from('profiles').select(Object.values(QMAP).join(',')).eq('id', uid).maybeSingle();
  if (pe) console.warn('profile prefill failed:', pe.message);
  Object.entries(QMAP).forEach(([f, col]) => { const el = fQuote.elements[f]; if (el && p?.[col] && !el.value) el.value = p[col]; });
  const em = fQuote.elements.email; if (em && !em.value) em.value = session.user.email || '';
  let sent = false;
  fQuote.addEventListener('submit', async (e) => {
    if (sent) return;
    e.preventDefault(); sent = true;
    const row = { product: fQuote.elements.product_name.value.trim().slice(0, 300), qty: parseInt(fQuote.elements.quantity.value, 10), message: fQuote.elements.message.value.slice(0, 4000) };
    // fill ONLY the profile fields that are still empty (never overwrite what the customer saved in My account)
    const patch = {};
    Object.entries(QMAP).forEach(([f, col]) => { const v = (fQuote.elements[f]?.value || '').trim(); if (v && !(p && p[col])) patch[col] = v.slice(0, 300); });
    // the quote list (assets/js/quote-list.js) is saved as quote_items. If supabase/migrations/003_quote_items.sql has not been run yet, only the items fail (warning): the quote itself is still saved and the form still goes out.
    const list = getList();
    const saveQuote = async () => {
      const r = await sb.from('quotes').insert(row).select('id').maybeSingle();
      if (r.error) return console.warn('Quote not saved to your account:', r.error.message);
      if (!list.length || !r.data?.id) return;
      try {
        const rows = list.map((i, n) => ({ quote_id: r.data.id, part_no: i.part_no.slice(0, 300), brand: (i.brand || '').slice(0, 200) || null, url: (i.url || '').slice(0, 500) || null, quantity: i.qty, position: n }));
        const r2 = await sb.from('quote_items').insert(rows);
        if (r2.error) console.warn('Quote items not saved to your account:', r2.error.message);
      } catch (err) { console.warn('Quote items not saved:', err); }
    };
    const jobs = [saveQuote().catch((err) => console.warn('Quote not saved to your account:', err))];
    if (Object.keys(patch).length) jobs.push(sb.from('profiles').upsert({ id: uid, ...patch }, { onConflict: 'id' }).then((r) => { if (r.error) console.warn('Profile not updated:', r.error.message); }));
    try { await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 4000))]); } catch (err) { console.warn('Supabase save failed:', err); }   // never blocks the real form
    fQuote.submit();   // native submit -> Netlify Form -> admin email
  });
})();
