#!/usr/bin/env node
// Time to first byte of product pages on a live site.
//   node scripts/measure_ttfb.mjs [--base https://vwimpex.netlify.app] [--n 20] [--urls a,b,c]
// URLs are picked at random from the site's own sitemap, so they are unlikely to have been requested recently; the
// "cache" column shows what the CDN says it did (a "fwd=miss" / "fwd=stale" first request really came from the origin store).
// Per URL: first = first request on a new connection (DNS + TCP + TLS + server)
//          repeat = the same URL again on another new connection (CDN cache warm)
//          reused = a third time on that open connection (what a click inside the site feels like)
import https from 'node:https';
import dns from 'node:dns';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const base = opt('base', 'https://vwimpex.netlify.app').replace(/\/$/, ''), N = +opt('n', 20);

const get = (url, agent) => new Promise((resolve, reject) => {
  const t0 = process.hrtime.bigint();
  // lookup bypasses nothing on purpose: a first visit pays for DNS too (the OS may cache it after the first URL)
  const req = https.get(url, { agent, lookup: dns.lookup, headers: { 'accept-encoding': 'br, gzip', 'user-agent': 'vw-ttfb-check' } }, (res) => {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve({ ms, status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  });
  req.on('error', reject);
  req.setTimeout(30000, () => req.destroy(new Error('timeout: ' + url)));
});

async function sitemapUrls() {
  const text = async (u) => (await (await fetch(u)).text());
  const locs = (x) => [...x.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const maps = locs(await text(`${base}/sitemap-main.xml`)).filter((u) => u.includes('/products-'));
  const all = [];
  for (const m of maps) all.push(...locs(await text(m.replace(/^https?:\/\/[^/]+/, base))));
  return all.map((u) => u.replace(/^https?:\/\/[^/]+/, base));
}

let urls = opt('urls', '') ? opt('urls', '').split(',') : null;
if (!urls) {
  const all = await sitemapUrls();
  urls = [];
  while (urls.length < Math.min(N, all.length)) { const u = all[Math.floor(Math.random() * all.length)]; if (!urls.includes(u)) urls.push(u); }
}

const rows = [];
for (const u of urls) {
  const one = () => new https.Agent({ keepAlive: false });
  const first = await get(u, one());
  const repeat = await get(u, one());
  const keep = new https.Agent({ keepAlive: true, maxSockets: 1 });
  await get(u, keep);
  const reused = await get(u, keep);
  keep.destroy();
  rows.push({ u, first: first.ms, repeat: repeat.ms, reused: reused.ms, status: first.status, cache: first.headers['cache-status'] || first.headers['x-cache'] || '', enc: first.headers['content-encoding'] || 'none', bytes: first.body.length });
  console.log(`${first.status}  first ${first.ms.toFixed(0).padStart(5)} ms  repeat ${repeat.ms.toFixed(0).padStart(5)} ms  reused ${reused.ms.toFixed(0).padStart(5)} ms  ${u.replace(base, '')}  [${rows.at(-1).cache.replace(/"/g, '')}]`);
}
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
console.log(`\n${rows.length} URLs on ${base}   (status 200: ${rows.filter((r) => r.status === 200).length}; compression: ${[...new Set(rows.map((r) => r.enc))].join(', ')}; median transfer ${(median(rows.map((r) => r.bytes)) / 1024).toFixed(1)} KB)`);
for (const k of ['first', 'repeat', 'reused']) console.log(`  ${k.padEnd(7)} median ${median(rows.map((r) => r[k])).toFixed(0).padStart(5)} ms   slowest ${Math.max(...rows.map((r) => r[k])).toFixed(0).padStart(5)} ms`);
