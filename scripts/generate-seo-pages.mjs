// generate-seo-pages.mjs — static SEO pages for the Store storefront.
//
// Reads every document from the Firestore 'products' collection (public
// read, via the REST API with the public web API key from
// storefront/firebase-config.js — that key is public by design: every
// visitor's browser receives it) and writes, for each product:
//   storefront/product/<docId>/index.html
// plus storefront/sitemap.xml and storefront/robots.txt.
//
// The product page reuses the live shell (storefront/index.html) with
// the product's name, price, description and image rendered in the raw
// HTML, so crawlers see the product without running JavaScript.
//
// Plain Node, no npm dependencies. Run: node scripts/generate-seo-pages.mjs
// Exit code is non-zero on any fetch or generation failure.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STOREFRONT = path.join(ROOT, 'storefront');
const SITE_URL = 'https://store-3384c.web.app';
const PROJECT_ID = 'store-3384c';

function fail(message) {
  console.error(`generate-seo-pages: ${message}`);
  process.exit(1);
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Western digits only (0-9), with thousands separators.
function money(n) {
  return `${Number(n || 0).toLocaleString('en-US')} ج.م`;
}

// --- Firestore typed-value decoding ---------------------------------------
function decode(value) {
  if (value == null || typeof value !== 'object') return value;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('booleanValue' in value) return value.booleanValue === true;
  if ('timestampValue' in value) return value.timestampValue;
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode);
  if ('mapValue' in value) {
    const out = {};
    for (const [k, v] of Object.entries(value.mapValue.fields || {})) out[k] = decode(v);
    return out;
  }
  return value;
}

function decodeDoc(doc) {
  const id = doc.name.split('/').pop();
  const fields = {};
  for (const [k, v] of Object.entries(doc.fields || {})) fields[k] = decode(v);
  return { id, ...fields };
}

function lastmodOf(p) {
  const ts = p.updatedAt || p.createdAt;
  if (typeof ts !== 'string') return null;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

// Only a real URL counts as an image. (The live catalogue currently
// stores the literal string "[object Object]" in imageUrl/images for
// at least one product — a bad write from the admin side. That string
// is not an image and must never reach og:image or an <img> src.)
function isUsableImageUrl(u) {
  return typeof u === 'string' && u !== '' && /^(https?:\/\/|\/)/.test(u) && !u.includes('[object Object]');
}

function coverImage(p) {
  const imgs = Array.isArray(p.images) ? p.images : [];
  const first = imgs.find((i) => {
    const u = typeof i === 'string' ? i : i && i.url;
    return isUsableImageUrl(u);
  });
  if (first) return typeof first === 'string' ? first : first.url;
  if (isUsableImageUrl(p.imageUrl)) return p.imageUrl;
  return '';
}

// --- Shell -----------------------------------------------------------------
function loadShell() {
  const shellPath = path.join(STOREFRONT, 'index.html');
  let shell;
  try {
    shell = readFileSync(shellPath, 'utf8');
  } catch (err) {
    fail(`cannot read ${shellPath}: ${err.message}`);
  }
  // The shell is the contract: every anchor below must match, or the
  // generator fails loudly instead of shipping a broken page.
  const anchors = [
    '<title>سوقنا — متجر إلكتروني | الدفع عند الاستلام</title>',
    '<link rel="canonical" href="https://store-3384c.web.app/" />',
    '<link rel="stylesheet" href="styles.css" />',
    '<script src="firebase-config.js"></script>',
    '<script src="bundle-gateway.js"></script>',
    '<script type="module" src="app.js"></script>',
    '<script src="souqna-adapter.js" defer></script>',
    '<div id="view-home">',
    '    <main>\n',
  ];
  for (const a of anchors) {
    if (!shell.includes(a)) fail(`shell anchor missing in index.html: ${JSON.stringify(a)}`);
  }
  return shell;
}

function productDetailHtml(p) {
  const url = `${SITE_URL}/product/${p.id}/`;
  const name = esc(p.name);
  const price = money(p.price);
  const desc = p.description ? esc(p.description) : '';
  const image = coverImage(p);
  const inStock = p.inStock !== false;
  const onSale = p.basePrice != null && Number(p.basePrice) > Number(p.price);
  const media = image
    ? `<img src="${esc(image)}" alt="${name}" />`
    : `<span style="font-size:96px; font-weight:800; color:var(--ink2)">${esc((p.name || '?').trim().charAt(0))}</span>`;
  return `
      <div class="wrap" style="padding-top:18px">
        <a class="back-link" href="/">‹ رجوع للمتجر</a>
        <div class="detail">
          <div class="detail-grid">
            <div class="bigimg">${media}</div>
            <div>
              <h1>${name}</h1>
              <p class="desc">${desc}</p>
            </div>
            <div class="buybox">
              <div class="price">${price}${onSale ? ` <s style="font-size:1rem; color:var(--ink2)">${money(p.basePrice)}</s>` : ''}</div>
              <p class="rowline">الحالة: <b>${inStock ? 'متوفر' : 'غير متوفر حاليا'}</b></p>
              <div class="cod-pill">الدفع عند الاستلام — كاش</div>
              <button class="btn btn-primary btn-block" type="button" data-add="${esc(p.id)}"${inStock ? '' : ' disabled'}>أضف للسلة</button>
              <p class="rowline" style="margin-top:10px"><a href="${url}">رابط المنتج</a></p>
            </div>
          </div>
        </div>
      </div>`;
}

function productPage(shell, p) {
  const url = `${SITE_URL}/product/${p.id}/`;
  const name = p.name.trim();
  const descText = (p.description || '').trim() || name;
  const metaDesc = descText.length > 160 ? `${descText.slice(0, 157)}...` : descText;
  const image = coverImage(p);
  const tags = [
    `<meta name="description" content="${esc(metaDesc)}" />`,
    `<meta property="og:type" content="product" />`,
    `<meta property="og:title" content="${esc(`${name} | سوقنا`)}" />`,
    `<meta property="og:description" content="${esc(metaDesc)}" />`,
    `<meta property="og:url" content="${url}" />`,
    image ? `<meta property="og:image" content="${esc(image)}" />` : '',
  ].filter(Boolean).join('\n    ');

  let html = shell;
  html = html.replace(
    '<title>سوقنا — متجر إلكتروني | الدفع عند الاستلام</title>',
    `<title>${esc(`${name} | سوقنا`)}</title>`,
  );
  // The shell carries the homepage canonical — swap it for the product
  // URL so the page has exactly one canonical.
  html = html.replace(
    `<link rel="canonical" href="${SITE_URL}/" />`,
    `<link rel="canonical" href="${url}" />`,
  );
  html = html.replace(
    '<link rel="stylesheet" href="styles.css" />',
    `<link rel="stylesheet" href="/styles.css" />\n    ${tags}`,
  );
  // Root-relative assets: the page lives one level down (/product/<id>/).
  html = html.replace('<script src="firebase-config.js"></script>', '<script src="/firebase-config.js"></script>');
  html = html.replace('<script src="bundle-gateway.js"></script>', '<script src="/bundle-gateway.js"></script>');
  html = html.replace('<script type="module" src="app.js"></script>', '<script type="module" src="/app.js"></script>');
  html = html.replace('<script src="souqna-adapter.js" defer></script>', '<script src="/souqna-adapter.js" defer></script>');
  // The static product block is the page content; the JS home view
  // starts hidden (the logo / navigation unhides it as usual).
  html = html.replace('<div id="view-home">', '<div id="view-home" hidden>');
  html = html.replace('    <main>\n', `    <main>\n${productDetailHtml(p)}\n`);
  return html;
}

// --- Firestore fetch --------------------------------------------------------
async function fetchProducts(apiKey) {
  const base = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/products`;
  const docs = [];
  let pageToken = '';
  for (let page = 0; page < 20; page++) {
    const url = `${base}?pageSize=100&key=${encodeURIComponent(apiKey)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    let res;
    try {
      res = await fetch(url);
    } catch (err) {
      fail(`Firestore request failed: ${err.message}`);
    }
    if (!res.ok) fail(`Firestore request failed: HTTP ${res.status} ${res.statusText}`);
    const body = await res.json();
    for (const doc of body.documents || []) docs.push(decodeDoc(doc));
    pageToken = body.nextPageToken || '';
    if (!pageToken) break;
  }
  if (pageToken) fail('more than 2000 products — pagination cap reached');
  return docs;
}

// --- Main -------------------------------------------------------------------
async function main() {
  const configPath = path.join(STOREFRONT, 'firebase-config.js');
  let config;
  try {
    config = readFileSync(configPath, 'utf8');
  } catch (err) {
    fail(`cannot read ${configPath}: ${err.message}`);
  }
  const keyMatch = /apiKey:\s*'([^']+)'/.exec(config);
  if (!keyMatch) fail('no apiKey found in storefront/firebase-config.js');
  const apiKey = keyMatch[1];

  const shell = loadShell();
  const products = await fetchProducts(apiKey);
  const withName = products.filter((p) => typeof p.name === 'string' && p.name.trim() !== '');
  const skipped = products.length - withName.length;

  const productDir = path.join(STOREFRONT, 'product');
  mkdirSync(productDir, { recursive: true });
  const written = [];
  for (const p of withName) {
    const dir = path.join(productDir, p.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'index.html'), productPage(shell, p), 'utf8');
    written.push(p);
  }
  // Drop pages for products that no longer exist.
  if (existsSync(productDir)) {
    for (const entry of readdirSync(productDir, { withFileTypes: true })) {
      if (entry.isDirectory() && !written.some((p) => p.id === entry.name)) {
        rmSync(path.join(productDir, entry.name), { recursive: true, force: true });
      }
    }
  }

  const urls = [{ loc: `${SITE_URL}/`, lastmod: null }];
  for (const p of written) urls.push({ loc: `${SITE_URL}/product/${p.id}/`, lastmod: lastmodOf(p) });
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`)
    .join('\n')}\n</urlset>\n`;
  writeFileSync(path.join(STOREFRONT, 'sitemap.xml'), sitemap, 'utf8');
  writeFileSync(
    path.join(STOREFRONT, 'robots.txt'),
    `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
    'utf8',
  );

  console.log(`generate-seo-pages: ${products.length} product(s) found, ${written.length} page(s) written, ${skipped} skipped (no name), ${urls.length} sitemap entries`);
  for (const p of written) console.log(`  /product/${p.id}/ — ${p.name}`);
}

main().catch((err) => fail(err.message || String(err)));
