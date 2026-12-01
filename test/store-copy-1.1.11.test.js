/* Store texts 1.1.11: store-copy.js + the 8 live-audit code fixes.
 * The module is a dependency-free ES module, so the suite imports the
 * real file through a data: URL (the repo has no package.json, so a
 * plain import of the .js file would resolve it as CommonJS). The
 * adapter renderers are exercised through the same block-extraction
 * harness the shell suite uses (markers in souqna-adapter.js).
 *
 * Run: node --test test/store-copy-1.1.11.test.js
 */
'use strict';

const { test, before } = require('node:test');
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
const COPY_SRC = read('storefront/store-copy.js');

let COPY = null;
before(async () => {
  COPY = await import('data:text/javascript;base64,' + Buffer.from(COPY_SRC, 'utf8').toString('base64'));
});

/* ---------- expected defaults: PC draft section 4, tabs 3-8 ---------- */
/* Transcribed from the PC draft table — the test fails if the module
 * drifts from it in either direction. */

const EXPECTED_COPY_DEFAULTS = {
  searchPlaceholder: 'ابحث عن منتج… سماعات، خلاط، حذاء رياضي',
  deliveryToLabel: 'التوصيل إلى',
  cartLabel: 'السلة',
  dealsTitle: 'عروض',
  dealsTitleAccent: 'اليوم',
  allOffersLink: 'شوف كل العروض',
  gridTitleAll: 'كل المنتجات',
  sortLabel: 'ترتيب حسب',
  sortFeatured: 'الأكثر شعبية',
  sortPriceAsc: 'السعر: من الأقل للأعلى',
  sortPriceDesc: 'السعر: من الأعلى للأقل',
  sortDiscount: 'أكبر خصم',
  allCategories: 'الكل',
  noResultsTitle: 'لا توجد نتائج مطابقة',
  noResultsHint: 'جرّب كلمة بحث مختلفة أو تصفّح قسم آخر.',
  noResultsCta: 'عرض كل المنتجات',
  recommendedTitle: 'منتجات قد تعجبك',
  discountBadge: 'خصم {pct}٪',
  saveLabel: 'وفّر {amount}',
  featuredBadge: 'منتج مميز',
  featuredMonthBadge: 'منتج الشهر',
  outOfStockBadge: 'نفدت الكمية',
  addToCart: 'أضف إلى السلة',
  specsTitle: 'المواصفات',
  qtyLabel: 'الكمية:',
  returnNote: 'استرجاع مجاني خلال 14 يوم من الاستلام.',
  promoCta: 'اطلب الآن',
  backToStore: '‹ رجوع للمتجر',
  inStockLabel: 'متوفر',
  outOfStockShort: 'غير متوفر',
  outOfStockDetail: 'غير متوفر — نفدت الكمية',
  availableQtyLabel: 'المتاح {qty} بس',
  buyNow: 'اشترِ الآن',
  cartTitle: 'سلة التسوق',
  cartEmptyTitle: 'السلة فارغة',
  cartEmptyText: 'لسه مضفتش أي منتج للسلة.',
  continueShopping: 'متابعة التسوق',
  summaryTitle: 'ملخص الطلب',
  checkoutSummaryTitle: 'طلبك',
  summarySubtotal: 'المجموع الفرعي',
  summarySaved: 'وفّرت من العرض',
  summaryShipping: 'الشحن',
  summaryFree: 'مجاني',
  summaryTotal: 'الإجمالي المستحق عند الاستلام',
  freeShipYes: 'مبروك — طلبك مؤهل للشحن المجاني',
  freeShipAdd: 'أضف منتجات بقيمة {amount} واحصل على شحن مجاني',
  stockOutLine: 'المنتج خلص من المخزون',
  stockOutAvailable: 'المتاح من المنتج ده {qty} بس — قلل الكمية',
  stockOutRemove: 'حذف من السلة',
  checkoutBtn: 'إتمام الطلب',
  checkoutTitle: 'بيانات التوصيل',
  formName: 'الاسم بالكامل',
  formPhone: 'رقم الموبايل',
  formPhone2: 'رقم موبايل احتياطي (اختياري)',
  formGovernorate: 'المحافظة',
  formCity: 'المدينة / المنطقة',
  formAddress: 'العنوان بالتفصيل',
  formNotes: 'ملاحظات للمندوب (اختياري)',
  formPayment: 'طريقة الدفع',
  hintName: 'مثال: محمد أحمد',
  hintPhone: '01xxxxxxxxx',
  hintCity: 'مثال: مدينة نصر',
  hintAddress: 'اسم الشارع، رقم العمارة، الدور، الشقة، وأي علامة مميزة',
  hintNotes: 'مثال: الاتصال قبل الوصول',
  hintGovernorate: '— اختر المحافظة —',
  formErrName: 'من فضلك اكتب الاسم بالكامل.',
  formErrPhone: 'اكتب رقم موبايل مصري صحيح من 11 رقم يبدأ بـ 01.',
  formErrPhone2: 'اكتب رقم موبايل مصري صحيح من 11 رقم يبدأ بـ 01.',
  formErrGov: 'من فضلك اختر المحافظة.',
  formErrCity: 'من فضلك اكتب المدينة أو المنطقة.',
  formErrAddress: 'من فضلك اكتب العنوان بالتفصيل عشان المندوب يوصلك بسهولة.',
  codTitle: 'الدفع عند الاستلام — كاش',
  codNote: 'ادفع قيمة الطلب والشحن للمندوب عند وصول طلبك. الدفع عند الاستلام هو الطريقة الوحيدة المتاحة: لا يوجد دفع بالبطاقة ولا تقسيط.',
  confirmOrder: 'تأكيد الطلب — ادفع عند الاستلام',
  orderWhatsapp: 'اطلب عبر واتساب',
  backToCart: 'رجوع للسلة',
  noDeliverySetup: 'التوصيل غير متاح حالياً — لم يتم إعداد مناطق التوصيل بعد',
  noDeliveryGov: 'التوصيل غير متاح للمحافظة دي حالياً',
  orderSuccessTitle: 'تم استلام طلبك بنجاح',
  orderSuccessNo: 'رقم الطلب: {id}',
  orderSuccessTotal: 'الإجمالي المستحق عند الاستلام: {amount} — هندفع كاش لما الطلب يوصلك.',
  orderSuccessCod: 'الدفع كاش عند الاستلام. هنتصل بيك على رقم الموبايل لتأكيد الطلب قبل الشحن.',
  aboutTitle: 'عن سوقنا',
  aboutText: 'متجر إلكتروني مصري عام — منتجات من كل الأقسام',
  footerLine1: 'أسعار منافسة وعروض يومية',
  footerLine2: 'توصيل لكل المحافظات',
  serviceTitle: 'خدمة العملاء',
  serviceLine1: 'استرجاع واستبدال خلال 14 يوم',
  serviceLine2: 'الدعم متاح يوميًا من 9 صباحًا لـ 11 مساءً',
  payShipTitle: 'الدفع والشحن',
  payShipCod: 'الدفع عند الاستلام — كاش فقط',
  payShipNoCard: 'لا يوجد دفع بالبطاقة أو تقسيط',
  footerBottom: 'الدفع عند الاستلام في كل الطلبات',
  exitBannerTitle: 'قبل ما تمشي… ليه؟',
  exitBannerText: 'قولّنا إيه اللي معجبكش أو إيه اللي ناقص — ردك بيساعدنا نحسّن المتجر.',
  exitBannerPlaceholder: 'اكتب ملاحظتك هنا',
  exitBannerSend: 'إرسال',
  exitBannerClose: 'إغلاق',
  exitBannerMinError: 'اكتب رسالتك (10 حروف على الأقل)',
  msgFeedbackSent: 'تم إرسال ملاحظتك، شكرًا',
  msgAdded: 'تمت الإضافة للسلة',
  msgAddedNamed: 'تمت إضافة «{name}» إلى السلة',
  msgRemoved: 'تم حذف المنتج من السلة',
  msgCartEmpty: 'السلة فارغة حالياً',
  msgStockOut: 'المنتج ده خلص من المخزون',
  msgStockOutCart: 'في منتجات خلصت من المخزون — شيلها أو قلل الكمية',
  msgOrderFail: 'تعذر إرسال الطلب، حاول تاني',
  msgGenericError: 'حصلت مشكلة — حاول تاني',
  msgLoadFail: 'تعذر تحميل المتجر — اتأكد من الإنترنت وحاول تاني',
  msgCustomerMissing: 'بيانات العميل ناقصة',
  msgTooLarge: 'الطلب فيه منتجات أكتر من الحد المسموح',
  msgFeeChanged: 'اتغيرت رسوم التوصيل — دي الرسوم الجديدة، راجع الإجمالي وأكد تاني',
  msgPriceChanged: 'اتغير سعر منتج من اللي شفتهم — دي الأسعار الجديدة، راجع الإجمالي وأكد تاني',
  msgTotalChanged: 'اتغير الإجمالي — راجع الإجمالي الجديد وأكد تاني',
  msgChangedNotice: 'اتغيرت الأسعار أو الرسوم — دي الأرقام الجديدة، راجع الإجمالي وأكد تاني',
  msgChangedToast: 'اتغير الإجمالي — راجع الأرقام الجديدة',
  msgStockShort: 'الكمية المطلوبة أكبر من المتاح',
  msgNameRequired: 'اكتب الاسم',
  msgPhoneInvalid: 'اكتب رقم موبايل صحيح (01xxxxxxxxx)',
  msgPhone2Invalid: 'رقم الموبايل الاحتياطي مش صحيح',
  msgGovRequired: 'اختار المحافظة',
  msgCityRequired: 'اكتب المدينة أو المنطقة',
  msgAddressRequired: 'اكتب العنوان بالتفصيل',
  msgCheckData: 'راجع بيانات التوصيل',
  msgNoDeliveryAreas: 'مناطق التوصيل لسه متحددتش',
  msgDeliverTo: 'التوصيل إلى {gov}',
};

const CLASSIC_ONLY = [
  'featuredMonthBadge', 'promoCta', 'outOfStockShort',
  'msgFeeChanged', 'msgPriceChanged', 'msgTotalChanged',
];

/* ---------- tiny fake DOM ---------- */

class FakeText {
  constructor(value) {
    this.nodeType = 3;
    this.nodeValue = value;
  }
}

function makeClassList(el) {
  return {
    add: (c) => el._classes.add(c),
    remove: (c) => el._classes.delete(c),
    toggle: (c, force) => {
      if (force === undefined) {
        if (el._classes.has(c)) el._classes.delete(c);
        else el._classes.add(c);
      } else if (force) el._classes.add(c);
      else el._classes.delete(c);
    },
    contains: (c) => el._classes.has(c),
  };
}

class FakeEl {
  constructor(tag, attrs) {
    this.nodeType = 1;
    this.tagName = String(tag || 'div').toUpperCase();
    this.attributes = { ...(attrs || {}) };
    this.childNodes = [];
    this.children = [];
    this.parentNode = null;
    this.previousSibling = null;
    this.nextSibling = null;
    this._classes = new Set(String((attrs && attrs.class) || '').split(/\s+/).filter(Boolean));
    this.classList = makeClassList(this);
    this.dataset = {};
    this.style = {};
    this.value = '';
    this.disabled = false;
    this._text = '';
    this._listeners = {};
  }
  get textContent() {
    const texts = this.childNodes.filter((n) => n && n.nodeType === 3).map((n) => n.nodeValue);
    if (texts.length > 0) return texts.join('');
    return this._text;
  }
  set textContent(v) {
    this._text = String(v);
    this.childNodes = [new FakeText(String(v))];
    this.children = [];
  }
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }
  appendChild(child) {
    const prev = this.childNodes[this.childNodes.length - 1] || null;
    if (prev) {
      prev.nextSibling = child;
      child.previousSibling = prev;
    }
    child.parentNode = this;
    this.childNodes.push(child);
    if (child.nodeType === 1) this.children.push(child);
    return child;
  }
  addEventListener(type, fn) {
    if (!this._listeners[type]) this._listeners[type] = [];
    this._listeners[type].push(fn);
  }
  click() {
    for (const fn of (this._listeners.click || [])) fn.call(this, { target: this });
  }
  querySelector(selector) {
    const found = this.querySelectorAll(selector);
    return found.length > 0 ? found[0] : null;
  }
  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of (node.childNodes || [])) {
        if (child.nodeType !== 1) continue;
        if (matchesSelector(child, selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  closest(selector) {
    let node = this;
    while (node) {
      if (node.nodeType === 1 && matchesSelector(node, selector)) return node;
      node = node.parentNode;
    }
    return null;
  }
}

/* Selector matcher for the subset the module uses: #id, .class,
 * tag, [attr="value"], descendant chains, `>` and `+`. */
function matchesSimple(el, part) {
  if (!part) return true;
  let rest = part;
  const tagMatch = /^[a-zA-Z][\w-]*/.exec(rest);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = /^#([\w-]+)/.exec(rest);
      if (!m || el.getAttribute('id') !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = /^\.([\w-]+)/.exec(rest);
      if (!m || !el._classes.has(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const m = /^\[([\w-]+)(?:="([^"]*)")?\]/.exec(rest);
      if (!m) return false;
      const actual = el.getAttribute(m[1]);
      if (actual === null) return false;
      if (m[2] !== undefined && actual !== m[2]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith(':nth-child(')) {
      const m = /^:nth-child\((\d+)\)/.exec(rest);
      if (!m) return false;
      const parent = el.parentNode;
      if (!parent) return false;
      const idx = parent.children.indexOf(el) + 1;
      if (idx !== Number(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith(':last-child')) {
      const parent = el.parentNode;
      if (!parent) return false;
      if (parent.children[parent.children.length - 1] !== el) return false;
      rest = rest.slice(':last-child'.length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesSelector(el, selector) {
  const tokens = selector.trim().split(/\s+/);
  // Split out `>` and `+` combinators attached to tokens.
  const parts = [];
  for (const tok of tokens) {
    const split = tok.split(/(?=[>+])|(?<=[>+])/).filter((s) => s !== '');
    parts.push(...split);
  }
  let current = el;
  let i = parts.length - 1;
  if (!matchesSimple(current, parts[i])) return false;
  i -= 1;
  while (i >= 0) {
    const combinator = parts[i];
    if (combinator === '>') {
      i -= 1;
      current = current.parentNode;
      if (!current || !matchesSimple(current, parts[i])) return false;
      i -= 1;
    } else if (combinator === '+') {
      i -= 1;
      current = current.previousSibling;
      while (current && current.nodeType !== 1) current = current.previousSibling;
      if (!current || !matchesSimple(current, parts[i])) return false;
      i -= 1;
    } else {
      // Descendant: walk up until a match.
      let found = false;
      let node = current.parentNode;
      while (node) {
        if (node.nodeType === 1 && matchesSimple(node, combinator)) {
          found = true;
          current = node;
          break;
        }
        node = node.parentNode;
      }
      if (!found) return false;
      i -= 1;
    }
  }
  return true;
}

/* Flat document for applyCopy(): elements registered under the exact
 * selector strings the map uses. */
class FlatDoc {
  constructor() {
    this.map = new Map();
  }
  register(selector, el) {
    if (!this.map.has(selector)) this.map.set(selector, []);
    this.map.get(selector).push(el);
  }
  querySelector(selector) {
    const list = this.map.get(selector);
    return list && list.length > 0 ? list[0] : null;
  }
  querySelectorAll(selector) {
    return (this.map.get(selector) || []).slice();
  }
}

function extractBlock(src, begin, end) {
  const start = src.indexOf(begin);
  const stop = src.indexOf(end);
  assert.ok(start >= 0 && stop > start, `${begin} block must exist`);
  return src.slice(start, stop);
}

/* ---------- 1. defaults match the PC table exactly ---------- */

test('defaults: every PC-table field exists with its exact default, nothing extra', () => {
  const got = COPY.STORE_COPY_DEFAULTS;
  const expectedKeys = Object.keys(EXPECTED_COPY_DEFAULTS).sort();
  const gotKeys = Object.keys(got).sort();
  assert.deepEqual(gotKeys, expectedKeys, 'STORE_COPY_DEFAULTS keys must match the PC table exactly');
  for (const key of expectedKeys) {
    assert.equal(got[key], EXPECTED_COPY_DEFAULTS[key], `default mismatch for ${key}`);
    assert.ok(String(got[key]).trim().length > 0, `default for ${key} must not be empty`);
  }
  assert.equal(expectedKeys.length, 126, 'the PC table has 126 copy.* fields');
});

test('map: every default field is mapped exactly once; classic-only set is the 6 known fields', () => {
  const fields = COPY.COPY_MAP.map((e) => e.field);
  assert.equal(fields.length, new Set(fields).size, 'no field mapped twice');
  assert.deepEqual(fields.sort(), Object.keys(EXPECTED_COPY_DEFAULTS).sort());
  assert.deepEqual([...COPY.CLASSIC_ONLY_FIELDS].sort(), CLASSIC_ONLY.sort());
  for (const entry of COPY.COPY_MAP) {
    if (CLASSIC_ONLY.includes(entry.field)) {
      assert.ok(entry.classicOnly === true, `${entry.field} must be marked classicOnly in the map`);
      assert.ok(!entry.apply, `${entry.field} must have no static target in Souqna`);
    }
  }
});

/* ---------- 2. every static selector exists in index.html ---------- */

function selectorAnchors(selector) {
  const anchors = [];
  const idRe = /#([\w-]+)/g;
  const classRe = /\.([\w-]+)/g;
  const attrRe = /\[([\w-]+)="([^"]*)"\]/g;
  let m;
  while ((m = idRe.exec(selector)) !== null) anchors.push({ kind: 'id', value: m[1] });
  while ((m = classRe.exec(selector)) !== null) anchors.push({ kind: 'class', value: m[1] });
  while ((m = attrRe.exec(selector)) !== null) anchors.push({ kind: 'attr', name: m[1], value: m[2] });
  return anchors;
}

/* Minimal HTML parser: builds a FakeEl tree from index.html so the
 * map's structural selectors (:last-child / :nth-child / >) resolve
 * against the real markup instead of string anchors. jsdom is not a
 * repo dependency, so the suite parses the page itself: elements,
 * attributes, text nodes; script/style bodies are skipped as raw
 * text, and void elements never open a level. */
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function parseHtml(html) {
  const root = new FakeEl('document');
  const stack = [root];
  let i = 0;
  const n = html.length;
  const top = () => stack[stack.length - 1];
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      const text = html.slice(i);
      if (text) top().appendChild(new FakeText(text));
      break;
    }
    if (lt > i) top().appendChild(new FakeText(html.slice(i, lt)));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    const gt = html.indexOf('>', lt);
    if (gt === -1) break;
    const raw = html.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (!raw || raw[0] === '!' || raw[0] === '?') continue;
    if (raw[0] === '/') {
      const tag = raw.slice(1).trim().split(/\s+/)[0].toLowerCase();
      while (stack.length > 1 && top().tagName.toLowerCase() !== tag) stack.pop();
      if (stack.length > 1) stack.pop();
      continue;
    }
    const selfClose = raw.endsWith('/');
    const body = selfClose ? raw.slice(0, -1).trim() : raw;
    const tagMatch = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(body);
    if (!tagMatch) continue;
    const tag = tagMatch[1].toLowerCase();
    const attrs = {};
    const attrRe = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = attrRe.exec(body.slice(tag.length))) !== null) {
      attrs[m[1]] = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
    }
    const el = new FakeEl(tag, attrs);
    top().appendChild(el);
    if (tag === 'script' || tag === 'style') {
      const close = html.indexOf('</' + tag, i);
      i = close === -1 ? n : close;
      continue;
    }
    if (!VOID_TAGS.has(tag) && !selfClose) stack.push(el);
  }
  return root;
}

test('selectors: every static target in the map exists in index.html', () => {
  for (const entry of COPY.COPY_MAP) {
    if (!entry.apply) continue;
    for (const target of entry.apply) {
      const anchors = selectorAnchors(target.selector);
      assert.ok(anchors.length > 0, `${entry.field}: selector has no checkable anchor: ${target.selector}`);
      for (const a of anchors) {
        if (a.kind === 'id') {
          assert.ok(INDEX.includes(`id="${a.value}"`), `${entry.field}: #${a.value} missing from index.html`);
        } else if (a.kind === 'class') {
          assert.ok(new RegExp(`class="[^"]*\\b${a.value}\\b`).test(INDEX),
            `${entry.field}: .${a.value} missing from index.html`);
        } else {
          assert.ok(INDEX.includes(`${a.name}="${a.value}"`),
            `${entry.field}: [${a.name}="${a.value}"] missing from index.html`);
        }
      }
    }
  }
  // Structural selectors the anchor check cannot see: the footer has
  // three columns, the checkout has two panel headings, and the
  // success note follows #successText directly.
  const colsAt = INDEX.indexOf('footer.site');
  assert.ok(INDEX.indexOf('<div class="cols">', colsAt) > 0, 'footer .cols missing');
  assert.ok((INDEX.match(/<h4>/g) || []).length >= 3, 'footer needs three column headings');
  const checkoutAt = INDEX.indexOf('id="view-checkout"');
  const checkoutHtml = INDEX.slice(checkoutAt, INDEX.indexOf('id="view-success"', checkoutAt));
  assert.equal((checkoutHtml.match(/<h3>/g) || []).length, 2, 'checkout needs exactly two panel headings');
  assert.ok(/<p id="successText"[^>]*>[\s\S]*?<\/p>\s*<p/.test(INDEX), '#successText must be followed by the COD note paragraph');
});

test('selectors: structural selectors resolve to the intended element in the real page DOM', () => {
  const doc = parseHtml(INDEX);
  // Every map selector that leans on tree position must resolve
  // against the parsed page, not just its anchors.
  const expected = {
    aboutTitle: 'عن سوقنا',
    aboutText: 'متجر إلكتروني مصري عام — منتجات من كل الأقسام',
    footerLine1: 'أسعار منافسة وعروض يومية',
    footerLine2: 'توصيل لكل المحافظات',
    serviceTitle: 'خدمة العملاء',
    serviceLine1: 'استرجاع واستبدال خلال 14 يوم',
    serviceLine2: 'الدعم متاح يوميًا من 9 صباحًا لـ 11 مساءً',
    payShipTitle: 'الدفع والشحن',
    payShipCod: 'الدفع عند الاستلام — كاش فقط',
    payShipNoCard: 'لا يوجد دفع بالبطاقة أو تقسيط',
    footerBottom: 'الدفع عند الاستلام في كل الطلبات',
  };
  for (const entry of COPY.COPY_MAP) {
    if (!entry.apply) continue;
    for (const target of entry.apply) {
      if (!/:(last-child|nth-child\()/.test(target.selector)) continue;
      const el = doc.querySelector(target.selector);
      assert.ok(el, `${entry.field}: ${target.selector} must resolve in the page DOM`);
      if (expected[entry.field] !== undefined) {
        assert.equal(el.textContent.trim(), expected[entry.field],
          `${entry.field}: ${target.selector} must resolve to the intended element`);
      }
    }
  }
  // The footerBottom trap, spelled out: the old selector (no `>`)
  // resolves to #footerBrand, the only element child of the first
  // .bottom span — a stored footerBottom would have overwritten the
  // brand. The direct-child selector must not.
  const brand = doc.querySelector('#footerBrand');
  assert.ok(brand, '#footerBrand must exist');
  assert.equal(brand.textContent.trim(), 'سوقنا');
  const bottom = doc.querySelector('footer.site .bottom > span:last-child');
  assert.ok(bottom, 'footerBottom selector must resolve');
  assert.notEqual(bottom, brand, 'footerBottom must not resolve to #footerBrand');
  assert.equal(bottom.textContent.trim(), 'الدفع عند الاستلام في كل الطلبات');
  assert.equal(doc.querySelector('footer.site .bottom span:last-child'), brand,
    'the old selector without `>` still resolves to the brand — that is the bug the `>` fixes');
});

/* ---------- 3. applyCopy ---------- */

function buildFlatDoc() {
  const doc = new FlatDoc();
  for (const entry of COPY.COPY_MAP) {
    if (!entry.apply) continue;
    for (const target of entry.apply) {
      const el = new FakeEl('div');
      if (target.kind === 'textNode') {
        // Element with a first text node plus a child element (the
        // accent span / the themed dropdown): the text write must
        // replace the text node only and leave the child intact.
        const text = new FakeText('');
        const child = new FakeEl('span');
        child.textContent = 'CHILD';
        el.appendChild(text);
        el.appendChild(child);
      }
      doc.register(target.selector, el);
    }
  }
  return doc;
}

test('applyCopy: empty stored copy applies every default to the static shell', () => {
  const doc = buildFlatDoc();
  const resolved = COPY.applyCopy({}, { root: doc, mode: 'souqna' });
  assert.equal(resolved.searchPlaceholder, EXPECTED_COPY_DEFAULTS.searchPlaceholder);
  const search = doc.querySelector('#searchInput');
  assert.equal(search.getAttribute('placeholder'), EXPECTED_COPY_DEFAULTS.searchPlaceholder);
  assert.equal(doc.querySelector('#deliverBtn small').textContent, 'التوصيل إلى');
  assert.equal(doc.querySelector('#cartBtn strong.hide-sm').textContent, 'السلة');
  assert.equal(doc.querySelector('#allDealsBtn').textContent, 'شوف كل العروض');
  assert.equal(doc.querySelector('#noResults h3').textContent, 'لا توجد نتائج مطابقة');
  assert.equal(doc.querySelector('.field[data-field="gov"] .themed-select-value').textContent, '— اختر المحافظة —');
  assert.equal(doc.querySelector('.field[data-field="phone"] .err').textContent,
    'اكتب رقم موبايل مصري صحيح من 11 رقم يبدأ بـ 01.');
  assert.equal(doc.querySelector('.pay-method strong').textContent, 'الدفع عند الاستلام — كاش');
  assert.equal(doc.querySelector('footer.site .cols > div:nth-child(1) h4').textContent, 'عن سوقنا');
  assert.equal(doc.querySelector('footer.site .bottom > span:last-child').textContent,
    'الدفع عند الاستلام في كل الطلبات');
  assert.equal(doc.querySelector('#view-checkout .panel h3').textContent, 'بيانات التوصيل');
  const headings = doc.querySelectorAll('#view-checkout .panel h3');
  assert.equal(headings[1].textContent, 'طريقة الدفع');
});

test('applyCopy: aboutTitle falls back to «عن {brand}» when the stored field is empty', () => {
  const doc = buildFlatDoc();
  COPY.applyCopy({}, { root: doc, mode: 'souqna', brandName: 'EGO' });
  assert.equal(doc.querySelector('footer.site .cols > div:nth-child(1) h4').textContent, 'عن EGO');
  assert.equal(COPY.copyText('aboutTitle'), 'عن EGO', 'the live copy must match what rendered');
  const blankDoc = buildFlatDoc();
  COPY.applyCopy({ aboutTitle: '   ' }, { root: blankDoc, mode: 'souqna', brandName: 'EGO' });
  assert.equal(blankDoc.querySelector('footer.site .cols > div:nth-child(1) h4').textContent,
    'عن EGO', 'a blank stored value is empty too');
});

test('applyCopy: aboutTitle falls back to «عن سوقنا» when no brand is set', () => {
  const doc = buildFlatDoc();
  COPY.applyCopy({}, { root: doc, mode: 'souqna' });
  assert.equal(doc.querySelector('footer.site .cols > div:nth-child(1) h4').textContent, 'عن سوقنا');
});

test('applyCopy: a stored aboutTitle wins over the brand fallback', () => {
  const doc = buildFlatDoc();
  COPY.applyCopy({ aboutTitle: 'من نحن' }, { root: doc, mode: 'souqna', brandName: 'EGO' });
  assert.equal(doc.querySelector('footer.site .cols > div:nth-child(1) h4').textContent, 'من نحن');
  assert.equal(COPY.copyText('aboutTitle'), 'من نحن');
});

test('applyCopy: text-node targets replace only the first text node, never the child element', () => {
  const doc = buildFlatDoc();
  COPY.applyCopy({ dealsTitle: 'عروضنا', sortLabel: 'رتّب' }, { root: doc, mode: 'souqna' });
  const h2 = doc.querySelector('#dealsSection h2');
  assert.equal(h2.childNodes[0].nodeValue, 'عروضنا');
  assert.equal(h2.childNodes[1].textContent, 'CHILD', 'the accent span must survive the title write');
  const sortbox = doc.querySelector('.sortbox');
  assert.equal(sortbox.childNodes[0].nodeValue, 'رتّب');
  assert.equal(sortbox.childNodes[1].textContent, 'CHILD', 'the dropdown must survive the label write');
});

test('applyCopy: stored values override, blank stored values fall back to the default', () => {
  const doc = buildFlatDoc();
  COPY.applyCopy({
    dealsTitleAccent: 'الأسبوع',
    searchPlaceholder: '  ',
    cartLabel: 'سلّتي',
    exitBannerTitle: 'رأيك يهمّنا',
  }, { root: doc, mode: 'souqna' });
  assert.equal(doc.querySelector('#dealsSection h2 span.accent').textContent, 'الأسبوع');
  assert.equal(doc.querySelector('#cartBtn strong.hide-sm').textContent, 'سلّتي');
  assert.equal(doc.querySelector('#searchInput').getAttribute('placeholder'),
    EXPECTED_COPY_DEFAULTS.searchPlaceholder, 'a blank stored value restores the default');
  assert.equal(doc.querySelector('#feedbackBanner h2').textContent, 'رأيك يهمّنا');
  assert.equal(COPY.copyText('cartLabel'), 'سلّتي', 'copyText reads the live copy at call time');
  assert.equal(COPY.copyText('searchPlaceholder'), EXPECTED_COPY_DEFAULTS.searchPlaceholder);
});

test('applyCopy: classic-only fields are never written into Souqna chrome', () => {
  const doc = buildFlatDoc();
  const seen = [];
  const spy = {
    querySelector: (s) => { seen.push(s); return doc.querySelector(s); },
    querySelectorAll: (s) => { seen.push(s); return doc.querySelectorAll(s); },
  };
  COPY.applyCopy({
    featuredMonthBadge: 'نجم الشهر', promoCta: 'اطلبها', outOfStockShort: 'خلص',
    msgFeeChanged: 'رسوم جديدة', msgPriceChanged: 'سعر جديد', msgTotalChanged: 'إجمالي جديد',
  }, { root: spy, mode: 'souqna' });
  // Classic-only entries have no static targets at all, so no
  // selector is ever queried for them — yet copyText still serves
  // their stored values to the classic renderers.
  assert.equal(COPY.copyText('featuredMonthBadge'), 'نجم الشهر');
  assert.equal(COPY.copyText('msgFeeChanged'), 'رسوم جديدة');
  assert.ok(!seen.some((s) => s.includes('featuredMonth') || s.includes('promoCta')),
    'no classic-only selector may be queried in Souqna mode');
});

test('fill: placeholders substitute, unknown ones stay, no vars leaves the template alone', () => {
  assert.equal(COPY.fill('خصم {pct}٪', { pct: '50' }), 'خصم 50٪');
  assert.equal(COPY.fill('وفّر {amount}', { amount: '٢٠٠ ج.م' }), 'وفّر ٢٠٠ ج.م');
  assert.equal(COPY.fill('التوصيل إلى {gov}', { gov: 'القاهرة' }), 'التوصيل إلى القاهرة');
  assert.equal(COPY.fill('رقم الطلب: {id}', { id: 'A-1' }), 'رقم الطلب: A-1');
  assert.equal(COPY.fill('باقي {qty} بس', { qty: 3 }), 'باقي 3 بس');
  assert.equal(COPY.fill('أهلاً {name}', {}), 'أهلاً {name}');
  assert.equal(COPY.fill('نص ثابت'), 'نص ثابت');
  assert.equal(COPY.fill(null, { pct: 1 }), '');
});

/* ---------- 4. loads ---------- */

function fakeFns(overrides) {
  return {
    db: { marker: 'db' },
    doc: (db, collection, id) => ({ db, collection, id }),
    getDoc: async (ref) => ({
      exists: () => true,
      data: () => ({ dealsTitle: 'عروضنا' }),
    }),
    ...(overrides || {}),
  };
}

test('loadCopy: one read of storeSettings/copy; missing doc and failure both give {}', async () => {
  const seen = [];
  const fns = fakeFns({
    doc: (db, collection, id) => { seen.push([collection, id]); return { db, collection, id }; },
  });
  assert.deepEqual(await COPY.loadCopy(fns), { dealsTitle: 'عروضنا' });
  assert.deepEqual(seen, [['storeSettings', 'copy']]);
  const missing = fakeFns({ getDoc: async () => ({ exists: () => false, data: () => null }) });
  assert.deepEqual(await COPY.loadCopy(missing), {});
  const failing = fakeFns({ getDoc: async () => { throw new Error('offline'); } });
  assert.deepEqual(await COPY.loadCopy(failing), {});
});

test('loadTemplateCopy: reads storeSettings/templateCopy_<id>, never a subcollection', async () => {
  const seen = [];
  const fns = fakeFns({
    doc: (db, collection, id) => { seen.push(`${collection}/${id}`); return { db, collection, id }; },
    getDoc: async () => ({ exists: () => true, data: () => ({ heroTitle: 'بازارنا' }) }),
  });
  assert.deepEqual(await COPY.loadTemplateCopy(fns, 'bazaar'), { heroTitle: 'بازارنا' });
  assert.deepEqual(seen, ['storeSettings/templateCopy_bazaar']);
  const failing = fakeFns({ getDoc: async () => { throw new Error('denied'); } });
  assert.deepEqual(await COPY.loadTemplateCopy(failing, 'classic'), {});
});

test('template defaults: six templates, every field non-empty, every placeholder field is slot-registered', () => {
  const ids = Object.keys(COPY.TEMPLATE_COPY_DEFAULTS).sort();
  assert.deepEqual(ids, ['bazaar', 'boutique', 'classic', 'gallery', 'scroll', 'speclab']);
  for (const id of ids) {
    const fields = COPY.TEMPLATE_COPY_DEFAULTS[id];
    assert.ok(Object.keys(fields).length >= 10, `${id} needs its template fields`);
    for (const [field, value] of Object.entries(fields)) {
      assert.ok(typeof value === 'string' && value.trim().length > 0, `${id}.${field} must be non-empty`);
      const placeholders = value.match(/\{(\w+)\}/g) || [];
      for (const ph of placeholders) {
        const name = ph.slice(1, -1);
        const slot = (COPY.TEMPLATE_COPY_SLOTS[id] || {})[field];
        assert.ok(slot && slot.placeholder === name,
          `${id}.${field} carries ${ph} so it must be slot-registered`);
        const dir = path.join(root, 'storefront', 'templates', id, '1.0.0');
        const files = [];
        const walkDir = (d) => {
          for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
            const full = path.join(d, entry.name);
            if (entry.isDirectory()) walkDir(full);
            else if (entry.name.endsWith('.html')) files.push(full);
          }
        };
        walkDir(dir);
        const slotFound = files.some((f) => fs.readFileSync(f, 'utf8').includes(`data-slot="${slot.slot}"`));
        assert.ok(slotFound, `${id}.${field} slot ${slot.slot} must exist in the template files`);
      }
    }
  }
  assert.equal(COPY.TEMPLATE_COPY_DEFAULTS.bazaar.discountUpTo, 'خصومات تصل لـ {pct}٪');
  assert.equal(Object.keys(COPY.TEMPLATE_COPY_DEFAULTS.classic).length, 19, 'classic must have 19 fields');
  assert.ok(!('navShop' in COPY.TEMPLATE_COPY_DEFAULTS.classic), 'navShop must be gone: «تسوق» is the brand tagline, not a nav link');
  assert.ok(!('navStore' in COPY.TEMPLATE_COPY_DEFAULTS.classic), 'navStore must be gone: «المتجر» is the brand name, not a nav link');
  assert.equal(COPY.TEMPLATE_COPY_DEFAULTS.classic.navSections, 'الأقسام', 'navSections stays: a real nav link');
  assert.equal(COPY.TEMPLATE_COPY_DEFAULTS.classic.navOffers, 'العروض', 'navOffers stays: a real nav link');
});

/* ---------- 5. templateCopy ---------- */

function templateRoot() {
  const root = new FakeEl('div', { id: 'templateRoot' });
  const h2 = new FakeEl('h2');
  h2.appendChild(new FakeText('تسوق حسب القسم'));
  const p = new FakeEl('p');
  p.appendChild(new FakeText('منتجات وأقسام بتتحدث من البرنامج.'));
  const missing = new FakeEl('span');
  missing.appendChild(new FakeText('نص مش موجود في القالب'));
  root.appendChild(h2);
  root.appendChild(p);
  root.appendChild(missing);
  return root;
}

test('templateCopy: exact-match replaces the first default text node only; unknown text is ignored', () => {
  const root = templateRoot();
  const { applied, unapplied } = COPY.applyTemplateCopy(
    { shopByCategory: 'تسوّق براحتك', whyCard1Text: 'كل حاجة بتتحدث.', eyebrow: 'جديد 2027' },
    'classic', { root });
  assert.deepEqual(Object.keys(applied).sort(), ['shopByCategory', 'whyCard1Text']);
  assert.deepEqual(unapplied, [], 'exact-match fields never land in unapplied');
  assert.equal(root.children[0].childNodes[0].nodeValue, 'تسوّق براحتك');
  assert.equal(root.children[1].childNodes[0].nodeValue, 'كل حاجة بتتحدث.');
  assert.equal(root.children[2].childNodes[0].nodeValue, 'نص مش موجود في القالب');
});

test('templateCopy: blank stored values are skipped and a missing default is skipped silently', () => {
  const root = templateRoot();
  const { applied, unapplied } = COPY.applyTemplateCopy(
    { shopByCategory: '   ', bestSellers: 'الأعلى مبيعاً' }, 'classic', { root });
  assert.deepEqual(applied, {}, 'no default text matches, so nothing applies');
  assert.deepEqual(unapplied, [], 'an exact-match miss stays silent');
  assert.equal(root.children[0].childNodes[0].nodeValue, 'تسوق حسب القسم');
});

function bazaarRoot() {
  const root = new FakeEl('div', { id: 'templateRoot' });
  const marquee = new FakeEl('span');
  marquee.appendChild(new FakeText('خصومات تصل لـ '));
  const slot1 = new FakeEl('span', { 'data-slot': 'max-discount-pct' });
  slot1.textContent = '50%';
  marquee.appendChild(slot1);
  marquee.appendChild(new FakeText(' • '));
  const h2 = new FakeEl('h2');
  h2.appendChild(new FakeText('خصومات تصل لـ '));
  const slot2 = new FakeEl('span', { 'data-slot': 'max-discount-pct' });
  slot2.textContent = '50%';
  h2.appendChild(slot2);
  root.appendChild(marquee);
  root.appendChild(h2);
  return root;
}

test('templateCopy: slot-aware fields replace the text before the slot and keep the computed value', () => {
  const root = bazaarRoot();
  const { applied, unapplied } = COPY.applyTemplateCopy(
    { discountUpTo: 'تخفيضات لحد {pct}٪' }, 'bazaar', { root });
  assert.deepEqual(Object.keys(applied), ['discountUpTo']);
  assert.deepEqual(unapplied, []);
  const slots = root.querySelectorAll('[data-slot="max-discount-pct"]');
  assert.equal(slots.length, 2);
  for (const slot of slots) {
    assert.equal(slot.previousSibling.nodeValue, 'تخفيضات لحد ');
    assert.equal(slot.textContent, '50%', 'the shell-filled slot value must survive');
  }
});

test('templateCopy: a slot field with no matching slot warns and is reported, not silently skipped', () => {
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (msg) => warnings.push(String(msg));
  try {
    const root = templateRoot(); // a classic root: no [data-slot] at all
    const { applied, unapplied } = COPY.applyTemplateCopy(
      { discountUpTo: 'تخفيضات لحد {pct}٪' }, 'bazaar', { root });
    assert.deepEqual(applied, {}, 'nothing can apply without the slot');
    assert.deepEqual(unapplied, ['discountUpTo'], 'the unapplied slot field must be reported');
    assert.equal(warnings.length, 1, 'exactly one warning for the unapplied field');
    assert.ok(warnings[0].includes('max-discount-pct'), 'warning must name the slot');
    assert.ok(warnings[0].includes('bazaar.discountUpTo'), 'warning must name the template field');
  } finally {
    console.warn = origWarn;
  }
});

test('templateCopy: the caller warns in the console when fields go unapplied (diagnostics.js is not loaded)', async () => {
  // The real loadAndApplyTemplateCopy from app.js, run in a vm world:
  // its souqnaDiag call is a no-op live (diagnostics.js is not
  // loaded), so the consolidated console.warn is the only observable
  // signal — capture it through the vm console stub.
  const block = extractBlock(APP, 'async function loadAndApplyTemplateCopy()', 'async function boot()');
  const warnings = [];
  const diagCalls = [];
  const root = templateRoot(); // a classic root: no [data-slot] at all
  let stored = { discountUpTo: 'تخفيضات لحد {pct}٪' };
  const prevDocument = globalThis.document;
  globalThis.document = { getElementById: (id) => (id === 'templateRoot' ? root : null) };
  const origWarn = console.warn;
  console.warn = () => {}; // silence the inner applyTemplateCopy warning
  try {
    const ctx = vm.createContext({
      console: { warn: (msg) => warnings.push(String(msg)), log: () => {}, error: () => {} },
      activeTemplateId: 'bazaar',
      loadTemplateCopy: async () => stored,
      applyTemplateCopy: COPY.applyTemplateCopy,
      souqnaDiag: (level, event, details) => diagCalls.push({ level, event, details }),
      db: {}, doc: () => ({}), getDoc: async () => ({}),
    });
    vm.runInContext(block, ctx);
    await vm.runInContext('loadAndApplyTemplateCopy()', ctx);
    // Nothing to apply: no diag call, no caller warning.
    stored = {};
    await vm.runInContext('loadAndApplyTemplateCopy()', ctx);
  } finally {
    console.warn = origWarn;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
  assert.equal(diagCalls.length, 1, 'the souqnaDiag call stays');
  assert.equal(diagCalls[0].event, 'template_copy_unapplied');
  assert.deepEqual(diagCalls[0].details.fields, ['discountUpTo']);
  assert.equal(warnings.length, 1, 'exactly one consolidated caller warning');
  assert.ok(warnings[0].includes('bazaar'), 'caller warning must name the template');
  assert.ok(warnings[0].includes('discountUpTo'), 'caller warning must list the unapplied field');
});

test('templateCopy: a slot with no text before it warns and is reported', () => {
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (msg) => warnings.push(String(msg));
  try {
    const root = new FakeEl('div', { id: 'templateRoot' });
    root.appendChild(new FakeEl('span', { 'data-slot': 'max-discount-pct' }));
    const { applied, unapplied } = COPY.applyTemplateCopy(
      { discountUpTo: 'تخفيضات لحد {pct}٪' }, 'bazaar', { root });
    assert.deepEqual(applied, {}, 'a slot with no text before it cannot take the prefix');
    assert.deepEqual(unapplied, ['discountUpTo']);
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes('has no text before it'), 'warning must say the text is missing');
  } finally {
    console.warn = origWarn;
  }
});

test('templateCopy: without a root option the walk scopes to #templateRoot, falling back to document', () => {
  const root = templateRoot();
  const prevDocument = globalThis.document;
  globalThis.document = { getElementById: (id) => (id === 'templateRoot' ? root : null) };
  try {
    const { applied } = COPY.applyTemplateCopy(
      { shopByCategory: 'تسوّق براحتك' }, 'classic');
    assert.deepEqual(Object.keys(applied), ['shopByCategory']);
    assert.equal(root.children[0].childNodes[0].nodeValue, 'تسوّق براحتك');
  } finally {
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
  // Fallback: no #templateRoot, the document itself is the root.
  const docEl = templateRoot();
  docEl.getElementById = () => null;
  const prevDocument2 = globalThis.document;
  globalThis.document = docEl;
  try {
    const { applied } = COPY.applyTemplateCopy(
      { shopByCategory: 'تسوّق براحتك' }, 'classic');
    assert.deepEqual(Object.keys(applied), ['shopByCategory']);
  } finally {
    if (prevDocument2 === undefined) delete globalThis.document;
    else globalThis.document = prevDocument2;
  }
});

test('templateCopy: explicit slot values fill the slot the way the shell does', () => {
  const root = bazaarRoot();
  COPY.applyTemplateCopy(
    { discountUpTo: 'خصومات لحد {pct}٪' }, 'bazaar',
    { root, slotValues: { pct: '30' } });
  for (const slot of root.querySelectorAll('[data-slot="max-discount-pct"]')) {
    assert.equal(slot.previousSibling.nodeValue, 'خصومات لحد ');
    assert.equal(slot.textContent, '30%');
  }
});

/* ---------- 6. hero band ---------- */

function heroRoot() {
  const root = new FakeEl('div');
  const band = new FakeEl('section', { id: 'heroBand', class: 'hero-band hidden' });
  const text = new FakeEl('div', { class: 'hero-band-text' });
  const heading = new FakeEl('h2', { class: 'hero-band-heading hidden' });
  const title = new FakeEl('span', { class: 'hero-band-title hidden' });
  const accent = new FakeEl('span', { class: 'hero-band-accent hidden' });
  heading.appendChild(title);
  heading.appendChild(accent);
  const subtitle = new FakeEl('p', { class: 'hero-band-subtitle hidden' });
  const ctas = new FakeEl('div', { class: 'hero-band-ctas' });
  const cta1 = new FakeEl('button', { class: 'btn btn-orange hidden', 'data-hero-cta': '1' });
  const cta2 = new FakeEl('button', { class: 'btn btn-ghost hidden', 'data-hero-cta': '2' });
  ctas.appendChild(cta1);
  ctas.appendChild(cta2);
  text.appendChild(heading);
  text.appendChild(subtitle);
  text.appendChild(ctas);
  const img = new FakeEl('img', { class: 'hero-band-img hidden' });
  band.appendChild(text);
  band.appendChild(img);
  root.appendChild(band);
  return { root, band, title, accent, subtitle, cta1, cta2, img, heading };
}

test('hero band: hidden while every hero field is empty, title-only shows the title only', () => {
  const h = heroRoot();
  assert.equal(COPY.renderHeroBand({}, h.root), false);
  assert.ok(h.band.classList.contains('hidden'), 'band must stay hidden with no hero text');
  assert.equal(COPY.renderHeroBand({ heroTitle: 'أهلاً' }, h.root), true);
  assert.ok(!h.band.classList.contains('hidden'), 'band shows once any hero field is set');
  assert.equal(h.title.textContent, 'أهلاً');
  assert.ok(!h.title.classList.contains('hidden'));
  assert.ok(h.accent.classList.contains('hidden'), 'empty accent stays hidden');
  assert.ok(h.subtitle.classList.contains('hidden'), 'empty subtitle stays hidden');
  assert.ok(h.img.classList.contains('hidden'), 'empty image stays hidden — never a substitute graphic');
  assert.ok(h.cta1.classList.contains('hidden') && h.cta2.classList.contains('hidden'));
});

test('hero band: full fields fill every part, CTAs scroll to the grid and the category nav', () => {
  const h = heroRoot();
  const scrolled = [];
  const grid = new FakeEl('div', { id: 'productGrid' });
  grid.scrollIntoView = (opts) => scrolled.push(['#productGrid', opts]);
  const nav = new FakeEl('div', { id: 'catNav' });
  nav.scrollIntoView = (opts) => scrolled.push(['#catNav', opts]);
  const prevDocument = globalThis.document;
  globalThis.document = { querySelector: (sel) => (sel === '#productGrid' ? grid : sel === '#catNav' ? nav : null) };
  try {
    assert.equal(COPY.renderHeroBand({
      heroTitle: 'تسوق', heroAccent: 'بذكاء',
      heroSubtitle: 'كل حاجة في مكان واحد',
      heroImageUrl: 'https://example.com/hero.jpg',
      heroCta1: 'تسوق الآن', heroCta2: 'استعرض الأقسام',
    }, h.root), true);
    assert.equal(h.title.textContent, 'تسوق');
    assert.equal(h.accent.textContent, 'بذكاء');
    assert.equal(h.subtitle.textContent, 'كل حاجة في مكان واحد');
    assert.equal(h.img.getAttribute('src'), 'https://example.com/hero.jpg');
    assert.ok(!h.img.classList.contains('hidden'));
    assert.equal(h.cta1.textContent, 'تسوق الآن');
    assert.equal(h.cta2.textContent, 'استعرض الأقسام');
    h.cta1.click();
    h.cta2.click();
    assert.deepEqual(scrolled.map((s) => s[0]), ['#productGrid', '#catNav']);
  } finally {
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test('hero band: markup is the first child inside #view-home, above the deals section', () => {
  const homeAt = INDEX.indexOf('<div id="view-home">');
  const bandAt = INDEX.indexOf('<section class="hero-band hidden" id="heroBand">', homeAt);
  assert.ok(bandAt > homeAt, 'hero band must live inside #view-home');
  const dealsAt = INDEX.indexOf('id="dealsSection"', homeAt);
  assert.ok(bandAt < dealsAt, 'hero band must sit above the deals section');
  assert.ok(INDEX.includes('class="hero-band hidden"'), 'hero band starts hidden');
  assert.ok(STYLES.includes('.hero-band{'), 'hero band needs its own Souqna styling');
  assert.ok(STYLES.includes('--navy'), 'hero band uses the Souqna navy');
  // No stray space text node between the title and accent spans:
  // title-only rendered a trailing space, accent-only a leading one.
  const headingAt = INDEX.indexOf('<h2 class="hero-band-heading hidden">');
  assert.ok(headingAt > 0, 'hero heading missing');
  const heading = INDEX.slice(headingAt, INDEX.indexOf('</h2>', headingAt));
  assert.ok(!heading.includes('</span> <span'), 'no space text node may sit between the title and accent spans');
  assert.ok(heading.includes('</span><span class="hero-band-accent'), 'title and accent spans must be adjacent');
  // The pair gap is a CSS separator that only renders while the
  // title shows, so both-shown keeps its space and single-part
  // headings have none.
  assert.ok(STYLES.includes('.hero-band-title:not(.hidden) + .hero-band-accent::before'), 'the title/accent gap must be a conditional CSS separator');
});

/* ---------- 7. feedback banner ---------- */

function bannerRoot() {
  const root = new FakeEl('div');
  const banner = new FakeEl('section', { id: 'feedbackBanner', class: 'feedback-banner' });
  const card = new FakeEl('div', { class: 'wrap feedback-card' });
  const h2 = new FakeEl('h2');
  h2.textContent = 'قبل ما تمشي… ليه؟';
  const text = new FakeEl('p', { class: 'banner-text' });
  text.textContent = 'قولّنا رأيك.';
  const msg = new FakeEl('textarea', { id: 'fbBannerMsg' });
  const err = new FakeEl('p', { id: 'fbBannerErr', class: 'form-err hidden' });
  const send = new FakeEl('button', { id: 'fbBannerSend' });
  send.textContent = 'إرسال';
  const close = new FakeEl('button', { id: 'fbBannerClose' });
  close.textContent = 'إغلاق';
  card.appendChild(h2);
  card.appendChild(text);
  card.appendChild(msg);
  card.appendChild(err);
  card.appendChild(send);
  card.appendChild(close);
  banner.appendChild(card);
  root.appendChild(banner);
  return { root, banner, msg, err, send, close };
}

function bannerEnv(overrides) {
  const writes = [];
  const toasts = [];
  return {
    writes,
    toasts,
    env: {
      db: { marker: 'db' },
      fns: {
        doc: (collectionRef) => ({ collection: collectionRef, id: 'new' }),
        collection: (db, name) => ({ db, name }),
        setDoc: async (ref, data) => { writes.push({ ref, data }); },
        serverTimestamp: () => ({ marker: 'server-timestamp' }),
      },
      toast: (m) => toasts.push(m),
      isPreviewMode: false,
      ...(overrides || {}),
    },
  };
}

test('banner: last child of #view-home, in page flow, with the legal feedback shape', () => {
  const homeAt = INDEX.indexOf('<div id="view-home">');
  const bannerAt = INDEX.indexOf('<section class="feedback-banner" id="feedbackBanner">', homeAt);
  assert.ok(bannerAt > homeAt, 'banner must live inside #view-home');
  const productAt = INDEX.indexOf('<div id="view-product"', homeAt);
  assert.ok(bannerAt < productAt, 'banner must come before the product view');
  const between = INDEX.slice(bannerAt, productAt);
  assert.ok(!between.includes('id="dealsSection"'), 'banner must be after the home sections');
  assert.ok(INDEX.includes('<textarea id="fbBannerMsg"'), 'banner needs its message field');
  assert.ok(INDEX.includes('id="fbBannerSend"'), 'banner needs its send button');
  assert.ok(INDEX.includes('id="fbBannerClose"'), 'banner needs its text close button');
  assert.ok(STYLES.includes('.feedback-banner .feedback-card{'), 'banner needs its card styling');
  assert.ok(!/\.feedback-banner[^{]*\{[^}]*position:\s*fixed/.test(STYLES), 'banner must be in page flow, never fixed');
  assert.ok(!APP.includes('maybeShowExitFeedback'), 'the exit popup must be gone from app.js');
  assert.ok(!APP.includes("addEventListener('mouseleave'"), 'the mouse-leave trigger must be gone');
  assert.ok(!APP.includes('sp-exit-shown'), 'the popup session flag must be gone');
  assert.ok(!APP.includes('exit-popup'), 'no exit-popup markup may remain');
});

test('banner: short text shows the error and writes nothing; valid text writes the legal shape', async () => {
  const b = bannerRoot();
  const { writes, toasts, env } = bannerEnv();
  COPY.applyCopy({}, { root: new FlatDoc(), mode: 'souqna' });
  const ctl = COPY.wireFeedbackBanner({ ...env, root: b.root });
  b.msg.value = 'قصيرة';
  assert.equal(await ctl.send(), false);
  assert.equal(writes.length, 0, 'under 10 chars must not write');
  assert.ok(!b.err.classList.contains('hidden'), 'the minimum error must show under the field');
  assert.equal(b.err.textContent, 'اكتب رسالتك (10 حروف على الأقل)');
  b.msg.value = 'المتجر جميل لكن التوصيل تأخر شوية';
  assert.equal(await ctl.send(), true);
  assert.equal(writes.length, 1);
  assert.deepEqual(Object.keys(writes[0].data).sort(),
    ['createdAt', 'email', 'message', 'name', 'phone', 'source']);
  assert.equal(writes[0].data.message, 'المتجر جميل لكن التوصيل تأخر شوية');
  assert.equal(writes[0].data.source, 'exit-feedback');
  assert.equal(writes[0].data.name, '');
  assert.equal(toasts[0], 'تم إرسال ملاحظتك، شكرًا');
  assert.ok(b.banner.classList.contains('hidden'), 'banner hides after a successful send');
});

test('banner: a second send while the write is pending fires no second write', async () => {
  const b = bannerRoot();
  let releaseWrite;
  const pending = new Promise((res) => { releaseWrite = res; });
  let calls = 0;
  const { writes, env } = bannerEnv({
    fns: {
      doc: (c) => ({ collection: c, id: 'new' }),
      collection: (db, name) => ({ db, name }),
      setDoc: async () => { calls += 1; await pending; writes.push({ marker: 'write' }); },
      serverTimestamp: () => ({ marker: 'server-timestamp' }),
    },
  });
  COPY.applyCopy({}, { root: new FlatDoc(), mode: 'souqna' });
  const ctl = COPY.wireFeedbackBanner({ ...env, root: b.root });
  b.msg.value = 'رسالة طويلة كفاية للإرسال';
  const first = ctl.send();
  const second = ctl.send();
  assert.equal(b.send.disabled, true, 'send must disable while the write is pending');
  releaseWrite();
  assert.equal(await first, true);
  assert.equal(await second, false, 'the in-flight send must be ignored');
  assert.equal(calls, 1, 'a rapid double send must write once');
  assert.equal(writes.length, 1);
  assert.equal(b.send.disabled, false, 'send must re-enable after the write settles');
});

test('banner: a failed write keeps the banner visible with the error toast; close hides for the session', async () => {
  const b = bannerRoot();
  const { writes, toasts, env } = bannerEnv({
    fns: {
      doc: (c) => ({ collection: c, id: 'new' }),
      collection: (db, name) => ({ db, name }),
      setDoc: async () => { throw new Error('denied'); },
      serverTimestamp: () => ({ marker: 'server-timestamp' }),
    },
  });
  const ctl = COPY.wireFeedbackBanner({ ...env, root: b.root });
  b.msg.value = 'رسالة طويلة كفاية للإرسال';
  assert.equal(await ctl.send(), false);
  assert.equal(writes.length, 0);
  assert.ok(!b.banner.classList.contains('hidden'), 'banner must stay so the text is not lost');
  assert.equal(toasts[0], 'حصلت مشكلة — حاول تاني');
  b.close.click();
  assert.ok(b.banner.classList.contains('hidden'), 'close hides the banner for the rest of the session');
});

test('banner: preview mode hides the banner and never sends', async () => {
  const b = bannerRoot();
  const { writes, env } = bannerEnv({ isPreviewMode: true });
  const ctl = COPY.wireFeedbackBanner({ ...env, root: b.root });
  assert.ok(b.banner.classList.contains('hidden'), 'preview visits leave no trace');
  b.msg.value = 'رسالة طويلة كفاية للإرسال';
  assert.equal(await ctl.send(), false);
  assert.equal(writes.length, 0);
});

/* ---------- 8. boot wiring ---------- */

test('boot: copy loads in parallel, applies before any mode branch, template copy only after the template renders', () => {
  assert.ok(APP.includes("from './store-copy.js'"), 'app.js must import the store-copy module');
  assert.ok(APP.includes('loadCopy, loadTemplateCopy, applyCopy, applyTemplateCopy'),
    'app.js must import the copy readers and appliers');
  const bootAt = APP.indexOf('async function boot()');
  assert.ok(bootAt > 0, 'boot missing');
  const bootBody = APP.slice(bootAt, APP.indexOf('\n/* ---------- Souqna adapter bridge', bootAt));
  assert.ok(bootBody.includes('loadCopyP = loadCopy({ db, doc, getDoc })'), 'loadCopy must be a boot read');
  assert.ok(bootBody.includes('loadCopyP]'), 'loadCopy must ride the parallel Promise.all');
  const applyAt = bootBody.indexOf('applyCopy(storeCopy');
  const branchAt = bootBody.indexOf("if (shellResult === 'classic'");
  assert.ok(applyAt > 0 && applyAt < branchAt, 'applyCopy must run before any mode branching');
  assert.ok(bootBody.includes('await loadAndApplyTemplateCopy();'), 'template copy must load after the render');
  const bundleAt = bootBody.indexOf('renderBundleData();');
  const classicAt = bootBody.indexOf('renderClassicData();');
  const tplAt = bootBody.indexOf('await loadAndApplyTemplateCopy();');
  assert.ok(tplAt > bundleAt && tplAt > classicAt, 'template copy applies after the template renders');
  const souqnaAt = bootBody.indexOf("if (SOUQNA_SHELL) {");
  const souqnaBody = bootBody.slice(souqnaAt, bootBody.indexOf('} else if (activeBundleManifest)', souqnaAt));
  assert.ok(!souqnaBody.includes('loadTemplateCopy'), 'Souqna mode must never read templateCopy');
  assert.ok(souqnaBody.includes('applyHero();'), 'Souqna boot must render the hero band');
  assert.ok(souqnaBody.includes('wireFeedbackBanner('), 'Souqna boot must wire the feedback banner');
  assert.ok(APP.includes('async function loadAndApplyTemplateCopy()'), 'template-copy helper missing');
  const helper = APP.slice(APP.indexOf('async function loadAndApplyTemplateCopy()'),
    APP.indexOf('async function boot()'));
  assert.ok(helper.includes("activeTemplateId === 'souqna'"), 'template copy must skip Souqna');
  assert.ok(helper.includes('loadTemplateCopy'), 'helper must read the per-template doc');
  assert.ok(helper.includes('activeTemplateId'), 'helper must read the resolved template id');
  assert.ok(COPY_SRC.includes('templateCopy_${templateId}'), 'the module must read storeSettings/templateCopy_<id>');
});

test('boot: runtime strings read the live copy — app.js and the adapter both call copyText', () => {
  for (const field of ['msgAdded', 'msgCartEmpty', 'msgStockOut', 'msgGenericError',
    'msgFeeChanged', 'msgPriceChanged', 'msgTotalChanged', 'featuredMonthBadge', 'promoCta']) {
    assert.ok(APP.includes(`copyText('${field}'`), `app.js must read ${field} through copyText`);
  }
  for (const field of ['discountBadge', 'saveLabel', 'featuredBadge', 'outOfStockBadge',
    'addToCart', 'buyNow', 'inStockLabel', 'outOfStockDetail', 'availableQtyLabel',
    'specsTitle', 'qtyLabel', 'returnNote', 'cartEmptyTitle', 'summaryTitle',
    'checkoutSummaryTitle', 'summaryTotal', 'freeShipYes', 'freeShipAdd',
    'stockOutLine', 'stockOutAvailable', 'stockOutRemove', 'checkoutBtn',
    'confirmOrder', 'backToCart', 'orderSuccessNo', 'orderSuccessTotal',
    'msgAddedNamed', 'msgRemoved', 'msgChangedNotice', 'msgChangedToast',
    'msgNameRequired', 'msgPhoneInvalid', 'msgCheckData', 'msgDeliverTo',
    'msgNoDeliveryAreas', 'allCategories', 'gridTitleAll', 'hintGovernorate',
    'noDeliverySetup', 'codTitle']) {
    assert.ok(ADAPTER.includes(`ct('${field}'`), `adapter must read ${field} through ct()`);
  }
  assert.ok(APP.includes('copyText: (field, vars) => copyText(field, vars)'),
    'the bridge must expose copyText to the adapter');
  assert.ok(APP.includes('window.__storeCopyText = copyText;'), 'copyText must be reachable from the classic script');
});

test('boot: Souqna paths stamp activeTemplateId so the template-copy guard can fire', () => {
  const bootAt = APP.indexOf('async function bootSouqnaShell()');
  assert.ok(bootAt > 0, 'bootSouqnaShell missing');
  const body = APP.slice(bootAt, APP.indexOf('async function loadActiveTemplate()', bootAt));
  assert.equal((body.match(/activeTemplateId = 'souqna';/g) || []).length, 2,
    'both Souqna returns (live + souqna-preview) must stamp activeTemplateId');
  assert.ok(body.includes("return 'souqna';"), 'live Souqna return must exist');
  assert.ok(body.includes("return 'souqna-preview';"), 'preview Souqna return must exist');
  // Nothing else in Souqna mode branches on the id: the only
  // comparison in app.js is the guard itself, and the other uses
  // are telemetry labels, where 'souqna' is the accurate value.
  assert.equal((APP.match(/activeTemplateId ===/g) || []).length, 1,
    'the guard must be the only activeTemplateId comparison');
  const helperAt = APP.indexOf('async function loadAndApplyTemplateCopy()');
  const helper = APP.slice(helperAt, APP.indexOf('async function boot()', helperAt));
  assert.ok(helper.includes("if (activeTemplateId === 'souqna') return;"), 'guard must stay in loadAndApplyTemplateCopy');
  assert.ok(helper.includes('template_copy_unapplied'), 'unapplied slot fields must be logged from the caller');
});

/* ---------- 9. live-audit fixes (section 6) ---------- */

function vmEl(overrides) {
  const el = {
    innerHTML: '',
    textContent: '',
    disabled: false,
    value: '',
    dataset: {},
    _classes: new Set(),
    _listeners: {},
    addEventListener(type, fn) { (el._listeners[type] = el._listeners[type] || []).push(fn); },
    click() { for (const fn of (el._listeners.click || [])) fn.call(el, { target: el }); },
    setAttribute() {},
    getAttribute() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    ...(overrides || {}),
  };
  el.classList = {
    add: (c) => el._classes.add(c),
    remove: (c) => el._classes.delete(c),
    toggle: (c, force) => {
      if (force === undefined) { if (el._classes.has(c)) el._classes.delete(c); else el._classes.add(c); }
      else if (force) el._classes.add(c); else el._classes.delete(c);
    },
    contains: (c) => el._classes.has(c),
  };
  return el;
}

function runAdapterBlock(begin, end, sandbox, prelude) {
  const block = extractBlock(ADAPTER, begin, end);
  const ctx = vm.createContext({ ...sandbox, console });
  vm.runInContext((prelude || '') + '\n' + block, ctx);
  return ctx;
}

const COPY_STUB = (field, vars) => {
  const tpl = COPY.STORE_COPY_DEFAULTS[field] || '';
  return COPY.fill(tpl, vars);
};

test('fix 6: one currency unit only — card and detail prices carry no second «جنيه»', () => {
  const bridge = {
    coverUrl: () => '',
    salePercent: () => 50,
    productImages: () => [],
  };
  const ctx = runAdapterBlock('/* CARD-RENDER-BEGIN', '/* CARD-RENDER-END */', {
    bridge,
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    money: (n) => `${Number(n || 0).toLocaleString('ar-EG')} ج.م`,
    ct: COPY_STUB,
    categoryName: () => 'إلكترونيات',
    initialOf: (name) => (name || '?').trim().charAt(0),
  });
  const html = ctx.cardHtml({ id: 'p1', name: 'سماعة', price: 200, basePrice: 400, inStock: true, featured: true, categoryId: 'c1' });
  assert.ok(!html.includes('جنيه'), 'card must not repeat the currency unit');
  assert.equal((html.match(/ج\.م/g) || []).length, 3, 'price + old price + save line, one unit each');
  assert.ok(html.includes('خصم ٥٠٪'), 'discount badge keeps its text through the copy');
  assert.ok(html.includes('وفّر ٢٠٠ ج.م'), 'save line keeps its text through the copy');
  const ctx2 = runAdapterBlock('/* DETAIL-RENDER-BEGIN', '/* DETAIL-RENDER-END */', {
    bridge,
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    money: (n) => `${Number(n || 0).toLocaleString('ar-EG')} ج.م`,
    ct: COPY_STUB,
    initialOf: (name) => (name || '?').trim().charAt(0),
  }, 'var detailAvailability = null;');
  const detail = ctx2.detailHtml({ id: 'p1', name: 'سماعة', price: 200, basePrice: 400, inStock: true, categoryId: 'c1' });
  assert.ok(!detail.includes('جنيه'), 'detail must not repeat the currency unit');
  assert.equal((detail.match(/ج\.م/g) || []).length, 3, 'detail price + old price + save line, one unit each');
  assert.ok(/\.card-in\s*\{[^}]*overflow:\s*hidden/.test(STYLES), 'card image clipping stays untouched');
});

test('fix 9: quantity buttons lock on an out-of-stock product, detail stays at 1', () => {
  const bridge = { productImages: () => [], salePercent: () => null };
  const esc = (s) => String(s == null ? '' : s);
  const money = (n) => `${Number(n || 0)} ج.م`;
  const outCtx = runAdapterBlock('/* DETAIL-RENDER-BEGIN', '/* DETAIL-RENDER-END */', {
    bridge, esc, money, ct: COPY_STUB,
    initialOf: (name) => (name || '?').trim().charAt(0),
  }, 'var detailAvailability = null;');
  const outHtml = outCtx.detailHtml({ id: 'p1', name: 'سماعة', price: 200, inStock: false, categoryId: 'c1' });
  assert.ok(/id="dMinus"[^>]*disabled/.test(outHtml), 'dMinus must be disabled when out of stock');
  assert.ok(/id="dPlus"[^>]*disabled/.test(outHtml), 'dPlus must be disabled when out of stock');
  assert.ok(/id="dQty">1</.test(outHtml), 'displayed detail quantity stays 1');
  assert.ok(/id="dAdd"[^>]*disabled/.test(outHtml), 'add stays disabled too');
  const inCtx = runAdapterBlock('/* DETAIL-RENDER-BEGIN', '/* DETAIL-RENDER-END */', {
    bridge, esc, money, ct: COPY_STUB,
    initialOf: (name) => (name || '?').trim().charAt(0),
  }, 'var detailAvailability = null;');
  const inHtml = inCtx.detailHtml({ id: 'p1', name: 'سماعة', price: 200, inStock: true, categoryId: 'c1' });
  assert.ok(!/id="dMinus"[^>]*disabled/.test(inHtml), 'dMinus stays enabled when in stock');
  assert.ok(!/id="dPlus"[^>]*disabled/.test(inHtml), 'dPlus stays enabled when in stock');
});

test('fix 12: category nav shows only categories with a visible product, counted from the full catalog', () => {
  const nav = vmEl();
  const products = [
    { id: 'p1', categoryId: 'phones', inStock: true },
    { id: 'p2', categoryId: 'phones', inStock: false },
    { id: 'p3', categoryId: 'audio', inStock: false },
  ];
  let visibleCalls = 0;
  const bridge = {
    getCategories: () => [
      { id: 'phones', name: 'موبايلات' },
      { id: 'audio', name: 'إلكترونيات' },
      { id: 'empty', name: 'فاضي' },
    ],
    getProducts: () => products,
    getVisibleProducts: () => { visibleCalls += 1; return products.filter((p) => p.categoryId === 'phones'); },
  };
  const ctx = runAdapterBlock('/* CATEGORIES-RENDER-BEGIN', '/* CATEGORIES-RENDER-END */', {
    $: (id) => (id === 'catNav' ? nav : null),
    bridge,
    esc: (s) => String(s == null ? '' : s),
    ct: COPY_STUB,
  }, 'var currentCategory = "phones";');
  ctx.renderCategories();
  assert.ok(nav.innerHTML.includes('data-cat="all"'), '«الكل» always shows');
  assert.ok(nav.innerHTML.includes('موبايلات'), 'a category with a visible product shows');
  assert.ok(!nav.innerHTML.includes('إلكترونيات'), 'a category whose products are all out of stock hides');
  assert.ok(!nav.innerHTML.includes('فاضي'), 'a category with no products hides');
  assert.equal(visibleCalls, 0, 'the count must not use the filtered view');
  assert.ok(!ADAPTER.slice(ADAPTER.indexOf('function renderCategories'), ADAPTER.indexOf('/* CATEGORIES-RENDER-END'))
    .includes('getVisibleProducts'), 'renderCategories must count from getProducts');
});

test('fix 8: the related-products section hides when there is nothing to suggest', () => {
  const section = vmEl();
  const grid = vmEl({ closest: () => section });
  const ctx = runAdapterBlock('/* RELATED-RENDER-BEGIN', '/* RELATED-RENDER-END */', {
    $: (id) => (id === 'relatedGrid' ? grid : null),
    bridge: {
      getProducts: () => [{ id: 'p1', categoryId: 'c1' }],
      getCategories: () => [],
    },
    productById: (id) => (id === 'p1' ? { id: 'p1', categoryId: 'c1' } : null),
    sortForDisplay: (list) => list,
    cardHtml: () => '<article></article>',
    observeStagger: () => {},
  });
  ctx.renderRelated('p1');
  assert.ok(section.classList.contains('hidden'), 'empty related section hides');
  assert.ok(!grid.innerHTML.includes('article'), 'no cards render');
  const ctx2 = runAdapterBlock('/* RELATED-RENDER-BEGIN', '/* RELATED-RENDER-END */', {
    $: (id) => (id === 'relatedGrid' ? grid : null),
    bridge: {
      getProducts: () => [
        { id: 'p1', categoryId: 'c1' },
        { id: 'p2', categoryId: 'c1' },
      ],
    },
    productById: (id) => (id === 'p1' ? { id: 'p1', categoryId: 'c1' } : null),
    sortForDisplay: (list) => list,
    cardHtml: () => '<article></article>',
    observeStagger: () => {},
  });
  section.classList.add('hidden');
  ctx2.renderRelated('p1');
  assert.ok(!section.classList.contains('hidden'), 'section shows again once a suggestion exists');
  assert.ok(grid.innerHTML.includes('article'), 'the suggestion renders');
});

test('fix 14 + 9 (cart): checkout locks on an empty cart, quantity locks on an out-of-stock line', () => {
  const panel = vmEl();
  const summary = vmEl();
  const go = vmEl();
  let lines = [];
  const bridge = {
    getCartLines: () => lines,
    getPricing: () => ({ subtotal: 0, saleSavings: 0, deliveryFee: 0, amountDue: 0, feeWaived: false, freeDeliveryThreshold: null }),
    coverUrl: () => '',
    getCartAvailabilitySync: (id) => ({ state: 'ok', availableQty: 5 }),
  };
  const ctx = runAdapterBlock('/* CART-RENDER-BEGIN', '/* CART-RENDER-END */', {
    $: (id) => (id === 'cartPanel' ? panel : id === 'cartSummary' ? summary : id === 'goCheckout' ? go : null),
    bridge,
    esc: (s) => String(s == null ? '' : s),
    money: (n) => `${Number(n || 0)} ج.م`,
    ct: COPY_STUB,
    initialOf: (name) => (name || '?').trim().charAt(0),
    goToCheckout: () => {},
  });
  ctx.renderCartView();
  assert.ok(panel.innerHTML.includes('السلة فارغة'), 'empty cart shows its title');
  assert.equal(go.disabled, true, 'checkout must be disabled while the cart is empty');
  lines = [{ p: { id: 'p1', name: 'سماعة', price: 200, inStock: true }, qty: 1 }];
  ctx.renderCartView();
  assert.equal(go.disabled, false, 'checkout enables on the first product');
  assert.ok(!/data-inc="p1"[^>]*disabled/.test(panel.innerHTML), 'in-stock line keeps working quantity buttons');
  lines = [{ p: { id: 'p2', name: 'خلاط', price: 300, inStock: false }, qty: 1 }];
  ctx.renderCartView();
  assert.ok(/data-dec="p2"[^>]*disabled/.test(panel.innerHTML), 'out-of-stock line locks its minus button');
  assert.ok(/data-inc="p2"[^>]*disabled/.test(panel.innerHTML), 'out-of-stock line locks its plus button');
  assert.equal(go.disabled, false, 'checkout stays enabled while the cart is non-empty');
});

test('fix 13 + 15: Escape closes the delivery list, totals never wrap', () => {
  // Behavioral: run the real bindDeliverBtn with a fake document,
  // open the popover, and dispatch real keydown events at it.
  const btn = new FakeEl('button', { id: 'deliverBtn' });
  let focusCalls = 0;
  btn.focus = () => { focusCalls += 1; };
  const pop = new FakeEl('div', { 'data-deliver-popover': '' });
  let removed = false;
  pop.remove = () => { removed = true; };
  const docStub = {
    _listeners: {},
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    querySelector(sel) {
      if (sel === '[data-deliver-popover]') return removed ? null : pop;
      return null;
    },
    createElement: (tag) => new FakeEl(tag),
    body: { appendChild() {} },
  };
  const fireKey = (key) => {
    for (const fn of (docStub._listeners.keydown || [])) fn({ key });
  };
  const ctx = runAdapterBlock('/* ---------- deliver-to button', '/* ---------- brand + footer', {
    $: (id) => (id === 'deliverBtn' ? btn : null),
    document: docStub,
    localStorage: { getItem: () => null, setItem() {} },
    bridge: null,
    govEntries: [],
    toast: () => {},
    ct: COPY_STUB,
    setGovValue: () => {},
    setTimeout: () => 0,
    DELIVERY_GOV_KEY: 'sp-delivery-gov',
  });
  ctx.bindDeliverBtn();
  assert.ok((docStub._listeners.keydown || []).length >= 1, 'bindDeliverBtn must register a keydown listener');
  fireKey('Enter');
  assert.equal(removed, false, 'a non-Escape key must leave the popover open');
  assert.equal(focusCalls, 0, 'a non-Escape key must not move focus');
  fireKey('Escape');
  assert.equal(removed, true, 'Escape must close the popover');
  assert.equal(focusCalls, 1, 'Escape must return focus to the button');
  fireKey('Escape');
  assert.equal(focusCalls, 1, 'a second Escape with no popover must not focus again');
  assert.ok(STYLES.includes('.summary-row.total span:last-child'), 'total amount needs its nowrap rule');
  assert.ok(STYLES.includes('.cart-line .line-total'), 'cart line totals need their nowrap rule');
  assert.ok(/white-space:\s*nowrap/.test(STYLES.slice(STYLES.indexOf('.cart-line .line-total'))),
    'cart line totals must not wrap');
  assert.ok(!ADAPTER.includes('<small>جنيه</small>'), 'no duplicated unit may remain in the adapter');
});
