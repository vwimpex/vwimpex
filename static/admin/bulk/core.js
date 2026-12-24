/* Bulk Upload: reading, checking and building the files. No DOM, no network (tested by tests/bulk.test.mjs).
   Rules come from rules.json (also read by scripts/import_sheet.py) - keep the two checkers in step. */
(function () {
  'use strict';

  function create(RULES, XLSX, YAML) {
    const DIMS = RULES.dims, REQUIRED = RULES.required, OPTIONAL = RULES.optional, UNITS = RULES.units;
    const NA = new Set(RULES.na), IGNORED = new Set(RULES.ignoredHeaders);
    const FIELDS = {};
    for (const [k, [label, names]] of Object.entries(RULES.fields)) FIELDS[k] = { label, names };
    for (const k of DIMS) FIELDS[k + '_unit'] = { label: FIELDS[k].label + ' unit', names: FIELDS[k].names.flatMap((n) => RULES.unitSuffixes.map((s) => `${n} ${s}`)) };

    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const partKey = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
    const slugify = (s) => String(s).toLowerCase().replace(/[./'"()+,®*#]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

    // "d" and "D" (inner / outer diameter) differ only by case, so single letters are matched with their case
    const EXACT = { d: 'di', D: 'do', dunit: 'di_unit', Dunit: 'do_unit', dunits: 'di_unit', Dunits: 'do_unit', dmeasureunits: 'di_unit', Dmeasureunits: 'do_unit' };
    const ALIAS = {};
    for (const [k, f] of Object.entries(FIELDS)) for (const n of f.names) {
      const x = norm(n);
      if (!(x.startsWith('d') && ['', 'unit', 'units', 'measureunits'].includes(x.slice(1)))) ALIAS[x] = k;
    }
    const fieldOf = (h) => {
      const raw = String(h == null ? '' : h).replace(/[^A-Za-z0-9]/g, '');
      return EXACT[raw.slice(0, 1) + raw.slice(1).toLowerCase()] || ALIAS[raw.toLowerCase()];
    };

    /** Title case for text typed ALL CAPS; anything with a lower-case letter is left alone. Words with a digit and short
        words without a vowel (HTD, XL) stay as they are; `keep` = spellings to keep (brand, part number). */
    const SMALL = new Set(RULES.smallWords);
    function titleCase(s, keep = []) {
      s = String(s || '');
      if (/[a-z]/.test(s)) return s;
      const own = new Map(keep.join(' ').split(/\s+/).filter(Boolean).map((w) => [w.toUpperCase(), w]));
      let n = 0;
      return s.split(/(\s+)/).map((word) => {
        if (!word.trim()) return word;
        const first = n++ === 0;
        if (own.has(word.toUpperCase())) return own.get(word.toUpperCase());
        return word.replace(/[A-Z0-9']+/g, (w) => {
          if (/\d/.test(w) || (w.length > 1 && w.length <= 4 && !/[AEIOUY]/.test(w))) return w;
          const low = w.toLowerCase();
          if (!first && SMALL.has(low)) return low;
          return w.length === 1 ? w : w[0] + low.slice(1);
        });
      }).join('');
    }

    function Refused(message) { const e = new Error(message); e.refused = true; return e; }

    function text(v) {
      if (v == null) return '';
      const s = String(v).replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '').trim();
      return NA.has(s.toLowerCase()) ? '' : s;
    }

    // ---------- reading: the type is decided by the content; the extension must agree ----------
    function zipEntries(b) {   // names and unpacked sizes from the central directory
      const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      let end = -1;
      for (let i = b.length - 22; i >= 0 && i >= b.length - 22 - 65535; i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
      if (end < 0) return null;
      let p = dv.getUint32(end + 16, true);
      const out = [];
      for (let n = dv.getUint16(end + 10, true); n > 0; n--) {
        if (p + 46 > b.length || dv.getUint32(p, true) !== 0x02014b50) return null;
        const len = dv.getUint16(p + 28, true);
        out.push({ name: new TextDecoder().decode(b.subarray(p + 46, p + 46 + len)), size: dv.getUint32(p + 24, true) });
        p += 46 + len + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
      }
      return out;
    }

    function parseCSV(s) {
      const count = { ',': 0, ';': 0, '\t': 0 };
      let q = false;
      for (const c of s.slice(0, 8192)) { if (c === '"') q = !q; else if (!q && c in count) count[c]++; }
      const d = Object.keys(count).reduce((a, c) => (count[c] > count[a] ? c : a), ',');
      const rows = [];
      let row = [], cell = '', inq = false;
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (inq) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else inq = false; } else cell += c; }
        else if (c === '"' && cell === '') inq = true;
        else if (c === d) { row.push(cell); cell = ''; }
        else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
        else cell += c;
      }
      if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
      return rows;
    }

    /** bytes: Uint8Array -> { sheetName: rows } */
    function readFile(name, bytes) {
      const ext = (/\.[^.]*$/.exec(name) || [''])[0].toLowerCase();
      if (ext !== '.xlsx' && ext !== '.csv') throw Refused(`only .xlsx and .csv files are accepted, not "${ext || 'no extension'}"`);
      if (bytes.length > RULES.maxBytes) throw Refused(`file is ${(bytes.length / 1048576).toFixed(1)} MB; the limit is ${RULES.maxBytes / 1048576} MB`);
      const starts = (...sig) => sig.every((x, i) => bytes[i] === x);
      if (ext === '.xlsx') {
        const entries = starts(0x50, 0x4b, 3, 4) ? zipEntries(bytes) : null;
        if (!entries) throw Refused('not a readable Excel .xlsx file');
        if (!entries.some((e) => e.name === 'xl/workbook.xml')) throw Refused('not an Excel .xlsx file (no workbook inside)');
        if (entries.reduce((a, e) => a + e.size, 0) > RULES.maxUnzipped) throw Refused('the workbook is too large when unpacked');
        let wb;
        try { wb = XLSX.read(bytes, { type: 'array' }); } catch (e) { throw Refused('not a readable Excel .xlsx file'); }
        const sheets = {};
        wb.SheetNames.forEach((n, i) => {
          if (wb.Workbook && wb.Workbook.Sheets && wb.Workbook.Sheets[i] && wb.Workbook.Sheets[i].Hidden) return;
          const ws = wb.Sheets[n];
          if (!ws['!ref']) { sheets[n] = []; return; }
          const range = XLSX.utils.decode_range(ws['!ref']);
          range.s = { r: 0, c: 0 };
          sheets[n] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true, range });
        });
        return sheets;
      }
      if (starts(0x25, 0x50, 0x44, 0x46) || starts(0x50, 0x4b, 3, 4) || starts(0xd0, 0xcf, 0x11, 0xe0) || starts(0x89, 0x50, 0x4e, 0x47)
        || starts(0xff, 0xd8) || starts(0x47, 0x49, 0x46, 0x38) || bytes.indexOf(0) >= 0) throw Refused('not a CSV text file (the content is a PDF, image, Excel or other binary file)');
      let s;
      try { s = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { s = new TextDecoder('windows-1252').decode(bytes); }
      s = s.replace(/^\ufeff/, '');
      if (s.trimStart().startsWith('<')) throw Refused('not a CSV file (the content is HTML or XML)');
      return { Sheet1: parseCSV(s) };
    }

    function findHeader(sheets) {
      let best = null;
      for (const [sheet, rows] of Object.entries(sheets)) {
        for (let i = 0; i < Math.min(rows.length, RULES.headerScan); i++) {
          const cols = {}, ignored = [];
          (rows[i] || []).forEach((h, c) => {
            if (h == null || String(h).trim() === '') return;
            const k = fieldOf(h);
            if (k && !(k in cols)) cols[k] = c;
            else if (!IGNORED.has(norm(h))) ignored.push(String(h).trim() + (k ? ' (second column for the same field)' : ''));
          });
          if (REQUIRED.filter((k) => k in cols).length >= 2 && (!best || Object.keys(cols).length > Object.keys(best.cols).length)) best = { sheet, head: i, cols, ignored };
        }
      }
      if (!best) throw Refused(`no header row found in the first ${RULES.headerScan} rows (need at least two of: Brand, Part number, Category, Sub-category)`);
      return best;
    }

    /** File -> { sheet, head, cols, ignored, data: [{row, raw}] } */
    function parse(name, bytes) {
      const sheets = readFile(name, bytes);
      const h = findHeader(sheets), rows = sheets[h.sheet], data = [];
      for (let i = h.head + 1; i < rows.length; i++) {
        const raw = {};
        for (const [k, c] of Object.entries(h.cols)) raw[k] = text(rows[i] && rows[i][c]);
        if (Object.values(raw).some(Boolean)) data.push({ row: i + 1, raw });
      }
      return { ...h, rows, data };
    }

    // ---------- site data (from site-index/) ----------
    function siteFrom(meta) {
      const catmap = {}, submap = new Map();
      for (const c of meta.categories) {
        catmap[norm(c.name)] = catmap[norm(c.slug)] = c.slug;
        for (const [slug, shown, names] of c.subs) for (const n of names) { const k = c.slug + '|' + norm(n); if (!submap.has(k)) submap.set(k, [slug, shown]); }
        for (const [slug, shown] of c.subs) { const k = c.slug + '|' + norm(slug); if (!submap.has(k)) submap.set(k, [slug, shown]); }
      }
      const brands = new Map();
      for (const [k, [title, page, hidden, file]] of Object.entries(meta.brands)) brands.set(k, { title, page: !!page, hidden: !!hidden, file: !!file });
      return { cats: meta.categories, catmap, submap, brands, brandSlugs: new Set(meta.brandSlugs), cms: new Set(meta.cms), parts: new Map(), slugs: new Set([...meta.redirects, ...meta.cms]), loaded: new Set() };
    }
    /** adds one brand/<key>.json to the site */
    function addBrand(site, key, file) {
      for (const [part, slug, cat] of file.p) {
        const k = key + '|' + part;
        if (!site.parts.has(k)) site.parts.set(k, []);
        const list = site.parts.get(k);
        list.push({ slug, cat, cms: site.cms.has(slug) });
        list.sort((a, b) => b.cms - a.cms);
        site.slugs.add(slug);
      }
      for (const slug of file.taken) site.slugs.add(slug);
      site.loaded.add(key);
    }
    /** a CMS product saved after the site index was built (read from the branch) */
    function addCms(site, slug, fm) {
      site.cms.add(slug); site.slugs.add(slug);
      if (!fm.brand || !fm.part) return;
      const k = (norm(fm.brand) || '_') + '|' + partKey(fm.part);
      const list = (site.parts.get(k) || []).filter((m) => m.slug !== slug);
      site.parts.set(k, [{ slug, cat: fm.cat || '', cms: true }, ...list]);
    }
    /** CMS products deleted after the index was built */
    function dropStale(site, existing) {
      for (const [k, list] of site.parts) {
        const keep = list.filter((m) => !m.cms || existing.has(m.slug));
        if (keep.length !== list.length) site.parts.set(k, keep);
      }
    }
    /** brand index files the sheet needs */
    function brandsNeeded(site, parsed) {
      const keys = new Set();
      for (const { raw } of parsed.data) {
        const k = norm(raw.brand), b = site.brands.get(k);
        if (b && b.file && !site.loaded.has(k || '_')) keys.add(k || '_');
      }
      return [...keys];
    }

    // ---------- checks ----------
    function finding(check, field, { code, label = '', value = '', other = '' } = {}) {
      const [level, msg] = RULES.checks[check];
      return { level, code: code || check, field, message: msg.replace('{label}', () => label).replace('{value}', () => String(value)).replace('{other}', () => other) };
    }
    const number = (s) => {
      s = s.replace(/^(\d+),(\d{1,2})$/, '$1.$2');
      return /^(\d+(\.\d+)?|\.\d+|(\d+[ -])?\d+\/[1-9]\d*)$/.test(s) ? s : null;
    };
    const money = (s) => {
      s = s.replace(/^(₹|rs\.?|inr)\s*/i, '');
      if (/^\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
      return /^\d+(\.\d+)?$/.test(s) ? s : null;
    };

    function checkRow(raw, cols, site, emptyCols) {
      const found = [], sugg = [], v = { ...raw }, rec = {};
      const add = (check, field, o) => found.push(finding(check, field, o));
      const label = (k) => FIELDS[k].label;
      for (const k of REQUIRED) {
        const fixed = (v[k] || '').replace(/\s+/g, ' ');
        if (fixed !== (v[k] || '')) { sugg.push(`${label(k)}: remove extra spaces -> "${fixed}"`); v[k] = fixed; }
        if (!fixed) add('required_empty', k, { code: k + '_empty', label: label(k) });
      }
      for (const k of OPTIONAL) if (k in cols && !emptyCols.has(k) && !v[k]) add('optional_empty', k, { code: k + '_empty', label: label(k) });
      const cat = site.catmap[norm(v.category)];
      if (v.category && !cat) add('category_unknown', 'category', { value: v.category });
      rec.cat = cat || '';
      const sub = site.submap.get(cat + '|' + norm(v.sub));
      const subName = titleCase(v.sub);
      if (sub) { rec.sub = sub[0]; rec.subName = subName; }
      else if (v.sub) {
        rec.sub = slugify(v.sub); rec.subName = subName;
        if (!rec.sub) add('sub_bad', 'sub', { value: v.sub });
        else if (cat) add('new_subcategory', 'sub', { value: subName });
      }
      let brand = v.brand || '';
      const known = site.brands.get(norm(brand));
      if (known) brand = known.title; else if (brand) add('new_brand', 'brand', { value: brand });
      if (known && known.hidden) add('hidden_brand', 'brand', { value: brand });
      rec.brand = brand; rec.part = v.part || '';
      for (const k of ['name', 'desc', 'tech']) rec[k] = v[k] || '';
      rec.name = titleCase(rec.name, [rec.brand, rec.part]);
      for (const k of DIMS) {
        let val = v[k] || '';
        const unit = v[k + '_unit'] || '';
        let u = unit ? UNITS[unit.toLowerCase().replace(/\.+$/, '')] : '';
        if (unit && !u) add('unit_unknown', k + '_unit', { label: label(k) + ' unit', value: unit });
        if (!val) continue;
        const m = /^(.*?\d)\s*(mm|inch|inches|in|")$/i.exec(val);
        if (m) {
          const inline = UNITS[m[2].toLowerCase()];
          if (u && u !== inline) add('unit_conflict', k, { label: label(k), value: val, other: unit });
          val = m[1]; u = inline;
        }
        let n = number(val);
        if (n === null) { add('not_a_number', k, { label: label(k), value: val }); continue; }
        if (n.startsWith('.')) n = '0' + n;
        if (n === '0' || n === '0.0') continue;
        if (!u && !unit) { add('no_unit', k, { label: label(k), value: n }); sugg.push(`${label(k)} unit: MM`); u = 'mm'; }
        rec[k] = `${n} ${u || 'mm'}`;
      }
      for (const k of ['kg', 'gst', 'disc1', 'disc2']) {
        let val = v[k] || '';
        if (!val) continue;
        if (k !== 'kg') val = val.replace(/%+$/, '').trim();
        const n = number(val);
        if (n === null || n.includes('/')) add('not_a_number', k, { label: label(k), value: v[k] });
        else if (k !== 'kg' || (n !== '0' && n !== '0.0')) rec[k] = n.startsWith('.') ? '0' + n : n;
      }
      if (v.moq) { if (!/^\d+$/.test(v.moq)) add('not_whole', 'moq', { label: label('moq'), value: v.moq }); else if (+v.moq) rec.moq = v.moq; }
      if (v.hsn) { if (!/^\d{4,8}$/.test(v.hsn)) add('bad_hsn', 'hsn', { value: v.hsn }); else rec.hsn = v.hsn; }
      const price = v.price || '', n = price ? money(price) : '';
      if (price && n === null) add('not_a_number', 'price', { label: label('price'), value: price });
      else if (price && +n === 0) add('price_zero', 'price');
      else if (price) rec.price = +n;
      if ('price' in cols && (!price || (n && +n === 0))) sugg.push('MRP: price on request');
      for (const k of ['pdf', 'img']) if (v[k] && !/^(https?:\/\/|\/)\S+$/.test(v[k])) add('bad_url', k, { label: label(k), value: v[k] });
      for (const k of ['cage', 'seal', 'bore', 'lub', 'availability', 'pdf', 'img']) rec[k] = v[k] || '';
      rec.availability = RULES.availabilityWords[rec.availability] || rec.availability;
      return { rec, found, sugg };
    }

    /** parents: {groupKey: category slug} chosen for new sub-categories */
    function check(parsed, site, parents = {}) {
      const { cols, data } = parsed;
      const emptyCols = new Set(Object.keys(cols).filter((k) => data.length && !data.some((d) => d.raw[k])));
      const file = [
        ...REQUIRED.filter((k) => !(k in cols)).map((k) => finding('column_missing_required', k, { code: 'column_missing', label: FIELDS[k].label })),
        ...OPTIONAL.filter((k) => !(k in cols)).map((k) => finding('column_missing', k, { label: FIELDS[k].label })),
        ...OPTIONAL.filter((k) => emptyCols.has(k)).map((k) => finding('column_empty', k, { label: FIELDS[k].label })),
      ];
      if (!data.length) file.push(finding('no_rows', null));
      const fileError = file.some((f) => f.level === 'ERROR');

      const rows = data.map(({ row, raw }) => ({ row, ...checkRow(raw, cols, site, emptyCols) }));
      // new sub-categories: one group per category + name; the user may move a group to another parent category
      const groups = new Map();
      for (const r of rows) {
        if (!r.found.some((f) => f.code === 'new_subcategory')) continue;
        const key = r.rec.cat + '|' + r.rec.sub;
        if (!groups.has(key)) groups.set(key, { key, name: r.rec.subName, slug: r.rec.sub, parent: parents[key] || r.rec.cat, rows: [] });
        const g = groups.get(key);
        g.rows.push(r.row);
        r.group = key; r.rec.cat = g.parent; r.rec.subName = g.name;
        const there = site.submap.get(g.parent + '|' + norm(g.slug));   // the chosen parent has it already
        if (there) { r.rec.sub = there[0]; g.exists = true; }
      }

      const firstRow = new Map(), techN = new Map();
      for (const { rec } of rows) if (rec.tech) techN.set(rec.tech, (techN.get(rec.tech) || 0) + 1);
      for (const r of rows) {
        if (r.rec.part) {
          const key = norm(r.rec.brand) + '|' + partKey(r.rec.part);
          if (firstRow.has(key)) r.found.push(finding('duplicate_part', 'part', { value: firstRow.get(key) }));
          else firstRow.set(key, r.row);
        }
        if (techN.get(r.rec.tech) >= RULES.sameTech) r.found.push(finding('same_tech_text', 'tech', { value: techN.get(r.rec.tech) }));
      }

      const used = new Set(site.slugs);
      for (const r of rows) {
        const { rec } = r;
        let match = null;
        if (rec.brand && rec.part) {
          const same = site.parts.get((norm(rec.brand) || '_') + '|' + partKey(rec.part)) || [];
          match = same.find((m) => m.cat === rec.cat) || null;
          if (match) r.found.push(finding('on_site', 'part', { value: match.slug }));
          else if (same.length) r.found.push(finding('other_category', 'part'));
        }
        if (fileError || r.found.some((f) => f.level === 'ERROR')) { r.status = 'error'; continue; }
        if (match) { r.status = 'update'; r.slug = match.slug; r.cms = match.cms; }
        else {
          const base = [slugify(rec.brand), rec.cat, slugify(rec.part)].filter(Boolean).join('-').slice(0, 150).replace(/^-+|-+$/g, '');
          let slug = base, n = 2;
          while (used.has(slug)) slug = `${base}-${n++}`;
          r.status = 'new'; r.slug = slug;
        }
        used.add(r.slug);
      }
      const all = [...file, ...rows.flatMap((r) => r.found)];
      const counts = { ERROR: 0, WARNING: 0, NOTE: 0 };
      for (const f of all) counts[f.level]++;
      return { rows, file, counts, subs: [...groups.values()] };
    }

    // ---------- files ----------
    /** front matter of content/product/<slug>.md; base = current values of a product that is being updated */
    function front(rec, slug, base) {
      const given = {};
      for (const [k, v] of Object.entries(rec)) if (v !== '' && v != null) given[k] = v;
      let fm;
      if (base) {
        for (const k of ['brand', 'part']) if (base[k]) delete given[k];
        fm = { ...base, ...given };
      } else {
        fm = given;
        if (!fm.name) fm.name = [rec.brand, rec.part, rec.subName].filter(Boolean).join(' ');
        if (!fm.moq) fm.moq = '1';
      }
      fm.entry_type = 'product'; fm.slug = slug;
      fm.title = (base && base.title) || `${fm.brand} - ${fm.part}`;
      if (fm.price !== '' && fm.price != null && !isNaN(+fm.price)) fm.price = +fm.price; else delete fm.price;
      const out = {};
      for (const k of RULES.frontMatter) if (fm[k] !== '' && fm[k] != null) out[k] = fm[k];
      // an existing CMS file may hold other keys: keep them
      if (base) for (const [k, v] of Object.entries(fm)) if (!(k in out) && !RULES.frontMatter.includes(k) && v !== '' && v != null) out[k] = v;
      return out;
    }
    /** a record of the catalog data (static/pdata) as CMS values: only the CMS fields */
    function fromCatalog(p) {
      const out = {};
      for (const k of RULES.frontMatter) if (p[k] !== undefined && p[k] !== '') out[k] = typeof p[k] === 'boolean' || k === 'price' ? p[k] : String(p[k]);
      return out;
    }
    const markdown = (fm, body = '') => '---\n' + Object.entries(fm).map(([k, v]) => `${k}: ${JSON.stringify(v)}\n`).join('') + '---\n' + body;
    function readMarkdown(s) {
      const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(s);
      if (!m) throw new Error('file has no front matter');
      return { fm: YAML.load(m[1], { schema: YAML.CORE_SCHEMA }) || {}, body: s.slice(m[0].length) };
    }
    const pdataShard = (slug) => {   // FNV-1a, same as scripts/build_pdata.py
      let h = 0x811c9dc5;
      for (const b of new TextEncoder().encode(slug)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
      return (h % 4096).toString(16).padStart(3, '0');
    };

    /** data/categories/<cat>.yaml with the new sub-categories appended (the rest of the file is not touched) */
    function addSubcategories(source, subs) {
      const data = YAML.load(source) || {};
      const have = new Set((data.subcategories || []).map((s) => s.slug));
      const add = subs.filter((s) => !have.has(s.slug)).map((s) => ({ name: s.name, slug: s.slug }));
      if (!add.length) return source;
      const items = YAML.dump(add, { lineWidth: -1 });
      const lines = source.replace(/\n*$/, '\n').split('\n').slice(0, -1);
      let at = lines.findIndex((l) => /^subcategories:/.test(l));
      if (at < 0) return lines.join('\n') + '\nsubcategories:\n' + items;
      if (/^subcategories:\s*(\[\s*\])?\s*$/.test(lines[at]) === false) throw new Error('unexpected "subcategories:" line in the category file');
      lines[at] = 'subcategories:';
      let end = at + 1;
      while (end < lines.length && /^(\s|-|#|$)/.test(lines[end])) end++;
      const indent = ((lines.slice(at + 1, end).find((l) => /^\s*- /.test(l)) || '').match(/^\s*/) || [''])[0];
      lines.splice(end, 0, ...items.replace(/\n$/, '').split('\n').map((l) => indent + l));
      const out = lines.join('\n') + '\n';
      const got = YAML.load(out).subcategories || [];
      if (got.length !== (data.subcategories || []).length + add.length) throw new Error('could not add the sub-category to the category file');
      return out;
    }

    function newBrandFiles(records, site) {
      const out = new Map(), taken = new Set(site.brandSlugs);
      for (const fm of records) {
        const k = norm(fm.brand), known = site.brands.get(k);
        if ((known && known.page) || out.has(k)) continue;
        const base = slugify(fm.brand) || 'brand';
        let slug = base, n = 2;
        while (taken.has(slug)) slug = `${base}-${n++}`;
        taken.add(slug);
        out.set(k, { path: `content/brand/${slug}.md`, slug, title: fm.brand, content: markdown({ entry_type: 'brand', title: fm.brand, slug }) });
      }
      return [...out.values()];
    }

    return { FIELDS, norm, partKey, slugify, titleCase, fieldOf, text, readFile, parse, siteFrom, addBrand, addCms, dropStale, brandsNeeded, check, front, fromCatalog, markdown, readMarkdown, pdataShard, addSubcategories, newBrandFiles };
  }

  globalThis.VWBulk = { create };
})();
