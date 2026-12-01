/* Souqna shell contract tests (site-egm-draft.md — Verification Plan).
 * The shell is the live storefront (storefront/index.html +
 * styles.css + app.js + souqna-adapter.js + diagnostics.js): no DOM
 * or Firebase here, so the checks are static source guards plus the
 * same block-extraction harness the other storefront suites use
 * (test/storefront_draft_test.js for PURE-HELPERS,
 * test/storefront_pricing_test.js for PRICING-HELPER) plus a vm
 * sandbox for diagnostics.js, which is a dependency-free IIFE.
 *
 * What this file pins:
 *  - no inline script, no base64/data:image, no ratings/reviews,
 *    no admin view, no «طلباتي» page, no rating sort, no native
 *    <select> in the shell (themed data-dropdown instead);
 *  - every contracted id exists in index.html;
 *  - the pricing mapping (price is the charged price, basePrice >=
 *    price, delivery fee from settings, missing fee = free) and the
 *    single pricing source (cart / checkout / success / transaction
 *    all go through computePricing / currentPricing);
 *  - the 27 governorates with stable ids + fallback;
 *  - hidden footer lines ([data-footer-line] + adapter hide logic);
 *  - the specs field shape {label, value} agreed by rules, schema
 *    doc and adapter;
 *  - the diagnostics log (ring buffer + caps) actually recording;
 *  - (round 2) the shell-mode decision (resolveShellMode: preview
 *    slug vs pointer), the preview stamp + preview-closed UI, and
 *    the no-writes-in-preview gates;
 *  - (round 2) stagger on the three grids (static + behavioural,
 *    vm sandbox) and the FLIP zoom (clone, flight, no empty frame);
 *  - (round 2) footer lines empty + hidden in the static shell, the
 *    tagline slot, notes local-only in the draft, and the deleted
 *    dead CSS / dead adapter helpers.
 *
 * Run: node --test test/storefront_souqna_shell_test.js
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const INDEX = read('storefront/index.html');
const STYLES = read('storefront/styles.css');
const APP = read('storefront/app.js');
const ADAPTER = read('storefront/souqna-adapter.js');
const DIAG_SRC = read('storefront/diagnostics.js');
const RULES = read('firestore.rules');
const SCHEMA = read('docs/incomplete-orders-schema.md');

/* ---------- block extraction (same harness as the sibling suites) ---------- */

function extractBlock(src, begin, end) {
  const start = src.indexOf(begin);
  const stop = src.indexOf(end);
  assert.ok(start >= 0 && stop > start, `${begin} block must exist in app.js`);
  const block = src.slice(start, stop);
  assert.ok(block.length > 100, `${begin} block must be non-trivial`);
  return block;
}

const pureBlock = extractBlock(APP, '/* PURE-HELPERS-BEGIN', '/* PURE-HELPERS-END */');
const pureSandbox = { exports: {} };
new Function('module', 'exports', pureBlock)(pureSandbox, pureSandbox.exports);
const H = pureSandbox.exports;

// `money` lives just above the pricing block in app.js; the harness
// shims it so feeLineText's priced branch can run in the sandbox
// (same shim as test/storefront_pricing_test.js).
const moneyShim = 'const money = (n) => `${Number(n || 0)} EGP`;\n';
const pricingBlock = extractBlock(APP, '/* PRICING-HELPER-BEGIN', '/* PRICING-HELPER-END */');
const pricingSandbox = { exports: {} };
new Function('module', 'exports', moneyShim + pricingBlock
  + '\n;module.exports = { computePricing, feeLineText, salePercent, maxDiscountPct, isOnSale };')(
  pricingSandbox, pricingSandbox.exports);
const P = pricingSandbox.exports;

/* ---------- 1. shell hygiene: nothing demo, nothing forbidden ---------- */

test('shell: no inline script — every <script> has src, app.js is a module', () => {
  const tags = INDEX.match(/<script\b[^>]*>/g) || [];
  assert.ok(tags.length >= 4, `expected >= 4 script tags, got ${tags.length}`);
  for (const tag of tags) assert.ok(tag.includes('src='), `inline script tag: ${tag}`);
  assert.ok(INDEX.includes('<script type="module" src="app.js"></script>'), 'app.js must load as type="module"');
  // 1.1.11 / PR #4: diagnostics left the shell entirely — the script
  // tag, the footer link and the panel are all gone (the dead file
  // storefront/diagnostics.js is untouched, and its own vm tests
  // below still pin its module behaviour).
  assert.ok(!INDEX.includes('diagnostics.js'), 'diagnostics.js must not load anymore');
  assert.ok(INDEX.includes('<script src="souqna-adapter.js" defer></script>'), 'adapter must load deferred');
  // Round 3: the bundle gateway loads as a classic script BEFORE
  // app.js (like the old shell) so window.BundleGateway exists
  // when the template loader runs.
  assert.ok(INDEX.includes('<script src="bundle-gateway.js"></script>'), 'bundle-gateway.js must load');
  assert.ok(INDEX.indexOf('bundle-gateway.js') < INDEX.indexOf('src="app.js"'), 'gateway must load before app.js');
  // Script order: adapter after app.js (it waits on the
  // window.SouqnaApp bridge).
  assert.ok(INDEX.indexOf('src="app.js"') < INDEX.indexOf('souqna-adapter.js'));
});

test('shell: no base64 images anywhere in the shell', () => {
  // Real payloads only: the word «base64» may appear in a comment
  // stating the ban, but no embedded payload may exist.
  for (const [name, src] of [['index.html', INDEX], ['souqna-adapter.js', ADAPTER]]) {
    assert.ok(!/;base64,/i.test(src), `${name} contains a base64 payload`);
    assert.ok(!/data:image/i.test(src), `${name} contains a data:image URI`);
  }
  assert.ok(!/base64/i.test(INDEX), 'index.html mentions base64');
  const adapterWithoutHeader = ADAPTER.replace(/\/\*[\s\S]*?\*\//, '');
  assert.ok(!/base64/i.test(adapterWithoutHeader), 'adapter mentions base64 outside its header comment');
});

test('shell: no ratings or reviews (Q3) — not in the shell, not in the adapter', () => {
  for (const [name, src] of [['index.html', INDEX], ['souqna-adapter.js', ADAPTER]]) {
    assert.ok(!src.includes('REVIEW_POOL'), `${name} still has REVIEW_POOL`);
    assert.ok(!src.includes('renderReviews'), `${name} still has renderReviews`);
    assert.ok(!/الأعلى تقييمًا/.test(src), `${name} still offers a top-rated sort`);
    assert.ok(!/data-value="rating"/.test(src), `${name} still has a rating sort option`);
  }
  assert.ok(!/rating|تقييم|مراجعة|★/.test(INDEX), 'index.html still shows ratings/reviews text');
  // The adapter's live sort list is built from sortOptions() (live
  // store copy): it must contain no rating entry (the word may
  // appear in a comment only).
  assert.ok(!/id:\s*['"]rating['"]/.test(ADAPTER), 'adapter sort options have a rating entry');
  assert.ok(!APP.includes('REVIEW_POOL'), 'app.js still carries the demo review pool');
  assert.ok(!APP.includes('renderReviews'), 'app.js still carries renderReviews');
});

test('shell: no admin view and no «طلباتي» page (Q2)', () => {
  for (const bad of ['view-admin', 'adminBtn', 'إدارة المنتجات', 'renderAdmin']) {
    assert.ok(!INDEX.includes(bad), `index.html still has ${bad}`);
  }
  for (const bad of ['view-orders', 'ordersBtn', 'طلباتي', 'data-go="orders"']) {
    assert.ok(!INDEX.includes(bad), `index.html still has ${bad}`);
  }
  // Round 2: the views are deleted from the shell itself, so the
  // adapter's hideRemovedFeatures guard was deleted too — there is
  // nothing left to hide (the name survives only in comments
  // documenting the deletion). The [data-go] router still ignores
  // 'orders'/'admin' destinations defensively.
  assert.ok(!ADAPTER.includes('function hideRemovedFeatures'), 'dead hideRemovedFeatures must stay deleted');
  assert.ok(!ADAPTER.includes('hideRemovedFeatures()'), 'hideRemovedFeatures must never be called');
  assert.ok(!ADAPTER.includes("$('view-admin')"), 'adapter must not reference a deleted admin view');
  assert.ok(!ADAPTER.includes("$('view-orders')"), 'adapter must not reference a deleted orders view');
  assert.ok(ADAPTER.includes("dest === 'orders' || dest === 'admin'"), 'router must still ignore orders/admin destinations');
});

test('shell: no native <select> — dropdowns are themed (data-dropdown)', () => {
  assert.ok(!INDEX.includes('<select'), 'index.html still has a native <select>');
  // The adapter never *creates* a native select: the only «<select»
  // mention is the section comment stating the ban. Round 2: the
  // defensive fillNativeGovSelect() is deleted — #fGov is the themed
  // dropdown's hidden input, never a SELECT — and so is the
  // injected-phone2 helper (#fPhone2 is static in the shell).
  assert.ok(!ADAPTER.includes("createElement('select')"), 'adapter creates a native <select>');
  assert.ok(!ADAPTER.includes("'<select"), 'adapter builds a <select> string');
  assert.ok(!ADAPTER.includes('fillNativeGovSelect'), 'dead fillNativeGovSelect must stay deleted');
  assert.ok(!ADAPTER.includes('ensurePhone2Field'), 'dead ensurePhone2Field must stay deleted');
  assert.ok(INDEX.includes('data-dropdown="sort"'), 'sort dropdown missing');
  assert.ok(INDEX.includes('data-dropdown="gov"'), 'governorate dropdown missing');
  assert.ok(INDEX.includes('class="themed-select"'), 'themed-select markup missing');
  assert.ok(ADAPTER.includes('function buildThemedDropdown'), 'adapter lost buildThemedDropdown');
  // The single <select> left in app.js is the OLD shell's modal
  // (showInfoForm) — it must stay confined there and never leak into
  // the souqna checkout path.
  const showInfoAt = APP.indexOf('function showInfoForm');
  assert.ok(showInfoAt > 0, 'showInfoForm missing from app.js');
  const nextFnAt = APP.indexOf('\nfunction ', showInfoAt + 1);
  const showInfoBody = APP.slice(showInfoAt, nextFnAt > 0 ? nextFnAt : undefined);
  assert.ok(showInfoBody.includes('<select id="fGov"'), 'legacy <select moved out of showInfoForm');
  const appWithoutShowInfo = APP.slice(0, showInfoAt) + APP.slice(nextFnAt > 0 ? nextFnAt : APP.length);
  assert.ok(!appWithoutShowInfo.includes('<select'), 'app.js has a <select> outside showInfoForm');
});

/* ---------- 2. contracted ids ---------- */

test('shell: every contracted id exists in index.html', () => {
  const ids = [
    // Grids / nav / views (draft §Technical Plan).
    'productGrid', 'catNav', 'dealsGrid', 'relatedGrid', 'productDetail',
    'view-home', 'view-product', 'view-cart', 'view-checkout', 'view-success',
    // Header / search / cart.
    'logoHome', 'brandName', 'deliverBtn', 'searchForm', 'searchInput',
    'cartBtn', 'cartCount',
    // Checkout form (fGov is the themed dropdown's hidden input).
    'checkoutForm', 'fName', 'fPhone', 'fPhone2', 'fGov', 'fCity',
    'fAddress', 'fNotes',
    // Cart + checkout summaries, success screen, toast.
    'cartPanel', 'cartSummary', 'checkoutSummary',
    'successOrderNo', 'successText', 'toast',
    // 1.1.11: hero band + feedback banner.
    'heroBand', 'feedbackBanner', 'fbBannerMsg', 'fbBannerErr',
    'fbBannerSend', 'fbBannerClose',
    // Misc contracted hooks.
    'sortSelect', 'gridTitle', 'dealsSection', 'noResults',
    'resetFiltersBtn', 'allDealsBtn', 'footerBrand',
  ];
  for (const id of ids) assert.ok(INDEX.includes(`id="${id}"`), `missing #${id} in index.html`);
  // fGov is a hidden input inside a themed dropdown, not a <select>.
  assert.ok(INDEX.includes('<input type="hidden" id="fGov"'), 'fGov must be the themed dropdown hidden input');
});

/* ---------- 3. pricing mapping: price is real, basePrice >= price ---------- */

test('pricing: subtotal uses price only; basePrice feeds savings, never the total', () => {
  const pr = P.computePricing(
    [{ price: 100, basePrice: 150, qty: 2 }, { price: 50, basePrice: null, qty: 1 }],
    { deliveryFee: null, freeDeliveryThreshold: null });
  assert.equal(pr.subtotal, 250);
  assert.equal(pr.total, 250);
  assert.equal(pr.saleSavings, 100);
  assert.equal(pr.baseSubtotal, 350);
  assert.equal(pr.amountDue, 250); // fee unset = free
});

test('pricing: basePrice below price is no sale (never a negative saving)', () => {
  assert.equal(P.isOnSale({ price: 200, basePrice: 150 }), false);
  assert.equal(P.salePercent({ price: 200, basePrice: 150 }), null);
  const pr = P.computePricing([{ price: 200, basePrice: 150, qty: 1 }],
    { deliveryFee: null, freeDeliveryThreshold: null });
  assert.equal(pr.subtotal, 200);
  assert.equal(pr.saleSavings, 0);
  assert.equal(pr.baseSubtotal, 200);
  assert.equal(P.isOnSale({ price: 200, basePrice: 200 }), false, 'basePrice == price is no sale');
});

test('pricing: basePrice >= price is enforced by the rules too', () => {
  assert.ok(RULES.includes('d.basePrice >= d.price'), 'productBasePriceOk missing from firestore.rules');
});

test('pricing: delivery fee comes from settings; a missing fee is free', () => {
  const withFee = P.computePricing([{ price: 300, basePrice: null, qty: 1 }],
    { deliveryFee: 60, freeDeliveryThreshold: null });
  assert.equal(withFee.deliveryFee, 60);
  assert.equal(withFee.amountDue, 360);
  const unset = P.computePricing([{ price: 300, basePrice: null, qty: 1 }],
    { deliveryFee: null, freeDeliveryThreshold: null });
  assert.equal(unset.feeUnset, true);
  assert.equal(unset.deliveryFee, 0);
  assert.equal(unset.amountDue, 300);
  // Threshold waiver: total >= threshold zeroes the fee.
  const waived = P.computePricing([{ price: 1000, basePrice: null, qty: 1 }],
    { deliveryFee: 60, freeDeliveryThreshold: 1000 });
  assert.equal(waived.feeWaived, true);
  assert.equal(waived.deliveryFee, 0);
  assert.equal(waived.amountDue, 1000);
});

/* ---------- 4. the total is computed once ---------- */

test('pricing: one source — cart, checkout, success and the transaction share it', () => {
  // app.js: the cart render, the review step and the WhatsApp quote
  // all read currentPricing(); the transaction calls computePricing.
  assert.ok(APP.includes('getPricing: () => currentPricing()'), 'bridge.getPricing must be currentPricing()');
  const cartAt = APP.indexOf('const pr = currentPricing();');
  assert.ok(cartAt > 0, 'no currentPricing() call site in app.js');
  assert.ok((APP.match(/const pr = currentPricing\(\);/g) || []).length >= 3,
    'cart / review / WhatsApp must each call currentPricing()');
  const txAt = APP.indexOf('async function placeOrderTx');
  assert.ok(txAt > 0, 'placeOrderTx missing from app.js');
  const submitAt = APP.indexOf('async function submitOrder', txAt);
  const txBody = APP.slice(txAt, submitAt > 0 ? submitAt : undefined);
  assert.ok(txBody.includes('computePricing('), 'placeOrderTx must call computePricing for all totals');
  assert.ok(txBody.includes('const pricing = computePricing('), 'placeOrderTx pricing call missing');
  // Adapter: cart + checkout summaries read the bridge pricing, the
  // success screen shows the order's own amountDue (computed by the
  // transaction) — the adapter never computes a total itself.
  assert.ok((ADAPTER.match(/bridge\.getPricing\(\)/g) || []).length >= 3,
    'adapter must read bridge.getPricing() for cart, checkout and footer');
  assert.ok(!ADAPTER.includes('computePricing('), 'adapter must not reimplement computePricing');
  assert.ok(!/amountDue\s*=/.test(ADAPTER), 'adapter must not assign amountDue');
  assert.ok(ADAPTER.includes('order.amountDue'), 'success screen must show order.amountDue');
  assert.ok(ADAPTER.includes('pr.amountDue'), 'summaries must show pr.amountDue');
  assert.ok(ADAPTER.includes('pr.subtotal'), 'summaries must show pr.subtotal');
  assert.ok(ADAPTER.includes('pr.deliveryFee'), 'summaries must show pr.deliveryFee');
  assert.ok(ADAPTER.includes('bridge.submitOrder(customer)'), 'checkout must go through bridge.submitOrder');
});

/* ---------- 5. governorates: 27 stable ids + fallback ---------- */

test('governorates: all 27 present with unique stable ids', () => {
  assert.equal(H.GOVERNORATES_27.length, 27);
  const ids = new Set(H.GOVERNORATES_27.map((g) => g.id));
  assert.equal(ids.size, 27, 'governorate ids must be unique');
  for (const id of ['cairo', 'giza', 'alexandria', 'south-sinai', 'north-sinai', 'matrouh']) {
    assert.ok(ids.has(id), `missing governorate id ${id}`);
  }
  for (const g of H.GOVERNORATES_27) {
    assert.equal(typeof g.id, 'string');
    assert.ok(g.id.length > 0 && /^[a-z-]+$/.test(g.id), `bad stable id ${g.id}`);
    assert.ok(typeof g.name === 'string' && g.name.length > 0, `bad name for ${g.id}`);
  }
});

test('governorates: fallback returns the full 27 when the doc is missing', () => {
  const missing = H.governorateFallback(null);
  assert.equal(missing.fromFallback, true);
  assert.equal(missing.notSetUp, false);
  assert.equal(missing.entries.length, 27);
  const badDoc = H.governorateFallback({ entries: 'not-an-array' });
  assert.equal(badDoc.fromFallback, true);
  assert.equal(badDoc.entries.length, 27);
});

test('governorates: a settings doc filters to active entries only', () => {
  const r = H.governorateFallback({ entries: [
    { id: 'cairo', name: 'القاهرة', active: true },
    { id: 'giza', name: 'الجيزة', active: false },
    { id: 'bad', name: '', active: true },
    { id: '', name: 'بلا معرّف', active: true },
  ] });
  assert.equal(r.fromFallback, false);
  assert.deepEqual(r.entries, [{ id: 'cairo', name: 'القاهرة' }]);
});

test('governorates: zero active entries is "not set up", not an empty dropdown', () => {
  const r = H.governorateFallback({ entries: [] });
  assert.equal(r.notSetUp, true);
  assert.deepEqual(r.entries, []);
});

test('governorates: the adapter fills the themed dropdown from the bridge', () => {
  assert.ok(ADAPTER.includes('bridge.getGovernorates()'), 'adapter must load governorates via the bridge');
  assert.ok(ADAPTER.includes('[data-dropdown="gov"]'), 'adapter must target the gov themed dropdown');
  assert.ok(APP.includes('getGovernorates: () => loadGovernorates()'), 'bridge must expose loadGovernorates');
});

/* ---------- 6. hidden footer lines ---------- */

test('footer: [data-footer-line] hooks exist in the shell', () => {
  assert.ok(INDEX.includes('data-footer-line="free-shipping"'), 'free-shipping footer line missing');
  assert.ok(INDEX.includes('data-footer-line="shipping-fee"'), 'shipping-fee footer line missing');
});

test('footer: the adapter hides a line when its setting is not set', () => {
  const at = ADAPTER.indexOf('function applyBrandAndFooter');
  assert.ok(at > 0, 'applyBrandAndFooter missing from the adapter');
  const body = ADAPTER.slice(at, ADAPTER.indexOf('/* ---------- zero dead buttons', at));
  // The hide itself: hidden + display:none when show is false.
  assert.ok(body.includes('el.hidden = !show'), 'footer line hide (hidden) missing');
  assert.ok(body.includes("el.style.display = show ? '' : 'none'"), 'footer line hide (display) missing');
  // free-shipping shows only when a threshold is set…
  const freeAt = body.indexOf("setFooterLine('free-shipping'");
  assert.ok(freeAt > 0, 'free-shipping setFooterLine call missing');
  assert.ok(body.slice(freeAt, freeAt + 250).includes('threshold != null'),
    'free-shipping line must show only when a threshold is set');
  // …and the fee line shows only when a fee is actually set.
  const feeAt = body.indexOf("setFooterLine('shipping-fee'");
  assert.ok(feeAt > 0, 'shipping-fee setFooterLine call missing');
  assert.ok(body.slice(feeAt, feeAt + 350).includes('!feeUnset && fee != null'),
    'shipping-fee line must show only when a fee is set');
  // Round 3: «للطلبات الأقل من» refers to a threshold — it must
  // appear only when one is set; without it the line is just the fee.
  assert.ok(body.includes("(threshold != null ? ' للطلبات الأقل من ' + money(threshold) : '')"),
    'shipping-fee line must append the threshold only when one is set');
  assert.ok(!body.includes('للطلبات الأقل من ذلك'), 'the dangling «من ذلك» text must be gone');
  // Brand name comes from settings, not a hardcoded «سوقنا».
  assert.ok(body.includes("st.brandName || 'سوقنا'"), 'brand must come from settings with a fallback');
});

/* ---------- 7. specs: {label, value} agreed by rules, schema and adapter ---------- */

test('specs: rules, schema doc and adapter agree on {label, value}', () => {
  assert.ok(RULES.includes("hasOnly(['label', 'value'])"), 'rules must pin specs keys to label/value');
  assert.ok(RULES.includes('s.label.size() >= 1 && s.label.size() <= 60'), 'rules must bound label to 1–60');
  assert.ok(RULES.includes('s.value.size() >= 1 && s.value.size() <= 120'), 'rules must bound value to 1–120');
  assert.ok(SCHEMA.includes('list of {label, value}'), 'schema doc must describe specs as {label, value}');
  assert.ok(ADAPTER.includes('s.label'), 'adapter specs renderer must read s.label');
  assert.ok(ADAPTER.includes('s.value'), 'adapter specs renderer must read s.value');
  assert.ok(ADAPTER.includes("if (!rows) return '';"), 'adapter must render no specs section when empty');
  assert.ok(ADAPTER.includes('specsHtml(p)'), 'product detail must render specsHtml');
});

/* ---------- 8. diagnostics: the log exists and records ---------- */

function loadDiagnostics(stored) {
  const store = new Map();
  if (stored !== null && stored !== undefined) store.set('souqna-diagnostics-v1', stored);
  const sandbox = {
    window: {},
    document: {
      readyState: 'complete',
      getElementById: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: () => ({ click: () => {} }),
      body: { appendChild: () => {}, removeChild: () => {} },
    },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    console,
    setTimeout,
    Blob,
    URL,
  };
  vm.runInNewContext(DIAG_SRC, sandbox);
  return { diag: sandbox.window.SouqnaDiagnostics, store };
}

test('diagnostics: the module exposes its API and logs a boot entry', () => {
  const { diag } = loadDiagnostics();
  for (const fn of ['log', 'getLog', 'clear', 'download', 'open', 'close']) {
    assert.equal(typeof diag[fn], 'function', `SouqnaDiagnostics.${fn} missing`);
  }
  const log = diag.getLog();
  assert.ok(log.length >= 1, 'diagnostics must log at boot');
  assert.ok(log.some((e) => e.event === 'diagnostics_ready'), 'diagnostics_ready boot entry missing');
  // No network: the module never sends anything anywhere (comment
  // mentions excluded — the header states the ban in prose).
  assert.ok(!DIAG_SRC.includes('fetch('), 'diagnostics.js must not fetch');
  assert.ok(!/firebase/i.test(DIAG_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '')),
    'diagnostics.js must not touch Firebase');
});

test('diagnostics: log entries carry time, level, event and details', () => {
  const { diag } = loadDiagnostics();
  const entry = diag.log('error', 'order_failed', { code: 'PRICE_CHANGED' });
  assert.equal(entry.level, 'error');
  assert.equal(entry.event, 'order_failed');
  assert.deepEqual(entry.details, { code: 'PRICE_CHANGED' });
  assert.ok(!Number.isNaN(Date.parse(entry.t)), 'entry.t must be an ISO timestamp');
  assert.ok(diag.getLog().some((e) => e.event === 'order_failed'));
  // getLog returns a copy: mutating it must not corrupt the buffer.
  const copy = diag.getLog();
  copy.length = 0;
  assert.ok(diag.getLog().length > 0, 'getLog must return a copy');
});

test('diagnostics: ring buffer caps at 200 in memory', () => {
  const { diag } = loadDiagnostics();
  for (let i = 0; i < 250; i++) diag.log('info', `e${i}`);
  const log = diag.getLog();
  assert.equal(log.length, 200, 'memory buffer must cap at 200');
  assert.equal(log[0].event, 'e50', 'oldest kept entry must be e50 (2 boot + 250 logged, 52 dropped)');
  assert.equal(log[199].event, 'e249', 'newest kept entry must be e249');
});

test('diagnostics: persisted copy caps at the 50 most recent', () => {
  const { diag, store } = loadDiagnostics();
  for (let i = 0; i < 250; i++) diag.log('info', `e${i}`);
  const raw = store.get('souqna-diagnostics-v1');
  assert.ok(raw, 'diagnostics must persist to localStorage');
  const saved = JSON.parse(raw);
  assert.equal(saved.length, 50, 'persisted copy must cap at 50');
  assert.equal(saved[0].event, 'e200');
  assert.equal(saved[49].event, 'e249');
});

test('diagnostics: clear empties the buffer and the stored copy', () => {
  const { diag, store } = loadDiagnostics();
  diag.log('info', 'x');
  assert.ok(diag.getLog().length > 0);
  diag.clear();
  // Length check, not deepEqual: getLog() returns a vm-realm array.
  assert.equal(diag.getLog().length, 0);
  assert.equal(store.has('souqna-diagnostics-v1'), false);
});

test('diagnostics: corrupted stored data starts empty instead of throwing', () => {
  const { diag } = loadDiagnostics('not-json{');
  const log = diag.getLog();
  assert.ok(log.some((e) => e.event === 'diagnostics_ready'), 'boot must still log after corrupt storage');
  assert.ok(!log.some((e) => e.event === 'not-json'), 'corrupt stored entries must not load');
});

test('diagnostics: a persisted log reloads on the next boot', () => {
  const old = JSON.stringify([
    { t: '2026-11-29T00:00:00.000Z', level: 'info', event: 'old-1', details: null },
    { t: '2026-11-29T00:01:00.000Z', level: 'warn', event: 'old-2', details: { n: 1 } },
  ]);
  const { diag } = loadDiagnostics(old);
  const log = diag.getLog();
  assert.equal(log[0].event, 'old-1');
  assert.equal(log[1].event, 'old-2');
  assert.ok(log.some((e) => e.event === 'diagnostics_ready'), 'boot entry must follow reloaded entries');
});

/* ---------- 9. shell mode: resolveShellMode (pure, extracted) ---------- */

const shellModeBlock = extractBlock(APP, '/* SHELL-MODE-BEGIN', '/* SHELL-MODE-END */');
const shellModeSandbox = { exports: {} };
new Function('module', 'exports', shellModeBlock
  + '\n;module.exports = { resolveShellMode };')(shellModeSandbox, shellModeSandbox.exports);
const { resolveShellMode } = shellModeSandbox.exports;

test('shell-mode: an open preview shows the previewed template', () => {
  assert.equal(
    resolveShellMode({ previewSlug: 'x', previewDoc: { status: 'open', templateId: 'classic', version: '1.0.0' }, activeTemplate: { templateId: 'souqna' } }),
    'template:classic', 'preview overrides the pointer');
  assert.equal(
    resolveShellMode({ previewSlug: 'x', previewDoc: { status: 'open', templateId: 'bazaar', version: '1.0.0' }, activeTemplate: null }),
    'template:bazaar');
});

test('shell-mode: an open preview of the shell shows souqna', () => {
  assert.equal(
    resolveShellMode({ previewSlug: 'x', previewDoc: { status: 'open', templateId: 'souqna', version: '1.0.0' }, activeTemplate: { templateId: 'classic' } }),
    'souqna');
});

test('shell-mode: closed / revoked / unknown preview is preview-closed', () => {
  for (const doc of [
    { status: 'closed' },
    { status: 'revoked' },
    { status: 'open', templateId: '' },
    { status: 'open', templateId: 'no-such-template' },
    null,
    undefined,
  ]) {
    assert.equal(resolveShellMode({ previewSlug: 'x', previewDoc: doc, activeTemplate: { templateId: 'souqna' } }),
      'preview-closed', `previewDoc ${JSON.stringify(doc)} must close`);
  }
});

test('shell-mode: no preview — the pointer decides (souqna vs template)', () => {
  assert.equal(resolveShellMode({ previewSlug: null, previewDoc: null, activeTemplate: { templateId: 'souqna' } }), 'souqna');
  assert.equal(resolveShellMode({ previewSlug: null, previewDoc: null, activeTemplate: { templateId: 'classic' } }), 'template:classic');
  assert.equal(resolveShellMode({ previewSlug: null, previewDoc: null, activeTemplate: { templateId: 'gallery' } }), 'template:gallery');
  // A non-empty unknown id passes through: the loader fails it to
  // classic, exactly like the old resolvePointer passthrough.
  assert.equal(resolveShellMode({ previewSlug: null, previewDoc: null, activeTemplate: { templateId: 'weird' } }), 'template:weird');
});

test('shell-mode: a missing / empty pointer means classic (old tolerant default)', () => {
  for (const ptr of [null, undefined, {}, { templateId: '' }, { templateId: null }]) {
    assert.equal(resolveShellMode({ previewSlug: null, previewDoc: null, activeTemplate: ptr }),
      'template:classic', `pointer ${JSON.stringify(ptr)} must mean classic`);
  }
  assert.equal(resolveShellMode({}), 'template:classic');
});

/* ---------- 10. preview UI: stamp + closed screen ---------- */

test('preview UI: the shell has a real #previewStamp and #previewClosed', () => {
  assert.ok(INDEX.includes('<div class="preview-stamp" id="previewStamp" hidden></div>'), 'previewStamp slot missing');
  assert.ok(INDEX.includes('id="previewClosed"'), 'previewClosed screen missing');
  assert.ok(INDEX.includes('المعاينة مغلقة'), 'previewClosed heading missing');
  // The stamp is styled (not an unstyled div) and the closed state
  // hides the store chrome for real — not a body class alone.
  assert.ok(STYLES.includes('.preview-stamp {'), 'preview-stamp style missing');
  assert.ok(STYLES.includes('.preview-stamp[hidden] { display: none; }'), 'hidden stamp must stay hidden');
  assert.ok(STYLES.includes('body.preview-closed header.site,'), 'preview-closed must hide the header');
  assert.ok(STYLES.includes('body.preview-closed main,'), 'preview-closed must hide main');
  assert.ok(STYLES.includes('body.preview-closed footer.site,'), 'preview-closed must hide the footer');
  assert.ok(STYLES.includes('body.preview-closed #previewClosed {'), 'preview-closed screen must show');
});

test('preview UI: boot reads the pointer and dispatches on resolveShellMode', () => {
  assert.ok(APP.includes('bootSouqnaShell()'), 'boot must run bootSouqnaShell for this shell');
  assert.ok(!APP.includes('souqnaPreviewCheck()'), 'the old souqnaPreviewCheck path must be gone');
  assert.ok(APP.includes("getDoc(doc(db, 'storeSettings', 'activeTemplate'))"), 'boot must read the pointer');
  assert.ok(APP.includes('loadResolvedTemplate({ preview, pointer'), 'template modes must run the gateway flow');
  assert.ok(APP.includes('loadResolvedTemplate({ preview: null, pointer })'), 'pointer template modes must run the gateway flow');
  const closedAt = APP.indexOf('function showPreviewClosed');
  assert.ok(closedAt > 0, 'showPreviewClosed missing');
  const closedBody = APP.slice(closedAt, APP.indexOf('\nfunction showPreviewStamp', closedAt));
  assert.ok(closedBody.includes("getElementById('previewClosed')"), 'showPreviewClosed must unhide the closed screen');
  assert.ok(closedBody.includes("classList.add('preview-closed')"), 'showPreviewClosed must set the body class');
  assert.ok(!closedBody.includes('writeSessionDoc'), 'showPreviewClosed must not write a session doc');
});

/* ---------- 11. preview writes: nothing is recorded in preview ---------- */

test('preview writes: journey / session / template writes are gated on !isPreviewMode', () => {
  for (const fn of ['writeSessionDoc', 'recordTemplateEvent', 'flushJourney',
    'journeyNoteView', 'journeyNoteAdd', 'journeyNoteCheckoutStart', 'recordStep', 'flushTelemetry']) {
    const at = APP.indexOf(`function ${fn}`);
    assert.ok(at > 0, `${fn} missing from app.js`);
    const head = APP.slice(at, at + 400);
    assert.ok(head.includes('if (isPreviewMode) return;'), `${fn} must return early in preview mode`);
  }
  // The checkout-attempt doc is gated too (beginCheckoutAttempt),
  // and the exit-feedback popup is gone: the feedback banner hides
  // in preview instead (store-copy.js wireFeedbackBanner).
  const attemptAt = APP.indexOf('function beginCheckoutAttempt');
  const attemptBody = APP.slice(attemptAt, APP.indexOf('\n/* Old-shell bindings only', attemptAt));
  assert.ok(attemptBody.includes('if (!isPreviewMode)'), 'beginCheckoutAttempt must skip the attempt doc in preview');
  assert.ok(!APP.includes('maybeShowExitFeedback'), 'the exit-feedback popup must be gone');
  const copySrc = fs.readFileSync(path.join(root, 'storefront', 'store-copy.js'), 'utf8');
  const wireAt = copySrc.indexOf('export function wireFeedbackBanner');
  assert.ok(wireAt > 0, 'wireFeedbackBanner missing from store-copy.js');
  const wireBody = copySrc.slice(wireAt, wireAt + 800);
  assert.ok(wireBody.includes('if (env.isPreviewMode)'), 'the banner must hide in preview mode');
  // Draft sync keeps its guard (already pinned by the templates
  // suite) and submitOrder keeps its own.
  assert.ok(APP.includes('async function submitOrder'), 'submitOrder missing');
});

/* ---------- 12. stagger: static + behavioural (vm sandbox) ---------- */

test('stagger: the three grids carry data-stagger', () => {
  for (const id of ['productGrid', 'dealsGrid', 'relatedGrid']) {
    assert.ok(INDEX.includes(`id="${id}" data-stagger`), `#${id} must carry data-stagger`);
  }
  assert.ok(STYLES.includes('[data-stagger] > .stagger-item {'), 'stagger CSS rule missing');
  assert.ok(STYLES.includes('animation-delay: calc(var(--i, 0) * 60ms);'), 'stagger delay must use --i');
  // Round 3: the animation is gated on .in — the base rule only
  // hides (opacity 0, no animation), so an item below the fold
  // never animates once on insertion; the observer's .in drives
  // entry and replay. The duplicated stagger-in-up keyframes
  // (identical to stagger-in) are gone.
  assert.ok(!STYLES.includes('@keyframes stagger-in-up'), 'duplicated stagger-in-up keyframes must be gone');
  const baseAt = STYLES.indexOf('[data-stagger] > .stagger-item {');
  const baseBody = STYLES.slice(baseAt, STYLES.indexOf('}', baseAt));
  assert.ok(baseBody.includes('opacity: 0;'), 'base stagger rule must hide the item');
  assert.ok(!baseBody.includes('animation'), 'base stagger rule must not animate');
  assert.ok(STYLES.includes('[data-stagger] > .stagger-item.in {'), 'animation must live on .stagger-item.in');
  const inAt = STYLES.indexOf('[data-stagger] > .stagger-item.in {');
  const inBody = STYLES.slice(inAt, STYLES.indexOf('}', inAt));
  assert.ok(inBody.includes('animation: stagger-in .45s both;'), '.in rule must run the animation');
  assert.ok(STYLES.includes('[data-stagger] > .stagger-item.in.from-above { animation-name: stagger-in-down; }'),
    '.in.from-above must use the down keyframes');
});

function makeClassItem() {
  const classes = new Set();
  const props = {};
  return {
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
    },
    style: { setProperty: (k, v) => { props[k] = v; }, props },
    _classes: classes,
  };
}

function loadStagger() {
  const block = extractBlock(ADAPTER, '/* STAGGER-BEGIN', '/* STAGGER-END */');
  const instances = [];
  class FakeIO {
    constructor(cb) { this.cb = cb; instances.push(this); }
    observe(el) { this.observed = this.observed || []; this.observed.push(el); }
    unobserve() {}
  }
  const sandbox = {
    // The adapter reads both `window.IntersectionObserver` (the
    // feature check) and the bare `IntersectionObserver` global.
    window: { scrollY: 0, IntersectionObserver: FakeIO },
    IntersectionObserver: FakeIO,
    console,
  };
  vm.runInNewContext(
    'var scrollingUp = false;\nvar staggerObserver = null;\nvar lastScrollY = 0;\n' + block
    + '\n;globalThis.__stagger = { observeStagger, trackScrollDir };',
    sandbox);
  return {
    observeStagger: sandbox.__stagger.observeStagger,
    trackScrollDir: sandbox.__stagger.trackScrollDir,
    window: sandbox.window,
    observer: () => instances[instances.length - 1],
  };
}

test('stagger (behavioural): observeStagger sets --i and observes every item', () => {
  const s = loadStagger();
  const items = [makeClassItem(), makeClassItem(), makeClassItem()];
  s.observeStagger({ querySelectorAll: (sel) => (sel === '.stagger-item' ? items : []) });
  assert.deepEqual(items.map((it) => it.style.props['--i']), ['0', '1', '2']);
  assert.equal(s.observer().observed.length, 3);
  for (const it of items) assert.ok(!it._classes.has('in'), 'items start without .in');
});

test('stagger (behavioural): entering adds .in + direction, leaving removes, re-entering replays', () => {
  const s = loadStagger();
  const items = [makeClassItem(), makeClassItem()];
  s.observeStagger({ querySelectorAll: () => items });
  const io = s.observer();
  // Scrolling down: from-below.
  io.cb([{ target: items[0], isIntersecting: true }]);
  assert.ok(items[0]._classes.has('in'), 'entering item must gain .in');
  assert.ok(items[0]._classes.has('from-below'), 'scrolling down must enter from below');
  assert.ok(!items[0]._classes.has('from-above'), 'scrolling down must not enter from above');
  // Leaving clears everything, so the next entry replays.
  io.cb([{ target: items[0], isIntersecting: false }]);
  assert.ok(!items[0]._classes.has('in'), 'leaving item must lose .in');
  assert.ok(!items[0]._classes.has('from-below'), 'leaving item must lose its direction');
  io.cb([{ target: items[0], isIntersecting: true }]);
  assert.ok(items[0]._classes.has('in'), 're-entering item must gain .in again');
  assert.ok(items[0]._classes.has('from-below'), 're-entry must replay the animation');
  // Scrolling up flips the direction.
  s.window.scrollY = 100;
  s.trackScrollDir();
  s.window.scrollY = 40;
  s.trackScrollDir();
  io.cb([{ target: items[1], isIntersecting: true }]);
  assert.ok(items[1]._classes.has('from-above'), 'scrolling up must enter from above');
});

/* ---------- 13. FLIP zoom: behavioural (vm sandbox) ---------- */

function makeCloneNode() {
  const classes = new Set();
  const handlers = {};
  const node = {
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
    },
    style: {},
    _classes: classes,
    _handlers: handlers,
    removed: false,
    addEventListener: (ev, fn) => { handlers[ev] = fn; },
    remove: () => { node.removed = true; },
  };
  return node;
}

function loadZoom({ reducedMotion = false, rafSync = true } = {}) {
  const flip = extractBlock(ADAPTER, '/* ZOOM-FLIP-BEGIN', '/* ZOOM-FLIP-END */');
  const open = extractBlock(ADAPTER, '/* ZOOM-OPEN-BEGIN', '/* ZOOM-OPEN-END */');
  const timeouts = [];
  const appended = [];
  const created = [];
  const clones = [];
  const cardEl = {
    getBoundingClientRect: () => ({ left: 20, top: 200, width: 230, height: 230 }),
    cloneNode: () => { const c = makeCloneNode(); clones.push(c); return c; },
  };
  const calls = { views: [], recordViews: [] };
  const sandbox = {
    window: { innerWidth: 1000, innerHeight: 800 },
    document: {
      body: { appendChild: (n) => { appended.push(n); } },
      createElement: () => { const n = makeCloneNode(); created.push(n); return n; },
      querySelector: () => null,
    },
    matchMedia: () => ({ matches: reducedMotion }),
    requestAnimationFrame: rafSync
      ? (cb) => { cb(); return 1; }
      : (cb) => { (sandbox.__rafQueue = sandbox.__rafQueue || []).push(cb); return 1; },
    setTimeout: (cb, ms) => { timeouts.push({ cb, ms }); return timeouts.length; },
    bridge: { recordView: (id) => { calls.recordViews.push(id); } },
    productById: (id) => ({ id, name: 'Test' }),
    renderProductDetail: (id) => { calls.rendered = id; return true; },
    showView: (name) => { calls.views.push(name); },
    console,
  };
  vm.runInNewContext('var zooming = false;\n' + flip + '\n' + open
    + '\n;globalThis.__zoom = { animateClone, openProduct };', sandbox);
  return {
    ...sandbox.__zoom, sandbox, timeouts, appended, created, cardEl, clones, calls,
    flushRaf: () => { const q = sandbox.__rafQueue || []; sandbox.__rafQueue = []; q.forEach((cb) => cb()); },
  };
}

test('zoom FLIP (behavioural): the clone starts at the card, flies to the detail image, then is removed', () => {
  const z = loadZoom({ rafSync: false });
  const clone = makeCloneNode();
  let doneCalls = 0;
  const from = { left: 20, top: 200, width: 230, height: 230 };
  const to = { left: 400, top: 100, width: 460, height: 460 };
  z.animateClone(from, to, clone, () => { doneCalls += 1; });
  // Appended and parked on the card rect before any frame runs.
  assert.equal(z.appended.length, 1);
  assert.equal(clone.style.left, '20px');
  assert.equal(clone.style.top, '200px');
  assert.equal(clone.style.width, '230px');
  assert.ok(clone._classes.has('zoom-clone'), 'clone must carry .zoom-clone');
  // The two animation frames move it to the detail rect.
  z.flushRaf();
  z.flushRaf();
  assert.equal(clone.style.left, '400px');
  assert.equal(clone.style.top, '100px');
  assert.equal(clone.style.width, '460px');
  // transitionend removes it and fires done exactly once — even if
  // the 700ms fallback fires afterwards too.
  clone._handlers.transitionend();
  assert.ok(clone.removed, 'clone must be removed on transitionend');
  assert.equal(doneCalls, 1);
  z.timeouts.forEach((t) => t.cb());
  assert.equal(doneCalls, 1, 'done must fire exactly once');
});

test('zoom FLIP (behavioural): reduced motion skips the flight but still calls done', () => {
  const z = loadZoom({ reducedMotion: true });
  const clone = makeCloneNode();
  let doneCalls = 0;
  z.animateClone({ left: 0, top: 0, width: 10, height: 10 }, { left: 9, top: 9, width: 20, height: 20 }, clone, () => { doneCalls += 1; });
  assert.ok(clone.removed, 'reduced-motion clone must be removed immediately');
  assert.equal(doneCalls, 1);
});

test('zoom (behavioural): openProduct clones the CARD, grows it to the big centred rect over a backdrop, then opens the product and fades the clone', () => {
  // Static pins: the design file's zoomOpen clones the card, never
  // the image — and the flight destination is the big centred rect.
  const openBlock = extractBlock(ADAPTER, '/* ZOOM-OPEN-BEGIN', '/* ZOOM-OPEN-END */');
  assert.ok(!openBlock.includes('.imgbox'), 'zoom-open must never touch the card image');
  assert.ok(openBlock.includes('cardEl.cloneNode(true)'), 'zoom-open must clone the card element');
  assert.ok(openBlock.includes("className = 'zoom-backdrop'"), 'zoom-open must create the design-file backdrop');
  assert.ok(openBlock.includes('Math.min(window.innerWidth * 0.94, 720)'), 'clone must grow to the design-file width');
  assert.ok(openBlock.includes('Math.min(window.innerHeight * 0.86, 640)'), 'clone must grow to the design-file height');

  const z = loadZoom();
  z.openProduct('p1', z.cardEl);
  assert.deepEqual(z.calls.recordViews, ['p1'], 'opening must record the view');
  assert.equal(z.clones.length, 1, 'exactly one clone must be created');
  const clone = z.clones[0];
  assert.ok(clone._classes.has('zoom-clone'), 'clone must carry .zoom-clone');
  // Backdrop + clone appended; the backdrop fades in.
  assert.equal(z.appended.length, 2, 'backdrop + clone must be appended');
  const backdrop = z.created[0];
  assert.equal(backdrop.className, 'zoom-backdrop', 'a backdrop must be created');
  assert.ok(backdrop._classes.has('on'), 'backdrop must fade in');
  // Centred big rect: min(1000*.94, 720) = 720 wide, min(800*.86, 640) = 640 tall.
  assert.equal(clone.style.left, '140px');
  assert.equal(clone.style.top, '80px');
  assert.equal(clone.style.width, '720px');
  assert.equal(clone.style.height, '640px');
  // Nothing opened yet: the product page opens at 520ms.
  assert.deepEqual(z.calls.views, [], 'product view must not open before the grow finishes');
  const openTimer = z.timeouts.find((t) => t.ms === 520);
  assert.ok(openTimer, 'a 520ms open timer must be pending');
  // At 520ms the product opens and the clone fades.
  openTimer.cb();
  assert.deepEqual(z.calls.views, ['product'], 'product view must show at 520ms');
  assert.equal(z.calls.rendered, 'p1', 'detail must render at 520ms');
  assert.equal(clone.style.opacity, '0', 'clone must fade once the product opens');
  assert.ok(!backdrop._classes.has('on'), 'backdrop must fade out once the product opens');
  const cleanupTimer = z.timeouts.find((t) => t.ms === 260);
  assert.ok(cleanupTimer, 'a 260ms cleanup timer must be pending');
  // Cleanup removes both nodes.
  cleanupTimer.cb();
  assert.ok(clone.removed, 'clone must be removed after the fade');
  assert.ok(backdrop.removed, 'backdrop must be removed after the fade');
  // Done-once: a second open works again (zooming reset).
  z.openProduct('p1', z.cardEl);
  assert.equal(z.clones.length, 2, 'a second open must clone again after cleanup');
});

test('zoom (behavioural): reduced motion opens the product plainly — no clone, no backdrop', () => {
  const z = loadZoom({ reducedMotion: true });
  z.openProduct('p1', z.cardEl);
  assert.equal(z.clones.length, 0, 'reduced motion must not clone');
  assert.equal(z.created.length, 0, 'reduced motion must not create a backdrop');
  assert.deepEqual(z.calls.views, ['product'], 'product view must still open');
  assert.equal(z.calls.rendered, 'p1', 'detail must still render');
});

/* ---------- 14. footer: static lines empty + hidden; tagline slot ---------- */

test('footer: the two dynamic lines are empty and hidden in the static shell', () => {
  assert.ok(INDEX.includes('<li data-footer-line="free-shipping" hidden></li>'), 'free-shipping line must be empty + hidden');
  assert.ok(INDEX.includes('<li data-footer-line="shipping-fee" hidden></li>'), 'shipping-fee line must be empty + hidden');
  // No hardcoded fee numbers anywhere in the static shell: a first
  // paint (or a failed JS load) must never show 1000/60.
  assert.ok(!/1,000/.test(INDEX), 'static shell must not contain the 1,000 figure');
  assert.ok(!/60 جنيه/.test(INDEX), 'static shell must not contain the 60 figure');
  // The text-matching footer fallback is deleted: lines are filled
  // only through [data-footer-line] hooks.
  assert.ok(!ADAPTER.includes('hasLines'), 'footer fallback tracker must be gone');
  assert.ok(!ADAPTER.includes("indexOf('شحن مجاني')"), 'footer text-matching fallback must be gone');
});

test('footer: the tagline has a slot; the logo image explicitly has none', () => {
  assert.ok(ADAPTER.includes("document.querySelector('.logo-tag')"), 'tagline must target the .logo-tag slot');
  assert.ok(ADAPTER.includes('st.tagline'), 'tagline must come from settings');
  assert.ok(ADAPTER.includes('logoImageUrl has NO natural slot'), 'the logo-image no-slot decision must be documented in the adapter');
});

/* ---------- 15. notes: local-only draft, order.notes allowed ---------- */

test('notes: the draft keeps notes locally and never sends them to the server', () => {
  const formAt = APP.indexOf('function readDraftForm');
  assert.ok(formAt > 0, 'readDraftForm missing');
  const formBody = APP.slice(formAt, APP.indexOf('\nfunction saveDraftLocal', formAt));
  assert.ok(formBody.includes("notes: val('fNotes')"), 'readDraftForm must read #fNotes (notes were lost on refresh)');
  assert.ok(formBody.includes('local.notes'), 'readDraftForm must restore notes from the local draft');
  const payloadAt = APP.indexOf('function draftPayload');
  const payloadBody = APP.slice(payloadAt, APP.indexOf('\nasync function syncDraftToServer', payloadAt));
  assert.ok(!payloadBody.includes('notes'), 'draftPayload must never include notes (local-only, like city)');
  // The rules' draft allow-list has no notes key either — a draft
  // carrying notes would be denied, so local-only is load-bearing.
  const draftShapeAt = RULES.indexOf('function draftShapeOk');
  const draftShapeBody = RULES.slice(draftShapeAt, RULES.indexOf('\n    }', draftShapeAt));
  assert.ok(!draftShapeBody.includes("'notes'"), 'draftShapeOk must not list notes');
});

test('notes: order.notes is allowed — the order key count still fits the 25–31 window', () => {
  const txAt = APP.indexOf('async function placeOrderTx');
  assert.ok(txAt > 0, 'placeOrderTx missing');
  const litAt = APP.indexOf('const order = {', txAt);
  assert.ok(litAt > 0, 'order literal missing from placeOrderTx');
  const litEnd = APP.indexOf('\n    };', litAt);
  const literal = APP.slice(litAt, litEnd);
  // Top-level keys: `name: value` or shorthand `name,` (subtotal /
  // total / amountDue / auditId); names may contain digits
  // (customerPhone2).
  const keys = [...literal.matchAll(/^      ([A-Za-z][A-Za-z0-9]*)(?::|,)/gm)].map((m) => m[1]);
  assert.ok(keys.includes('notes'), 'order literal must carry notes');
  assert.equal(keys.length, 29, `order literal must have 29 keys, got ${keys.length}: ${keys.join(',')}`);
  // +1 for the conditional attemptId: 30 <= 31, the new-shape cap.
  assert.ok(keys.length + 1 <= 31, 'order keys + attemptId must fit the 25–31 window');
  assert.ok(keys.length + 1 >= 25, 'order keys must meet the new-shape floor');
  // orderShapeOk has no hasOnly list (cut in CUT-1), so notes needs
  // no allow-list entry — only the size window binds it. (The specs
  // hasOnly pin lives in the §7 specs test.)
});

/* ---------- 16. dead code: reviews CSS + diagnostics panel buttons ---------- */

test('dead CSS: reviews / stars styles are gone; the zoom backdrop is live', () => {
  for (const dead of ['.reviews-box', '.review-item', '.review-head', '.review-avatar',
    '.verified', '.review-date', '.stars', '.stars .s', '--star']) {
    assert.ok(!STYLES.includes(dead), `dead CSS ${dead} must be removed`);
  }
  // Round 3: .zoom-backdrop is live again — the design file's
  // zoomOpen fades a dark backdrop in behind the growing clone.
  assert.ok(STYLES.includes('.zoom-backdrop {'), '.zoom-backdrop must exist for the zoom-open backdrop');
  assert.ok(STYLES.includes('.zoom-backdrop.on { opacity: 1; }'), '.zoom-backdrop.on must fade the backdrop in');
  // The live zoom clone class stays: the FLIP clone needs it.
  assert.ok(STYLES.includes('.card.zoom-clone{'), '.card.zoom-clone must stay for the FLIP clone');
});

test('diagnostics: the panel is gone from the shell (PR #4)', () => {
  assert.ok(!INDEX.includes('diagnosticsLink'), 'diagnostics footer link must be gone');
  assert.ok(!INDEX.includes('diagnosticsPanel'), 'diagnostics panel must be gone');
  assert.ok(!INDEX.includes('diagnosticsOverlay'), 'diagnostics overlay must be gone');
  assert.ok(!INDEX.includes('data-diagnostics-close'), 'diagnostics close button must be gone');
  assert.ok(!INDEX.includes('data-diagnostics-download'), 'diagnostics download button must be gone');
  assert.ok(!INDEX.includes('data-diagnostics-clear'), 'diagnostics clear button must be gone');
  assert.ok(!INDEX.includes('data-diagnostics-body'), 'diagnostics body slot must be gone');
  assert.ok(!INDEX.includes('التشخيص'), 'no diagnostics word may remain in index.html');
});

/* ---------- 17. template mode (round 3): gateway loads, templates render ---------- */

test('template mode: #templateRoot exists, hidden, with all nine gateway mounts', () => {
  assert.ok(INDEX.includes('<div id="templateRoot" hidden>'), 'templateRoot must exist hidden by default');
  const rootAt = INDEX.indexOf('<div id="templateRoot" hidden>');
  const rootEnd = INDEX.indexOf('</div>', INDEX.indexOf('</main>', rootAt));
  const rootHtml = INDEX.slice(rootAt, rootEnd);
  for (const name of ['hero', 'marquee', 'categories', 'featured', 'offers', 'products', 'delivery', 'contact', 'about']) {
    assert.ok(rootHtml.includes(`data-mount="${name}"`), `templateRoot must carry the ${name} mount`);
  }
  // The products mount nests inside featured, like the old shell
  // (injectBundle preserves nested mounts on injection).
  assert.ok(rootAt < INDEX.indexOf('data-mount="featured"'), 'featured mount must exist');
  assert.ok(INDEX.indexOf('data-mount="featured"') < INDEX.indexOf('data-mount="products"'), 'products mount must nest inside featured');
  // The mounts are bare sections — no ids inside them that could
  // shadow the classic wrap's own ids after injection.
  assert.ok(!/data-mount="(hero|products)"[^>]*>[^<]*id="/.test(rootHtml), 'mounts must not carry inner ids');
  // The five Souqna views are still the live shell.
  for (const v of ['home', 'product', 'cart', 'checkout', 'success']) {
    assert.ok(INDEX.includes(`id="view-${v}"`), `missing view-${v}`);
  }
});

test('template mode: body.template-mode hides the Souqna chrome and shows the root', () => {
  assert.ok(STYLES.includes('body.template-mode > header.site,'), 'template mode must hide the Souqna header');
  assert.ok(STYLES.includes('body.template-mode > main,'), 'template mode must hide the Souqna main');
  assert.ok(STYLES.includes('body.template-mode > footer.site'), 'template mode must hide the Souqna footer');
  assert.ok(STYLES.includes('body.template-mode #templateRoot { display: block; }'), 'template mode must show the root');
  assert.ok(STYLES.includes('body.preview-closed #templateRoot { display: none !important; }'), 'preview-closed must hide the root too');
});

function loadTemplateMode() {
  const block = extractBlock(APP, '/* TEMPLATE-MODE-BEGIN', '/* TEMPLATE-MODE-END */');
  const root = { hidden: true };
  const bodyClasses = new Set();
  const sandbox = {
    document: {
      body: {
        classList: {
          add: (c) => bodyClasses.add(c),
          remove: (c) => bodyClasses.delete(c),
          contains: (c) => bodyClasses.has(c),
        },
      },
      getElementById: (id) => (id === 'templateRoot' ? root : null),
    },
    console,
  };
  vm.runInNewContext(block + '\n;globalThis.__tm = { showTemplateRoot };', sandbox);
  return { showTemplateRoot: sandbox.__tm.showTemplateRoot, root, bodyClasses };
}

test('template mode (behavioural): showTemplateRoot hides Souqna views and shows the template root', () => {
  const t = loadTemplateMode();
  assert.equal(t.root.hidden, true, 'root starts hidden');
  assert.ok(!t.bodyClasses.has('template-mode'), 'body starts without template-mode');
  t.showTemplateRoot();
  assert.ok(t.bodyClasses.has('template-mode'), 'template-mode class must be set (CSS hides the Souqna chrome)');
  assert.equal(t.root.hidden, false, 'template root must be shown');
});

test('template mode: the loader actually renders templates (bundle inject + classic wrap)', () => {
  // Bundle path: the gateway-validated bundle is injected into the
  // mounts, with the root shown first.
  assert.ok(APP.includes('showTemplateRoot();\n    injectBundle(manifest, files);'),
    'bundle success must show the template root then inject the bundle');
  // Classic path: the frozen wrap is fetched + gateway-validated
  // and rendered in full — not a tokens-only recolor.
  assert.ok(APP.includes('renderClassicWrap(wrapManifest, wrapFiles, resolved)'),
    'classic pointer must render the classic wrap');
  assert.ok(APP.includes('async function renderClassicWrap(manifest, files, resolved)'),
    'renderClassicWrap missing from app.js');
  assert.ok(APP.includes('async function fetchClassicWrapFiles('),
    'fetchClassicWrapFiles missing from app.js');
  // The wrap injection strips scripts and the duplicate stamp, and
  // clears the empty bundle mounts first.
  const wrapAt = APP.indexOf('async function renderClassicWrap');
  const wrapBody = APP.slice(wrapAt, APP.indexOf('\n/* Old-shell chrome, bound after', wrapAt));
  assert.ok(wrapBody.includes("querySelectorAll('script, link')"), 'wrap injection must strip scripts');
  assert.ok(wrapBody.includes("getElementById('previewStamp')"), 'wrap injection must strip the duplicate stamp');
  assert.ok(wrapBody.includes("root.innerHTML = '';"), 'wrap injection must clear the empty bundle mounts');
  assert.ok(wrapBody.includes('bindClassicChrome()'), 'wrap must bind its chrome after injection');
  // The fallback is the real classic too: a bundle failure tries
  // the wrap before the tokens-only skin.
  assert.ok(APP.includes("if (await renderClassicWrap(manifest, files, { version: '1.0.0' }))"),
    'renderClassicFallback must try the wrap first');
  // Preview stamp in template mode, classic included: the classic
  // branch stamps, and the fallback stamps through renderClassicWrap.
  const classicAt = APP.indexOf("if (resolved.templateId === 'classic') {");
  const classicBody = APP.slice(classicAt, APP.indexOf('\n    // Bundle path:', classicAt));
  assert.ok(classicBody.includes("if (isPreviewMode) showPreviewStamp('classic', '1.0.0');"),
    'classic preview must show a real preview stamp');
});

test('template mode: boot dispatches on the loader result and never renders the store on preview-closed', () => {
  const bootAt = APP.indexOf('async function boot()');
  assert.ok(bootAt > 0, 'boot missing');
  const bootBody = APP.slice(bootAt, APP.indexOf('\n/* ---------- Souqna adapter bridge', bootAt));
  assert.ok(bootBody.includes("const shellResult = await loadTemplate;"), 'boot must read the loader result');
  assert.ok(bootBody.includes("if (shellResult === 'preview-closed') return;"),
    'boot must early-return on preview-closed, before any render');
  const closedAt = bootBody.indexOf("if (shellResult === 'preview-closed') return;");
  const renderAt = bootBody.indexOf('renderAll();', closedAt);
  assert.ok(renderAt > closedAt, 'no render may precede the preview-closed return');
  assert.ok(bootBody.indexOf('refreshCartAvailability();', closedAt) > closedAt,
    'refreshCartAvailability must come after the preview-closed return');
  assert.ok(bootBody.includes("if (shellResult === 'classic' || shellResult === 'bundle') {"),
    'boot must branch on template results');
  assert.ok(bootBody.includes('renderBundleData();'), 'boot must re-fill the bundle after the catalog loads');
  assert.ok(bootBody.includes('renderClassicData();'), 'boot must fill the classic wrap after the catalog loads');
});

test('template mode: a boot failure logs to diagnostics and falls back to classic (never souqna)', () => {
  const bootAt = APP.indexOf('async function bootSouqnaShell()');
  assert.ok(bootAt > 0, 'bootSouqnaShell missing');
  const bootBody = APP.slice(bootAt, APP.indexOf('\nasync function loadActiveTemplate', bootAt));
  assert.ok(bootBody.includes("souqnaDiag('error', 'souqna_boot_failed'"),
    'bootSouqnaShell catch must log the error to diagnostics');
  assert.ok(bootBody.includes("return renderClassicFallback('boot_error:'"),
    'bootSouqnaShell catch must fall back to classic');
  assert.ok(!/catch \(_\) \{\s*return 'souqna';/.test(bootBody),
    'bootSouqnaShell catch must not silently return souqna');
});

test('preview guards: heartbeat and the feedback form refuse preview explicitly', () => {
  const hbAt = APP.indexOf('async function heartbeat()');
  const hbBody = APP.slice(hbAt, APP.indexOf('\nfunction scheduleHeartbeat', hbAt));
  assert.ok(hbBody.includes('if (isPreviewMode) return;'), 'heartbeat must guard on isPreviewMode explicitly');
  const fbAt = APP.indexOf('async function submitFeedbackForm');
  const fbBody = APP.slice(fbAt, APP.indexOf('\nconst fbForm = ', fbAt));
  assert.ok(fbBody.includes('if (isPreviewMode) return;'), 'submitFeedbackForm must guard on isPreviewMode');
});

test('sort dropdown: no native-select fallback branch is left in buildSortDropdown', () => {
  const at = ADAPTER.indexOf('function buildSortDropdown()');
  assert.ok(at > 0, 'buildSortDropdown missing from the adapter');
  const body = ADAPTER.slice(at, ADAPTER.indexOf('\n  function applySort', at));
  assert.ok(!body.includes('SELECT'), 'buildSortDropdown must not reference a native SELECT');
  assert.ok(!body.includes('<option'), 'buildSortDropdown must not build <option> elements');
  assert.ok(body.includes('buildThemedDropdown(host, sortOptions()'), 'buildSortDropdown must build the themed dropdown from the live copy');
});
