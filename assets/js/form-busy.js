// Shared "busy button" helpers for every form: loading state, double-submit protection, 30 s timeout.
//   setBusy(btn, text) / clearBusy(btn[, {flash, ms}])   button state (disabled + aria-busy + spinner, width kept)
//   guardSubmit(form, handler, opts)   JS-handled forms (accounts): one request at a time, inputs read-only meanwhile
//   guardNative(form, opts)            native POST forms (Netlify Forms): button disabled until the page navigates; inputs stay enabled (disabled inputs are not sent)
//   guardClick(btn, handler, opts)     same for a plain type=button action
// "In flight" is a flag on the form/button (not just `disabled`), so Enter / double click / programmatic submits cannot send twice.
const TIMEOUT = 30000;
// Native-POST forms (Netlify Forms), matched BY NAME: Netlify strips data-netlify / data-lead-form from the live HTML, name stays.
// The ONE place to list them; add a new Netlify form's name here.
export const NATIVE_FORM_NAMES = ['contact', 'quote'];
export const NATIVE_FORMS = NATIVE_FORM_NAMES.map((n) => `form[name="${n}"]`).join(', ');
const MSG_TIMEOUT = 'Please try again. This is taking longer than expected.';
const MSG_NET = 'Could not reach the server. Please check your connection and try again.';
let live;
const announce = (t) => {
  if (!live) { live = document.createElement('span'); live.className = 'sr-only'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); document.body.appendChild(live); }
  live.textContent = ''; setTimeout(() => { live.textContent = t; }, 30);   // re-set so the same text is announced again
};

export function setBusy(btn, text) {
  if (!btn || btn.dataset.busy) return;
  btn._orig = btn.innerHTML;
  btn.style.minWidth = btn.getBoundingClientRect().width + 'px';   // width does not jump when the label changes
  btn.dataset.busy = '1'; btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  btn.innerHTML = '<span class="btn-spin" aria-hidden="true"></span><span>' + text + '</span>';
  announce(text);
}
export function clearBusy(btn, flash) {
  if (!btn || !btn.dataset.busy) return;
  const done = () => { btn.innerHTML = btn._orig; btn.style.minWidth = ''; btn.disabled = false; btn.removeAttribute('aria-busy'); delete btn.dataset.busy; };
  if (!flash) return done();
  btn.removeAttribute('aria-busy'); btn.innerHTML = '<span>' + flash.text + '</span>'; announce(flash.text);   // stays disabled while the note shows
  setTimeout(done, flash.ms || 2000);
}
export function showError(form, msg) {
  let e = form.querySelector('[data-auth-error],[data-form-error]');
  if (!e) { e = document.createElement('p'); e.className = 'form-error'; e.setAttribute('role', 'alert'); form.insertBefore(e, form.firstChild); }
  e.textContent = msg; e.hidden = false; e.scrollIntoView({ block: 'nearest' });
}
const submitter = (form, e) => e?.submitter || form.querySelector('button[type=submit]');
const fields = (form) => [...form.elements].filter((el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el.type !== 'hidden');
// read-only while a request runs (select / checkbox cannot be read-only: they are locked with aria-disabled + CSS)
const lock = (form, on) => fields(form).forEach((el) => {
  if (el.tagName === 'SELECT' || /^(checkbox|radio|file)$/.test(el.type)) { on ? el.setAttribute('aria-disabled', 'true') : el.removeAttribute('aria-disabled'); }
  else if (on) { el.dataset.wasRo = el.readOnly ? '1' : ''; el.readOnly = true; } else { el.readOnly = !!el.dataset.wasRo; delete el.dataset.wasRo; }
});

// handler(): async; return true = keep the button busy (redirect / form replaced), 'saved' = show "Saved ✓" for 2 s, anything else = release.
// opts: text (busy label), pre() -> error string | '' (validation BEFORE the button goes busy), timeout
export function guardSubmit(form, handler, opts = {}) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form._vwBusy) return;                                   // in flight: ignore Enter / double click
    if (!form.checkValidity()) { form.reportValidity(); return; }  // browser validation first: button stays enabled
    const bad = opts.pre && opts.pre(); if (bad) return showError(form, bad);
    const btn = submitter(form, e), token = (form._vwBusy = {});
    setBusy(btn, opts.text || 'Sending…'); lock(form, true);
    const release = (flash) => { if (form._vwBusy !== token) return; form._vwBusy = null; lock(form, false); clearBusy(btn, flash); };
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; release(); showError(form, MSG_TIMEOUT); }, opts.timeout || TIMEOUT);
    let r;
    try { r = await handler(); } catch (err) { console.error('form handler failed:', err); if (!timedOut) showError(form, MSG_NET); }
    clearTimeout(timer);
    if (timedOut || r === true) return;
    release(r === 'saved' ? { text: 'Saved ✓', ms: 2000 } : undefined);
  });
}

export function guardClick(btn, handler, opts = {}) {
  btn.addEventListener('click', async () => {
    if (btn._vwBusy) return;
    btn._vwBusy = true; setBusy(btn, opts.text || 'Sending…');
    let r; try { r = await Promise.race([handler(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), opts.timeout || TIMEOUT))]); } catch (err) { console.error(err); }
    btn._vwBusy = false;
    if (r === true) { btn.style.minWidth = ''; delete btn.dataset.busy; btn.removeAttribute('aria-busy'); btn.disabled = true; return; }   // handler set the final label itself
    clearBusy(btn);
  });
}

export function guardNative(form, opts = {}) {
  const btn = () => form.querySelector('button[type=submit]');
  const reset = () => { form._vwBusy = null; clearBusy(btn()); };
  form.addEventListener('submit', (e) => {
    if (form._vwBusy) { e.preventDefault(); e.stopImmediatePropagation(); return; }   // second submit (Enter / double click) while the first is on its way
    if (!form.checkValidity()) return;                                                // browser shows its own messages; nothing is sent
    form._vwBusy = setTimeout(() => { reset(); showError(form, MSG_TIMEOUT); }, opts.timeout || TIMEOUT);
    setBusy(btn(), opts.text || 'Sending…');                                          // inputs stay enabled: disabled inputs are not submitted
  }, true);                                                                           // capture: runs before other submit handlers (account prefill for quotes)
  window.addEventListener('pageshow', (e) => { if (e.persisted || form._vwBusy) { clearTimeout(form._vwBusy); reset(); } });   // Back button / bfcache
}
