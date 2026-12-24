/* Bulk Upload: writing to the site. Two backends with the same interface:
   gateway = one update of the branch through Netlify Git Gateway, local = decap-server (working tree). */
(function () {
  'use strict';

  const fromB64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

  function gateway({ token, branch, baseBranch = 'main', fetch: f = (...a) => fetch(...a), root = '/.netlify/git/github' }) {
    let head = null;
    async function api(path, method = 'GET', body) {
      const res = await f(root + path, {
        method, headers: { Authorization: 'Bearer ' + (await token()), 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
      });
      if (!res.ok) {
        const e = new Error(res.status === 401 || res.status === 403
          ? `No permission to write to the site (${res.status}). Log in again, or ask for the editor role.`
          : `Git Gateway error ${res.status} on ${method} ${path.split('?')[0]}`);
        e.status = res.status;
        throw e;
      }
      return res.json();
    }
    async function loadHead() {
      try {
        const b = await api('/branches/' + encodeURIComponent(branch));
        head = { sha: b.commit.sha, tree: b.commit.commit.tree.sha, missing: false };
      } catch (e) {
        if (e.status !== 404 || branch === baseBranch) throw e;
        const b = await api('/branches/' + encodeURIComponent(baseBranch));   // test branch not there yet
        head = { sha: b.commit.sha, tree: b.commit.commit.tree.sha, missing: true };
      }
      return head;
    }
    return {
      kind: 'gateway', branch,
      async listProducts() {
        await loadHead();
        let tree = head.tree;
        for (const name of ['content', 'product']) {
          const t = await api('/git/trees/' + tree);
          const hit = t.tree.find((x) => x.path === name);
          if (!hit) return new Set();
          tree = hit.sha;
        }
        const t = await api('/git/trees/' + tree);
        if (t.truncated) throw new Error('The product folder is too large to list.');
        return new Set(t.tree.filter((x) => x.path.endsWith('.md') && !x.path.startsWith('_')).map((x) => x.path.slice(0, -3)));
      },
      async read(path) {
        if (!head) await loadHead();
        try { return fromB64((await api(`/contents/${enc(path)}?ref=${head.sha}`)).content); }
        catch (e) { if (e.status === 404) return null; throw e; }
      },
      /** parts: [{message, files: [{path, content}]}] - one commit per part, the branch moves once, at the end */
      async commit(parts, progress = () => {}) {
        let parent = head.sha, tree = head.tree;
        for (let i = 0; i < parts.length; i++) {
          progress(`Commit ${i + 1} of ${parts.length}…`);
          const t = await api('/git/trees', 'POST', { base_tree: tree, tree: parts[i].files.map((x) => ({ path: x.path, mode: '100644', type: 'blob', content: x.content })) });
          const c = await api('/git/commits', 'POST', { message: parts[i].message, tree: t.sha, parents: [parent] });
          parent = c.sha; tree = t.sha;
        }
        progress('Updating the branch…');
        if (head.missing) await api('/git/refs', 'POST', { ref: 'refs/heads/' + branch, sha: parent });
        else await api('/git/refs/heads/' + enc(branch), 'PATCH', { sha: parent, force: false });
        head = null;
        return parent;
      },
      reset() { head = null; },
    };
  }

  function local({ fetch: f = (...a) => fetch(...a), url = 'http://localhost:8081/api/v1' } = {}) {
    async function api(action, params = {}) {
      const res = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, params: { branch: 'main', ...params } }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`decap-server ${res.status}: ${out.error || action}`);
      return out;
    }
    let files = null;
    async function list(folder, extension) {
      return api('entriesByFolder', { folder, extension, depth: 1 });
    }
    return {
      kind: 'local', branch: 'working tree',
      ping: () => api('info'),
      async listProducts() {
        files = new Map((await list('content/product', 'md')).map((e) => [e.file.path, e.data]));
        return new Set([...files.keys()].map((p) => p.split('/').pop().slice(0, -3)).filter((s) => !s.startsWith('_')));
      },
      async read(path) {
        const folder = path.slice(0, path.lastIndexOf('/'));
        const hit = (await list(folder, path.split('.').pop())).find((e) => e.file.path === path);
        return hit ? hit.data : null;
      },
      async commit(parts, progress = () => {}) {
        for (let i = 0; i < parts.length; i++) {
          progress(`Writing part ${i + 1} of ${parts.length}…`);
          await api('persistEntry', {
            dataFiles: parts[i].files.map((x) => ({ slug: x.path.split('/').pop().replace(/\.\w+$/, ''), path: x.path, raw: x.content })),
            assets: [], options: { collectionName: 'products', commitMessage: parts[i].message, useWorkflow: false, status: 'draft' },
          });
        }
        return null;
      },
      reset() { files = null; },
    };
  }

  /**
   * Builds every file from the CURRENT state of the branch and writes it.
   * items: checked rows with status new|update; subs: new sub-categories; returns {products, created, updated, brands, categories, commits, sha}
   */
  async function publish({ B, rules, backend, items, subs, site, fileName, catalogRecord, progress = () => {} }) {
    progress('Reading the current site…');
    backend.reset();
    const existing = await backend.listProducts();
    const added = items.filter((r) => !existing.has(r.slug)).length;
    if (existing.size + added > rules.maxCmsProducts) {
      throw new Error(`Not published: ${existing.size} CMS products exist and this would add ${added}; the safe limit is ${rules.maxCmsProducts}.`);
    }
    const products = [];
    let n = 0;
    for (const r of items) {
      let base = null, body = '';
      if (existing.has(r.slug)) {
        if (r.status === 'new') throw new Error(`/product/${r.slug} was added by someone else since this sheet was checked. Upload the sheet again.`);
        const source = await backend.read(`content/product/${r.slug}.md`);
        if (source == null) throw new Error(`Could not read content/product/${r.slug}.md`);
        const md = B.readMarkdown(source);
        base = md.fm; body = md.body;
      } else if (r.status === 'update') {
        const p = await catalogRecord(r.slug);
        if (!p) throw new Error(`Could not read the current data of /product/${r.slug}. Wait for the site to finish building, then upload again.`);
        base = B.fromCatalog(p);
      }
      const fm = B.front(r.rec, r.slug, base);
      products.push({ path: `content/product/${r.slug}.md`, content: B.markdown(fm, body), fm, isNew: r.status === 'new' });
      if (++n % 25 === 0) progress(`Preparing ${n} of ${items.length} products…`);
    }

    const other = [];
    const brands = B.newBrandFiles(products.map((p) => p.fm), site);
    for (const b of brands) {
      if ((await backend.read(b.path)) == null) other.push({ path: b.path, content: b.content });
    }
    const used = subs.filter((s) => !s.exists && items.some((r) => r.group === s.key));
    const byCat = new Map();
    for (const s of used) byCat.set(s.parent, [...(byCat.get(s.parent) || []), s]);
    for (const [cat, list] of byCat) {
      const path = `data/categories/${cat}.yaml`;
      const source = await backend.read(path);
      if (source == null) throw new Error(`Could not read ${path}`);
      const next = B.addSubcategories(source, list);
      if (next !== source) other.push({ path, content: next });
    }

    const size = rules.commitSize, total = Math.ceil(products.length / size) || 1;
    const parts = [];
    for (let i = 0; i < total; i++) {
      const chunk = products.slice(i * size, (i + 1) * size);
      parts.push({
        message: `Bulk upload: ${fileName} (${chunk.length} products)` + (total > 1 ? ` part ${i + 1}/${total}` : ''),
        files: [...(i === 0 ? other : []), ...chunk.map(({ path, content }) => ({ path, content }))],
      });
    }
    const sha = await backend.commit(parts, progress);
    return {
      sha, commits: total, products, created: products.filter((p) => p.isNew).length, updated: products.filter((p) => !p.isNew).length,
      brands: brands.filter((b) => other.some((o) => o.path === b.path)), categories: other.filter((o) => o.path.startsWith('data/')).map((o) => o.path),
    };
  }

  globalThis.VWPublish = { gateway, local, publish };
})();
