import { Liquid, Tag } from 'liquidjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.resolve(process.env.OUT || path.join(root, 'dist'));
const BASE = (process.env.BASE_PATH || '').replace(/\/+$/, '');

const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const readJSON = (p) => JSON.parse(read(p));
const sample = JSON.parse(fs.readFileSync(path.join(here, 'sample.json'), 'utf8'));
const locale = readJSON('locales/en.default.json');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const R = (p) => {
  if (!p || /^(https?:|mailto:|#)/.test(p)) return p;
  const [pathname, hash = ''] = p.split('#');
  const clean = pathname.replace(/\/+$/, '');
  return BASE + (clean === '' ? '/' : clean + '/') + (hash ? '#' + hash : '');
};
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  throw new Error('not a jpeg');
}
const imagesBySrc = new Map();
function image(file, alt) {
  const { width, height } = jpegSize(fs.readFileSync(path.join(here, 'images', file)));
  const img = { src: `${BASE}/images/${file}`, width, height, aspect_ratio: width / height, alt };
  imagesBySrc.set(img.src, img);
  return img;
}
const products = sample.products.map((p) => {
  const variants = p.variants.map((v) => ({ ...v, option1: v.title }));
  const img = image(p.image, p.title);
  return {
    object_type: 'product',
    id: p.id,
    handle: p.handle,
    title: p.title,
    url: R(`/products/${p.handle}`),
    description: p.description,
    featured_image: img,
    images: [img],
    variants,
    price: Math.min(...variants.map((v) => v.price)),
    available: variants.some((v) => v.available),
    selected_or_first_available_variant: variants.find((v) => v.available) || variants[0],
    has_only_default_variant: false,
    metafields: { custom: { size: { value: p.size }, medium: { value: p.medium }, year: { value: p.year } } },
    collections: [],
    _collections: p.collections,
  };
});
const productsByHandle = Object.fromEntries(products.map((p) => [p.handle, p]));

const allCollection = { handle: 'all', title: 'All paintings', description: '', url: R('/collections/all'), products };
const collectionList = [
  ...sample.collections.map((c) => {
    const ps = products.filter((p) => p._collections.includes(c.handle));
    return { ...c, url: R(`/collections/${c.handle}`), products: ps };
  }),
  allCollection,
];
for (const c of collectionList) {
  c.products_count = c.products.length;
  c.featured_image = c.products[0]?.featured_image ?? null;
  if (c.handle !== 'all') for (const p of c.products) p.collections.push(c);
}
const collectionsByHandle = Object.fromEntries(collectionList.map((c) => [c.handle, c]));
const collections = Object.assign([...collectionList], collectionsByHandle);

const pages = sample.pages.map((pg) => ({
  ...pg,
  url: R(`/pages/${pg.handle}`),
  content: pg.content.replace(/href="(\/[^"]*)"/g, (_, h) => `href="${R(h)}"`),
}));

const cartItems = sample.cart.map((it) => {
  const product = productsByHandle[it.handle];
  const variant = product.variants[it.variant];
  return {
    product, variant, quantity: it.quantity, image: product.featured_image, url: product.url,
    url_to_remove: R('/cart'), final_line_price: variant.price * it.quantity,
  };
});
const cart = {
  items: cartItems,
  item_count: cartItems.reduce((n, i) => n + i.quantity, 0),
  total_price: cartItems.reduce((n, i) => n + i.final_line_price, 0),
};
const settings = {};
for (const group of readJSON('config/settings_schema.json')) {
  for (const s of group.settings || []) if (s.id && 'default' in s) settings[s.id] = s.default;
}
const settingsData = readJSON('config/settings_data.json');
const current = typeof settingsData.current === 'string' ? settingsData.presets[settingsData.current] : settingsData.current;
const { sections: staticSections = {}, ...currentSettings } = current;
Object.assign(settings, currentSettings);
const engine = new Liquid({
  partials: path.join(root, 'snippets'),
  extname: '.liquid',
  strictFilters: true,
  jsTruthy: false,
});

const kv = (args) => Object.fromEntries(args.filter(Array.isArray));
const pos = (args) => args.filter((a) => !Array.isArray(a));

function translate(key, vars = {}) {
  let v = key.split('.').reduce((o, k) => (o == null ? o : o[k]), locale);
  if (v && typeof v === 'object' && 'count' in vars) v = vars.count === 1 ? v.one : v.other;
  if (typeof v !== 'string') throw new Error(`Missing translation: ${key}`);
  return v.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => String(vars[k] ?? ''));
}
const money = (cents) => '$' + (Number(cents || 0) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

engine.registerFilter('t', (key, ...args) => translate(key, kv(args)));
engine.registerFilter('asset_url', (name) => `${BASE}/assets/${name}`);
engine.registerFilter('stylesheet_tag', (url) => `<link href="${url}" rel="stylesheet" type="text/css" media="all" />`);
engine.registerFilter('preload_tag', (url, ...args) =>
  `<link href="${url}" rel="preload" ${Object.entries(kv(args)).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}>`);
engine.registerFilter('money', money);
engine.registerFilter('money_without_trailing_zeros', (c) => money(c).replace(/\.00$/, ''));
engine.registerFilter('image_url', (img, ...args) => {
  if (!img) return '';
  const src = typeof img === 'string' ? img : img.src;
  const w = kv(args).width;
  if (w) imagesBySrc.set(`${src}#w=${w}`, imagesBySrc.get(src));
  return w ? `${src}#w=${w}` : src;
});
engine.registerFilter('image_tag', (url, ...args) => {
  const [src, w] = String(url).split('#w=');
  const img = imagesBySrc.get(src) || {};
  const a = kv(args);
  const width = Math.min(Number(w) || img.width, img.width || Infinity);
  const height = img.aspect_ratio ? Math.round(width / img.aspect_ratio) : '';
  const attrs = { src, alt: a.alt ?? img.alt ?? '', width, height, ...a };
  delete attrs.widths;
  return `<img ${Object.entries(attrs).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}>`;
});
engine.registerFilter('placeholder_svg_tag', (_, cls = '') =>
  `<svg class="${esc(cls)}" viewBox="0 0 400 500" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M60 380l90-120 70 80 50-60 70 100z"/><circle cx="280" cy="170" r="34"/></svg>`);
engine.registerFilter('default_pagination', () => '');
engine.registerFilter('default_errors', () => '');
const FORM_ACTIONS = {
  product: { action: '/cart/add', enctype: 'multipart/form-data' },
  customer: { action: '/contact' },
  contact: { action: '/contact' },
  storefront_password: { action: '/password' },
};
function splitArgs(s) {
  const parts = []; let cur = ''; let q = null;
  for (const ch of s) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === ',') { parts.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}
engine.registerTag('form', class extends Tag {
  constructor(token, remain, liquid, parser) {
    super(token, remain, liquid);
    const [type, ...rest] = splitArgs(token.args);
    this.type = type.replace(/^['"]|['"]$/g, '');
    this.attrs = rest.map((p) => p.match(/^([\w-]+)\s*:\s*(.+)$/s)).filter(Boolean).map((m) => [m[1], m[2]]);
    this.tpls = [];
    const stream = parser.parseStream(remain)
      .on('tag:endform', () => stream.stop())
      .on('template', (t) => this.tpls.push(t))
      .on('end', () => { throw new Error(`${token.getText()} is not closed`); });
    stream.start();
  }
  *render(ctx, emitter) {
    const conf = FORM_ACTIONS[this.type] || { action: '/' };
    const attrs = { method: 'post', action: R(conf.action), 'accept-charset': 'UTF-8' };
    if (conf.enctype) attrs.enctype = conf.enctype;
    for (const [k, expr] of this.attrs) attrs[k] = this.liquid.evalValueSync(expr, ctx);
    ctx.push({ form: { posted_successfully: false, errors: null, name: '', email: '', body: '' } });
    const html = yield this.liquid.renderer.renderTemplates(this.tpls, ctx);
    ctx.pop();
    const a = Object.entries(attrs).map(([k, v]) => (v === '' ? k : `${k}="${esc(v)}"`)).join(' ');
    emitter.write(`<form ${a}><input type="hidden" name="form_type" value="${this.type}"><input type="hidden" name="utf8" value="✓">${html}</form>`);
  }
});
engine.registerTag('paginate', class extends Tag {
  constructor(token, remain, liquid, parser) {
    super(token, remain, liquid);
    this.tpls = [];
    const stream = parser.parseStream(remain)
      .on('tag:endpaginate', () => stream.stop())
      .on('template', (t) => this.tpls.push(t))
      .on('end', () => { throw new Error(`${token.getText()} is not closed`); });
    stream.start();
  }
  *render(ctx, emitter) {
    ctx.push({ paginate: { pages: 1, current_page: 1, parts: [] } });
    emitter.write(yield this.liquid.renderer.renderTemplates(this.tpls, ctx));
    ctx.pop();
  }
});
let pageGlobals = {};
engine.registerTag('section', class extends Tag {
  constructor(token, remain, liquid) {
    super(token, remain, liquid);
    this.name = token.args.trim().replace(/^['"]|['"]$/g, '');
  }
  *render(ctx, emitter) {
    emitter.write(renderSection(this.name, this.name, staticSections[this.name] || {}));
  }
});
const SCHEMA = /\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/;
const prep = (src) => src.replace(SCHEMA, '').replace(/posted_successfully\?/g, 'posted_successfully');

function resolveSettings(defs = [], raw = {}) {
  const o = {};
  for (const s of defs) {
    if (!s.id) continue;
    let v = raw && s.id in raw ? raw[s.id] : s.default;
    if (s.type === 'product') v = v ? productsByHandle[v] ?? null : null;
    else if (s.type === 'collection') v = v ? collectionsByHandle[v] ?? null : null;
    else if (s.type === 'product_list') v = (v || []).map((h) => productsByHandle[h]).filter(Boolean);
    else if (s.type === 'collection_list') v = (v || []).map((h) => collectionsByHandle[h]).filter(Boolean);
    else if (s.type === 'link_list') v = v ? pageGlobals.linklists[v] ?? null : null;
    else if (s.type === 'url') v = v ? R(String(v).replace(/^shopify:\/\//, '/')) : null;
    o[s.id] = v;
  }
  return o;
}

function renderSection(type, id, conf) {
  const src = read(`sections/${type}.liquid`);
  const m = src.match(SCHEMA);
  const schema = m ? JSON.parse(m[1]) : {};
  const blocksConf = conf.blocks || {};
  const blocks = (conf.block_order || Object.keys(blocksConf))
    .filter((bid) => !blocksConf[bid].disabled)
    .map((bid) => {
      const b = blocksConf[bid];
      const def = (schema.blocks || []).find((x) => x.type === b.type) || {};
      return { id: bid, type: b.type, settings: resolveSettings(def.settings, b.settings), shopify_attributes: '' };
    });
  const section = { id, settings: resolveSettings(schema.settings, conf.settings), blocks };
  const html = engine.parseAndRenderSync(prep(src), { section }, { globals: pageGlobals });
  return `<div id="shopify-section-${id}" class="shopify-section${schema.class ? ' ' + schema.class : ''}">${html}</div>`;
}
const store = {
  cartUrl: R('/cart'),
  variants: Object.fromEntries(products.flatMap((p) => p.variants.map((v) => [v.id, {
    product: p.title, title: v.title, price: v.price, available: v.available, url: p.url,
    image: p.featured_image.src, ratio: p.featured_image.aspect_ratio, max: v.title === settings.original_option ? 1 : 99,
  }]))),
  products: Object.fromEntries(products.map((p) => [p.url, { title: p.title, collections: p.collections.map((c) => c.title) }])),
  strings: {
    cart: Object.fromEntries(['remove', 'quantity', 'subtotal', 'taxes', 'update', 'checkout'].map((k) => [k, translate(`cart.${k}`)])),
    search: locale.search.results,
    newsletter: translate('newsletter.success'),
    contact: translate('contact.success'),
  },
};

function linklistsFor(currentPath) {
  return Object.fromEntries(Object.entries(sample.menus).map(([handle, links]) => [handle, {
    handle,
    links: links.map((l) => ({ title: l.title, url: R(l.url), active: R(l.url) === currentPath })),
  }]));
}

let built = 0;
function build(routePath, templateName, title, objects = {}) {
  const tpl = readJSON(`templates/${templateName}.json`);
  const [name, suffix] = templateName.split('.');
  const file = routePath === '/404' ? '404.html' : path.join(routePath.replace(/^\//, ''), 'index.html');
  const currentPath = routePath === '/404' ? '' : R(routePath);
  pageGlobals = {
    shop: { name: sample.shop.name, url: '' },
    settings,
    collections,
    cart,
    request: { locale: { iso_code: 'en' }, path: currentPath },
    routes: {
      root_url: R('/'), cart_url: R('/cart'), search_url: R('/search'), collections_url: R('/collections'),
      all_products_collection_url: R('/collections/all'),
    },
    template: { name, suffix: suffix || null },
    page_title: title,
    page_description: '',
    canonical_url: currentPath,
    content_for_header: `<script src="${BASE}/assets/store.js"></script><script src="${BASE}/assets/site.js" defer></script>`,
    search: { performed: true, terms: '', results: products, results_count: products.length },
    ...objects,
  };
  pageGlobals.linklists = linklistsFor(currentPath);
  const content = tpl.order
    .filter((k) => !tpl.sections[k].disabled)
    .map((k) => renderSection(tpl.sections[k].type, `template--${name}__${k}`, tpl.sections[k]))
    .join('\n');
  pageGlobals.content_for_layout = content;
  const layout = tpl.layout === false ? '{{ content_for_layout }}' : read(`layout/${tpl.layout || 'theme'}.liquid`);
  const html = engine.parseAndRenderSync(prep(layout), {}, { globals: pageGlobals });
  if (/Liquid error|translation missing/i.test(html)) throw new Error(`Render problem in ${routePath}`);
  const dest = path.join(out, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, html);
  built++;
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });
fs.cpSync(path.join(here, 'images'), path.join(out, 'images'), { recursive: true });
fs.copyFileSync(path.join(here, 'site.js'), path.join(out, 'assets', 'site.js'));
fs.writeFileSync(path.join(out, 'assets', 'store.js'), `window.STORE = ${JSON.stringify(store)};\n`);
fs.writeFileSync(path.join(out, '.nojekyll'), '');

const shop = sample.shop.name;
build('/', 'index', shop);
for (const c of collectionList) build(`/collections/${c.handle}`, 'collection', c.title, { collection: c });
for (const p of products) build(`/products/${p.handle}`, 'product', p.title, { product: p });
build('/collections', 'list-collections', 'Themes');
build('/cart', 'cart', 'Cart');
build('/search', 'search', 'Search');
for (const pg of pages) build(`/pages/${pg.handle}`, pg.template, pg.title, { page: pg });
build('/404', '404', 'Page not found');

console.log(`Built ${built} pages`);
