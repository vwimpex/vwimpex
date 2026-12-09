// Private admin data for /admin/data.html: quotes, contact messages, customers.
//   GET /.netlify/functions/admin-data?type=quotes|contacts|customers&q=&from=YYYY-MM-DD&to=YYYY-MM-DD&page=1[&all=1]
// SECRETS LIVE ONLY HERE (Netlify env vars, "Contains secret values" on): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
// NETLIFY_API_TOKEN, NETLIFY_SITE_ID. Nothing in this file or its response ever contains them.
// Auth: Netlify Identity JWT (Authorization: Bearer ...). Netlify verifies it and fills context.clientContext.user; no user = 401.
// ?mock=1 returns fake data and skips auth, ONLY outside production / a deployed Lambda (never on the live site).

const PER_PAGE = 25;
const MAX_ALL = 10000;
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

const reply = (status, body) => ({ statusCode: status, headers: JSON_HEADERS, body: JSON.stringify(body) });
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// mock only when clearly NOT production: NODE_ENV is not "production" AND we are not inside a deployed Lambda
const mockAllowed = () => process.env.NODE_ENV !== 'production' && !process.env.AWS_LAMBDA_FUNCTION_NAME && !process.env.NETLIFY;

// ---------- small upstream helpers (30 s memo per warm instance) ----------
const memo = new Map();
async function cached(key, fn) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.t < 30000) return hit.v;
  const v = await fn();
  memo.set(key, { t: Date.now(), v });
  return v;
}
function env(name) {
  const v = process.env[name];
  if (!v) throw new HttpError(500, `Server is not configured yet (missing ${name}). See README → "Admin data tabs".`);
  return v;
}
async function getJson(url, headers, what) {
  const r = await fetch(url, { headers });
  if (!r.ok) { console.error(`admin-data: ${what} failed with HTTP ${r.status}`); throw new HttpError(502, `Could not load ${what} (HTTP ${r.status}).`); }
  return r.json();
}

// ---------- Supabase (service role) ----------
const sbHeaders = () => { const k = env('SUPABASE_SERVICE_ROLE_KEY'); return { apikey: k, Authorization: `Bearer ${k}` }; };
const sbUrl = () => env('SUPABASE_URL').replace(/\/+$/, '');
async function sbTable(table, order) {
  return cached('sb:' + table, async () => {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const r = await fetch(`${sbUrl()}/rest/v1/${table}?select=*${order ? '&order=' + order : ''}`, { headers: { ...sbHeaders(), Range: `${from}-${from + 999}`, 'Range-Unit': 'items' } });
      if (!r.ok) { console.error(`admin-data: supabase ${table} HTTP ${r.status}`); throw new HttpError(502, `Could not load ${table} from Supabase (HTTP ${r.status}).`); }
      const rows = await r.json();
      out.push(...rows);
      if (rows.length < 1000) break;
    }
    return out;
  });
}
async function sbUsers() {
  return cached('sb:users', async () => {
    const out = [];
    for (let page = 1; page <= 50; page++) {
      const j = await getJson(`${sbUrl()}/auth/v1/admin/users?page=${page}&per_page=1000`, sbHeaders(), 'users from Supabase');
      const u = j.users || [];
      out.push(...u);
      if (u.length < 1000) break;
    }
    return out;
  });
}

// ---------- Netlify Forms API ----------
async function formSubmissions(formName) {
  return cached('nf:' + formName, async () => {
    const h = { Authorization: `Bearer ${env('NETLIFY_API_TOKEN')}` };
    const site = env('NETLIFY_SITE_ID');
    const forms = await getJson(`https://api.netlify.com/api/v1/sites/${encodeURIComponent(site)}/forms`, h, 'Netlify forms');
    const form = forms.find((f) => f.name === formName);
    if (!form) return [];                       // form not submitted yet / not detected yet
    const out = [];
    for (let page = 1; page <= 100; page++) {
      const rows = await getJson(`https://api.netlify.com/api/v1/forms/${form.id}/submissions?per_page=100&page=${page}`, h, `"${formName}" submissions`);
      out.push(...rows);
      if (rows.length < 100) break;
    }
    return out;
  });
}

// ---------- normalisers ----------
const s = (v) => (v == null ? '' : String(v).trim());
const fullName = (a, b) => [s(a), s(b)].filter(Boolean).join(' ');
// quote list items: [{part_no, brand, quantity, url}]; items_text = one readable line (search + CSV)
const mkItems = (arr) => (Array.isArray(arr) ? arr : []).slice(0, 100).map((i) => ({ part_no: s(i.part_no), brand: s(i.brand), quantity: Number(i.quantity ?? i.qty) || 0, url: s(i.url) })).filter((i) => i.part_no);
const itemsText = (items) => items.map((i) => `${i.part_no}${i.brand ? ' (' + i.brand + ')' : ''} x${i.quantity}`).join('; ');
function nfItems(d) { try { return mkItems(JSON.parse(d.items_json || '[]')); } catch (e) { return []; } }
function nfQuote(x) {
  const d = x.data || {};
  return {
    id: 'nf-' + x.id, created_at: x.created_at, name: s(d.name) || fullName(d.first_name, d.last_name), email: s(d.email).toLowerCase(), phone: s(d.phone_number),
    product: s(d.product_name), qty: s(d.quantity), company: s(d.company_name), country: s(d.country), message: s(d.message), source: 'guest', status: '',
    address: [s(d.address), s(d.city), s(d.postal_code)].filter(Boolean).join(', '), registration_number: s(d.company_registration_number),
    items: nfItems(d),
  };
}
function sbQuote(q, user, prof, items) {
  const p = prof || {};
  return {
    id: 'sb-' + q.id, created_at: q.created_at, name: fullName(p.first_name, p.last_name), email: s(user && user.email).toLowerCase(), phone: s(p.phone),
    product: s(q.product), qty: s(q.qty), company: s(p.company), country: s(p.country), message: s(q.message), source: 'account', status: s(q.status),
    address: [s(p.address), s(p.city), s(p.postal_code)].filter(Boolean).join(', '), registration_number: s(p.company_registration_number),
    items: items || [],
  };
}

async function loadQuotes() {
  // quote_items exists only after supabase/migrations/003_quote_items.sql: until then (or on any error) quotes are shown without items
  const [qs, users, profs, subs, qi] = await Promise.all([sbTable('quotes', 'created_at.desc'), sbUsers(), sbTable('profiles'), formSubmissions('quote'), sbTable('quote_items', 'position.asc').catch(() => [])]);
  const byQuote = new Map();
  for (const r of qi) { if (!byQuote.has(r.quote_id)) byQuote.set(r.quote_id, []); byQuote.get(r.quote_id).push(r); }
  const uById = new Map(users.map((u) => [u.id, u]));
  const pById = new Map(profs.map((p) => [p.id, p]));
  const account = qs.map((q) => sbQuote(q, uById.get(q.user_id), pById.get(q.user_id), mkItems(byQuote.get(q.id) || [])));
  const guest = subs.map(nfQuote);
  // a logged-in customer's quote is saved in Supabase AND posted to Netlify Forms: match on email + product + created time (5 min) and keep one row
  const used = new Set();
  for (const a of account) {
    const t = Date.parse(a.created_at);
    const i = guest.findIndex((g, idx) => !used.has(idx) && g.email === a.email && g.product.toLowerCase() === a.product.toLowerCase() && Math.abs(Date.parse(g.created_at) - t) < 5 * 60 * 1000);
    if (i >= 0) { used.add(i); const g = guest[i]; for (const k of ['name', 'phone', 'company', 'country', 'address', 'registration_number']) if (!a[k]) a[k] = g[k]; if (!a.message) a.message = g.message; if (!a.items.length) a.items = g.items; }
  }
  return [...account, ...guest.filter((_, i) => !used.has(i))].map((r) => ({ ...r, items_count: r.items.length, items_text: itemsText(r.items) })).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}
async function loadContacts() {
  const subs = await formSubmissions('contact');
  return subs.map((x) => {
    const d = x.data || {};
    return { id: 'nf-' + x.id, created_at: x.created_at, name: s(d.name) || fullName(d.first_name, d.last_name), email: s(d.email).toLowerCase(), phone: s(d.phone_number), country: s(d.country), message: s(d.message) };
  }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}
async function loadCustomers() {
  const [users, profs, qs] = await Promise.all([sbUsers(), sbTable('profiles'), sbTable('quotes')]);
  const pById = new Map(profs.map((p) => [p.id, p]));
  const count = new Map();
  for (const q of qs) count.set(q.user_id, (count.get(q.user_id) || 0) + 1);
  return users.map((u) => {
    const p = pById.get(u.id) || {};
    return {
      id: u.id, created_at: u.created_at, name: fullName(p.first_name, p.last_name), email: s(u.email).toLowerCase(), phone: s(p.phone), company: s(p.company), country: s(p.country),
      verified: !!u.email_confirmed_at, email_confirmed_at: u.email_confirmed_at || '', last_sign_in_at: u.last_sign_in_at || '', quotes: count.get(u.id) || 0,
      address: [s(p.address), s(p.city), s(p.postal_code)].filter(Boolean).join(', '), registration_number: s(p.company_registration_number),
    };
  }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

// ---------- mock data (local only) ----------
function mockRows(type) {
  const first = ['Aarav', 'Liam', 'Sofia', 'Noah', 'Mia', 'Rahul', 'Emma', 'Lucas', 'Priya', 'Oliver'];
  const last = ['Sharma', 'Muller', 'Rossi', 'Smith', 'Khan', 'Garcia', 'Novak', 'Patel', 'Silva', 'Jensen'];
  const countries = ['India', 'Germany', 'Italy', 'USA', 'UAE', 'Spain', 'Poland', 'UK', 'Brazil', 'Denmark'];
  const products = ['SKF 6205-2RS', 'FAG 7312 B', 'NSK 6004 ZZ', 'INA LFR5201', 'Rexroth R0531 212 10', 'Timken 32008', 'NTN 6302'];
  const co = ['Acme Industries', 'Delta Machines', 'Nordic Drives', 'Rossi Meccanica', '', 'BluePeak Tools'];
  const now = Date.now();
  const n = type === 'contacts' ? 41 : type === 'customers' ? 58 : 67;
  return Array.from({ length: n }, (_, i) => {
    const f = first[i % 10], l = last[(i * 3) % 10], name = `${f} ${l}`, email = `${f}.${l}${i}@example.com`.toLowerCase();
    const created_at = new Date(now - i * 7.3 * 3600e3).toISOString(), country = countries[(i * 7) % 10], phone = `+${30 + (i % 40)} 555 01${String(i).padStart(2, '0')}`;
    if (type === 'contacts') return { id: 'm' + i, created_at, name, email, phone, country, message: `Hello VW Impex, we need a price list and delivery times for ${products[i % 7]} and similar items. Please reply by email. (#${i})` };
    if (type === 'customers') return { id: 'c' + i, created_at, name, email, phone, company: co[i % 6], country, verified: i % 4 !== 0, email_confirmed_at: i % 4 ? created_at : '', last_sign_in_at: i % 3 ? created_at : '', quotes: i % 5, address: `${i + 1} Main Street, City, 1000${i}`, registration_number: i % 2 ? 'HRB ' + (10000 + i) : '' };
    const nItems = i % 3 === 0 ? 0 : 1 + (i % 4);   // some old single-product quotes (no items), others with a quote list
    const items = Array.from({ length: nItems }, (_, k) => ({ part_no: products[(i + k) % 7], brand: products[(i + k) % 7].split(' ')[0], quantity: 5 * (k + 1), url: '/product/mock-' + ((i + k) % 7) }));
    return { id: 'q' + i, created_at, name, email, phone, product: nItems > 1 ? `${items[0].part_no} (+${nItems - 1} more)` : products[i % 7], qty: String(nItems ? items.reduce((t, x) => t + x.quantity, 0) : 10 * (1 + (i % 9))), company: co[i % 6], country, message: i % 3 ? 'Need a quotation with best price and lead time.' : '', source: i % 2 ? 'account' : 'guest', status: i % 2 ? 'New' : '', address: '', registration_number: '', items, items_count: nItems, items_text: itemsText(items) };
  });
}

// ---------- filter / paginate ----------
function filterRows(rows, { q, from, to }) {
  const needle = s(q).toLowerCase();
  const t0 = /^\d{4}-\d{2}-\d{2}$/.test(from || '') ? Date.parse(from + 'T00:00:00Z') : null;
  const t1 = /^\d{4}-\d{2}-\d{2}$/.test(to || '') ? Date.parse(to + 'T23:59:59.999Z') : null;
  return rows.filter((r) => {
    const t = Date.parse(r.created_at);
    if (t0 != null && t < t0) return false;
    if (t1 != null && t > t1) return false;
    return !needle || Object.entries(r).some(([k, v]) => k !== 'items' && String(v).toLowerCase().includes(needle));
  });
}

export const handler = async (event, context) => {
  try {
    if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: JSON_HEADERS, body: '' };
    if (event.httpMethod !== 'GET') return reply(405, { error: 'Method not allowed.' });
    const p = event.queryStringParameters || {};
    const mock = p.mock === '1' && mockAllowed();
    if (!mock) {
      const user = context && context.clientContext && context.clientContext.user;
      if (!user) return reply(401, { error: 'Please log in.' });
    }
    const type = p.type;
    if (!['quotes', 'contacts', 'customers'].includes(type)) return reply(400, { error: 'Unknown type.' });
    const rows = mock ? mockRows(type) : type === 'quotes' ? await loadQuotes() : type === 'contacts' ? await loadContacts() : await loadCustomers();
    const f = filterRows(rows, p);
    const total = f.length;
    if (p.all === '1') return reply(200, { type, total, truncated: total > MAX_ALL, items: f.slice(0, MAX_ALL) });
    const pages = Math.max(1, Math.ceil(total / PER_PAGE));
    const page = Math.min(Math.max(parseInt(p.page, 10) || 1, 1), pages);
    return reply(200, { type, total, page, pages, per_page: PER_PAGE, items: f.slice((page - 1) * PER_PAGE, page * PER_PAGE) });
  } catch (e) {
    if (!(e instanceof HttpError)) console.error('admin-data error:', e && e.message);
    return reply(e instanceof HttpError ? e.status : 500, { error: e instanceof HttpError ? e.message : 'Something went wrong on the server. Please try again.' });
  }
};
