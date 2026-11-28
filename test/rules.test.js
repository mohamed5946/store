/* No-functions Firestore rules tests (contract 2026-11-26 §3 — replaces
 * the Phase 2 file-36 list: anonymous order creation is now ALLOWED
 * through the client transaction, with shape + price +
 * audit checks in the rules; feedback is a one-way card).
 *
 * (Discount code REMOVED 2026-11-27: no code field, no claim, no
 * /discounts reads anywhere in this file.)
 *
 * EMULATOR-GATED: these tests CANNOT run on a machine without Java
 * (the Firestore emulator needs it) and they CANNOT run against the
 * live project (they write test data). Run them with the emulator:
 *
 *   npm install --no-save @firebase/rules-unit-testing firebase-tools
 *   npx firebase emulators:exec --only firestore \
 *     "node --test test/rules.test.js"
 *
 * (from the repo root, with firestore.rules in place). The emulator
 * loads firestore.rules automatically. CI wiring: the gate is
 * .github/workflows/rules-emulator.yml ("Firestore Rules Emulator
 * Tests", job rules-tests) — it runs on push to main / pull_request
 * touching firestore.rules, test/rules.test.js, test/templates/** or
 * the workflow file, or manually via workflow_dispatch. It deploys
 * NOTHING. Do NOT deploy the rules until this job is green: on this
 * VM the emulator is unreachable (ECONNREFUSED 127.0.0.1:8080 — Java
 * loopback TCP is blocked here), so the suite can only be verified
 * in CI or on a machine with a working emulator. Rules are verified
 * by code review + these emulator tests, NOT by a live run — say so
 * plainly if the emulator could not run.
 *
 * The function-side audit tests (T14: one entry per order, no second
 * entry on an idempotent retry, no customer PII) live in
 * functions/test/audit.test.js and run without the emulator.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require('@firebase/rules-unit-testing');
const {
  doc, setDoc, getDoc, updateDoc, deleteDoc, deleteField, writeBatch,
  serverTimestamp, collection, getDocs, runTransaction, Timestamp,
} = require('firebase/firestore');

const PROJECT_ID = 'demo-store-3384c';
const RULES_PATH = path.join(__dirname, '..', 'firestore.rules');
const ADMIN_UID = 'admin-uid';
const MANAGER_UID = 'manager-uid';
const MANAGER2_UID = 'manager2-uid';
// 1.1.6 roles: owner (seeding step D5), customer-replies, the legacy
// 'manager' role (migrated to 'sales-manager' — must be denied), and
// two sales-managers, one with cost.view and one without.
const OWNER_UID = 'owner-uid';
const REPLIES_UID = 'replies-uid';
const LEGACY_UID = 'legacy-uid';
const SM_COST_UID = 'sm-cost-uid';
const SM_NOCOST_UID = 'sm-nocost-uid';
// 1.1.6 (11b): role-defaults follow-up — a sales-manager with an
// explicit cost.view: false pick, a customer-replies member with no
// picks at all, and one with an explicit cost.view: true pick.
const SM_DENIED_UID = 'sm-denied-uid';
const REPLIES_NOPICKS_UID = 'replies-nopicks-uid';
const REPLIES_COST_UID = 'replies-cost-uid';

let testEnv;
let opCounter = 0;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(RULES_PATH, 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
  // Seed: admin + manager profiles, one product + its inventory,
  // one order, feedback records, the active-template pointer, plus
  // the no-functions fixtures: dedicated products/inventory for the
  // order-transaction tests (prod-1's price/stock mutate across the
  // older tests, so the new tests own their own docs), and a sales-manager
  // WITH orders_create_manual.
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'admins', ADMIN_UID), { role: 'admin', name: 'Admin' });
    // 1.1.6: the legacy 'manager' role is migrated to 'sales-manager'
    // — the seeds carry the new name, and LEGACY_UID below keeps the
    // old name to pin that it is denied everywhere.
    await setDoc(doc(db, 'admins', MANAGER_UID), { role: 'sales-manager', name: 'Manager' });
    await setDoc(doc(db, 'admins', MANAGER2_UID), {
      role: 'sales-manager', name: 'Manager 2',
      permissions: { orders_create_manual: true },
    });
    await setDoc(doc(db, 'admins', OWNER_UID), { role: 'owner', name: 'Owner' });
    await setDoc(doc(db, 'admins', REPLIES_UID), {
      role: 'customer-replies', name: 'Replies',
      permissions: { actions: { 'orders.addNote': true } },
    });
    await setDoc(doc(db, 'admins', LEGACY_UID), { role: 'manager', name: 'Legacy Manager' });
    await setDoc(doc(db, 'admins', SM_COST_UID), {
      role: 'sales-manager', name: 'Sales Manager (cost)',
      permissions: { actions: { 'cost.view': true, 'products.edit': true } },
    });
    await setDoc(doc(db, 'admins', SM_NOCOST_UID), {
      role: 'sales-manager', name: 'Sales Manager (no cost)',
      permissions: { actions: { 'products.edit': true } },
    });
    // 1.1.6 (11b): explicit cost.view denial, and the two
    // customer-replies shapes (no picks / explicit cost.view).
    await setDoc(doc(db, 'admins', SM_DENIED_UID), {
      role: 'sales-manager', name: 'Sales Manager (cost denied)',
      permissions: { actions: { 'cost.view': false, 'products.edit': true } },
    });
    await setDoc(doc(db, 'admins', REPLIES_NOPICKS_UID), {
      role: 'customer-replies', name: 'Replies (no picks)',
    });
    await setDoc(doc(db, 'admins', REPLIES_COST_UID), {
      role: 'customer-replies', name: 'Replies (cost)',
      permissions: { actions: { 'cost.view': true, 'orders.addNote': true } },
    });
    // 1.1.6: productCosts — the read source for the cost column.
    await setDoc(doc(db, 'productCosts', 'prod-1'), { costPrice: 300, updatedAt: serverTimestamp() });
    await setDoc(doc(db, 'productCosts', 'prod-2'), { costPrice: 100, updatedAt: serverTimestamp() });
    await setDoc(doc(db, 'products', 'prod-1'), {
      name: 'سماعة بلوتوث', price: 500, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-1'), {
      productId: 'prod-1', stock: 5, reserved: 0, minStock: 5, costPrice: 300,
    });
    // prod-2: anonymous order tests (price 200, stock 3).
    await setDoc(doc(db, 'products', 'prod-2'), {
      name: 'شاحن سريع', price: 200, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-2'), {
      productId: 'prod-2', stock: 3, reserved: 0, minStock: 5, costPrice: 100,
    });
    // prod-3: the §13 inStock refresh tests (stock 2, reserved 2 —
    // the flag must be false; the seed deliberately says true).
    await setDoc(doc(db, 'products', 'prod-3'), {
      name: 'كابل USB', price: 100, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-3'), {
      productId: 'prod-3', stock: 2, reserved: 2, minStock: 5, costPrice: 50,
    });
    // prod-4: bad-shape + pricing tests (price 300, stock 20 —
    // raised from 10 by the checks-reduction probe, P3 2026-11-27:
    // the rewritten tests now reserve up to 14, and the reserve
    // rule caps reserved <= stock, so 10 would deny the later
    // tests. The cap itself is still pinned by the OOS tests on
    // prod-oos-1 / prod-2, not by this seed value).
    await setDoc(doc(db, 'products', 'prod-4'), {
      name: 'جراب موبايل', price: 300, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-4'), {
      productId: 'prod-4', stock: 20, reserved: 0, minStock: 5, costPrice: 150,
    });
    // prod-5: manual-order tests (price 300, stock 20 — raised
    // from 10 by the checks-reduction probe, P3 2026-11-27, same
    // reason as prod-4: the D1 no-threshold test now reserves 11).
    await setDoc(doc(db, 'products', 'prod-5'), {
      name: 'سماعة سلكية', price: 300, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-5'), {
      productId: 'prod-5', stock: 20, reserved: 0, minStock: 5, costPrice: 150,
    });
    // prod-6: fractional-price test (correction 2026-11-26 — the
    // order rule uses `is number`, so a stored 19.99 price must not
    // deny a matching order).
    await setDoc(doc(db, 'products', 'prod-6'), {
      name: 'وصلة صوت', price: 19.99, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-6'), {
      productId: 'prod-6', stock: 10, reserved: 0, minStock: 5, costPrice: 10,
    });
    // Pricing Phase A (2026-11-27): the settings fee the rules verify
    // storefront orders against; a sale product for the product-rule
    // tests; multi-line products (stock 30: the 8-line storefront
    // test reserves 1 on each of prod-7..14); rounding/matrix products.
    await setDoc(doc(db, 'storeSettings', 'settings'), { deliveryFee: 30 });
    await setDoc(doc(db, 'products', 'prod-sale'), {
      name: 'منتج خصم', price: 300, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-sale'), {
      productId: 'prod-sale', stock: 10, reserved: 0, minStock: 5, costPrice: 150,
    });
    for (let n = 7; n <= 14; n++) {
      await setDoc(doc(db, 'products', `prod-${n}`), {
        name: `منتج ${n}`, price: 100, categoryId: 'cat-1', inStock: true,
      });
      await setDoc(doc(db, 'inventory', `prod-${n}`), {
        productId: `prod-${n}`, stock: 30, reserved: 0, minStock: 5, costPrice: 50,
      });
    }
    await setDoc(doc(db, 'products', 'prod-150'), {
      name: 'منتج 150', price: 150, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-150'), {
      productId: 'prod-150', stock: 10, reserved: 0, minStock: 5, costPrice: 75,
    });
    await setDoc(doc(db, 'products', 'prod-149'), {
      name: 'منتج 149', price: 149, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-149'), {
      productId: 'prod-149', stock: 10, reserved: 0, minStock: 5, costPrice: 75,
    });
    await setDoc(doc(db, 'products', 'prod-305'), {
      name: 'منتج 305', price: 305, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-305'), {
      productId: 'prod-305', stock: 10, reserved: 0, minStock: 5, costPrice: 150,
    });
    // Incomplete orders (2026-11-27): dedicated out-of-stock product
    // (price 100, stock 2, reserved 0) for the per-line availability
    // guard tests, plus the seeded governorate list (public read).
    await setDoc(doc(db, 'products', 'prod-oos-1'), {
      name: 'منتج نفاد', price: 100, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-oos-1'), {
      productId: 'prod-oos-1', stock: 2, reserved: 0, minStock: 5, costPrice: 50,
    });
    // 1.1.6: the missing-cost product — its inventory doc carries NO
    // costPrice, so an order for it must stamp unitCost 0 and count
    // one missing cost instead of failing.
    await setDoc(doc(db, 'products', 'prod-nocost'), {
      name: 'منتج بلا تكلفة', price: 100, categoryId: 'cat-1', inStock: true,
    });
    await setDoc(doc(db, 'inventory', 'prod-nocost'), {
      productId: 'prod-nocost', stock: 5, reserved: 0, minStock: 5,
    });
    await setDoc(doc(db, 'storeSettings', 'governorates'), {
      entries: [
        { id: 'cairo', name: 'القاهرة', active: true },
        { id: 'giza', name: 'الجيزة', active: true },
      ],
      updatedAt: serverTimestamp(), operationId: 'seed-gov',
    });
    // Discount-code seeds REMOVED 2026-11-27 with the feature — no
    // /discounts docs are seeded any more (the rules allow no
    // access to that collection at all).
    await setDoc(doc(db, 'orders', 'order-1'), {
      id: 'order-1', clientOrderId: 'order-1', status: 'new',
      paymentStatus: 'cod_pending', total: 1000,
      customerName: 'اختبار', customerPhone: '01012345678',
    });
    // A3 batch (2026-11-26): fresh orders for the cancel-coverage
    // tests — order-1's status mutates across the earlier tests, so
    // the cancel tests need their own 'new' orders.
    await setDoc(doc(db, 'orders', 'order-cancel-ok'), {
      id: 'order-cancel-ok', clientOrderId: 'order-cancel-ok',
      status: 'new', paymentStatus: 'cod_pending', total: 1000,
      customerName: 'اختبار', customerPhone: '01012345678',
    });
    await setDoc(doc(db, 'orders', 'order-cancel-bad'), {
      id: 'order-cancel-bad', clientOrderId: 'order-cancel-bad',
      status: 'new', paymentStatus: 'cod_pending', total: 1000,
      customerName: 'اختبار', customerPhone: '01012345678',
    });
    // Reopen hotfix (2026-11-26): fresh CANCELLED orders — the
    // reopen tests need orders already carrying the cancel stamp.
    await setDoc(doc(db, 'orders', 'order-reopen-ok'), {
      id: 'order-reopen-ok', clientOrderId: 'order-reopen-ok',
      status: 'cancelled', paymentStatus: 'cod_pending', total: 1000,
      customerName: 'اختبار', customerPhone: '01012345678',
      cancelledAt: serverTimestamp(), cancelReason: 'cancelled_by_admin',
    });
    await setDoc(doc(db, 'orders', 'order-reopen-bad'), {
      id: 'order-reopen-bad', clientOrderId: 'order-reopen-bad',
      status: 'cancelled', paymentStatus: 'cod_pending', total: 1000,
      customerName: 'اختبار', customerPhone: '01012345678',
      cancelledAt: serverTimestamp(), cancelReason: 'cancelled_by_admin',
    });
    // Feedback seeds use the NEW one-way shape (contract §6).
    await setDoc(doc(db, 'feedback', 'fb-1'), {
      name: 'أحمد', email: 'a@test.com', phone: '01012345678',
      message: 'شكوى تجريبية كافية الطول', createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'feedback', 'fb-2'), {
      name: 'منى', email: 'm@test.com', phone: '01123456789',
      message: 'شكوى تجريبية ثانية كافية الطول', createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'storeSettings', 'activeTemplate'), {
      templateId: 'classic',
      bundleVersion: '1.0.0',
      bundleHash: 'c'.repeat(64),
      previousTemplateId: 'classic',
      history: [{
        templateId: 'classic', bundleVersion: '1.0.0',
        bundleHash: 'c'.repeat(64),
        at: Timestamp.now(), by: ADMIN_UID,
      }],
    });
    await setDoc(doc(db, 'templates', 'tpl-live'), { name: 'Live', status: 'active' });
    await setDoc(doc(db, 'templates', 'tpl-draft'), { name: 'Draft', status: 'draft' });
    // Templates bundle model (2026-11-27, spec entries 10/20): new-shape
    // registry docs for the pointer/rollback tests. Hashes are 64-hex
    // placeholders (rules-disabled seeds bypass the shape check).
    // 'boutique' is deliberately NOT seeded — the create tests use it.
    await setDoc(doc(db, 'templates', 'bazaar'), {
      id: 'bazaar', nameAr: 'بازار', nameEn: 'Deal Bazaar',
      version: '1.0.0', shellMinVersion: '1.0.0', bundleHash: 'a'.repeat(64),
      status: 'approved',
      approval: { approver: ADMIN_UID, timestamp: serverTimestamp(), shellVersion: '1.0.0', bundleHash: 'a'.repeat(64) },
    });
    await setDoc(doc(db, 'templates', 'gallery'), {
      id: 'gallery', nameAr: 'معرض', nameEn: 'White Gallery',
      version: '1.0.0', shellMinVersion: '1.0.0', bundleHash: 'b'.repeat(64),
      status: 'approved',
      approval: { approver: ADMIN_UID, timestamp: serverTimestamp(), shellVersion: '1.0.0', bundleHash: 'b'.repeat(64) },
    });
    await setDoc(doc(db, 'templates', 'classic'), {
      id: 'classic', nameAr: 'الكلاسيكي', nameEn: 'Classic',
      version: '1.0.0', shellMinVersion: '1.0.0', bundleHash: 'c'.repeat(64),
      status: 'active',
    });
    await setDoc(doc(db, 'templates', 'scroll'), {
      id: 'scroll', nameAr: 'اسكرول', nameEn: 'Scroll',
      version: '1.0.0', shellMinVersion: '1.0.0', bundleHash: 'a'.repeat(64),
      status: 'draft',
    });
    await setDoc(doc(db, 'templates', 'speclab'), {
      id: 'speclab', nameAr: 'قارن', nameEn: 'Spec Lab',
      version: '1.0.0', shellMinVersion: '1.0.0', bundleHash: 'a'.repeat(64),
      status: 'retired',
    });
  });
});

after(async () => {
  await testEnv.cleanup();
});

function adminDb() { return testEnv.authenticatedContext(ADMIN_UID).firestore(); }
function managerDb() { return testEnv.authenticatedContext(MANAGER_UID).firestore(); }
function manager2Db() { return testEnv.authenticatedContext(MANAGER2_UID).firestore(); }
function ownerDb() { return testEnv.authenticatedContext(OWNER_UID).firestore(); }
function repliesDb() { return testEnv.authenticatedContext(REPLIES_UID).firestore(); }
function legacyDb() { return testEnv.authenticatedContext(LEGACY_UID).firestore(); }
function smCostDb() { return testEnv.authenticatedContext(SM_COST_UID).firestore(); }
function smNoCostDb() { return testEnv.authenticatedContext(SM_NOCOST_UID).firestore(); }
function smDeniedDb() { return testEnv.authenticatedContext(SM_DENIED_UID).firestore(); }
function repliesNoPicksDb() { return testEnv.authenticatedContext(REPLIES_NOPICKS_UID).firestore(); }
function repliesCostDb() { return testEnv.authenticatedContext(REPLIES_COST_UID).firestore(); }
function anonDb() { return testEnv.unauthenticatedContext().firestore(); }

/* 1.1.6: mirrors the storefront's unitCostForInventory (COST-STAMP
 * block in storefront/app.js) — an integer costPrice stamps as-is,
 * anything else stamps 0 and counts as missing. */
function stampUnitCost(costPrice) {
  return (typeof costPrice === 'number' && Number.isFinite(costPrice) && costPrice >= 0)
    ? Math.trunc(costPrice) : 0;
}
function isMissingCost(costPrice) {
  return !(typeof costPrice === 'number' && Number.isFinite(costPrice) && costPrice >= 0);
}

/* Write one document + its audit entry in a single batch, the way the
 * app does it. `sensitive` carries the changed sensitive fields with
 * their new values (price/stock/reserved/status/paymentStatus/inStock/
 * percent) for the newValuesByDoc check. Returns the operationId. */
async function auditedSet(db, uid, { collection: coll, docId, data, operation = 'update', sensitive = {} }) {
  opCounter += 1;
  const opId = `op-test-${opCounter}`;
  const batch = writeBatch(db);
  const dataWithOp = { ...data, operationId: opId, updatedAt: serverTimestamp() };
  batch.set(doc(db, coll, docId), dataWithOp, { merge: true });
  const changedFields = Object.keys(dataWithOp);
  batch.set(doc(db, 'audit', opId), {
    operationId: opId,
    actor: uid,
    actorName: 'Test Admin',
    timestamp: serverTimestamp(),
    collection: coll,
    docId,
    operation,
    changedFields,
    oldValues: {},
    newValues: sensitive,
    docIds: { [`${coll}/${docId}`]: changedFields },
    newValuesByDoc: { [`${coll}/${docId}`]: sensitive },
    documents: [{ collection: coll, docId, changedFields, oldValues: {}, newValues: sensitive }],
    source: 'test',
  });
  await batch.commit();
  return opId;
}

/* Delete one document + its deterministic delete-audit entry in a
 * single batch (del_<collection>_<docId>). */
async function deleteWithAudit(db, uid, coll, docId) {
  const opId = `del_${coll}_${docId}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, coll, docId));
  batch.set(doc(db, 'audit', opId), {
    operationId: opId,
    actor: uid,
    actorName: 'Test Admin',
    timestamp: serverTimestamp(),
    collection: coll,
    docId,
    operation: 'delete',
    changedFields: [],
    oldValues: {},
    newValues: {},
    docIds: { [`${coll}/${docId}`]: [] },
    newValuesByDoc: { [`${coll}/${docId}`]: {} },
    documents: [],
    source: 'test',
  });
  await batch.commit();
  return opId;
}

/* The client order transaction the way storefront/app.js placeOrderTx
 * does it (contract §1): idempotency read, product + inventory
 * reads, total from DATABASE prices, stock reservation,
 * order — then movement + audit in a second batch
 * after the commit (M1 audit-split + Option 3). `source` /
 * `createdBy` / `actor` / `operation` switch it to the manual-order
 * shape. Deliberately does NOT validate stock client-side — the
 * rules must deny an over-reservation on their own. */
async function placeOrderTx(db, {
  orderId, productId, qty,
  priceOverride = null, totalOverride = null,
  source = 'storefront', createdBy = null,
  actor = 'anonymous', actorName = 'storefront', operation = 'create',
  movementSource = 'placeOrder',
  /* stampOperationId: the PC (Electron) manual-order shape —
   * operationId stamped on the inventory write and the order doc
   * (coordinator fix 2026-11-26: the rules tolerate it in the
   * reservation / order-shape branches). */
  stampOperationId = false,
}) {
  const auditId = `audit-${orderId}`;
  // M1 2026-11-27 (audit-split + Option 3): the transaction writes
  // ONLY order + inventory reserve. The movement and the audit entry
  // are written AFTER the commit, in a second batch below — mirroring
  // the clients. The second batch is awaited here (a denied
  // post-commit write is a bug signal in tests, unlike the clients'
  // never-throw best-effort writes).
  let committedTotal = null;
  await runTransaction(db, async (tx) => {
    const existing = await tx.get(doc(db, 'orders', orderId));
    if (existing.exists()) throw new Error('order already exists');
    const productSnap = await tx.get(doc(db, 'products', productId));
    const product = productSnap.data();
    const invSnap = await tx.get(doc(db, 'inventory', productId));
    const inv = invSnap.data();
    const price = priceOverride != null ? priceOverride : product.price;
    const subtotal = price * qty;
    const total = totalOverride != null ? totalOverride : subtotal;
    // 1.1.6: stamp unitCost from the inventory costPrice read in this
    // transaction (missing cost -> 0 + missingCostCount, never a
    // failure), mirroring storefront/app.js placeOrderTx.
    const unitCost = stampUnitCost(inv.costPrice);
    const missingCostCount = isMissingCost(inv.costPrice) ? 1 : 0;
    const now = serverTimestamp();
    const invWrite = {
      productId, stock: inv.stock, reserved: inv.reserved + qty,
      minStock: inv.minStock, costPrice: inv.costPrice != null ? inv.costPrice : 0, updatedAt: now,
    };
    if (stampOperationId) invWrite.operationId = auditId;
    tx.set(doc(db, 'inventory', productId), invWrite, { merge: true });
    tx.set(doc(db, 'orders', orderId), {
      id: orderId, clientOrderId: orderId,
      customerName: 'اختبار', customerPhone: '01012345678', customerAddress: 'القاهرة',
      items: [{ productId, name: product.name, price, qty, unitCost }],
      missingCostCount,
      subtotal, total,
      status: 'new', paymentStatus: 'cod_pending', source,
      createdBy, shippingCompanyId: null, trackingNumber: null, notes: null,
      createdAt: now, updatedAt: now,
      acceptedAt: null, deliveredAt: null, cancelledAt: null, cancelReason: null,
      auditId,
      ...(stampOperationId ? { operationId: auditId } : {}),
    });
    committedTotal = total;
  });
  // Post-commit (M1): movement + audit, with a FRESH timestamp —
  // the movement/audit rules require createdAt/timestamp ==
  // request.time of THEIR write, not the transaction's.
  const postNow = serverTimestamp();
  const post = writeBatch(db);
  post.set(doc(collection(db, 'movements')), {
    productId, type: 'order_reserve', qty: -qty, orderId,
    source: movementSource, actorUid: createdBy, createdAt: postNow,
  });
  post.set(doc(db, 'audit', auditId), {
    operationId: auditId, actor, actorName,
    timestamp: postNow, collection: 'orders', docId: orderId, operation,
    changedFields: ['status', 'total'], oldValues: {},
    newValues: { status: 'new', total: committedTotal },
    docIds: { [`orders/${orderId}`]: ['status', 'total'] },
    newValuesByDoc: { [`orders/${orderId}`]: { status: 'new', total: committedTotal } },
    documents: [{ collection: 'orders', docId: orderId, changedFields: ['status', 'total'], oldValues: {}, newValues: { status: 'new', total: committedTotal } }],
    source: movementSource,
  });
  await post.commit();
  return orderId;
}

/* Write one order + its reservation in a batch, then movement +
 * audit in a second batch after the commit (M1 audit-split +
 * Option 3), starting from the valid storefront shape and applying
 * `omit` (keys to delete) / `overrides`. The batches mirror the
 * transaction's writes, so a denial isolates the order rule.
 * Pricing Phase A: `basePrice` (undefined = old-shape 4-key line;
 * null or int = new-shape 5-key line) and `auditOmit` (audit docIds
 * entries to leave out — kept so the rewritten audit test can still
 * build a deficient entry; the order rule no longer checks coverage
 * since the audit-split). The audit entry covers status + total,
 * plus the money fields and 'items' when the order carries them —
 * the same list the client must write, so a denial isolates the
 * order rule and not the audit. */
async function rawOrderBatch(db, {
  orderId, productId, productName, price, qty, stock, reserved,
  basePrice = undefined, unitCost = undefined, omit = [], overrides = {}, auditOmit = [],
  /* Incomplete orders (2026-11-27): skip the inventory reservation
   * + movement writes so a denial isolates the ORDER rule's own
   * per-line availability guard — with the reserve write present,
   * an over-quantity batch is denied on the inventory write first
   * (reserved would exceed stock). */
  skipInventory = false,
  /* Multi-line orders for the >3-line OOS-guard-skip test:
   * [{productId, productName, price, qty, basePrice?}] — replaces
   * the single-line fields above. Inventory writes are skipped for
   * multi-line batches (the order rule is what is under test). */
  lines = null,
}) {
  const auditId = `audit-${orderId}`;
  const now = serverTimestamp();
  const items = lines == null
    ? [{ productId, name: productName, price, qty, ...(basePrice !== undefined ? { basePrice } : {}), ...(unitCost !== undefined ? { unitCost } : {}) }]
    : lines.map((l) => ({ productId: l.productId, name: l.productName, price: l.price, qty: l.qty, ...(l.basePrice !== undefined ? { basePrice: l.basePrice } : {}) }));
  const subtotal = items.reduce((sum, it) => sum + it.price * it.qty, 0);
  const order = {
    id: orderId, clientOrderId: orderId,
    customerName: 'اختبار', customerPhone: '01012345678', customerAddress: 'القاهرة',
    items,
    subtotal, total: subtotal,
    status: 'new', paymentStatus: 'cod_pending', source: 'storefront',
    createdBy: null, shippingCompanyId: null, trackingNumber: null, notes: null,
    createdAt: now, updatedAt: now,
    acceptedAt: null, deliveredAt: null, cancelledAt: null, cancelReason: null,
    auditId,
  };
  for (const k of omit) delete order[k];
  Object.assign(order, overrides);
  const auditFields = ['status', 'total'];
  if ('saleSavings' in order || 'deliveryFee' in order || 'amountDue' in order) {
    auditFields.push('saleSavings', 'deliveryFee', 'amountDue');
  }
  if (items.some((it) => it.basePrice != null)) auditFields.push('items');
  const auditList = auditFields.filter((f) => !auditOmit.includes(f));
  // M1 2026-11-27 (audit-split + Option 3): the first batch writes
  // ONLY order + inventory reserve; movement + audit go in a second
  // batch after the commit, mirroring the clients.
  // Step 3 fix: the reserve write must echo the STORED minStock /
  // costPrice, not hardcoded 5 / 100 — the seed has prod-4 at
  // costPrice 150 and prod-oos-1 at 50, so the hardcoded values
  // made every reserve write on those products fail the
  // costPrice pin, and the assertSucceeds cases (audit-split test,
  // OOS old-shape test) failed on the reserve — while the
  // assertFails cases passed for the wrong reason (denied on the
  // pin, not on the order conjunct under test). The pins were
  // restored by the fix-round revert of the Step 3 reserve
  // slimming (2026-11-27), so the echo is required again — a
  // reserve write that echoes a wrong minStock / costPrice /
  // productId is denied. Read the doc first (admin read, like the
  // assertions below); fall back to the old constants only if the
  // doc does not exist.
  let invMinStock = 5, invCostPrice = 100;
  if (!skipInventory && lines == null) {
    const invSnap = await getDoc(doc(adminDb(), 'inventory', productId));
    if (invSnap.exists()) {
      invMinStock = invSnap.data().minStock ?? 5;
      invCostPrice = invSnap.data().costPrice ?? 100;
    }
  }
  const batch = writeBatch(db);
  if (!skipInventory && lines == null) {
    batch.set(doc(db, 'inventory', productId), {
      productId, stock, reserved: reserved + qty,
      minStock: invMinStock, costPrice: invCostPrice, updatedAt: now,
    }, { merge: true });
  }
  batch.set(doc(db, 'orders', orderId), order);
  await batch.commit();
  const postNow = serverTimestamp();
  const post = writeBatch(db);
  if (!skipInventory && lines == null) {
    post.set(doc(collection(db, 'movements')), {
      productId, type: 'order_reserve', qty: -qty, orderId,
      source: 'placeOrder', actorUid: null, createdAt: postNow,
    });
  }
  post.set(doc(db, 'audit', auditId), {
    operationId: auditId, actor: 'anonymous', actorName: 'storefront',
    timestamp: postNow, collection: 'orders', docId: orderId, operation: 'create',
    changedFields: auditList, oldValues: {},
    newValues: { status: 'new', total: order.total },
    docIds: { [`orders/${orderId}`]: auditList },
    newValuesByDoc: { [`orders/${orderId}`]: { status: 'new', total: order.total } },
    documents: [{ collection: 'orders', docId: orderId, changedFields: auditList, oldValues: {}, newValues: { status: 'new', total: order.total } }],
    source: 'placeOrder',
  });
  return post.commit();
}

/* Pricing Phase A: multi-line order transaction mirroring the
 * storefront placeOrderTx, but writing the new-shape money fields.
 * `lines`: [{productId, qty, basePrice}] — basePrice undefined means
 * the line omits basePrice (old-shape line); null means an explicit
 * no-sale line; an int means a sale line. `deliveryFee` undefined
 * means an old-shape order (no new money keys); otherwise the order
 * carries saleSavings + deliveryFee + amountDue (+ attemptId when
 * given), computed from DATABASE prices. The audit entry covers the
 * money fields and 'items' exactly when the order carries them. */
async function placePricingOrderTx(db, {
  orderId, lines,
  deliveryFee = undefined, attemptId = undefined,
  source = 'storefront', createdBy = null,
  actor = 'anonymous', actorName = 'storefront', operation = 'create',
  movementSource = 'placeOrder',
}) {
  const auditId = `audit-${orderId}`;
  const newShape = deliveryFee !== undefined;
  // M1 2026-11-27 (audit-split + Option 3): the transaction writes
  // ONLY order + inventory reserves. Movements + audit go in a second
  // batch after the commit (see below).
  let committedLines = null;
  let committedTotal = null;
  let committedAuditFields = null;
  await runTransaction(db, async (tx) => {
    const existing = await tx.get(doc(db, 'orders', orderId));
    if (existing.exists()) throw new Error('order already exists');
    let subtotal = 0;
    let saleSavings = 0;
    const orderLines = [];
    for (const line of lines) {
      const productSnap = await tx.get(doc(db, 'products', line.productId));
      const product = productSnap.data();
      const invSnap = await tx.get(doc(db, 'inventory', line.productId));
      const inv = invSnap.data();
      const price = product.price;
      subtotal += price * line.qty;
      if (line.basePrice != null) saleSavings += (line.basePrice - price) * line.qty;
      orderLines.push({
        productId: line.productId, name: product.name, price,
        qty: line.qty, inv, basePrice: line.basePrice,
      });
    }
    const total = subtotal;
    const now = serverTimestamp();
    for (const l of orderLines) {
      tx.set(doc(db, 'inventory', l.productId), {
        productId: l.productId, stock: l.inv.stock, reserved: l.inv.reserved + l.qty,
        minStock: l.inv.minStock, costPrice: l.inv.costPrice != null ? l.inv.costPrice : 0, updatedAt: now,
      }, { merge: true });
    }
    const items = orderLines.map((l) => {
      // 1.1.6: stamp unitCost from the inventory costPrice read in
      // this transaction, mirroring storefront/app.js placeOrderTx.
      const item = { productId: l.productId, name: l.name, price: l.price, qty: l.qty, unitCost: stampUnitCost(l.inv.costPrice) };
      if (l.basePrice !== undefined) item.basePrice = l.basePrice;
      return item;
    });
    const order = {
      id: orderId, clientOrderId: orderId,
      customerName: 'اختبار', customerPhone: '01012345678', customerAddress: 'القاهرة',
      items,
      missingCostCount: orderLines.filter((l) => isMissingCost(l.inv.costPrice)).length,
      subtotal, total,
      status: 'new', paymentStatus: 'cod_pending', source,
      createdBy, shippingCompanyId: null, trackingNumber: null, notes: null,
      createdAt: now, updatedAt: now,
      acceptedAt: null, deliveredAt: null, cancelledAt: null, cancelReason: null,
      auditId,
    };
    const auditFields = ['status', 'total'];
    if (newShape) {
      order.saleSavings = saleSavings;
      order.deliveryFee = deliveryFee;
      order.amountDue = total + deliveryFee;
      auditFields.push('saleSavings', 'deliveryFee', 'amountDue');
      if (orderLines.some((l) => l.basePrice != null)) auditFields.push('items');
      if (attemptId !== undefined) order.attemptId = attemptId;
    }
    tx.set(doc(db, 'orders', orderId), order);
    committedLines = orderLines;
    committedTotal = total;
    committedAuditFields = auditFields;
  });
  // Post-commit (M1): movements + audit, with a FRESH timestamp.
  const postNow = serverTimestamp();
  const post = writeBatch(db);
  for (const l of committedLines) {
    post.set(doc(collection(db, 'movements')), {
      productId: l.productId, type: 'order_reserve', qty: -l.qty, orderId,
      source: movementSource, actorUid: createdBy, createdAt: postNow,
    });
  }
  post.set(doc(db, 'audit', auditId), {
    operationId: auditId, actor, actorName,
    timestamp: postNow, collection: 'orders', docId: orderId, operation,
    changedFields: committedAuditFields, oldValues: {},
    newValues: { status: 'new', total: committedTotal },
    docIds: { [`orders/${orderId}`]: committedAuditFields },
    newValuesByDoc: { [`orders/${orderId}`]: { status: 'new', total: committedTotal } },
    documents: [{ collection: 'orders', docId: orderId, changedFields: committedAuditFields, oldValues: {}, newValues: { status: 'new', total: committedTotal } }],
    source: movementSource,
  });
  await post.commit();
  return orderId;
}

/* ---------- anonymous access: the order transaction ---------- */

test('No-functions: an anonymous order create via the storefront transaction succeeds', async () => {
  const db = anonDb();
  await assertSucceeds(placeOrderTx(db, {
    orderId: 'order-nf-1', productId: 'prod-2', qty: 2,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-nf-1'))).data();
  assert.equal(order.status, 'new');
  assert.equal(order.total, 400);
  assert.equal(order.paymentStatus, 'cod_pending');
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-2'))).data().reserved, 2);
});

/* CUT-2 (checks reduction, 2026-11-27, owner-approved): the per-line
 * DB price get is REMOVED, so an order with a WRONG price now
 * PASSES the rules — the totals are consistent with the forged
 * price, and no check denies it. This test's OLD verdict (rejected)
 * is REPLACED by the new rule, not weakened: the rule itself
 * changed. Backstop: the owner's manual review — the forged price
 * (999 for a 149 product) is visible in the order he reviews, and
 * he cancels it. NOTE (probe P2): this test uses prod-149, not
 * prod-2 or prod-5 — a passing order on prod-2 would consume its
 * last available stock (stock 3, reserved 2) and break the later
 * prod-2 chain (test 5 + the fully-reserved inventory test), and
 * prod-5's reserved chain is pinned by the manual-order tests
 * below (tests 14–18); prod-149 is seeded but otherwise unused,
 * so the passing order disturbs no chain. The product is
 * incidental to the verdict being pinned. */
test('No-functions: an anonymous order with a WRONG price now PASSES the rules (CUT-2 — price re-verification cut; owner review is the backstop)', async () => {
  const db = anonDb();
  await assertSucceeds(placeOrderTx(db, {
    orderId: 'order-nf-price', productId: 'prod-149', qty: 1, priceOverride: 999,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-nf-price'))).data();
  assert.equal(order.total, 999);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-149'))).data().reserved, 1);
});

test('No-functions: an anonymous order reserving MORE than available is rejected', async () => {
  const db = anonDb();
  // prod-2: stock 3, reserved 2 — asking for 5 more writes
  // reserved 7 > stock 3; the inventory rule must deny the batch.
  await assertFails(placeOrderTx(db, {
    orderId: 'order-nf-stock', productId: 'prod-2', qty: 5,
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-nf-stock'))).exists(), false);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-2'))).data().reserved, 2);
});

/* CUT-1 + CUT-6 + CUT-8 (checks reduction, 2026-11-27,
 * owner-approved): order-bad-5 (one extra field) now PASSES —
 * the 33-key hasOnly list is cut, only the dual-shape size
 * windows bound the key set; order-bad-4 (total != subtotal) now
 * PASSES — the total == subtotal relation is cut; order-bad-3
 * (qty 0) now PASSES the ORDER rule — the per-line shape check
 * is cut (CUT-8), so the bare sum (300*0 = 0 == subtotal 0) is
 * satisfied. All three OLD verdicts (denied) are REPLACED by the
 * new rules, not weakened: the rules themselves changed. The size
 * bound is pinned instead: an order with 26 extra junk keys (48
 * total, above the old-shape 22–26 window) is still denied
 * (order-bad-6). Backstop for the tolerated values: the totals
 * and the absurd qty are the numbers the owner reviews on every
 * order, and a junk key carries no meaning. bad-3 carries NO
 * reserve write (skipInventory — a qty-0 order reserves nothing,
 * and the reserve rule requires a strictly-increasing reserve),
 * so it does not disturb the chain; bad-4 + bad-5 reserve prod-4
 * (bad-4: 0 -> 1, bad-5: 1 -> 2), which the later matrix /
 * mismatch / audit tests pin in their reserved chain. */
test('No-functions: bad-shape orders are rejected (missing address, short phone, oversized key set) — the CUT-1 extra-field, CUT-6 total-mismatch and CUT-8 qty-0 cases now pass', async () => {
  const db = anonDb();
  const base = {
    productId: 'prod-4', productName: 'جراب موبايل', price: 300,
    qty: 1, stock: 20, reserved: 0,
  };
  // Missing customerAddress.
  await assertFails(rawOrderBatch(db, { ...base, orderId: 'order-bad-1', omit: ['customerAddress'] }));
  // Phone shorter than 10 digits.
  await assertFails(rawOrderBatch(db, { ...base, orderId: 'order-bad-2', overrides: { customerPhone: '010123456' } }));
  // CUT-8: qty 0 now PASSES the order rule (the bare sum is
  // satisfied: 300*0 = 0 == subtotal 0). The qty is passed in the
  // base (not as an items override) so the helper computes the
  // subtotal from the same qty-0 line — an items override would
  // leave the helper's subtotal at 300 and the bare sum would
  // (correctly) deny the mismatch. No reserve write — a qty-0
  // order reserves nothing.
  await assertSucceeds(rawOrderBatch(db, { ...base, orderId: 'order-bad-3', qty: 0, skipInventory: true }));
  const bad3 = (await getDoc(doc(adminDb(), 'orders', 'order-bad-3'))).data();
  assert.equal(bad3.items[0].qty, 0);
  assert.equal(bad3.subtotal, 0);
  // CUT-6: total != subtotal now PASSES (the relation is cut) —
  // the order creates and reserves prod-4 (0 -> 1).
  await assertSucceeds(rawOrderBatch(db, { ...base, orderId: 'order-bad-4', overrides: { total: 999 } }));
  const bad4 = (await getDoc(doc(adminDb(), 'orders', 'order-bad-4'))).data();
  assert.equal(bad4.total, 999);
  assert.equal(bad4.subtotal, 300);
  // CUT-1: one extra field now PASSES (size window 22–26) — the
  // order creates and reserves prod-4 (1 -> 2).
  await assertSucceeds(rawOrderBatch(db, { ...base, orderId: 'order-bad-5', reserved: 1, overrides: { extraField: 1 } }));
  const bad5 = (await getDoc(doc(adminDb(), 'orders', 'order-bad-5'))).data();
  assert.equal(bad5.total, 300);
  assert.equal(bad5.extraField, 1);
  // CUT-1: the size bound still holds — 26 extra junk keys (48
  // total) exceed the old-shape 22–26 window and are denied.
  await assertFails(rawOrderBatch(db, { ...base, orderId: 'order-bad-6', overrides: Object.fromEntries(Array.from({ length: 26 }, (_, i) => ['junk' + i, 1])) }));
  for (const id of ['order-bad-1', 'order-bad-2', 'order-bad-6']) {
    assert.equal((await getDoc(doc(adminDb(), 'orders', id))).exists(), false);
  }
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 2);
});

// Discount code REMOVED 2026-11-27: this was the valid-code test.
// It is now the plain no-code order on the same product/qty, kept
// because the later inventory test pins prod-2 fully reserved
// (stock 3, reserved 3) — deleting it outright would break that
// assertion, not because the code is missed.
test('No-functions: an anonymous order with NO code succeeds (discount code removed)', async () => {
  const db = anonDb();
  await assertSucceeds(placeOrderTx(db, {
    orderId: 'order-nf-nocode', productId: 'prod-2', qty: 1,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-nf-nocode'))).data();
  assert.equal(order.total, 200);
  assert.equal('discountCode' in order, false);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-2'))).data().reserved, 3);
});

test('No-functions: an anonymous order with a FRACTIONAL stored price succeeds', async () => {
  const db = anonDb();
  // prod-6 costs 19.99 — the order rule checks `is number`, not
  // `is int`, so the matching line price must pass.
  await assertSucceeds(placeOrderTx(db, {
    orderId: 'order-nf-frac', productId: 'prod-6', qty: 2,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-nf-frac'))).data();
  assert.equal(order.total, 39.98);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-6'))).data().reserved, 2);
});

/* ---------- anonymous reads: what the transaction needs ---------- */

test('No-functions: anonymous may probe a non-existent order id, never read an existing order', async () => {
  const db = anonDb();
  const probe = await getDoc(doc(db, 'orders', 'order-nope-123'));
  await assertSucceeds(Promise.resolve(probe));
  assert.equal(probe.exists(), false);
  await assertFails(getDoc(doc(db, 'orders', 'order-1')));
});

test('Phase 2 (T19): the public catalog stays readable anonymously', async () => {
  const db = anonDb();
  await assertSucceeds(getDoc(doc(db, 'products', 'prod-1')));
  await assertSucceeds(getDoc(doc(db, 'storeSettings', 'activeTemplate')));
  await assertSucceeds(getDocs(collection(db, 'products')));
});

test('No-functions: anonymous gets of inventory are allowed (the transaction reads it), lists and feedback/audit are denied', async () => {
  const db = anonDb();
  await assertSucceeds(getDoc(doc(db, 'inventory', 'prod-1')));
  await assertFails(getDocs(collection(db, 'inventory')));
  await assertFails(getDoc(doc(db, 'feedback', 'fb-1')));
  await assertFails(getDoc(doc(db, 'audit', 'op-test-1')));
  await assertFails(getDoc(doc(db, 'rateLimits', 'ip:x')));
});

/* ---------- anonymous inventory writes: reservation only ---------- */

test('No-functions: an anonymous inventory write that is NOT a reservation is denied', async () => {
  const db = anonDb();
  // prod-2 is fully reserved now (stock 3, reserved 3).
  await assertFails(setDoc(doc(db, 'inventory', 'prod-2'), { stock: 99 }, { merge: true }));
  await assertFails(setDoc(doc(db, 'inventory', 'prod-2'), { reserved: 1 }, { merge: true }));
  const inv = (await getDoc(doc(adminDb(), 'inventory', 'prod-2'))).data();
  assert.equal(inv.stock, 3);
  assert.equal(inv.reserved, 3);
});

/* ---------- §13 inStock refresh ---------- */

test('No-functions: the anonymous inStock refresh sets the verified value', async () => {
  const db = anonDb();
  // prod-3: stock 2, reserved 2 — inStock must be false.
  await assertSucceeds(setDoc(doc(db, 'products', 'prod-3'), { inStock: false }, { merge: true }));
  assert.equal((await getDoc(doc(adminDb(), 'products', 'prod-3'))).data().inStock, false);
});

test('No-functions: the anonymous inStock refresh with a WRONG value is denied', async () => {
  const db = anonDb();
  await assertFails(setDoc(doc(db, 'products', 'prod-3'), { inStock: true }, { merge: true }));
  assert.equal((await getDoc(doc(adminDb(), 'products', 'prod-3'))).data().inStock, false);
});

test('No-functions: an anonymous products price change is denied', async () => {
  const db = anonDb();
  await assertFails(setDoc(doc(db, 'products', 'prod-3'), { price: 1 }, { merge: true }));
  assert.equal((await getDoc(doc(adminDb(), 'products', 'prod-3'))).data().price, 100);
});

/* ---------- manual orders (authenticated) ---------- */

test('No-functions: an authenticated manual order succeeds', async () => {
  const db = adminDb();
  await assertSucceeds(placeOrderTx(db, {
    orderId: 'order-nf-manual-1', productId: 'prod-5', qty: 1,
    source: 'admin_manual', createdBy: ADMIN_UID,
    actor: ADMIN_UID, actorName: 'Admin', operation: 'manual_order_create',
    movementSource: 'createManualOrder',
  }));
  const order = (await getDoc(doc(db, 'orders', 'order-nf-manual-1'))).data();
  assert.equal(order.source, 'admin_manual');
  assert.equal(order.createdBy, ADMIN_UID);
  assert.equal(order.total, 300);
  assert.equal((await getDoc(doc(db, 'inventory', 'prod-5'))).data().reserved, 1);
});

test('No-functions: a sales-manager WITHOUT orders_create_manual may not place a manual order', async () => {
  const db = managerDb();
  await assertFails(placeOrderTx(db, {
    orderId: 'order-nf-manual-no', productId: 'prod-5', qty: 1,
    source: 'admin_manual', createdBy: MANAGER_UID,
    actor: MANAGER_UID, actorName: 'Manager', operation: 'manual_order_create',
    movementSource: 'createManualOrder',
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-nf-manual-no'))).exists(), false);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-5'))).data().reserved, 1);
});

test('No-functions: a sales-manager WITH orders_create_manual may place a manual order', async () => {
  const db = manager2Db();
  await assertSucceeds(placeOrderTx(db, {
    orderId: 'order-nf-manual-2', productId: 'prod-5', qty: 1,
    source: 'admin_manual', createdBy: MANAGER2_UID,
    actor: MANAGER2_UID, actorName: 'Manager 2', operation: 'manual_order_create',
    movementSource: 'createManualOrder',
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-nf-manual-2'))).data().source, 'admin_manual');
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-5'))).data().reserved, 2);
});

/* Coordinator fix 2026-11-26: the PC manual order stamps
 * operationId on the inventory write and the order doc. Before
 * the fix the reservation branch denied the inventory write
 * (operationId not in its changed-keys list), and the order shape
 * denied the extra-key order — the whole manual order failed. The
 * rules now tolerate the correlation id in both branches, and this
 * test pins that shape. (Discount code REMOVED 2026-11-27: the old
 * version of this test also exercised the claim branch with a code;
 * the claim is gone with the feature.) */
test('No-functions: a manual order stamping operationId (PC shape) succeeds', async () => {
  const db = adminDb();
  await assertSucceeds(placeOrderTx(db, {
    orderId: 'order-nf-manual-opid', productId: 'prod-5', qty: 1,
    source: 'admin_manual', createdBy: ADMIN_UID,
    actor: ADMIN_UID, actorName: 'Admin', operation: 'manual_order_create',
    movementSource: 'createManualOrder', stampOperationId: true,
  }));
  const order = (await getDoc(doc(db, 'orders', 'order-nf-manual-opid'))).data();
  assert.equal(order.operationId, 'audit-order-nf-manual-opid');
  assert.equal(order.total, 300);
  assert.equal((await getDoc(doc(db, 'inventory', 'prod-5'))).data().reserved, 3);
});

/* The reservation branch on its own: an admin inventory update
 * that ONLY raises reserved (and stamps operationId + updatedAt)
 * passes without any audit entry. */
test('No-functions: an inventory reservation stamping operationId passes with no audit entry', async () => {
  const db = adminDb();
  await assertSucceeds(updateDoc(doc(db, 'inventory', 'prod-5'), {
    reserved: 4, operationId: 'op-reserve-test', updatedAt: serverTimestamp(),
  }));
  assert.equal((await getDoc(doc(db, 'inventory', 'prod-5'))).data().reserved, 4);
});

/* ---------- audit enforcement (T19/T20) ---------- */

test('Phase 2 (T19): an admin product update WITHOUT an audit entry is denied', async () => {
  const db = adminDb();
  await assertFails(updateDoc(doc(db, 'products', 'prod-1'), { price: 600 }));
});

test('Phase 2 (T19): an admin product update WITHOUT an operationId but WITH an audit entry is denied', async () => {
  const db = adminDb();
  // The audit entry exists, but the product write carries no
  // operationId, so the rule cannot find it.
  opCounter += 1;
  const opId = `op-test-${opCounter}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'audit', opId), {
    operationId: opId, actor: ADMIN_UID, actorName: 'Test Admin',
    timestamp: serverTimestamp(), collection: 'products', docId: 'prod-1',
    operation: 'update', changedFields: ['price'], oldValues: {}, newValues: { price: 600 },
    docIds: { 'products/prod-1': ['price'] },
    newValuesByDoc: { 'products/prod-1': { price: 600 } },
    documents: [{ collection: 'products', docId: 'prod-1', changedFields: ['price'], oldValues: {}, newValues: { price: 600 } }],
    source: 'test',
  });
  await batch.commit();
  await assertFails(updateDoc(doc(db, 'products', 'prod-1'), { price: 600 }));
});

test('Phase 2 (T19): an admin product update WITH a valid audit entry passes', async () => {
  const db = adminDb();
  await assertSucceeds(auditedSet(db, ADMIN_UID, {
    collection: 'products', docId: 'prod-1',
    data: { price: 600 }, sensitive: { price: 600 },
  }));
  const snap = await getDoc(doc(db, 'products', 'prod-1'));
  assert.equal(snap.data().price, 600);
});

test('Phase 2 (T20): a fake audit whose changedFields OMITS the changed field is denied', async () => {
  const db = adminDb();
  opCounter += 1;
  const opId = `op-test-${opCounter}`;
  const batch = writeBatch(db);
  // The write changes price, but the audit entry lists only operationId
  // and updatedAt — the changed price is missing from docIds.
  batch.set(doc(db, 'products', 'prod-1'), { price: 700, operationId: opId, updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, 'audit', opId), {
    operationId: opId, actor: ADMIN_UID, actorName: 'Test Admin',
    timestamp: serverTimestamp(), collection: 'products', docId: 'prod-1',
    operation: 'update', changedFields: ['operationId', 'updatedAt'], oldValues: {}, newValues: {},
    docIds: { 'products/prod-1': ['operationId', 'updatedAt'] },
    newValuesByDoc: { 'products/prod-1': {} },
    documents: [{ collection: 'products', docId: 'prod-1', changedFields: ['operationId', 'updatedAt'], oldValues: {}, newValues: {} }],
    source: 'test',
  });
  await assertFails(batch.commit());
});

test('Phase 2 (T20): a fake audit whose recorded new price is WRONG is denied', async () => {
  const db = adminDb();
  opCounter += 1;
  const opId = `op-test-${opCounter}`;
  const batch = writeBatch(db);
  // The write sets price 700, but the audit records newValues.price 600.
  batch.set(doc(db, 'products', 'prod-1'), { price: 700, operationId: opId, updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, 'audit', opId), {
    operationId: opId, actor: ADMIN_UID, actorName: 'Test Admin',
    timestamp: serverTimestamp(), collection: 'products', docId: 'prod-1',
    operation: 'update', changedFields: ['price', 'operationId', 'updatedAt'], oldValues: {}, newValues: { price: 600 },
    docIds: { 'products/prod-1': ['price', 'operationId', 'updatedAt'] },
    newValuesByDoc: { 'products/prod-1': { price: 600 } },
    documents: [{ collection: 'products', docId: 'prod-1', changedFields: ['price', 'operationId', 'updatedAt'], oldValues: {}, newValues: { price: 600 } }],
    source: 'test',
  });
  await assertFails(batch.commit());
  const snap = await getDoc(doc(db, 'products', 'prod-1'));
  assert.notEqual(snap.data().price, 700, 'the denied write changed nothing');
});

test('Phase 2 (T20): a REUSED operationId is denied', async () => {
  const db = adminDb();
  const opId = await auditedSet(db, ADMIN_UID, {
    collection: 'products', docId: 'prod-1',
    data: { price: 800 }, sensitive: { price: 800 },
  });
  // A second write reusing the same operationId: the audit create fails
  // (the document already exists) and the timestamp no longer matches.
  const batch = writeBatch(db);
  batch.set(doc(db, 'products', 'prod-1'), { price: 900, operationId: opId, updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, 'audit', opId), {
    operationId: opId, actor: ADMIN_UID, actorName: 'Test Admin',
    timestamp: serverTimestamp(), collection: 'products', docId: 'prod-1',
    operation: 'update', changedFields: ['price', 'operationId', 'updatedAt'], oldValues: {}, newValues: { price: 900 },
    docIds: { 'products/prod-1': ['price', 'operationId', 'updatedAt'] },
    newValuesByDoc: { 'products/prod-1': { price: 900 } },
    documents: [{ collection: 'products', docId: 'prod-1', changedFields: ['price', 'operationId', 'updatedAt'], oldValues: {}, newValues: { price: 900 } }],
    source: 'test',
  });
  await assertFails(batch.commit());
});

test('Phase 2 (T19): an audit entry is append-only — update and delete are denied', async () => {
  const db = adminDb();
  const opId = await auditedSet(db, ADMIN_UID, {
    collection: 'products', docId: 'prod-1',
    data: { price: 850 }, sensitive: { price: 850 },
  });
  await assertFails(updateDoc(doc(db, 'audit', opId), { operation: 'forged' }));
  await assertFails(deleteDoc(doc(db, 'audit', opId)));
});

/* ---------- inStock cross-check (T21) ---------- */

test('Phase 2 (T21): a stock change crossing 0 WITHOUT updating inStock is denied', async () => {
  const db = adminDb();
  // Stock 5 -> 0 while products.inStock stays true: the cross-check fails.
  await assertFails(auditedSet(db, ADMIN_UID, {
    collection: 'inventory', docId: 'prod-1',
    data: { stock: 0 }, sensitive: { stock: 0 },
  }));
  const snap = await getDoc(doc(db, 'inventory', 'prod-1'));
  assert.equal(snap.data().stock, 5, 'the denied write changed nothing');
});

test('Phase 2 (T21): a stock change crossing 0 WITH the matching inStock update passes', async () => {
  const db = adminDb();
  // Both documents in one batch, each with its own audit entry.
  opCounter += 1;
  const opId = `op-test-${opCounter}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'inventory', 'prod-1'), { stock: 0, operationId: opId, updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, 'products', 'prod-1'), { inStock: false, operationId: opId, updatedAt: serverTimestamp() }, { merge: true });
  const changedInv = ['stock', 'operationId', 'updatedAt'];
  const changedProd = ['inStock', 'operationId', 'updatedAt'];
  batch.set(doc(db, 'audit', opId), {
    operationId: opId, actor: ADMIN_UID, actorName: 'Test Admin',
    timestamp: serverTimestamp(), collection: 'inventory', docId: 'prod-1',
    operation: 'stock_adjust', changedFields: changedInv, oldValues: {},
    newValues: { stock: 0, inStock: false },
    docIds: { 'inventory/prod-1': changedInv, 'products/prod-1': changedProd },
    newValuesByDoc: {
      'inventory/prod-1': { stock: 0 },
      'products/prod-1': { inStock: false },
    },
    documents: [
      { collection: 'inventory', docId: 'prod-1', changedFields: changedInv, oldValues: {}, newValues: { stock: 0 } },
      { collection: 'products', docId: 'prod-1', changedFields: changedProd, oldValues: {}, newValues: { inStock: false } },
    ],
    source: 'test',
  });
  await assertSucceeds(batch.commit());
  assert.equal((await getDoc(doc(db, 'inventory', 'prod-1'))).data().stock, 0);
  assert.equal((await getDoc(doc(db, 'products', 'prod-1'))).data().inStock, false);
});

/* ---------- order + feedback state machines ---------- */

test('Phase 2 (T12): an illegal order transition is denied, a legal one passes', async () => {
  const db = adminDb();
  // new -> delivered is illegal.
  await assertFails(auditedSet(db, ADMIN_UID, {
    collection: 'orders', docId: 'order-1',
    data: { status: 'delivered' }, sensitive: { status: 'delivered' },
  }));
  // new -> accepted is legal.
  await assertSucceeds(auditedSet(db, ADMIN_UID, {
    collection: 'orders', docId: 'order-1',
    data: { status: 'accepted' }, sensitive: { status: 'accepted' },
  }));
  assert.equal((await getDoc(doc(db, 'orders', 'order-1'))).data().status, 'accepted');
});

/* ---------- A3 batch (2026-11-26): the cancel/deliver lifecycle
 * fields must be covered by the audit entry. The app's stock-moving
 * status transaction stamps cancelledAt + cancelReason (or
 * deliveredAt) alongside status; the rules check
 * diff().affectedKeys() coverage, so an audit entry that lists only
 * ['status', 'operationId', 'updatedAt'] denies the write even
 * though the transition itself is legal. The app now derives the
 * docIds list from the real write — these tests pin that contract:
 * full coverage passes, the old hard-coded list is denied. */

test('A3: cancelling an order WITH the lifecycle fields covered passes', async () => {
  const db = adminDb();
  await assertSucceeds(auditedSet(db, ADMIN_UID, {
    collection: 'orders', docId: 'order-cancel-ok',
    data: {
      status: 'cancelled',
      cancelledAt: serverTimestamp(),
      cancelReason: 'cancelled_by_admin',
    },
    sensitive: { status: 'cancelled' },
  }));
  assert.equal((await getDoc(doc(db, 'orders', 'order-cancel-ok'))).data().status, 'cancelled');
});

test('A3: cancelling an order with the OLD hard-coded audit list is denied', async () => {
  const db = adminDb();
  opCounter += 1;
  const opId = `op-test-${opCounter}`;
  const batch = writeBatch(db);
  // The write sets status + cancelledAt + cancelReason, but the
  // audit entry lists only status/operationId/updatedAt — the
  // lifecycle fields are missing from docIds, so coverage fails.
  batch.set(doc(db, 'orders', 'order-cancel-bad'), {
    status: 'cancelled',
    cancelledAt: serverTimestamp(),
    cancelReason: 'cancelled_by_admin',
    operationId: opId,
    updatedAt: serverTimestamp(),
  }, { merge: true });
  batch.set(doc(db, 'audit', opId), {
    operationId: opId, actor: ADMIN_UID, actorName: 'Test Admin',
    timestamp: serverTimestamp(), collection: 'orders', docId: 'order-cancel-bad',
    operation: 'status_change',
    changedFields: ['status', 'operationId', 'updatedAt'],
    oldValues: { status: 'new' }, newValues: { status: 'cancelled' },
    docIds: { 'orders/order-cancel-bad': ['status', 'operationId', 'updatedAt'] },
    newValuesByDoc: { 'orders/order-cancel-bad': { status: 'cancelled' } },
    documents: [{ collection: 'orders', docId: 'order-cancel-bad', changedFields: ['status'], oldValues: { status: 'new' }, newValues: { status: 'cancelled' } }],
    source: 'test',
  });
  await assertFails(batch.commit());
  assert.equal((await getDoc(doc(db, 'orders', 'order-cancel-bad'))).data().status, 'new');
});

/* ---------- Reopen hotfix (2026-11-26): cancelled is no longer
 * terminal — cancelled -> new is legal, but only via new (a direct
 * jump to a later state stays denied). The app's reopen write is an
 * audited batch that sets status 'new' and DELETES cancelledAt +
 * cancelReason; the deleted keys are affectedKeys too, so the audit
 * entry must cover them — these tests pin exactly that shape. */

test('Reopen: cancelled -> new WITH the lifecycle deletes covered passes', async () => {
  const db = adminDb();
  opCounter += 1;
  const opId = `op-test-${opCounter}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'orders', 'order-reopen-ok'), {
    status: 'new',
    cancelledAt: deleteField(),
    cancelReason: deleteField(),
    operationId: opId,
    updatedAt: serverTimestamp(),
  }, { merge: true });
  batch.set(doc(db, 'audit', opId), {
    operationId: opId, actor: ADMIN_UID, actorName: 'Test Admin',
    timestamp: serverTimestamp(), collection: 'orders', docId: 'order-reopen-ok',
    operation: 'status_change',
    changedFields: ['status', 'cancelledAt', 'cancelReason', 'operationId', 'updatedAt'],
    oldValues: { status: 'cancelled' }, newValues: { status: 'new' },
    docIds: { 'orders/order-reopen-ok': ['status', 'cancelledAt', 'cancelReason', 'operationId', 'updatedAt'] },
    newValuesByDoc: { 'orders/order-reopen-ok': { status: 'new' } },
    documents: [{ collection: 'orders', docId: 'order-reopen-ok', changedFields: ['status', 'cancelledAt', 'cancelReason'], oldValues: { status: 'cancelled' }, newValues: { status: 'new' } }],
    source: 'test',
  });
  await assertSucceeds(batch.commit());
  const data = (await getDoc(doc(db, 'orders', 'order-reopen-ok'))).data();
  assert.equal(data.status, 'new');
  assert.equal(data.cancelledAt, undefined);
  assert.equal(data.cancelReason, undefined);
});

test('Reopen: cancelled -> in_transit is denied (must go via new)', async () => {
  const db = adminDb();
  await assertFails(auditedSet(db, ADMIN_UID, {
    collection: 'orders', docId: 'order-reopen-bad',
    data: { status: 'in_transit' }, sensitive: { status: 'in_transit' },
  }));
  assert.equal((await getDoc(doc(db, 'orders', 'order-reopen-bad'))).data().status, 'cancelled');
});

/* ---------- Feedback: one-way cards (contract §6) ---------- */

test('No-functions: an anonymous one-way complaint create succeeds', async () => {
  const db = anonDb();
  await assertSucceeds(setDoc(doc(collection(db, 'feedback')), {
    name: 'اختبار', email: 'test@example.com', phone: '01012345678',
    message: 'رسالة شكوى كافية الطول', createdAt: serverTimestamp(),
  }));
});

test('No-functions: a complaint with an empty email succeeds (email is optional)', async () => {
  const db = anonDb();
  await assertSucceeds(setDoc(doc(collection(db, 'feedback')), {
    name: 'اختبار', email: '', phone: '01012345678',
    message: 'رسالة شكوى كافية الطول', createdAt: serverTimestamp(),
  }));
});

test('No-functions: a complaint with a bad shape is rejected', async () => {
  const db = anonDb();
  // Extra field (the old Phase 3 shape is gone).
  await assertFails(setDoc(doc(collection(db, 'feedback')), {
    name: 'اختبار', email: 'test@example.com', phone: '01012345678',
    message: 'رسالة شكوى كافية الطول', status: 'new', createdAt: serverTimestamp(),
  }));
  // Message shorter than 10 chars.
  await assertFails(setDoc(doc(collection(db, 'feedback')), {
    name: 'اختبار', email: 'test@example.com', phone: '01012345678',
    message: 'قصير', createdAt: serverTimestamp(),
  }));
  // Email without '@'.
  await assertFails(setDoc(doc(collection(db, 'feedback')), {
    name: 'اختبار', email: 'not-an-email', phone: '01012345678',
    message: 'رسالة شكوى كافية الطول', createdAt: serverTimestamp(),
  }));
  // Phone shorter than 10 digits.
  await assertFails(setDoc(doc(collection(db, 'feedback')), {
    name: 'اختبار', email: 'test@example.com', phone: '010123456',
    message: 'رسالة شكوى كافية الطول', createdAt: serverTimestamp(),
  }));
  // Phone with non-digits.
  await assertFails(setDoc(doc(collection(db, 'feedback')), {
    name: 'اختبار', email: 'test@example.com', phone: '010-abc-4567',
    message: 'رسالة شكوى كافية الطول', createdAt: serverTimestamp(),
  }));
  // Old shape: address instead of phone.
  await assertFails(setDoc(doc(collection(db, 'feedback')), {
    name: 'اختبار', email: 'test@example.com', address: 'القاهرة',
    message: 'رسالة شكوى كافية الطول', createdAt: serverTimestamp(),
  }));
});

test('No-functions: feedback update is denied, admin delete with a delete-audit succeeds', async () => {
  const db = adminDb();
  await assertFails(updateDoc(doc(db, 'feedback', 'fb-1'), { message: 'تعديل' }));
  await assertSucceeds(deleteWithAudit(db, ADMIN_UID, 'feedback', 'fb-1'));
  assert.equal((await getDoc(doc(db, 'feedback', 'fb-1'))).exists(), false);
});

test('No-functions: a sales-manager may not delete feedback', async () => {
  const db = managerDb();
  await assertFails(deleteDoc(doc(db, 'feedback', 'fb-2')));
  assert.equal((await getDoc(doc(adminDb(), 'feedback', 'fb-2'))).exists(), true);
});

/* ---------- roles: manager vs admin ---------- */

test('Phase 2: a sales-manager may edit products and orders, but not settings', async () => {
  const db = managerDb();
  await assertSucceeds(auditedSet(db, MANAGER_UID, {
    collection: 'products', docId: 'prod-1',
    data: { price: 550 }, sensitive: { price: 550 },
  }));
  await assertSucceeds(auditedSet(db, MANAGER_UID, {
    collection: 'orders', docId: 'order-1',
    data: { status: 'preparing' }, sensitive: { status: 'preparing' },
  }));
  await assertFails(auditedSet(db, MANAGER_UID, {
    collection: 'storeSettings', docId: 'settings',
    data: { brandName: 'X' }, sensitive: {},
  }));
});

/* ---------- templates: public reads only the ACTIVE one ---------- */

test('Phase 2: anonymous reads the active template, never a draft, never a list', async () => {
  const db = anonDb();
  await assertSucceeds(getDoc(doc(db, 'templates', 'tpl-live')));
  await assertFails(getDoc(doc(db, 'templates', 'tpl-draft')));
  await assertFails(getDocs(collection(db, 'templates')));
});

/* ---------- Pricing Phase A (2026-11-27): per-product sale prices
 * + fixed delivery fee (Model P, fee split per decision D2). Runs
 * last: the product tests mutate prod-sale, the order tests reserve
 * prod-4 / prod-7..14 / prod-149 / prod-150 / prod-305, and the
 * settings test temporarily clears the fee field. ---------- */

/* Product rule: basePrice >= price passes, and the audit entry must
 * record the changed basePrice (sensitiveValuesOk gain). */
test('Pricing A: an admin product save with basePrice >= price passes', async () => {
  const db = adminDb();
  await assertSucceeds(auditedSet(db, ADMIN_UID, {
    collection: 'products', docId: 'prod-sale',
    data: { basePrice: 500 }, sensitive: { basePrice: 500 },
  }));
  assert.equal((await getDoc(doc(db, 'products', 'prod-sale'))).data().basePrice, 500);
});

test('Pricing A: an admin product save with basePrice < price is denied', async () => {
  const db = adminDb();
  await assertFails(auditedSet(db, ADMIN_UID, {
    collection: 'products', docId: 'prod-sale',
    data: { basePrice: 100 }, sensitive: { basePrice: 100 },
  }));
  assert.equal((await getDoc(doc(db, 'products', 'prod-sale'))).data().basePrice, 500);
});

test('Pricing A: an admin product save with a FRACTIONAL basePrice is denied', async () => {
  const db = adminDb();
  await assertFails(auditedSet(db, ADMIN_UID, {
    collection: 'products', docId: 'prod-sale',
    data: { basePrice: 499.5 }, sensitive: { basePrice: 499.5 },
  }));
  assert.equal((await getDoc(doc(db, 'products', 'prod-sale'))).data().basePrice, 500);
});

test('Pricing A: a fake audit that changes basePrice but does NOT record it is denied', async () => {
  const db = adminDb();
  opCounter += 1;
  const opId = `op-test-${opCounter}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'products', 'prod-sale'), { basePrice: 450, operationId: opId, updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, 'audit', opId), {
    operationId: opId, actor: ADMIN_UID, actorName: 'Test Admin',
    timestamp: serverTimestamp(), collection: 'products', docId: 'prod-sale',
    operation: 'update', changedFields: ['basePrice', 'operationId', 'updatedAt'], oldValues: {}, newValues: {},
    docIds: { 'products/prod-sale': ['basePrice', 'operationId', 'updatedAt'] },
    newValuesByDoc: { 'products/prod-sale': {} },
    documents: [{ collection: 'products', docId: 'prod-sale', changedFields: ['basePrice'], oldValues: {}, newValues: {} }],
    source: 'test',
  });
  await assertFails(batch.commit());
  assert.equal((await getDoc(doc(db, 'products', 'prod-sale'))).data().basePrice, 500);
});

/* 1.1.2-style save cases, re-run as regression cases: (1) new
 * product + empty sale-price field (no basePrice); (2) stock-filled
 * save WITH a sale price (product + inventory in one audited batch);
 * (3) edit without a sale price (merge preserves the stored basePrice).
 * ("discount" here always meant the per-product SALE price, never the
 * removed promo code — renamed 2026-11-27 so the two can't be
 * confused; the assertions are unchanged.) */
test('Pricing A (1.1.2 regression): a new product with an EMPTY sale-price field saves', async () => {
  const db = adminDb();
  await assertSucceeds(auditedSet(db, ADMIN_UID, {
    collection: 'products', docId: 'prod-reg-1',
    data: { name: 'منتج اختبار ١', price: 100, categoryId: 'cat-1', inStock: true },
    operation: 'create', sensitive: { price: 100, inStock: true },
  }));
  const data = (await getDoc(doc(db, 'products', 'prod-reg-1'))).data();
  assert.equal(data.price, 100);
  assert.equal('basePrice' in data, false);
});

test('Pricing A (1.1.2 regression): a stock-filled save WITH a sale price saves product + inventory', async () => {
  const db = adminDb();
  opCounter += 1;
  const opId = `op-test-${opCounter}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'products', 'prod-reg-2'), {
    name: 'منتج اختبار ٢', price: 300, categoryId: 'cat-1', inStock: true,
    basePrice: 400, operationId: opId, updatedAt: serverTimestamp(),
  }, { merge: true });
  batch.set(doc(db, 'inventory', 'prod-reg-2'), {
    productId: 'prod-reg-2', stock: 10, reserved: 0, minStock: 5, costPrice: 150,
    operationId: opId, updatedAt: serverTimestamp(),
  }, { merge: true });
  const changedProd = ['name', 'price', 'categoryId', 'inStock', 'basePrice', 'operationId', 'updatedAt'];
  const changedInv = ['productId', 'stock', 'reserved', 'minStock', 'costPrice', 'operationId', 'updatedAt'];
  batch.set(doc(db, 'audit', opId), {
    operationId: opId, actor: ADMIN_UID, actorName: 'Test Admin',
    timestamp: serverTimestamp(), collection: 'products', docId: 'prod-reg-2',
    operation: 'product_create', changedFields: changedProd, oldValues: {},
    newValues: { price: 300, basePrice: 400, inStock: true },
    docIds: { 'products/prod-reg-2': changedProd, 'inventory/prod-reg-2': changedInv },
    newValuesByDoc: {
      'products/prod-reg-2': { price: 300, basePrice: 400, inStock: true },
      'inventory/prod-reg-2': { stock: 10, reserved: 0 },
    },
    documents: [],
    source: 'test',
  });
  await assertSucceeds(batch.commit());
  assert.equal((await getDoc(doc(db, 'products', 'prod-reg-2'))).data().basePrice, 400);
  assert.equal((await getDoc(doc(db, 'inventory', 'prod-reg-2'))).data().stock, 10);
});

test('Pricing A (1.1.2 regression): an edit WITHOUT a sale price keeps the stored basePrice', async () => {
  const db = adminDb();
  await assertSucceeds(auditedSet(db, ADMIN_UID, {
    collection: 'products', docId: 'prod-sale',
    data: { price: 320 }, sensitive: { price: 320 },
  }));
  const data = (await getDoc(doc(db, 'products', 'prod-sale'))).data();
  assert.equal(data.price, 320);
  assert.equal(data.basePrice, 500);
});

/* Shared numeric matrix (Verification Plan, cases A–D, F, G) against
 * the rules. Case E is display-only (the % is derived at render and
 * never stored) — its saving (50) is covered by the saleSavings
 * invariant in cases A/D. */

test('Pricing A (matrix A): a storefront order with a sale + fee passes', async () => {
  const db = anonDb();
  await assertSucceeds(placePricingOrderTx(db, {
    orderId: 'order-pricing-A',
    lines: [{ productId: 'prod-4', qty: 1, basePrice: 500 }],
    deliveryFee: 30, attemptId: 'a-pricing-A',
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-A'))).data();
  assert.equal(order.subtotal, 300);
  assert.equal(order.saleSavings, 200);
  assert.equal(order.total, 300);
  assert.equal(order.deliveryFee, 30);
  assert.equal(order.amountDue, 330);
  assert.equal(order.items[0].basePrice, 500);
  assert.equal(order.attemptId, 'a-pricing-A');
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 3);
});

test('Pricing A (matrix B): a storefront order with fee 0 passes', async () => {
  // Step 3 fix: matrix B is the fee-SETTING-0 case (pricing bundle
  // Verification Plan, case B — "with the fee set to 0", E2E (3)):
  // the admin has set deliveryFee to 0, so the order's fee 0
  // matches settings and passes. The old version ran against the
  // shared seed (deliveryFee 30) and expected fee 0 to pass — a
  // forged fee, which orderFeeOk rightly denies. The budget
  // failure masked this setup bug until the 1-line order fit.
  // Seed 0 here, restore 30 afterwards (same pattern as the
  // missing-fee test below).
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'storeSettings', 'settings'), { deliveryFee: 0 });
  });
  const db = anonDb();
  await assertSucceeds(placePricingOrderTx(db, {
    orderId: 'order-pricing-B',
    lines: [{ productId: 'prod-4', qty: 1, basePrice: 500 }],
    deliveryFee: 0, attemptId: 'a-pricing-B',
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-B'))).data();
  assert.equal(order.deliveryFee, 0);
  assert.equal(order.amountDue, 300);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 4);
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'storeSettings', 'settings'), { deliveryFee: 30 });
  });
});

// Discount code REMOVED 2026-11-27: matrix C was the code-on-a-sale
// case. It is now the same sale + fee order with NO code, kept
// because the later matrix-D / mismatch / no-fee tests pin prod-4
// reserved at 5 after this order — deleting it outright would break
// those assertions.
test('Pricing A (matrix C): a storefront order with a sale + fee passes (no code)', async () => {
  const db = anonDb();
  await assertSucceeds(placePricingOrderTx(db, {
    orderId: 'order-pricing-C',
    lines: [{ productId: 'prod-4', qty: 1, basePrice: 500 }],
    deliveryFee: 30, attemptId: 'a-pricing-C',
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-C'))).data();
  assert.equal(order.saleSavings, 200);
  assert.equal(order.total, 300);
  assert.equal(order.amountDue, 330);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 5);
});

test('Pricing A (matrix D): a multi-line storefront order passes', async () => {
  const db = anonDb();
  await assertSucceeds(placePricingOrderTx(db, {
    orderId: 'order-pricing-D',
    lines: [
      { productId: 'prod-4', qty: 2, basePrice: 500 },
      { productId: 'prod-150', qty: 1, basePrice: null },
    ],
    deliveryFee: 30, attemptId: 'a-pricing-D',
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-D'))).data();
  assert.equal(order.subtotal, 750);
  assert.equal(order.saleSavings, 400);
  assert.equal(order.total, 750);
  assert.equal(order.amountDue, 780);
  assert.equal(order.items[0].basePrice, 500);
  assert.equal(order.items[1].basePrice, null);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 7);
});

/* CUT-4 (checks reduction, 2026-11-27, owner-approved): the savings
 * sum is REMOVED — only `saleSavings is int && >= 0` is checked —
 * so a saleSavings mismatch now PASSES the rules. This test's OLD
 * verdict (denied) is REPLACED by the new rule, not weakened: the
 * rule itself changed. Backstop: none needed for money —
 * saleSavings never enters amountDue; a forged figure is a display
 * lie on a tampered order, visible next to the reviewed line
 * prices. The client computes savings exactly for honest orders. */
test('Pricing A: a saleSavings mismatch now PASSES the rules (CUT-4 — savings sum cut)', async () => {
  const db = anonDb();
  await assertSucceeds(rawOrderBatch(db, {
    orderId: 'order-pricing-sav-bad', productId: 'prod-4', productName: 'جراب موبايل',
    price: 300, qty: 1, stock: 20, reserved: 7, basePrice: 500,
    overrides: { saleSavings: 199, deliveryFee: 30, amountDue: 330 },
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-sav-bad'))).data();
  assert.equal(order.saleSavings, 199);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 8);
});

/* CUT-8 (checks reduction, 2026-11-27, owner-approved): the
 * poison mechanism is CUT, so the old poison test (a line priced
 * below the DB price, denied by the poisoned subtotal sum) is
 * REPLACED by this bare-sum test, per the design §7 — it pins
 * what the bare sum still enforces: (a) a subtotal mismatch is
 * denied (the sum still proves subtotal == Σ asserted price ×
 * qty); (b) a non-number price is denied (the multiplication
 * errors → deny). The forged-price-passes behaviour the old
 * poison test pinned after CUT-2 is still covered by test 2
 * (WRONG price 999 passes) and the mismatch tests. */
test('Pricing A: the bare subtotal sum still denies a subtotal mismatch and a non-number price (CUT-8)', async () => {
  const db = anonDb();
  // (a) Subtotal mismatch: the line says 299 × 1, the subtotal
  // says 298 — the bare sum (299) does not match.
  await assertFails(rawOrderBatch(db, {
    orderId: 'order-pricing-baresum-mismatch', productId: 'prod-4', productName: 'جراب موبايل',
    price: 299, qty: 1, stock: 20, reserved: 8, basePrice: 500,
    overrides: { subtotal: 298, saleSavings: 201, deliveryFee: 30, amountDue: 329 },
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-pricing-baresum-mismatch'))).exists(), false);
  // (b) Non-number price: the line price is the STRING '299' —
  // the multiplication errors in the rules → deny.
  await assertFails(rawOrderBatch(db, {
    orderId: 'order-pricing-baresum-strprice', productId: 'prod-4', productName: 'جراب موبايل',
    price: '299', qty: 1, stock: 20, reserved: 8, basePrice: 500,
    overrides: { saleSavings: 201, deliveryFee: 30, amountDue: 329 },
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-pricing-baresum-strprice'))).exists(), false);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 8);
});

/* CUT-6 (checks reduction, 2026-11-27, owner-approved): the totals
 * relations (`total == subtotal`, `amountDue == total +
 * deliveryFee`) are REMOVED — only the type/range checks stay — so
 * an amountDue mismatch now PASSES the rules. This test's OLD
 * verdict (denied) is REPLACED by the new rule, not weakened: the
 * rule itself changed. Backstop: the owner's manual review — the
 * total is the number he checks on every order. The client
 * computes exactly for honest orders. */
test('Pricing A: an amountDue mismatch now PASSES the rules (CUT-6 — totals relations cut; owner review is the backstop)', async () => {
  const db = anonDb();
  await assertSucceeds(rawOrderBatch(db, {
    orderId: 'order-pricing-due-bad', productId: 'prod-4', productName: 'جراب موبايل',
    price: 300, qty: 1, stock: 20, reserved: 8, basePrice: 500,
    overrides: { saleSavings: 200, deliveryFee: 30, amountDue: 331 },
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-due-bad'))).data();
  assert.equal(order.amountDue, 331);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 9);
});

/* CUT-5 (checks reduction, 2026-11-27, owner-approved): the fee
 * check (orderFeeOk) is REMOVED entirely, so a deliveryFee !=
 * settings now PASSES the rules. This test's OLD verdict (denied)
 * is REPLACED by the new rule, not weakened: the rule itself
 * changed. Backstop: the owner's manual review — the fee is one
 * number per order, shown in admin next to his setting. The
 * client computes the fee exactly for honest orders. */
test('Pricing A: a deliveryFee != settings now PASSES the rules on an anonymous create (CUT-5 — fee check cut; owner review is the backstop)', async () => {
  const db = anonDb();
  // amountDue is consistent with the forged fee (300 + 40).
  await assertSucceeds(rawOrderBatch(db, {
    orderId: 'order-pricing-fee-bad', productId: 'prod-4', productName: 'جراب موبايل',
    price: 300, qty: 1, stock: 20, reserved: 9, basePrice: 500,
    overrides: { saleSavings: 200, deliveryFee: 40, amountDue: 340 },
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-fee-bad'))).data();
  assert.equal(order.deliveryFee, 40);
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 10);
});

test('Pricing A: an order carrying one new key without the other two is denied', async () => {
  const db = anonDb();
  await assertFails(rawOrderBatch(db, {
    orderId: 'order-pricing-partial', productId: 'prod-4', productName: 'جراب موبايل',
    price: 300, qty: 1, stock: 20, reserved: 5, basePrice: 500,
    overrides: { saleSavings: 200, amountDue: 330 },
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-pricing-partial'))).exists(), false);
});

test('Pricing A: a missing fee field means FREE on a storefront create (fee 0 passes, fee > 0 now passes — CUT-5; manual create still passes)', async () => {
  // Fee-default-free (fix round 2026-11-27, Mohamed's decision):
  // the settings doc carries NO deliveryFee field, so the expected
  // fee is 0. CUT-5 (checks reduction, 2026-11-27): the fee check
  // is REMOVED entirely, so a storefront order with deliveryFee >
  // 0 now PASSES too — this test's OLD verdict (fee > 0 denied)
  // is REPLACED by the new rule, not weakened: the rule itself
  // changed. Backstop: the owner's manual review. The storefront
  // success uses prod-5 (not prod-4) so the prod-4 reserved chain
  // the later audit-split test pins is untouched.
  // Clear the fee field from the settings doc (rules-disabled).
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'storeSettings', 'settings'), {});
  });
  // Step 3 fix: the restore MUST run in a finally. The old version
  // restored after the assertions — when the reserved assertion
  // threw (4 !== 6: test 50's 2-line order never reserved), the
  // restore never ran and settings stayed {} for the REST of the
  // suite, so every later anon new-money order failed orderFeeOk
  // (null != 30) — that is what killed tests 60/84 and the probes,
  // not the orders themselves. Reserved is 11 after this test: 2
  // from test 4 (bad-4 + bad-5, now passing after CUT-6/CUT-1) + 3
  // from the matrix (A/B/C) + 2 from test 50 (matrix D, 2-line) +
  // 1 saleSavings + 1 amountDue + 1 fee (all now passing after
  // CUT-4/6/5) + 1 manual. (The poison test is gone at P4 — CUT-8
  // replaced it with the bare-sum test, which denies and reserves
  // nothing.)
  try {
    const anon = anonDb();
    await assertSucceeds(placePricingOrderTx(anon, {
      orderId: 'order-pricing-nofee-sf',
      lines: [{ productId: 'prod-5', qty: 1, basePrice: null }],
      deliveryFee: 0,
    }));
    const sfOrder = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-nofee-sf'))).data();
    assert.equal(sfOrder.deliveryFee, 0);
    assert.equal(sfOrder.amountDue, 300);
    // CUT-5: a fee above the expected 0 now passes too — the fee
    // is no longer rules-checked.
    await assertSucceeds(placePricingOrderTx(anon, {
      orderId: 'order-pricing-nofee-sf-bad',
      lines: [{ productId: 'prod-5', qty: 1, basePrice: null }],
      deliveryFee: 30,
    }));
    const sfBad = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-nofee-sf-bad'))).data();
    assert.equal(sfBad.deliveryFee, 30);
    assert.equal(sfBad.amountDue, 330);
    // The manual path is client-asserted (fee split, decision D2):
    // no fee get, so the same order shape passes without a fee field.
    const admin = adminDb();
    await assertSucceeds(placePricingOrderTx(admin, {
      orderId: 'order-pricing-nofee-manual',
      lines: [{ productId: 'prod-4', qty: 1, basePrice: 500 }],
      deliveryFee: 30,
      source: 'admin_manual', createdBy: ADMIN_UID,
      actor: ADMIN_UID, actorName: 'Admin', operation: 'manual_order_create',
      movementSource: 'createManualOrder',
    }));
    const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-nofee-manual'))).data();
    assert.equal(order.deliveryFee, 30);
    assert.equal(order.amountDue, 330);
    assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 11);
  } finally {
    // Restore the fee field for the tests below, even on failure.
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'storeSettings', 'settings'), { deliveryFee: 30 });
    });
  }
});

/* D1 (fix round 2026-11-27): the free-delivery-threshold waiver
 * WAS enforced in the rules by orderFeeOk. CUT-5 (checks reduction,
 * 2026-11-27): the fee check is REMOVED, so the waiver is now
 * client-enforced only — the rules no longer deny on fee, and all
 * three tests below pass whatever fee the order carries. The tests
 * pin the new behaviour (a fee-0 order passes with or without the
 * threshold set) instead of the old denial. Settings are seeded
 * with fee 30 + threshold 500 and restored to fee 30 (no threshold)
 * in a finally, to keep the seed clean for the tests below — no
 * fee check reads it any more. prod-5 (price 300) is used so the
 * prod-4 reserved chain the later audit-split test pins is
 * untouched. */
test('Pricing A (D1): a threshold-waived order succeeds (fee 30, threshold 500, total >= 500, deliveryFee 0)', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'storeSettings', 'settings'), { deliveryFee: 30, freeDeliveryThreshold: 500 });
  });
  try {
    const db = anonDb();
    await assertSucceeds(placePricingOrderTx(db, {
      orderId: 'order-pricing-d1-waived',
      lines: [{ productId: 'prod-5', qty: 2, basePrice: null }],
      deliveryFee: 0,
    }));
    const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-d1-waived'))).data();
    assert.equal(order.total, 600);
    assert.equal(order.deliveryFee, 0);
    assert.equal(order.amountDue, 600);
  } finally {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'storeSettings', 'settings'), { deliveryFee: 30 });
    });
  }
});

/* CUT-5 (checks reduction, 2026-11-27, owner-approved): the fee
 * check is REMOVED, so a threshold-not-met order with fee 0 now
 * PASSES the rules — the waiver is client-enforced only. This
 * test's OLD verdict (denied) is REPLACED by the new rule, not
 * weakened: the rule itself changed. */
test('Pricing A (D1): a threshold-not-met order with fee 0 now PASSES the rules (CUT-5 — fee check cut; waiver is client-enforced only)', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'storeSettings', 'settings'), { deliveryFee: 30, freeDeliveryThreshold: 500 });
  });
  try {
    const db = anonDb();
    await assertSucceeds(placePricingOrderTx(db, {
      orderId: 'order-pricing-d1-notmet',
      lines: [{ productId: 'prod-5', qty: 1, basePrice: null }],
      deliveryFee: 0,
    }));
    const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-d1-notmet'))).data();
    assert.equal(order.deliveryFee, 0);
    assert.equal(order.amountDue, 300);
  } finally {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'storeSettings', 'settings'), { deliveryFee: 30 });
    });
  }
});

/* CUT-5 (checks reduction, 2026-11-27, owner-approved): the fee
 * check is REMOVED, so with no threshold set a fee-0 order now
 * PASSES too — the old "fee 0 denied" verdict is REPLACED by the
 * new rule, not weakened: the rule itself changed. */
test('Pricing A (D1): with no threshold set, the fee rule is gone (fee 30 passes, fee 0 now passes too — CUT-5)', async () => {
  // No settings change needed: the seed is { deliveryFee: 30 } with
  // no freeDeliveryThreshold — the D1 tests above restore exactly
  // that in their finally blocks.
  const db = anonDb();
  await assertSucceeds(placePricingOrderTx(db, {
    orderId: 'order-pricing-d1-nothreshold-ok',
    lines: [{ productId: 'prod-5', qty: 1, basePrice: null }],
    deliveryFee: 30,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-d1-nothreshold-ok'))).data();
  assert.equal(order.deliveryFee, 30);
  assert.equal(order.amountDue, 330);
  await assertSucceeds(placePricingOrderTx(db, {
    orderId: 'order-pricing-d1-nothreshold-bad',
    lines: [{ productId: 'prod-5', qty: 1, basePrice: null }],
    deliveryFee: 0,
  }));
  const bad = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-d1-nothreshold-bad'))).data();
  assert.equal(bad.deliveryFee, 0);
  assert.equal(bad.amountDue, 300);
});

test('Pricing A: an 8-line storefront order WITHOUT a code passes (no gets left on the order — CUT-2/3/5 cut the product, inventory and fee gets)', async () => {
  const db = anonDb();
  const lines = [];
  for (let n = 7; n <= 14; n++) lines.push({ productId: `prod-${n}`, qty: 1, basePrice: null });
  // Control for the 8-with-code denial above: the order itself
  // carries no gets any more (the audit getAfter left with the
  // audit-split, M1; CUT-2/3/5 cut the product, inventory and fee
  // gets) — only the per-line expression cost remains.
  await assertSucceeds(placePricingOrderTx(db, {
    orderId: 'order-pricing-sf-8-nocode',
    lines, deliveryFee: 30,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-sf-8-nocode'))).data();
  assert.equal(order.subtotal, 800);
  assert.equal(order.total, 800);
  assert.equal(order.amountDue, 830);
});

/* No-code rewrites of the deleted 7-line budget tests (old 61/63,
 * deleted with the discount code 2026-11-27): the multi-line
 * budget stays pinned after the code cases went away — a 7-line
 * order WITHOUT a code must still pass, on both the storefront
 * and the manual path. */
test('Pricing A: a 7-line storefront order WITHOUT a code passes', async () => {
  const db = anonDb();
  const lines = [];
  for (let n = 7; n <= 13; n++) lines.push({ productId: `prod-${n}`, qty: 1, basePrice: null });
  await assertSucceeds(placePricingOrderTx(db, {
    orderId: 'order-pricing-sf-7-nocode',
    lines, deliveryFee: 30,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-sf-7-nocode'))).data();
  assert.equal(order.subtotal, 700);
  assert.equal(order.total, 700);
  assert.equal(order.amountDue, 730);
});

test('Pricing A: a 7-line manual order WITHOUT a code passes', async () => {
  const admin = adminDb();
  const lines = [];
  for (let n = 7; n <= 13; n++) lines.push({ productId: `prod-${n}`, qty: 1, basePrice: null });
  await assertSucceeds(placePricingOrderTx(admin, {
    orderId: 'order-pricing-manual-7-nocode',
    lines, deliveryFee: 30,
    source: 'admin_manual', createdBy: ADMIN_UID,
    actor: ADMIN_UID, actorName: 'Admin', operation: 'manual_order_create',
    movementSource: 'createManualOrder',
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-pricing-manual-7-nocode'))).data();
  assert.equal(order.subtotal, 700);
  assert.equal(order.total, 700);
  assert.equal(order.amountDue, 730);
});

/* Audit-split (M1 2026-11-27, approved): the order rule no longer
 * verifies the audit entry, so a deficient audit entry NO LONGER
 * denies the order — this test's old denial verdict is gone by
 * design, and it now pins the new behaviour instead: the order
 * creates, the (deficient) audit entry is still written
 * post-commit, and the reservation lands. The orphan-order repair
 * is the backstop for an audit entry that never lands at all. */
test('Pricing A: an order audit that does NOT cover the money fields no longer denies the order (audit-split)', async () => {
  const db = anonDb();
  const base = {
    productId: 'prod-4', productName: 'جراب موبايل',
    price: 300, qty: 1, stock: 20, reserved: 11, basePrice: 500,
    overrides: { saleSavings: 200, deliveryFee: 30, amountDue: 330 },
  };
  // Audit lists status/total/saleSavings/amountDue/items but not deliveryFee.
  await assertSucceeds(rawOrderBatch(db, { ...base, orderId: 'order-pricing-audit-1', auditOmit: ['deliveryFee'] }));
  // Audit lists the money fields but not 'items' — the line carries
  // a base price, so the audit must cover 'items' too (old rule).
  // Checks-reduction probe (P4, 2026-11-27): audit-2 must use
  // reserved 12, not the shared base 11 — after audit-1 the stored
  // reserved IS 12, so a second write of 11+1 = 12 fails
  // `reserved strictly increases` (12 > 12 is false) and the batch
  // is denied. Final reserved is 13.
  await assertSucceeds(rawOrderBatch(db, { ...base, reserved: 12, orderId: 'order-pricing-audit-2', auditOmit: ['items'] }));
  for (const id of ['order-pricing-audit-1', 'order-pricing-audit-2']) {
    assert.equal((await getDoc(doc(adminDb(), 'orders', id))).exists(), true);
  }
  assert.equal((await getDoc(doc(adminDb(), 'inventory', 'prod-4'))).data().reserved, 13);
});

/* ---------- Pricing Phase A: attempt-doc shape check (§11 / M21) ---------- */

test('Pricing A: a valid attempt create + failure-field update passes', async () => {
  const db = anonDb();
  await assertSucceeds(setDoc(doc(db, 'analytics', 'attempts', 'items', 'att-pricing-1'), {
    startedAt: serverTimestamp(), ordered: false,
  }));
  await assertSucceeds(updateDoc(doc(db, 'analytics', 'attempts', 'items', 'att-pricing-1'), {
    contactName: 'اختبار', contactPhone: '01012345678', contactAddress: 'القاهرة',
    errorCode: 'PRICE_CHANGED',
    seenPrices: { 'prod-4': 300 }, seenBasePrices: { 'prod-4': 500 },
    seenTotal: 330, seenDeliveryFee: 30, clientOrderId: 'order-pricing-A',
  }));
  const data = (await getDoc(doc(adminDb(), 'analytics', 'attempts', 'items', 'att-pricing-1'))).data();
  assert.equal(data.errorCode, 'PRICE_CHANGED');
  assert.equal(data.seenPrices['prod-4'], 300);
  assert.equal(data.seenDeliveryFee, 30);
  assert.equal(data.clientOrderId, 'order-pricing-A');
});

test('Pricing A: an attempt failure update with FEE_UNSET + current values passes', async () => {
  // Phase C correction: the storefront throws FEE_UNSET when the fee
  // is missing, and recordAttemptFailure writes the current database
  // prices/fee alongside it — all four must be allowed, or that one
  // failure update is denied (silently, best-effort).
  const db = anonDb();
  await assertSucceeds(setDoc(doc(db, 'analytics', 'attempts', 'items', 'att-pricing-2'), {
    startedAt: serverTimestamp(), ordered: false,
  }));
  await assertSucceeds(updateDoc(doc(db, 'analytics', 'attempts', 'items', 'att-pricing-2'), {
    errorCode: 'FEE_UNSET',
    seenPrices: null, seenBasePrices: null, seenDeliveryFee: null,
    currentPrices: { 'prod-4': 300 }, currentBasePrices: { 'prod-4': 500 },
    currentFee: 30, clientOrderId: 'order-pricing-nofee',
  }));
  const data = (await getDoc(doc(adminDb(), 'analytics', 'attempts', 'items', 'att-pricing-2'))).data();
  assert.equal(data.errorCode, 'FEE_UNSET');
  assert.equal(data.currentPrices['prod-4'], 300);
  assert.equal(data.currentBasePrices['prod-4'], 500);
  assert.equal(data.currentFee, 30);
});

test('Pricing A: an attempt create with a BAD errorCode is denied', async () => {
  const db = anonDb();
  await assertFails(setDoc(doc(db, 'analytics', 'attempts', 'items', 'att-pricing-bad-code'), {
    startedAt: serverTimestamp(), ordered: false, errorCode: 'BOGUS_CODE',
  }));
  assert.equal((await getDoc(doc(adminDb(), 'analytics', 'attempts', 'items', 'att-pricing-bad-code'))).exists(), false);
});

test('Pricing A: an attempt create with an EXTRA field is denied', async () => {
  const db = anonDb();
  await assertFails(setDoc(doc(db, 'analytics', 'attempts', 'items', 'att-pricing-extra'), {
    startedAt: serverTimestamp(), ordered: false, fabricated: true,
  }));
  assert.equal((await getDoc(doc(adminDb(), 'analytics', 'attempts', 'items', 'att-pricing-extra'))).exists(), false);
});

test('Pricing A: an attempt create WITHOUT ordered is denied', async () => {
  const db = anonDb();
  await assertFails(setDoc(doc(db, 'analytics', 'attempts', 'items', 'att-pricing-no-ordered'), {
    startedAt: serverTimestamp(),
  }));
  assert.equal((await getDoc(doc(adminDb(), 'analytics', 'attempts', 'items', 'att-pricing-no-ordered'))).exists(), false);
});

test('Pricing A: an attempt update with a NON-MAP seenPrices is denied', async () => {
  const db = anonDb();
  await assertFails(updateDoc(doc(db, 'analytics', 'attempts', 'items', 'att-pricing-1'), {
    seenPrices: 'not-a-map',
  }));
  const data = (await getDoc(doc(adminDb(), 'analytics', 'attempts', 'items', 'att-pricing-1'))).data();
  assert.equal(data.seenPrices['prod-4'], 300);
});

/* ---------- Idempotency probe (rules-header verification) ----------
 * The header comment claims a retry AFTER a successful commit is
 * denied at the probe (anonymous get of an existing order). This
 * test pins the actual rule: the same get inside a transaction is
 * denied too, so placeOrderTx's "return the existing order" branch
 * is unreachable for anonymous retries — the header is correct. */
test('Pricing A: an anonymous transaction read of an EXISTING order is denied', async () => {
  const db = anonDb();
  await assertFails(runTransaction(db, async (tx) => {
    await tx.get(doc(db, 'orders', 'order-pricing-A'));
  }));
  // Control: the probe of a NON-EXISTENT id still works in a transaction.
  await assertSucceeds(runTransaction(db, async (tx) => {
    const snap = await tx.get(doc(db, 'orders', 'order-pricing-nope'));
    assert.equal(snap.exists(), false);
  }));
});

/* ---------- Incomplete orders + journey tracking (2026-11-27) ----
 * Checkout drafts, journey summaries, governorate list + deletion
 * config, exit/footer feedback sources, and the out-of-stock
 * per-line availability guard on orders. Canonical schemas:
 * docs/incomplete-orders-schema.md. */

function validDraft(id, overrides = {}) {
  return {
    sessionId: id, sessionToken: `tok-${id}`,
    name: 'أحمد', phone: '01001234567', phone2: null,
    governorate: null, detailedAddress: null,
    address: 'القاهرة — شارع النيل 5',
    cart: [{ productId: 'prod-1', qty: 1, priceAtDraft: 500, availability: 'ok', availableQty: 5 }],
    status: 'new', completeness: 75,
    orderId: null, mootOrderId: null,
    lastSyncAt: serverTimestamp(), createdAt: serverTimestamp(),
    schemaVersion: 1,
    ...overrides,
  };
}

function validJourney(id, overrides = {}) {
  return {
    sessionId: id, draftId: null, orderId: null,
    startedAt: serverTimestamp(), totalSecondsBand: '10-60s',
    products: [{ productId: 'prod-1', dwellBand: '10-60s', actions: ['view', 'add'] }],
    overflowCount: 0, updatedAt: serverTimestamp(), schemaVersion: 1,
    ...overrides,
  };
}

test('Incomplete orders: anonymous draft create with a valid token succeeds, admin can read it', async () => {
  const db = anonDb();
  await assertSucceeds(setDoc(doc(db, 'checkoutDrafts', 'draft-1'), validDraft('draft-1')));
  const snap = await getDoc(doc(adminDb(), 'checkoutDrafts', 'draft-1'));
  assert.equal(snap.exists(), true);
  assert.equal(snap.data().status, 'new');
  assert.equal(snap.data().phone, '01001234567');
});

test('Incomplete orders: anonymous draft create without a token fails', async () => {
  const db = anonDb();
  await assertFails(setDoc(doc(db, 'checkoutDrafts', 'draft-no-token'),
    validDraft('draft-no-token', { sessionToken: '' })));
});

test('Incomplete orders: anonymous draft create with a non-new status fails', async () => {
  const db = anonDb();
  await assertFails(setDoc(doc(db, 'checkoutDrafts', 'draft-bad-status'),
    validDraft('draft-bad-status', { status: 'contacted' })));
});

test('Incomplete orders: anonymous draft create with an invalid phone fails', async () => {
  const db = anonDb();
  await assertFails(setDoc(doc(db, 'checkoutDrafts', 'draft-bad-phone'),
    validDraft('draft-bad-phone', { phone: '01901234567' })));
  await assertFails(setDoc(doc(db, 'checkoutDrafts', 'draft-bad-phone2'),
    validDraft('draft-bad-phone2', { phone2: '12345' })));
});

test('Incomplete orders: anonymous draft update with the right token succeeds, wrong token fails', async () => {
  const db = anonDb();
  await assertSucceeds(setDoc(doc(db, 'checkoutDrafts', 'draft-2'), validDraft('draft-2')));
  await assertSucceeds(updateDoc(doc(db, 'checkoutDrafts', 'draft-2'), { name: 'أحمد محمد' }));
  const snap = await getDoc(doc(adminDb(), 'checkoutDrafts', 'draft-2'));
  assert.equal(snap.data().name, 'أحمد محمد');
  // A different token may not touch the draft at all.
  await assertFails(updateDoc(doc(db, 'checkoutDrafts', 'draft-2'), {
    name: 'متطفل', sessionToken: 'tok-someone-else',
  }));
  const after = await getDoc(doc(adminDb(), 'checkoutDrafts', 'draft-2'));
  assert.equal(after.data().name, 'أحمد محمد');
});

test('Incomplete orders: anonymous draft update may not change the token or the admin-owned fields', async () => {
  const db = anonDb();
  await assertSucceeds(setDoc(doc(db, 'checkoutDrafts', 'draft-3'), validDraft('draft-3')));
  await assertFails(updateDoc(doc(db, 'checkoutDrafts', 'draft-3'), { sessionToken: 'tok-new' }));
  await assertFails(updateDoc(doc(db, 'checkoutDrafts', 'draft-3'), { status: 'contacted' }));
  await assertFails(updateDoc(doc(db, 'checkoutDrafts', 'draft-3'), { orderId: 'order-x' }));
  await assertFails(updateDoc(doc(db, 'checkoutDrafts', 'draft-3'), { mootOrderId: 'order-y' }));
  const snap = await getDoc(doc(adminDb(), 'checkoutDrafts', 'draft-3'));
  assert.equal(snap.data().sessionToken, 'tok-draft-3');
  assert.equal(snap.data().status, 'new');
});

test('Incomplete orders: anonymous draft read and list are denied, admin read/list succeed', async () => {
  const db = anonDb();
  await assertFails(getDoc(doc(db, 'checkoutDrafts', 'draft-1')));
  await assertFails(getDocs(collection(db, 'checkoutDrafts')));
  const list = await getDocs(collection(adminDb(), 'checkoutDrafts'));
  assert.ok(list.docs.some((d) => d.id === 'draft-1'));
});

test('Incomplete orders: admin may update the status and delete with an audit', async () => {
  await assertSucceeds(setDoc(doc(anonDb(), 'checkoutDrafts', 'draft-4'), validDraft('draft-4')));
  await assertSucceeds(updateDoc(doc(adminDb(), 'checkoutDrafts', 'draft-4'), { status: 'contacted' }));
  const snap = await getDoc(doc(adminDb(), 'checkoutDrafts', 'draft-4'));
  assert.equal(snap.data().status, 'contacted');
  await assertSucceeds(deleteWithAudit(adminDb(), ADMIN_UID, 'checkoutDrafts', 'draft-4'));
  assert.equal((await getDoc(doc(adminDb(), 'checkoutDrafts', 'draft-4'))).exists(), false);
});

test('Journey: anonymous summary create succeeds; 21 entries and an invalid dwell band fail', async () => {
  const db = anonDb();
  await assertSucceeds(setDoc(doc(db, 'journeySummaries', 'journey-1'), validJourney('journey-1')));
  const tooMany = Array.from({ length: 21 }, (_, i) => ({
    productId: `prod-${i}`, dwellBand: '10-60s', actions: ['view'],
  }));
  await assertFails(setDoc(doc(db, 'journeySummaries', 'journey-many'),
    validJourney('journey-many', { products: tooMany })));
  await assertFails(setDoc(doc(db, 'journeySummaries', 'journey-bad-band'),
    validJourney('journey-bad-band', {
      products: [{ productId: 'prod-1', dwellBand: '5s', actions: ['view'] }],
    })));
});

test('Journey: anonymous update keeps the session id, admin read succeeds', async () => {
  const db = anonDb();
  await assertSucceeds(setDoc(doc(db, 'journeySummaries', 'journey-2'), validJourney('journey-2')));
  await assertSucceeds(updateDoc(doc(db, 'journeySummaries', 'journey-2'), { overflowCount: 2 }));
  await assertFails(updateDoc(doc(db, 'journeySummaries', 'journey-2'), { sessionId: 'other-session' }));
  await assertFails(getDoc(doc(db, 'journeySummaries', 'journey-2')));
  const snap = await getDoc(doc(adminDb(), 'journeySummaries', 'journey-2'));
  assert.equal(snap.data().overflowCount, 2);
});

test('Feedback: exit-feedback and footer-feedback may be anonymous (no name/phone); an unknown source fails', async () => {
  const db = anonDb();
  await assertSucceeds(setDoc(doc(collection(db, 'feedback')), {
    name: '', email: '', phone: '',
    message: 'خرجت من المتجر قبل ما أكمل الطلب',
    source: 'exit-feedback', createdAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(doc(collection(db, 'feedback')), {
    name: '', email: '', phone: '',
    message: 'ملاحظة من رابط التذييل في أسفل الصفحة',
    source: 'footer-feedback', createdAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(collection(db, 'feedback')), {
    name: 'أحمد', email: '', phone: '01001234567',
    message: 'رسالة بمصدر غير معروف تماماً',
    source: 'carrier-pigeon', createdAt: serverTimestamp(),
  }));
});

test('Governorates: public read succeeds, anonymous write fails, admin write is shape-checked', async () => {
  const snap = await getDoc(doc(anonDb(), 'storeSettings', 'governorates'));
  assert.equal(snap.exists(), true);
  assert.equal(snap.data().entries.length, 2);
  await assertFails(setDoc(doc(anonDb(), 'storeSettings', 'governorates'), {
    entries: [{ id: 'cairo', name: 'القاهرة', active: true }],
    updatedAt: serverTimestamp(), operationId: 'anon-gov',
  }));
  const entries27 = Array.from({ length: 27 }, (_, i) => ({
    id: `gov-${i}`, name: `محافظة ${i}`, active: i % 2 === 0,
  }));
  await assertSucceeds(auditedSet(adminDb(), ADMIN_UID, {
    collection: 'storeSettings', docId: 'governorates',
    data: { entries: entries27 }, operation: 'update',
  }));
  const entries28 = Array.from({ length: 28 }, (_, i) => ({
    id: `gov-${i}`, name: `محافظة ${i}`, active: true,
  }));
  await assertFails(auditedSet(adminDb(), ADMIN_UID, {
    collection: 'storeSettings', docId: 'governorates',
    data: { entries: entries28 }, operation: 'update',
  }));
  const after = await getDoc(doc(adminDb(), 'storeSettings', 'governorates'));
  assert.equal(after.data().entries.length, 27);
});

test('Deletion config: autoDeleteDays must be an int 0–365', async () => {
  await assertFails(auditedSet(adminDb(), ADMIN_UID, {
    collection: 'storeSettings', docId: 'deletion',
    data: { autoDeleteDays: 400 }, operation: 'create',
  }));
  await assertSucceeds(auditedSet(adminDb(), ADMIN_UID, {
    collection: 'storeSettings', docId: 'deletion',
    data: { autoDeleteDays: 30 }, operation: 'create',
  }));
  const snap = await getDoc(doc(adminDb(), 'storeSettings', 'deletion'));
  assert.equal(snap.data().autoDeleteDays, 30);
});

/* CUT-3 (checks reduction, 2026-11-27, owner-approved): the per-line
 * inventory get is REMOVED, so a 1-line order for more than stock
 * minus reserved now PASSES the rules when the batch carries NO
 * reserve write — nothing checks availability on the order itself.
 * This test's OLD verdict (denied by the order rule's own
 * availability guard) is REPLACED by the new rule, not weakened:
 * the rule itself changed. Backstop: the RESERVE rule — when the
 * batch DOES carry reserve writes (every real order, via the
 * client transaction), the reserve write for more than available
 * stock is denied by `reserved <= stock`, so the over-quantity
 * order still fails. The companion "exactly the available quantity
 * succeeds" test is unchanged. */
test('Out-of-stock: a 1-line order for more than stock minus reserved now PASSES the rules without a reserve write (CUT-3 — availability guard cut; reserve rule is the backstop)', async () => {
  const db = anonDb();
  // prod-oos-1: stock 2, reserved 0 — qty 3, no reserve write in
  // the batch, so nothing checks availability on the order itself.
  await assertSucceeds(rawOrderBatch(db, {
    orderId: 'order-oos-fail', productId: 'prod-oos-1', productName: 'منتج نفاد',
    price: 100, qty: 3, stock: 2, reserved: 0, skipInventory: true,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-oos-fail'))).data();
  assert.equal(order.total, 300);
});

test('Out-of-stock: a 1-line order for exactly the available quantity succeeds', async () => {
  const db = anonDb();
  await assertSucceeds(rawOrderBatch(db, {
    orderId: 'order-oos-ok', productId: 'prod-oos-1', productName: 'منتج نفاد',
    price: 100, qty: 2, stock: 2, reserved: 0, skipInventory: true,
  }));
  const snap = await getDoc(doc(adminDb(), 'orders', 'order-oos-ok'));
  assert.equal(snap.exists(), true);
  assert.equal(snap.data().total, 200);
});

test('Out-of-stock: a 4-line order with an over-stock line is NOT denied by the rules guard (guard skips >3 lines)', async () => {
  const db = anonDb();
  // prod-oos-1: stock 2, reserved 0 — qty 3 fails the guard on a
  // ≤3-line order (see 'order-oos-fail' above). With 4 lines the
  // guard is skipped: orderAvailabilityOk passes on size > 3 without
  // the per-line inventory gets, because a second get per line would
  // blow the 10-get budget and deny legitimate 4+-line orders
  // (firestore.rules orderAvailabilityOk + the budget note above it).
  // The client transaction's stock re-check + the inventory
  // reserved <= stock rule are the guards for these orders; this
  // batch writes no reserve, so the order create must succeed —
  // proving the >3-line skip, not just the absence of a denial.
  await assertSucceeds(rawOrderBatch(db, {
    orderId: 'order-oos-skip-4',
    lines: [
      { productId: 'prod-7', productName: 'منتج 7', price: 100, qty: 1 },
      { productId: 'prod-8', productName: 'منتج 8', price: 100, qty: 1 },
      { productId: 'prod-9', productName: 'منتج 9', price: 100, qty: 1 },
      { productId: 'prod-oos-1', productName: 'منتج نفاد', price: 100, qty: 3 },
    ],
    skipInventory: true,
  }));
  const snap = await getDoc(doc(adminDb(), 'orders', 'order-oos-skip-4'));
  assert.equal(snap.exists(), true);
  assert.equal(snap.data().items.length, 4);
  assert.equal(snap.data().total, 600);
});

test('Out-of-stock: the old-shape order still succeeds, and so does the new-money shape', async () => {
  const db = anonDb();
  await assertSucceeds(rawOrderBatch(db, {
    orderId: 'order-oos-old', productId: 'prod-oos-1', productName: 'منتج نفاد',
    price: 100, qty: 1, stock: 2, reserved: 0,
  }));
  await assertSucceeds(placePricingOrderTx(db, {
    orderId: 'order-oos-new',
    lines: [{ productId: 'prod-oos-1', qty: 1, basePrice: null }],
    deliveryFee: 30,
  }));
  const snap = await getDoc(doc(adminDb(), 'orders', 'order-oos-new'));
  assert.equal(snap.data().deliveryFee, 30);
  assert.equal(snap.data().amountDue, 130);
});

/* ---------- Templates bundle model (2026-11-27, spec entries 10/20)
 * EMULATOR-GATED like the rest of this file (see the header): the
 * Firestore emulator cannot run in this sandbox (Java loopback is
 * blocked), so these cases are WRITTEN, syntax-checked with
 * `node --check`, and NOT executed here — run them in CI / on a
 * machine with the emulator before deploying the rules.
 *
 * NOTE on the old swap expectation: no test in this file ever asserted
 * the previousTemplateId-swap rollback (the swap lived only in the
 * admin apps' rollbackTemplate). There is nothing to delete here; the
 * stack-walk behaviour is pinned by the rollback test below instead.
 *
 * State flow inside this section (tests run in file order, sharing the
 * seeded pointer + registry docs): reads -> boutique create + status
 * machine -> gallery approval-freeze (restored to active afterwards)
 * -> classic pin -> pointer denials -> pointer/rollback sequence ->
 * retired-rollback -> activation history -> previews -> homepage
 * endDate -> feedback extras -> orders templateId. */

const TPL_HASH_A = 'a'.repeat(64);
const TPL_HASH_B = 'b'.repeat(64);
const TPL_HASH_C = 'c'.repeat(64);
const TPL_HASH_D = 'd'.repeat(64);

/* A valid new-shape registry doc for `id` (approval included, so the
 * doc can go approved/active). */
function templateDoc(id, { nameAr, nameEn, hash, status, approval = true }) {
  const doc = {
    id, nameAr, nameEn,
    version: '1.0.0', shellMinVersion: '1.0.0', bundleHash: hash,
    status,
  };
  if (approval) {
    doc.approval = {
      approver: ADMIN_UID, timestamp: serverTimestamp(),
      shellVersion: '1.0.0', bundleHash: hash,
    };
  }
  return doc;
}

/* Write a template doc the way the admin app does (audited batch;
 * `status` is sensitive, so it is recorded in the audit entry). */
async function writeTemplate(db, id, data) {
  const sensitive = ('status' in data) ? { status: data.status } : {};
  return auditedSet(db, ADMIN_UID, {
    collection: 'templates', docId: id, data,
    operation: 'template_status', sensitive,
  });
}

function historyEntry(templateId, bundleHash) {
  return {
    templateId, bundleVersion: '1.0.0', bundleHash,
    at: Timestamp.now(), by: ADMIN_UID,
  };
}

function pointerData(templateId, bundleHash, previousTemplateId, history, extra = {}) {
  return {
    templateId, bundleVersion: '1.0.0', bundleHash,
    previousTemplateId, history, ...extra,
  };
}

/* Write the pointer the way the admin app does (audited batch). The
 * caller asserts success/failure — this helper only builds the write. */
async function writePointer(db, templateId, bundleHash, previousTemplateId, history, extra = {}) {
  return auditedSet(db, ADMIN_UID, {
    collection: 'storeSettings', docId: 'activeTemplate',
    data: pointerData(templateId, bundleHash, previousTemplateId, history, extra),
    operation: 'template_activate',
  });
}

async function readPointer() {
  return (await getDoc(doc(adminDb(), 'storeSettings', 'activeTemplate'))).data();
}

async function templateHash(id) {
  return (await getDoc(doc(adminDb(), 'templates', id))).data().bundleHash;
}

/* Bring an approved template to active (no-op when already active). */
async function ensureTemplateActive(db, id) {
  const snap = await getDoc(doc(adminDb(), 'templates', id));
  if (snap.data().status !== 'active') {
    assert.equal(snap.data().status, 'approved');
    await assertSucceeds(writeTemplate(db, id, { status: 'active' }));
  }
}

test('Templates (entry 20): anonymous reads an active registry doc, never a draft', async () => {
  const db = anonDb();
  await assertSucceeds(getDoc(doc(db, 'templates', 'classic')));
  await assertFails(getDoc(doc(db, 'templates', 'scroll')));
  await assertFails(getDocs(collection(db, 'templates')));
});

test('Templates (entry 20): registry create with a non-canonical status is denied', async () => {
  const db = adminDb();
  // 'boutique' is the one unseeded id: create it as 'validating', then
  // as 'awaiting-approval' — both are denied by the six-state enum.
  for (const badStatus of ['validating', 'awaiting-approval']) {
    await assertFails(writeTemplate(db, 'boutique', templateDoc(
      'boutique', { nameAr: 'الدكان', nameEn: 'Warm Boutique', hash: TPL_HASH_D, status: badStatus },
    )));
    assert.equal((await getDoc(doc(adminDb(), 'templates', 'boutique'))).exists(), false);
  }
  // The same doc as a draft creates fine.
  await assertSucceeds(writeTemplate(db, 'boutique', templateDoc(
    'boutique', { nameAr: 'الدكان', nameEn: 'Warm Boutique', hash: TPL_HASH_D, status: 'draft', approval: false },
  )));
  assert.equal((await getDoc(doc(adminDb(), 'templates', 'boutique'))).data().status, 'draft');
});

test('Templates (entry 20): status machine — draft→preview→approved→active→retired, skips denied', async () => {
  const db = adminDb();
  // boutique is a draft now (previous test). Skipping steps is denied.
  await assertFails(writeTemplate(db, 'boutique', { status: 'approved' }));
  await assertFails(writeTemplate(db, 'boutique', { status: 'active' }));
  // draft → preview passes.
  await assertSucceeds(writeTemplate(db, 'boutique', { status: 'preview' }));
  // preview → active is a skip (must be approved first) — denied.
  await assertFails(writeTemplate(db, 'boutique', { status: 'active' }));
  // preview → approved needs the approval record in the same write.
  await assertFails(writeTemplate(db, 'boutique', { status: 'approved' }));
  await assertSucceeds(writeTemplate(db, 'boutique', {
    status: 'approved',
    approval: { approver: ADMIN_UID, timestamp: serverTimestamp(), shellVersion: '1.0.0', bundleHash: TPL_HASH_D },
  }));
  // approved → active passes; active → draft (un-activating) is denied.
  await assertSucceeds(writeTemplate(db, 'boutique', { status: 'active' }));
  await assertFails(writeTemplate(db, 'boutique', { status: 'draft' }));
  await assertFails(writeTemplate(db, 'boutique', { status: 'preview' }));
  // active → retired passes; retired is terminal.
  await assertSucceeds(writeTemplate(db, 'boutique', { status: 'retired' }));
  await assertFails(writeTemplate(db, 'boutique', { status: 'draft' }));
  await assertFails(writeTemplate(db, 'boutique', { status: 'active' }));
});

test('Templates (entry 20): approval freezes the hash — changed hash with kept approval denied; re-approval path passes', async () => {
  const db = adminDb();
  // gallery is approved with approval.bundleHash == TPL_HASH_B.
  await assertFails(writeTemplate(db, 'gallery', { bundleHash: TPL_HASH_D }));
  await assertFails(writeTemplate(db, 'gallery', { bundleHash: TPL_HASH_D, status: 'draft' }));
  // The re-approval path: new hash + drop to draft + approval removed.
  await assertSucceeds(writeTemplate(db, 'gallery', {
    bundleHash: TPL_HASH_D, status: 'draft', approval: deleteField(),
  }));
  const after = (await getDoc(doc(adminDb(), 'templates', 'gallery'))).data();
  assert.equal(after.bundleHash, TPL_HASH_D);
  assert.equal(after.status, 'draft');
  assert.equal(after.approval, undefined);
  // ... and back up the machine with a fresh approval for the new hash,
  // so the later pointer tests find gallery active.
  await assertSucceeds(writeTemplate(db, 'gallery', { status: 'preview' }));
  await assertSucceeds(writeTemplate(db, 'gallery', {
    status: 'approved',
    approval: { approver: ADMIN_UID, timestamp: serverTimestamp(), shellVersion: '1.0.0', bundleHash: TPL_HASH_D },
  }));
  await assertSucceeds(writeTemplate(db, 'gallery', { status: 'active' }));
});

test('Templates (entry 20): approval accepts the spec\'s \'timestamp\' key; carrying both \'timestamp\' and \'at\' is denied', async () => {
  const db = adminDb();
  // What this test actually asserts: a 'timestamp'-only approval
  // succeeds, and carrying BOTH keys at once is denied. The
  // 'at'-only approval acceptance is NOT asserted here — it is
  // untested, and per the P1 probe it cannot pass in the emulator.
  // Do NOT add an 'at'-only acceptance case to this test. (The old
  // name over-claimed 'at' acceptance; renamed 2026-11-27.)
  await assertSucceeds(writeTemplate(db, 'gallery', {
    status: 'approved',
    approval: { approver: ADMIN_UID, timestamp: Timestamp.now(), shellVersion: '1.0.0', bundleHash: TPL_HASH_D },
  }));
  await assertFails(writeTemplate(db, 'gallery', {
    status: 'approved',
    approval: { approver: ADMIN_UID, at: serverTimestamp(), timestamp: serverTimestamp(), shellVersion: '1.0.0', bundleHash: TPL_HASH_D },
  }));
  // Back to active with the spec-spelled approval, as the later pointer
  // tests expect gallery active with a valid approval.
  await assertSucceeds(writeTemplate(db, 'gallery', {
    status: 'active',
    approval: { approver: ADMIN_UID, timestamp: serverTimestamp(), shellVersion: '1.0.0', bundleHash: TPL_HASH_D },
  }));
});

/* D3 (fix round 2026-11-27): templateShapeOk used to exclude the
 * `validation` report key, so the admin apps' runValidation writes
 * were denied (silently swallowed in try/catch). The report is now
 * allowed with a shape pin: keys exactly {passed, checks, at},
 * passed a bool, checks a list. This mirrors runValidation on a
 * FAILED gateway (report only, no status change), so `scroll`
 * stays a draft for the later pointer tests. The `at` value here
 * is a Timestamp (the Flutter spelling); the PC app writes an ISO
 * string for `at` and the rules deliberately do not pin its type
 * — see firestore.rules validationOk. */
test('Templates (D3): a template update writing the validation report succeeds', async () => {
  const db = adminDb();
  await assertSucceeds(writeTemplate(db, 'scroll', {
    validation: { passed: false, checks: ['bundle.fetch'], at: serverTimestamp() },
  }));
  const after = (await getDoc(doc(adminDb(), 'templates', 'scroll'))).data();
  assert.equal(after.status, 'draft');
  assert.equal(after.validation.passed, false);
  assert.deepEqual(after.validation.checks, ['bundle.fetch']);
});

test('Templates (entry 20): active → approved passes — the previous live template returns to standby with its approval kept', async () => {
  const db = adminDb();
  // gallery is active now (previous tests). The activation flow writes
  // the outgoing template back to approved in the same batch as the
  // pointer flip (entry 12) — the status machine must allow it.
  await assertSucceeds(writeTemplate(db, 'gallery', { status: 'approved' }));
  assert.equal((await getDoc(doc(adminDb(), 'templates', 'gallery'))).data().status, 'approved');
  await assertSucceeds(writeTemplate(db, 'gallery', { status: 'active' }));
});

test('Templates (entry 20): classic can never be deleted or retired', async () => {
  const db = adminDb();
  await assertFails(deleteWithAudit(db, ADMIN_UID, 'templates', 'classic'));
  assert.equal((await getDoc(doc(adminDb(), 'templates', 'classic'))).exists(), true);
  await assertFails(writeTemplate(db, 'classic', { status: 'retired' }));
  assert.equal((await getDoc(doc(adminDb(), 'templates', 'classic'))).data().status, 'active');
});

test('Templates (entry 20): pointer write to a non-active template is denied', async () => {
  const db = adminDb();
  const ptr = await readPointer();
  const base = [...ptr.history];
  // scroll is a draft; speclab is retired — neither may be pointed at.
  for (const target of ['scroll', 'speclab']) {
    const hash = await templateHash(target);
    await assertFails(writePointer(db, target, hash, ptr.templateId,
      [...base, historyEntry(target, hash)]));
  }
  assert.equal((await readPointer()).templateId, ptr.templateId);
});

test('Templates (entry 20): pointer write without bundleVersion/bundleHash is denied', async () => {
  const db = adminDb();
  // The pointer must be deleted first: a merge-write would keep the old
  // bundleVersion/bundleHash, so "missing" can only be tested on create.
  await assertSucceeds(deleteWithAudit(db, ADMIN_UID, 'storeSettings', 'activeTemplate'));
  const noVersion = pointerData('classic', TPL_HASH_C, 'classic',
    [historyEntry('classic', TPL_HASH_C)]);
  delete noVersion.bundleVersion;
  await assertFails(auditedSet(db, ADMIN_UID, {
    collection: 'storeSettings', docId: 'activeTemplate',
    data: noVersion, operation: 'template_activate',
  }));
  const noHash = pointerData('classic', TPL_HASH_C, 'classic',
    [historyEntry('classic', TPL_HASH_C)]);
  delete noHash.bundleHash;
  await assertFails(auditedSet(db, ADMIN_UID, {
    collection: 'storeSettings', docId: 'activeTemplate',
    data: noHash, operation: 'template_activate',
  }));
  // ... and the valid pointer recreates fine (the rollback test below
  // starts from this classic pointer).
  await assertSucceeds(writePointer(db, 'classic', TPL_HASH_C, 'classic',
    [historyEntry('classic', TPL_HASH_C)]));
  assert.equal((await readPointer()).templateId, 'classic');
});

test('Templates (entry 20): activation appends to the history stack; rollback restores the second-last entry; double-rollback walks backwards (no swap)', async () => {
  const db = adminDb();
  await ensureTemplateActive(db, 'bazaar');
  await ensureTemplateActive(db, 'gallery');
  const hashBazaar = await templateHash('bazaar');
  const hashGallery = await templateHash('gallery');
  // Start from classic (reset if a previous test left another live id).
  let ptr = await readPointer();
  if (ptr.templateId !== 'classic') {
    await assertSucceeds(writePointer(db, 'classic', TPL_HASH_C, ptr.templateId,
      [...ptr.history, historyEntry('classic', TPL_HASH_C)]));
    ptr = await readPointer();
  }
  assert.equal(ptr.templateId, 'classic');
  const n0 = ptr.history.length;
  // Activate bazaar: previousTemplateId records classic, history grows by 1.
  // The admin app also stamps activatedBy/activatedAt on the pointer
  // (entry 12) — allowed, never required — so this write carries them.
  await assertSucceeds(writePointer(db, 'bazaar', hashBazaar, 'classic',
    [...ptr.history, historyEntry('bazaar', hashBazaar)],
    { activatedBy: ADMIN_UID, activatedAt: serverTimestamp() }));
  ptr = await readPointer();
  assert.equal(ptr.templateId, 'bazaar');
  assert.equal(ptr.previousTemplateId, 'classic');
  assert.equal(ptr.activatedBy, ADMIN_UID);
  assert.equal(ptr.history.length, n0 + 1);
  assert.equal(ptr.history[ptr.history.length - 1].templateId, 'bazaar');
  // Activate gallery: history [.., classic, bazaar, gallery].
  await assertSucceeds(writePointer(db, 'gallery', hashGallery, 'bazaar',
    [...ptr.history, historyEntry('gallery', hashGallery)]));
  ptr = await readPointer();
  assert.equal(ptr.templateId, 'gallery');
  assert.equal(ptr.previousTemplateId, 'bazaar');
  assert.equal(ptr.history.length, n0 + 2);
  // Rollback restores the second-last entry (bazaar) — NOT a swap of
  // previousTemplateId: it appends a new entry, so the stack becomes
  // [.., classic, bazaar, gallery, bazaar].
  await assertSucceeds(writePointer(db, 'bazaar', hashBazaar, 'gallery',
    [...ptr.history, historyEntry('bazaar', hashBazaar)]));
  ptr = await readPointer();
  assert.equal(ptr.templateId, 'bazaar');
  assert.equal(ptr.previousTemplateId, 'gallery');
  assert.equal(ptr.history.length, n0 + 3);
  assert.equal(ptr.history[ptr.history.length - 2].templateId, 'gallery');
  // Rollback again walks one step further back — to gallery, not to
  // classic and not a ping-pong to the same template.
  await assertSucceeds(writePointer(db, 'gallery', hashGallery, 'bazaar',
    [...ptr.history, historyEntry('gallery', hashGallery)]));
  ptr = await readPointer();
  assert.equal(ptr.templateId, 'gallery');
  assert.equal(ptr.previousTemplateId, 'bazaar');
  assert.equal(ptr.history.length, n0 + 4);
  // A history rewrite (same length, reordered) is denied: append-only.
  const rewritten = [...ptr.history];
  rewritten[0] = historyEntry('classic', TPL_HASH_C);
  await assertFails(writePointer(db, 'gallery', hashGallery, 'bazaar', rewritten));
});

test('Templates (entry 20): rollback to a retired template is denied and classic is restored instead', async () => {
  const db = adminDb();
  const ptr = await readPointer();
  const hashRetired = await templateHash('speclab');
  await assertFails(writePointer(db, 'speclab', hashRetired, ptr.templateId,
    [...ptr.history, historyEntry('speclab', hashRetired)]));
  // The client restores classic instead (classic is active, so the
  // pointer write to it passes).
  await assertSucceeds(writePointer(db, 'classic', TPL_HASH_C, ptr.templateId,
    [...ptr.history, historyEntry('classic', TPL_HASH_C)]));
  assert.equal((await readPointer()).templateId, 'classic');
});

test('Templates (entry 20): activation history is append-only', async () => {
  const db = adminDb();
  const entry = {
    operationId: 'op-act-1',
    templateId: 'gallery', bundleVersion: '1.0.0', bundleHash: TPL_HASH_D,
    shellVersion: '1.0.0', approver: ADMIN_UID, at: serverTimestamp(), action: 'activate',
  };
  await assertSucceeds(setDoc(doc(db, 'templates', 'gallery', 'activations', 'op-act-1'), entry));
  // A second activation appends under its own operation id.
  await assertSucceeds(setDoc(doc(db, 'templates', 'gallery', 'activations', 'op-act-2'),
    { ...entry, operationId: 'op-act-2', action: 'rollback' }));
  // Update and delete are denied; a mismatched parent templateId or
  // operationId is denied.
  await assertFails(updateDoc(doc(db, 'templates', 'gallery', 'activations', 'op-act-1'), { action: 'retire' }));
  await assertFails(deleteDoc(doc(db, 'templates', 'gallery', 'activations', 'op-act-1')));
  await assertFails(setDoc(doc(db, 'templates', 'gallery', 'activations', 'op-act-3'),
    { ...entry, operationId: 'op-act-3', templateId: 'bazaar' }));
  await assertFails(setDoc(doc(db, 'templates', 'gallery', 'activations', 'op-act-3'),
    { ...entry, operationId: 'op-other', action: 'activate' }));
  await assertFails(setDoc(doc(db, 'templates', 'gallery', 'activations', 'op-act-4'),
    { ...entry, operationId: 'op-act-4', action: 'publish' }));
  // Anonymous cannot write (or read) the history.
  await assertFails(setDoc(doc(anonDb(), 'templates', 'gallery', 'activations', 'op-act-5'), entry));
  await assertFails(getDoc(doc(anonDb(), 'templates', 'gallery', 'activations', 'op-act-1')));
  const list = await getDocs(collection(adminDb(), 'templates', 'gallery', 'activations'));
  assert.equal(list.docs.length, 2);
});

test('Templates (entry 20): previews — anonymous get only, never anonymous list; admin issue/rotate/revoke', async () => {
  const db = adminDb();
  // Slug shape is the admin app's record (entry 12): templateId,
  // version, issuedAt, issuedBy, status open|revoked. Issue/revoke are
  // direct writes — the slug document itself is the record, no audit
  // entry — and rotation queries the open slugs, so admin list is
  // allowed while anonymous list stays denied.
  const preview = {
    templateId: 'bazaar', version: '1.0.0',
    issuedAt: serverTimestamp(), issuedBy: ADMIN_UID, status: 'open',
  };
  await assertSucceeds(setDoc(doc(db, 'previews', 'slug-1'), preview));
  // Anonymous get works; anonymous list and anonymous create do not.
  await assertSucceeds(getDoc(doc(anonDb(), 'previews', 'slug-1')));
  await assertFails(getDocs(collection(anonDb(), 'previews')));
  await assertFails(setDoc(doc(anonDb(), 'previews', 'slug-x'), preview));
  // A slug with a bad shape is denied even for an admin.
  await assertFails(setDoc(doc(db, 'previews', 'slug-bad'), { ...preview, status: 'pending' }));
  await assertFails(setDoc(doc(db, 'previews', 'slug-bad'), { ...preview, templateId: 'mall' }));
  // Rotate: issue a new slug, revoke the old one; the admin list query
  // rotation uses sees both.
  await assertSucceeds(setDoc(doc(db, 'previews', 'slug-2'), preview));
  await assertSucceeds(updateDoc(doc(db, 'previews', 'slug-1'), { status: 'revoked' }));
  assert.equal((await getDoc(doc(adminDb(), 'previews', 'slug-1'))).data().status, 'revoked');
  assert.equal((await getDoc(doc(adminDb(), 'previews', 'slug-2'))).data().status, 'open');
  const open = await getDocs(collection(adminDb(), 'previews'));
  assert.equal(open.docs.filter((s) => s.data().status === 'open').length, 1);
});

test('Templates (entry 20): homepage promo endDate must be a valid date-time', async () => {
  const db = adminDb();
  const banner = (endDate) => ({
    imageUrl: '', title: 'عرض', subtitle: '', linkType: 'none', linkId: '', endDate,
  });
  const writeHomepage = (banners) => auditedSet(db, ADMIN_UID, {
    collection: 'storeSettings', docId: 'homepage',
    data: { promoBanners: banners }, operation: 'homepage_save',
  });
  await assertSucceeds(writeHomepage([banner('2026-12-01T00:00:00+02:00')]));
  await assertSucceeds(writeHomepage([banner('2026-12-01T00:00:00Z')]));
  await assertSucceeds(writeHomepage([banner('')])); // no end date
  await assertSucceeds(writeHomepage([banner(Timestamp.fromMillis(Date.now() + 86400000))]));
  await assertFails(writeHomepage([banner('tomorrow')]));
  await assertFails(writeHomepage([banner('2026-13-45T99:99:99Z')]));
  await assertFails(writeHomepage([banner('2026-12-01')])); // date only, no time
});

test('Templates (entry 20): feedback with extra fields (templateId, viewport) is rejected; 6-field source shape still passes', async () => {
  const db = anonDb();
  const base = {
    name: 'أحمد', email: 'a@test.com', phone: '01012345678',
    message: 'شكوى تجريبية كافية الطول', createdAt: serverTimestamp(),
  };
  await assertFails(setDoc(doc(collection(db, 'feedback')), { ...base, templateId: 'bazaar' }));
  await assertFails(setDoc(doc(collection(db, 'feedback')), { ...base, viewport: '390x844' }));
  await assertFails(setDoc(doc(collection(db, 'feedback')), { ...base, templateId: 'bazaar', viewport: '390x844' }));
  // The tonight batch's 6th field is still allowed (D8: no templateId).
  await assertSucceeds(setDoc(doc(collection(db, 'feedback')), {
    name: '', email: '', phone: '', message: 'ملاحظة خروج كافية الطول',
    createdAt: serverTimestamp(), source: 'exit-feedback',
  }));
});

test('Templates (entry 20): orders reject a templateId field', async () => {
  const db = anonDb();
  await assertFails(rawOrderBatch(db, {
    orderId: 'order-tpl-reject', productId: 'prod-2', productName: 'شاحن سريع',
    price: 200, qty: 1, stock: 3, reserved: 0,
    overrides: { templateId: 'bazaar' },
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-tpl-reject'))).exists(), false);
});

/* ---------- 1.1.6: cost stamping + new roles + productCosts ---------- */
/* These tests run LAST in file order: they use prod-7/prod-8 (stock 30,
 * reserved 1 each after the 8-line test), prod-nocost (stock 5,
 * reserved 0), prod-4 (stock 20, reserved 2), prod-5 (stock 20,
 * reserved 4), order-1 (status 'accepted') and order-cancel-bad
 * (status 'new'). */

test('1.1.6: a storefront order stamps unitCost = costPrice on every line (old shape)', async () => {
  const db = anonDb();
  await assertSucceeds(placeOrderTx(db, {
    orderId: 'order-116-stamp', productId: 'prod-7', qty: 2,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-116-stamp'))).data();
  assert.equal(order.items[0].unitCost, 50);
  assert.equal(order.missingCostCount, 0);
  assert.equal(order.total, 200);
});

test('1.1.6: a storefront order with a sale + fee stamps unitCost (new shape)', async () => {
  const db = anonDb();
  await assertSucceeds(placePricingOrderTx(db, {
    orderId: 'order-116-stamp-new', lines: [{ productId: 'prod-8', qty: 1, basePrice: null }],
    deliveryFee: 30,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-116-stamp-new'))).data();
  assert.equal(order.items[0].unitCost, 50);
  assert.equal(order.missingCostCount, 0);
  assert.equal(order.amountDue, 130);
});

test('1.1.6: a line with no costPrice stamps unitCost 0 + missingCostCount 1 (never fails)', async () => {
  const db = anonDb();
  await assertSucceeds(placeOrderTx(db, {
    orderId: 'order-116-nocost', productId: 'prod-nocost', qty: 1,
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-116-nocost'))).data();
  assert.equal(order.items[0].unitCost, 0);
  assert.equal(order.missingCostCount, 1);
  assert.equal(order.total, 100);
});

test('1.1.6: an order line with a negative unitCost is denied', async () => {
  const db = anonDb();
  await assertFails(rawOrderBatch(db, {
    orderId: 'order-116-negcost', productId: 'prod-4', productName: 'جراب موبايل',
    price: 300, qty: 1, stock: 20, reserved: 2, unitCost: -5,
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-116-negcost'))).exists(), false);
});

test('1.1.6: an order line with a fractional unitCost is denied', async () => {
  const db = anonDb();
  await assertFails(rawOrderBatch(db, {
    orderId: 'order-116-fraccost', productId: 'prod-4', productName: 'جراب موبايل',
    price: 300, qty: 1, stock: 20, reserved: 2, unitCost: 12.5,
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-116-fraccost'))).exists(), false);
});

test('1.1.6: productCosts reads need cost.view — owner/admin pass, others fail', async () => {
  await assertSucceeds(getDoc(doc(ownerDb(), 'productCosts', 'prod-1')));
  await assertSucceeds(getDoc(doc(adminDb(), 'productCosts', 'prod-1')));
  await assertSucceeds(getDoc(doc(smCostDb(), 'productCosts', 'prod-1')));
  await assertFails(getDoc(doc(smNoCostDb(), 'productCosts', 'prod-1')));
  await assertFails(getDoc(doc(repliesDb(), 'productCosts', 'prod-1')));
  await assertFails(getDoc(doc(legacyDb(), 'productCosts', 'prod-1')));
  await assertFails(getDoc(doc(anonDb(), 'productCosts', 'prod-1')));
  await assertSucceeds(getDocs(collection(adminDb(), 'productCosts')));
  await assertFails(getDocs(collection(repliesDb(), 'productCosts')));
});

test('1.1.6 (11b): productCosts reads encode role defaults — no-picks sales-manager passes, explicit deny fails', async () => {
  // Sales-manager with NO picks at all (MANAGER_UID carries no
  // permissions field): the role default applies, cost.view included.
  await assertSucceeds(getDoc(doc(managerDb(), 'productCosts', 'prod-1')));
  await assertSucceeds(getDocs(collection(managerDb(), 'productCosts')));
  // Sales-manager with an explicit cost.view: false pick: denied.
  await assertFails(getDoc(doc(smDeniedDb(), 'productCosts', 'prod-1')));
  // Sales-manager with picks set but no cost.view pick: picks win
  // over the role default, so still denied (pins the existing
  // smNoCost seed against the 11b change).
  await assertFails(getDoc(doc(smNoCostDb(), 'productCosts', 'prod-1')));
  // Customer-replies has no cost default: no picks -> denied...
  await assertFails(getDoc(doc(repliesNoPicksDb(), 'productCosts', 'prod-1')));
  // ...unless an explicit cost.view: true pick exists.
  await assertSucceeds(getDoc(doc(repliesCostDb(), 'productCosts', 'prod-1')));
});

test('1.1.6: productCosts writes are owner/admin only, audited', async () => {
  await assertSucceeds(auditedSet(adminDb(), ADMIN_UID, {
    collection: 'productCosts', docId: 'prod-1',
    data: { costPrice: 310 }, sensitive: {},
  }));
  assert.equal((await getDoc(doc(adminDb(), 'productCosts', 'prod-1'))).data().costPrice, 310);
  await assertFails(auditedSet(smCostDb(), SM_COST_UID, {
    collection: 'productCosts', docId: 'prod-1',
    data: { costPrice: 320 }, sensitive: {},
  }));
  await assertFails(setDoc(doc(anonDb(), 'productCosts', 'prod-1'), { costPrice: 1 }));
  assert.equal((await getDoc(doc(adminDb(), 'productCosts', 'prod-1'))).data().costPrice, 310);
});

test('1.1.6: only the owner writes admins docs', async () => {
  // The owner creates a member doc (Console-first flow: the Auth
  // account already exists, the Team page writes admins/{uid}).
  await assertSucceeds(auditedSet(ownerDb(), OWNER_UID, {
    collection: 'admins', docId: 'member-new',
    data: { role: 'sales-manager', name: 'New Member', email: 'new@test.com' }, sensitive: {},
  }));
  // An admin may NOT write another member's role/pages/actions.
  await assertFails(auditedSet(adminDb(), ADMIN_UID, {
    collection: 'admins', docId: 'member-new',
    data: { role: 'admin' }, sensitive: {},
  }));
  // A member may NOT write their own role/pages/actions.
  await assertFails(auditedSet(repliesDb(), REPLIES_UID, {
    collection: 'admins', docId: REPLIES_UID,
    data: { role: 'admin' }, sensitive: {},
  }));
  // Nobody may self-create an admins doc (bootstrap is the manual
  // seeding step, under the pre-deploy rules).
  await assertFails(setDoc(doc(anonDb(), 'admins', 'member-anon'), { role: 'admin' }));
  // The owner may update the member doc.
  await assertSucceeds(auditedSet(ownerDb(), OWNER_UID, {
    collection: 'admins', docId: 'member-new',
    data: { name: 'New Member Renamed' }, sensitive: {},
  }));
  assert.equal((await getDoc(doc(adminDb(), 'admins', 'member-new'))).data().name, 'New Member Renamed');
  assert.equal((await getDoc(doc(adminDb(), 'admins', 'member-new'))).data().role, 'sales-manager');
});

test('1.1.6 (M6): member removal needs a delete-audit entry', async () => {
  // The owner creates two member docs to remove.
  for (const id of ['member-del', 'member-del2']) {
    await assertSucceeds(auditedSet(ownerDb(), OWNER_UID, {
      collection: 'admins', docId: id,
      data: { role: 'sales-manager', name: 'Doomed Member', email: `${id}@test.com` }, sensitive: {},
    }));
  }
  // Owner delete WITH the delete-audit entry succeeds.
  await assertSucceeds(deleteWithAudit(ownerDb(), OWNER_UID, 'admins', 'member-del'));
  assert.equal((await getDoc(doc(adminDb(), 'admins', 'member-del'))).exists(), false);
  // Owner delete WITHOUT the audit entry is denied.
  await assertFails(deleteDoc(doc(ownerDb(), 'admins', 'member-del2')));
  assert.equal((await getDoc(doc(adminDb(), 'admins', 'member-del2'))).exists(), true);
  // An admin may not delete a member even with a delete-audit entry.
  await assertFails(deleteWithAudit(adminDb(), ADMIN_UID, 'admins', 'member-del2'));
  assert.equal((await getDoc(doc(adminDb(), 'admins', 'member-del2'))).exists(), true);
});

test('1.1.6: a legacy manager role is denied everywhere', async () => {
  const db = legacyDb();
  await assertFails(getDocs(collection(db, 'orders')));
  await assertFails(getDoc(doc(db, 'orders', 'order-1')));
  await assertFails(auditedSet(db, LEGACY_UID, {
    collection: 'products', docId: 'prod-1',
    data: { price: 550 }, sensitive: { price: 550 },
  }));
  await assertFails(placeOrderTx(db, {
    orderId: 'order-116-legacy', productId: 'prod-5', qty: 1,
    source: 'admin_manual', createdBy: LEGACY_UID,
    actor: LEGACY_UID, actorName: 'Legacy', operation: 'manual_order_create',
    movementSource: 'createManualOrder',
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-116-legacy'))).exists(), false);
});

test('1.1.6: an admin order update that changes the total is denied (status-only)', async () => {
  const db = adminDb();
  await assertFails(auditedSet(db, ADMIN_UID, {
    collection: 'orders', docId: 'order-1',
    data: { total: 9999 }, sensitive: { total: 9999 },
  }));
  assert.equal((await getDoc(doc(db, 'orders', 'order-1'))).data().total, 1000);
  // Positive control: a paymentStatus-only change still passes.
  await assertSucceeds(auditedSet(db, ADMIN_UID, {
    collection: 'orders', docId: 'order-1',
    data: { paymentStatus: 'cod_paid' }, sensitive: { paymentStatus: 'cod_paid' },
  }));
  assert.equal((await getDoc(doc(db, 'orders', 'order-1'))).data().paymentStatus, 'cod_paid');
});

test('1.1.6: a customer-replies member may add a note but may not change status', async () => {
  const db = repliesDb();
  await assertSucceeds(auditedSet(db, REPLIES_UID, {
    collection: 'orders', docId: 'order-cancel-bad',
    data: { notes: 'العميل طلب التأجيل لبكره' }, sensitive: {},
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-cancel-bad'))).data().notes, 'العميل طلب التأجيل لبكره');
  await assertFails(auditedSet(db, REPLIES_UID, {
    collection: 'orders', docId: 'order-cancel-bad',
    data: { status: 'accepted' }, sensitive: { status: 'accepted' },
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-cancel-bad'))).data().status, 'new');
});

test('1.1.6: a customer-replies member may not create an audit entry for another actor', async () => {
  const db = repliesDb();
  opCounter += 1;
  const opId = `op-test-${opCounter}`;
  // Actor is the admin's uid, but the caller is the replies member:
  // the audit entry must be the caller's own, so this create fails
  // even though the shape is otherwise valid.
  await assertFails(setDoc(doc(db, 'audit', opId), {
    operationId: opId,
    actor: ADMIN_UID,
    actorName: 'Test Admin',
    timestamp: serverTimestamp(),
    collection: 'orders',
    docId: 'order-cancel-bad',
    operation: 'update',
    changedFields: ['notes'],
    oldValues: {},
    newValues: {},
    docIds: { 'orders/order-cancel-bad': ['notes'] },
    newValuesByDoc: { 'orders/order-cancel-bad': {} },
    documents: [],
    source: 'test',
  }));
});

test('1.1.6: a sales-manager may change status but may not change the total', async () => {
  const db = managerDb();
  await assertSucceeds(auditedSet(db, MANAGER_UID, {
    collection: 'orders', docId: 'order-cancel-bad',
    data: { status: 'accepted' }, sensitive: { status: 'accepted' },
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-cancel-bad'))).data().status, 'accepted');
  await assertFails(auditedSet(db, MANAGER_UID, {
    collection: 'orders', docId: 'order-cancel-bad',
    data: { total: 5 }, sensitive: { total: 5 },
  }));
  assert.equal((await getDoc(doc(adminDb(), 'orders', 'order-cancel-bad'))).data().total, 1000);
});

test('1.1.6: an owner may place a manual order', async () => {
  const db = ownerDb();
  await assertSucceeds(placeOrderTx(db, {
    orderId: 'order-116-owner-manual', productId: 'prod-5', qty: 1,
    source: 'admin_manual', createdBy: OWNER_UID,
    actor: OWNER_UID, actorName: 'Owner', operation: 'manual_order_create',
    movementSource: 'createManualOrder',
  }));
  const order = (await getDoc(doc(adminDb(), 'orders', 'order-116-owner-manual'))).data();
  assert.equal(order.source, 'admin_manual');
  assert.equal(order.createdBy, OWNER_UID);
  assert.equal(order.items[0].unitCost, 150);
});
