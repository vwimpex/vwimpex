#!/usr/bin/env node
// Validates the JSON-LD of built product pages against Google's Product / Breadcrumb / FAQ structured-data rules and against the page itself.
//   node scripts/check-jsonld.mjs <build dir> [--pins | --pages slug,slug | --all] [--limit N] [--verbose]
// ERROR (exit 1):  invalid JSON · wrong @context/@type · Product without name/brand/sku · image that is a placeholder/illustration/relative/.svg ·
//                  offers without a real price (or offers while the page says "Price on request") · price/currency/availability invalid ·
//                  offers.price != the price shown on the page · offers.url != canonical · a price key anywhere when there are no offers ·
//                  additionalProperty not matching what the spec cards show · BreadcrumbList / FAQPage malformed or FAQ not on the page
// WARNING:         Google's "recommended" fields that cannot be filled without inventing data (priceValidUntil, image, offers/review/aggregateRating)
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dir = args.find((a, i) => !a.startsWith('--') && !/^\d+$/.test(a) && !args[i - 1]?.startsWith('--')) || 'public';
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const root = path.resolve(dir), verbose = args.includes('--verbose'), limit = +opt('limit', 0) || 0;
const here = path.dirname(new URL(import.meta.url).pathname);

// ---- pages
const files = []; // [slug, file]
(function walk(d, rel) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) { if (rel === '' && e.name !== 'product') continue; walk(path.join(d, e.name), r); continue; }
    if (!r.startsWith('product/') || !e.name.endsWith('.html')) continue;
    files.push([e.name === 'index.html' ? path.basename(rel) : e.name.slice(0, -5), path.join(d, e.name)]);
  }
})(root, '');
let list = files;
const pick = opt('pages', null);
if (typeof pick === 'string') { const s = new Set(pick.split(',')); list = files.filter((f) => s.has(f[0])); }
else if (args.includes('--pins')) { const s = new Set(JSON.parse(fs.readFileSync(path.join(here, '../data/catalog/sample_pins.json'), 'utf8'))); list = files.filter((f) => s.has(f[0])); }
if (limit) list = list.slice(0, limit);
if (!list.length) { console.error('no product pages selected in ' + root); process.exit(2); }

const AVAIL = new Set(['InStock', 'OutOfStock', 'PreOrder', 'BackOrder', 'Discontinued', 'LimitedAvailability', 'SoldOut', 'InStoreOnly', 'OnlineOnly', 'PreSale'].map((x) => 'https://schema.org/' + x));
const UNITS = new Set(['MMT', 'INH', 'GRM', 'KGM', 'CMT', 'MTR']);
const strip = (h) => h.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ');
const deepKeys = (v, out = []) => { if (Array.isArray(v)) v.forEach((x) => deepKeys(x, out)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); deepKeys(x, out); } return out; };
const deepStrings = (v, out = []) => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach((x) => deepStrings(x, out)); else if (v && typeof v === 'object') Object.values(v).forEach((x) => deepStrings(x, out)); return out; };
const isUrl = (s) => typeof s === 'string' && /^https?:\/\/[^\s]+$/.test(s);

let redirects = 0, nErr = 0, nWarn = 0; const warnKinds = {}; let priced = 0, unpriced = 0;
for (const [slug, file] of list) {
  const html = fs.readFileSync(file, 'utf8'); const E = [], W = [];
  if (/<meta http-equiv=["']?refresh/i.test(html.slice(0, 1000))) { redirects++; continue; }   // alias of another product: no schema of its own
  const text = strip(html);
  const can = (/<link[^>]*rel=["']?canonical["']?[^>]*href=["']?([^"'\s>]+)/.exec(html) || /<link[^>]*href=["']?([^"'\s>]+)["']?[^>]*rel=["']?canonical/.exec(html) || [])[1];
  const blocks = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const docs = [];
  for (const b of blocks) { try { docs.push(JSON.parse(b)); } catch (e) { E.push('invalid JSON: ' + e.message); } }
  const flat = docs.flatMap((d) => (Array.isArray(d) ? d : [d]));
  for (const d of flat) { if (d['@context'] !== 'https://schema.org') E.push(`@context must be https://schema.org (${d['@type']})`); }
  const of = (t) => flat.filter((d) => d['@type'] === t);
  const prods = of('Product'), crumbs = of('BreadcrumbList'), faqs = of('FAQPage');
  if (prods.length !== 1) E.push(`expected exactly 1 Product, found ${prods.length}`);
  if (crumbs.length !== 1) E.push(`expected exactly 1 BreadcrumbList, found ${crumbs.length}`);
  const pageHasPrice = !/Price on request/.test(text);
  const shown = /data-inr=["']?([\d.]+)/.exec(html)?.[1];
  const P = prods[0];
  if (P) {
    if (!P.name || typeof P.name !== 'string') E.push('Product.name missing');
    if (!P.brand || P.brand['@type'] !== 'Brand' || !P.brand.name) E.push('Product.brand must be {"@type":"Brand","name":…}');
    for (const k of ['sku', 'mpn']) if (!P[k] || typeof P[k] !== 'string') E.push(`Product.${k} missing`);
    if (!P.description) W.push('no description');
    if (!isUrl(P.url)) E.push('Product.url must be an absolute URL'); else if (can && P.url !== can) E.push(`Product.url ${P.url} != canonical ${can}`);
    // images: only real photos
    for (const im of [].concat(P.image || [])) { if (!isUrl(im)) E.push('Product.image must be an absolute URL: ' + im); if (/placeholder|\.svg(\?|$)|illustration/i.test(im)) E.push('Product.image is a placeholder/illustration: ' + im); }
    if (!P.image) W.push('no image (no real photo for this product – recommended by Google, not invented)');
    // offers
    const hasPriceKey = deepKeys(P).some((k) => /^(price|lowPrice|highPrice|priceSpecification)$/.test(k));
    if (P.offers) {
      priced++;
      const offs = [].concat(P.offers);
      for (const o of offs) {
        if (o['@type'] !== 'Offer') E.push('offers[@type] must be Offer');
        if (o.priceCurrency !== 'INR') E.push('offers.priceCurrency must be INR, got ' + o.priceCurrency);
        const pr = Number(o.price);
        if (!(pr > 0) || !/^\d+(\.\d{1,2})?$/.test(String(o.price))) E.push('offers.price must be a positive number, got ' + JSON.stringify(o.price));
        if (!AVAIL.has(o.availability)) E.push('offers.availability invalid: ' + o.availability);
        if (o.availability === 'https://schema.org/InStock') E.push('InStock claimed, but the page says "Sourced to order"');
        if (!isUrl(o.url)) E.push('offers.url must be an absolute URL'); else if (can && o.url !== can) E.push(`offers.url ${o.url} != canonical ${can}`);
        if (!o.priceValidUntil) W.push('offers.priceValidUntil missing (recommended; we have no price validity date, so it is not invented)');
        if (!pageHasPrice) E.push('offers present but the page says "Price on request"');
        else if (shown && Math.abs(Number(shown) - pr) > 0.005) E.push(`offers.price ${o.price} != price shown on the page ${shown}`);
      }
    } else {
      unpriced++;
      if (hasPriceKey) E.push('no offers, but a price key is in the JSON-LD');
      if (pageHasPrice) E.push('page shows a price but the JSON-LD has no offers');
      W.push('no offers / review / aggregateRating → Google will not show a Product rich result for this page (no real price; nothing is invented)');
    }
    // additionalProperty must match the spec cards
    const specText = text;
    for (const pv of [].concat(P.additionalProperty || [])) {
      if (pv['@type'] !== 'PropertyValue' || !pv.name) { E.push('additionalProperty needs @type PropertyValue + name'); continue; }
      if (pv.value === undefined || pv.value === '' || pv.value === null) { E.push(`additionalProperty "${pv.name}" has no value`); continue; }
      if (pv.unitCode !== undefined) { if (!UNITS.has(pv.unitCode)) E.push(`additionalProperty "${pv.name}" unknown unitCode ${pv.unitCode}`); if (typeof pv.value !== 'number') E.push(`additionalProperty "${pv.name}" with unitCode needs a numeric value`); }
      const shownVal = typeof pv.value === 'number' ? new RegExp(`(^|[^\\d.])${String(pv.value).replace('.', '\\.')}(\\s|$)`) : null;
      const found = shownVal ? shownVal.test(specText) : specText.includes(pv.value);
      if (!found) E.push(`additionalProperty "${pv.name}"=${pv.value} is not shown on the page`);
    }
    if (P.weight && (P.weight['@type'] !== 'QuantitativeValue' || typeof P.weight.value !== 'number' || !UNITS.has(P.weight.unitCode))) E.push('Product.weight must be QuantitativeValue with numeric value + unitCode');
  }
  // anything placeholder-ish anywhere
  for (const s of deepStrings(flat)) if (/product-placeholder/i.test(s)) E.push('placeholder URL in JSON-LD: ' + s);
  // breadcrumbs
  for (const c of crumbs) {
    const items = c.itemListElement;
    if (!Array.isArray(items) || !items.length) { E.push('BreadcrumbList.itemListElement empty'); continue; }
    items.forEach((it, i) => {
      if (it['@type'] !== 'ListItem') E.push('breadcrumb item @type must be ListItem');
      if (it.position !== i + 1) E.push(`breadcrumb position ${it.position} should be ${i + 1}`);
      if (!it.name) E.push('breadcrumb item without name');
      if (!isUrl(it.item) && i < items.length - 1) E.push('breadcrumb item without absolute URL: ' + it.item);
      if (isUrl(it.item) && can && new URL(it.item).origin !== new URL(can).origin) E.push('breadcrumb URL on another host: ' + it.item);
    });
  }
  // FAQ must be visible on the page
  for (const f of faqs) {
    if (!Array.isArray(f.mainEntity) || !f.mainEntity.length) { E.push('FAQPage.mainEntity empty'); continue; }
    for (const q of f.mainEntity) {
      if (q['@type'] !== 'Question' || !q.name) E.push('FAQ question malformed');
      else if (!q.acceptedAnswer || q.acceptedAnswer['@type'] !== 'Answer' || !q.acceptedAnswer.text) E.push(`FAQ "${q.name}" has no acceptedAnswer.text`);
      else if (!text.includes(q.name) || !text.includes(q.acceptedAnswer.text)) E.push(`FAQ "${q.name}" is not visible on the page`);
    }
  }
  nErr += E.length; nWarn += W.length; for (const w of W) warnKinds[w] = (warnKinds[w] || 0) + 1;
  if (E.length || verbose) { console.log(`${E.length ? 'FAIL' : 'ok  '} ${slug}${P?.offers ? ' (priced)' : ''}`); E.forEach((e) => console.log('   ERROR  ' + e)); if (verbose) W.forEach((w) => console.log('   warn   ' + w)); }
}
console.log(`\n${list.length - redirects} pages, ${redirects} redirect pages skipped (${priced} with offers, ${unpriced} without) · ${nErr} error(s) · ${nWarn} warning(s)`);
for (const [w, n] of Object.entries(warnKinds)) console.log(`  warn x${n}: ${w}`);
process.exit(nErr ? 1 : 0);
