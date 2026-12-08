/* Live-like previews for the Decap editor (no build step: uses Decap's global h + createClass).
   Markup + class names mirror the real Hugo templates (layouts/brand, products, product, page-hero), and the site CSS is loaded
   from /admin/preview.css (a stable copy of the CSS bundle, published by layouts/admin/page.json).
   Images always go through props.getAsset so freshly uploaded images show before saving. */
(function () {
  if (!window.CMS || !window.h || !window.createClass) return;
  var CMS = window.CMS, h = window.h, createClass = window.createClass;

  CMS.registerPreviewStyle('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Sora:wght@600;700;800&display=swap');
  CMS.registerPreviewStyle('/admin/preview.css');

  // ---- helpers ----
  function get(props, key) {                       // top-level field value ('' when empty)
    var v = props.entry.getIn(['data', key]);
    return v === undefined || v === null ? '' : v;
  }
  function getIn(props, path) {                    // nested field value
    var v = props.entry.getIn(['data'].concat(path));
    return v === undefined || v === null ? '' : v;
  }
  function asset(props, value) {                   // uploaded or external image -> usable URL
    if (!value) return '';
    try { return String(props.getAsset(value)); } catch (e) { return String(value); }
  }
  function list(v) { return v && v.toJS ? v.toJS() : (v || []); }
  function when(cond, node) { return cond ? node : null; }
  function crumbs(parts) {                         // "Home / Brands / X"
    var out = [h('a', { key: 'home' }, 'Home')];
    parts.forEach(function (p, i) { out.push(' ', h('span', { key: 's' + i }, '/'), ' ', h('span', { key: 'p' + i }, p)); });
    return h('nav', { className: 'breadcrumb' }, out);
  }
  function pageHero(eyebrow, title, lead, crumb) {
    return h('section', { className: 'page-hero' }, h('div', { className: 'container' },
      crumbs([crumb || title]),
      when(eyebrow, h('p', { className: 'eyebrow' }, eyebrow)),
      h('h1', null, title),
      when(lead, h('p', { className: 'lead' }, lead))));
  }
  function hasField(props, name) {                 // widgetFor() on a missing field can throw
    return !!(props.fields && props.fields.some && props.fields.some(function (f) { return f.get('name') === name; }));
  }
  function note(text) {
    return h('p', { style: { textAlign: 'center', color: '#6b7b88', font: '12px/1.4 Inter, sans-serif', margin: '12px 0' } }, text);
  }

  // ---- Brand (layouts/brand/page.html) ----
  var BrandPreview = createClass({
    render: function () {
      var p = this.props, title = get(p, 'title') || 'Brand name', logo = asset(p, get(p, 'logo'));
      return h('div', null,
        h('section', { className: 'page-hero' }, h('div', { className: 'container brand-hero' },
          h('div', { className: 'brand-logo-box' }, logo
            ? h('img', { src: logo, alt: title + ' logo', width: 160, height: 80 })
            : h('span', { className: 'brand-initial brand-initial-xl' }, title.substr(0, 2))),
          h('div', null,
            crumbs(['Brands', title]),
            h('p', { className: 'eyebrow' }, 'Brand'),
            h('h1', null, title),
            h('div', { className: 'hero-actions' }, h('a', { className: 'btn btn-primary' }, 'Get a ' + title + ' quote'))))),
        h('section', { className: 'section section-tight' }, h('div', { className: 'container brand-layout' },
          h('div', { className: 'prose brand-prose' }, p.widgetFor('body')),
          h('aside', { className: 'contact-side' }, h('div', { className: 'card' },
            h('h3', null, 'Why buy ' + title + ' from VW Impex'),
            h('ul', { className: 'check-list check-list-sm' },
              h('li', null, 'Genuine parts, sourced worldwide'),
              h('li', null, 'Hard-to-find and obsolete numbers'),
              h('li', null, '9-day delivery rate')),
            h('a', { className: 'btn btn-primary btn-block' }, 'Request a quote'))))),
        note('Preview: the product list of this brand is added by the website.'));
    }
  });

  // ---- Category (layouts/products/page.html) ----
  var CategoryPreview = createClass({
    render: function () {
      var p = this.props, name = get(p, 'name') || 'Category name', img = asset(p, get(p, 'image')), subs = list(p.entry.getIn(['data', 'subcategories']));
      return h('div', null,
        h('section', { className: 'page-hero' }, h('div', { className: 'container cat-hero' },
          h('div', null,
            crumbs([name]),
            h('p', { className: 'eyebrow' }, 'Product category'),
            h('h1', null, name),
            when(get(p, 'blurb'), h('p', { className: 'lead' }, get(p, 'blurb'))),
            h('div', { className: 'cat-meta' }, h('span', { className: 'badge badge-soft' }, subs.length + ' sub-categories'))),
          h('div', { className: 'cat-visual' }, img
            ? h('img', { src: img, alt: '', width: 180, height: 180 })
            : h('span', { className: 'icon-badge icon-badge-xl' }, get(p, 'icon'))))),
        h('section', { className: 'section section-tight' }, h('div', { className: 'container' },
          when(get(p, 'description'), h('p', { className: 'prose' }, get(p, 'description'))),
          h('h2', { className: 'block-title' }, 'Shop by sub-category'),
          h('div', { className: 'sub-grid' }, subs.map(function (s, i) {
            return h('a', { className: 'sub-card', key: i }, h('span', null, s.name || 'Sub-category'));
          })))),
        note('Preview: the product list is added by the website.'));
    }
  });

  // ---- Product (layouts/product/page.html) ----
  function dim(label, sym, value) {
    if (!value) return null;
    var parts = String(value).split(' ');
    return h('li', { key: label }, h('span', { className: 'l' }, label + ' ', h('em', null, sym)),
      h('div', { className: 'v' }, h('b', null, parts[0]), h('i', null, parts.slice(1).join(' '))));
  }
  var ProductPreview = createClass({
    render: function () {
      var p = this.props, brand = get(p, 'brand'), part = get(p, 'part'), img = asset(p, get(p, 'img')),
          price = parseFloat(get(p, 'price')) || 0, kg = get(p, 'kg');
      var specs = [['Brand', brand], ['Part number', part], ['Category', get(p, 'cat')], ['Sub-category', get(p, 'sub')], ['Type', get(p, 'subName')],
        ['Inner diameter', get(p, 'di')], ['Outer diameter', get(p, 'do')], ['Width', get(p, 'w')], ['Length', get(p, 'l')], ['Weight (kg)', kg],
        ['Bore', get(p, 'bore')], ['Cage', get(p, 'cage')], ['Seal', get(p, 'seal')], ['Lubrication', get(p, 'lub')],
        ['Minimum order qty', get(p, 'moq')], ['HSN code', get(p, 'hsn')]].filter(function (r) { return r[1] !== ''; });
      return h('div', null,
        h('section', { className: 'section-tight pd-top' }, h('div', { className: 'container pd-layout' },
          h('div', { className: 'pd-gallery' },
            h('div', { className: 'pd-stage' },
              h('div', { className: 'pd-pane' }, img ? h('img', { src: img, alt: get(p, 'title'), width: 300, height: 300 }) : h('p', { className: 'pd-note' }, 'No photo: the website shows a bearing illustration')),
              when(brand, h('span', { className: 'pd-chip' }, brand)))),
          h('div', { className: 'pd-info' },
            h('div', { className: 'pd-badges' },
              when(get(p, 'subName'), h('span', { className: 'pd-pill' }, get(p, 'subName'))),
              when(brand, h('span', { className: 'pd-genuine' }, 'Genuine ' + brand))),
            h('h1', { className: 'pd-title' }, brand + ' ', h('span', null, part)),
            h('p', { className: 'pd-sub' }, 'Part no. ', h('strong', null, part)),
            h('ul', { className: 'pd-dims' }, dim('Bore', 'd', get(p, 'di')), dim('Outer dia.', 'D', get(p, 'do')), dim('Width', 'B', get(p, 'w')),
              kg ? dim('Weight', '', kg + ' kg') : null),
            h('div', { className: 'pd-price' },
              h('span', { className: 'pd-price-l' }, price > 0 ? 'Indicative price' : 'Price'),
              price > 0
                ? h('p', { className: 'price pd-price-v' }, '₹' + price.toLocaleString('en-IN'), ' ', h('small', null, 'excl. GST'))
                : h('p', { className: 'pd-price-v pd-price-req' }, 'Price on request'))))),
        h('section', { className: 'pd-sec' }, h('div', { className: 'container' },
          when(get(p, 'desc'), h('p', null, get(p, 'desc'))),
          h('h2', null, 'Specifications'),
          h('table', { style: { borderCollapse: 'collapse', width: '100%', maxWidth: 560 } }, h('tbody', null, specs.map(function (r) {
            return h('tr', { key: r[0] }, h('th', { style: { textAlign: 'left', padding: '6px 12px 6px 0', color: '#5b6b78', fontWeight: 500 } }, r[0]),
              h('td', { style: { padding: '6px 0', fontWeight: 600 } }, String(r[1])));
          }))),
          when(get(p, 'tech'), h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit', marginTop: 16 } }, get(p, 'tech'))))),
        note('Preview: related products and the quote form are added by the website.'));
    }
  });

  // ---- Pages (layouts/page.html + page-hero) ----
  var PagePreview = createClass({
    render: function () {
      var p = this.props, title = get(p, 'heading') || get(p, 'title') || 'Page title';
      return h('div', null,
        pageHero(get(p, 'eyebrow'), title, get(p, 'lead'), get(p, 'title') || title),
        h('section', { className: 'section section-tight' }, h('div', { className: 'container' }, h('div', { className: 'prose' }, hasField(p, 'body') ? p.widgetFor('body') : null))),
        note('Preview: forms and lists on this page are added by the website.'));
    }
  });

  // ---- Home page (hero + the heading of each section) ----
  var HomePreview = createClass({
    render: function () {
      var p = this.props, bg = asset(p, getIn(p, ['hero', 'image']));
      var sections = ['categories', 'brands', 'why', 'steps', 'values', 'cta'].map(function (k) {
        var head = getIn(p, [k, 'heading']) || getIn(p, [k, 'title']);
        if (!head) return null;
        return h('section', { className: 'section', key: k }, h('div', { className: 'container' },
          when(getIn(p, [k, 'eyebrow']), h('p', { className: 'eyebrow' }, getIn(p, [k, 'eyebrow']))),
          h('h2', null, head),
          when(getIn(p, [k, 'lead']) || getIn(p, [k, 'text']), h('p', { className: 'lead' }, getIn(p, [k, 'lead']) || getIn(p, [k, 'text'])))));
      });
      return h('div', null,
        h('section', { className: 'hero', style: bg ? { backgroundImage: 'linear-gradient(rgba(10,30,50,.65),rgba(10,30,50,.65)), url(' + bg + ')', backgroundSize: 'cover', backgroundPosition: 'center' } : null },
          h('div', { className: 'container' },
            when(getIn(p, ['hero', 'eyebrow']), h('p', { className: 'eyebrow' }, getIn(p, ['hero', 'eyebrow']))),
            h('h1', null, getIn(p, ['hero', 'heading']), ' ', h('span', { className: 'accent' }, getIn(p, ['hero', 'headingAccent']))),
            when(getIn(p, ['hero', 'lead']), h('p', { className: 'lead' }, getIn(p, ['hero', 'lead']))))),
        sections,
        note('Preview: shows the hero and the section headings; product cards, brand logos and steps are drawn by the website.'));
    }
  });

  // Template names are shared between collections and file-collection entries: the Brands collection and the "Brands" page
  // (Pages > brands) are both called "brands", so one template picks the layout by collection.
  var BrandsOrPage = createClass({
    render: function () {
      var Comp = /^pages/.test(this.props.collection.get('name')) ? PagePreview : BrandPreview;
      return h(Comp, this.props);
    }
  });
  CMS.registerPreviewTemplate('brands', BrandsOrPage);
  CMS.registerPreviewTemplate('categories', CategoryPreview);
  CMS.registerPreviewTemplate('products', ProductPreview);
  CMS.registerPreviewTemplate('home', HomePreview);
  ['about', 'contact', 'quote', 'signin', 'signup', 'thanks', 'account', 'forgot', 'reset', 'terms', 'privacy', 'returns', 'cookies', 'search'].forEach(function (n) {
    CMS.registerPreviewTemplate(n, PagePreview);
  });
})();
