/* Storefront cost-stamping tests (1.1.6 Task 10).
 * Extracts the COST-STAMP block from storefront/app.js (between the
 * COST-STAMP-BEGIN / COST-STAMP-END markers) and runs it in a
 * sandbox — the block is dependency-free (pure helpers + the retry
 * loop), following the storefront_pricing_test.js convention. Run:
 * node --test test/storefront_cost_stamp_test.js
 *
 * The block's helpers are what placeOrderTx calls: per-line unitCost
 * is stamped from the inventory doc already read in the transaction
 * (line.inv.costPrice); a line with no usable costPrice gets
 * unitCost 0 and counts toward the order's missingCostCount (the
 * order is never failed for a missing cost). The transaction itself
 * retries on inventory-document contention (up to 3 attempts);
 * repeated contention surfaces as ORDER_RETRY and the storefront
 * shows "try again".
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appJs = fs.readFileSync(
  path.join(__dirname, '..', 'storefront', 'app.js'),
  'utf8',
);
const blockStart = appJs.indexOf('/* COST-STAMP-BEGIN');
const blockEnd = appJs.indexOf('/* COST-STAMP-END */');
assert.ok(blockStart >= 0 && blockEnd > blockStart, 'COST-STAMP block must exist in app.js');
const block = appJs.slice(blockStart, blockEnd);
assert.ok(block.length > 100, 'COST-STAMP block must be non-trivial');

const moduleSandbox = { exports: {} };
new Function('module', 'exports', block + '\n;module.exports = { MAX_ORDER_TX_ATTEMPTS, isTxContentionError, unitCostForInventory, stampOrderLineCosts, runOrderTxWithRetries };')(moduleSandbox, moduleSandbox.exports);
const H = moduleSandbox.exports;

/* ---------- unitCostForInventory ---------- */

test('cost stamp: a line with costPrice stamps unitCost = costPrice', () => {
  assert.deepEqual(H.unitCostForInventory({ costPrice: 300 }), { unitCost: 300, missing: false });
});

test('cost stamp: a line with no costPrice gets unitCost 0 + missing flag (never fails)', () => {
  assert.deepEqual(H.unitCostForInventory({}), { unitCost: 0, missing: true });
  assert.deepEqual(H.unitCostForInventory({ costPrice: null }), { unitCost: 0, missing: true });
  assert.deepEqual(H.unitCostForInventory(null), { unitCost: 0, missing: true });
  assert.deepEqual(H.unitCostForInventory(undefined), { unitCost: 0, missing: true });
});

test('cost stamp: a fractional costPrice stamps a truncated integer', () => {
  assert.deepEqual(H.unitCostForInventory({ costPrice: 199.5 }), { unitCost: 199, missing: false });
});

test('cost stamp: a negative or non-number costPrice is treated as missing (unitCost 0)', () => {
  assert.deepEqual(H.unitCostForInventory({ costPrice: -5 }), { unitCost: 0, missing: true });
  assert.deepEqual(H.unitCostForInventory({ costPrice: '300' }), { unitCost: 0, missing: true });
});

/* ---------- stampOrderLineCosts ---------- */

test('cost stamp: stamped lines carry unitCost and the order counts missing costs', () => {
  const { items, missingCostCount } = H.stampOrderLineCosts([
    { productId: 'p1', name: 'سماعة', price: 500, qty: 2, basePrice: null, inv: { costPrice: 300 } },
    { productId: 'p2', name: 'شاحن', price: 200, qty: 1, basePrice: 250, inv: {} },
  ]);
  assert.deepEqual(items, [
    { productId: 'p1', name: 'سماعة', price: 500, qty: 2, basePrice: null, unitCost: 300 },
    { productId: 'p2', name: 'شاحن', price: 200, qty: 1, basePrice: 250, unitCost: 0 },
  ]);
  assert.equal(missingCostCount, 1);
});

test('cost stamp: all costs present means missingCostCount 0', () => {
  const { missingCostCount } = H.stampOrderLineCosts([
    { productId: 'p1', name: 'سماعة', price: 500, qty: 1, basePrice: null, inv: { costPrice: 300 } },
  ]);
  assert.equal(missingCostCount, 0);
});

/* ---------- isTxContentionError ---------- */

test('cost stamp: only aborted/unavailable count as transaction contention', () => {
  assert.equal(H.isTxContentionError({ code: 'aborted' }), true);
  assert.equal(H.isTxContentionError({ code: 'unavailable' }), true);
  assert.equal(H.isTxContentionError({ code: 'permission-denied' }), false);
  assert.equal(H.isTxContentionError({ code: 'INSUFFICIENT_STOCK' }), false);
  assert.equal(H.isTxContentionError(new Error('boom')), false);
  assert.equal(H.isTxContentionError(null), false);
  assert.equal(H.isTxContentionError(undefined), false);
});

/* ---------- runOrderTxWithRetries ---------- */

test('cost stamp: a transaction that succeeds first try runs once', async () => {
  let calls = 0;
  const out = await H.runOrderTxWithRetries(async () => { calls += 1; return 'ok'; });
  assert.equal(out, 'ok');
  assert.equal(calls, 1);
});

test('cost stamp: contention retries, then the success is returned', async () => {
  let calls = 0;
  const out = await H.runOrderTxWithRetries(async () => {
    calls += 1;
    if (calls < 3) { const e = new Error('contention'); e.code = 'aborted'; throw e; }
    return 'ok';
  });
  assert.equal(out, 'ok');
  assert.equal(calls, 3);
});

test('cost stamp: a non-contention error is never retried', async () => {
  let calls = 0;
  await assert.rejects(
    H.runOrderTxWithRetries(async () => {
      calls += 1;
      const e = new Error('سعر المنتج مش صحيح');
      e.code = 'INVALID_INPUT';
      throw e;
    }),
    (e) => e.code === 'INVALID_INPUT',
  );
  assert.equal(calls, 1);
});

test('cost stamp: contention 3 times throws after exactly 3 attempts', async () => {
  let calls = 0;
  await assert.rejects(
    H.runOrderTxWithRetries(async () => {
      calls += 1;
      const e = new Error('contention');
      e.code = 'aborted';
      throw e;
    }),
    (e) => e.code === 'aborted',
  );
  assert.equal(calls, 3);
  assert.equal(H.MAX_ORDER_TX_ATTEMPTS, 3);
});

/* ---------- placeOrderTx wiring (source-level pin) ----------
 * placeOrderTx itself needs Firestore + the DOM, so it cannot run
 * in node; this pins that it actually calls the helpers above and
 * writes the missing-cost count onto the order. */

test('cost stamp: placeOrderTx stamps via stampOrderLineCosts, retries via runOrderTxWithRetries, and writes missingCostCount', () => {
  const txStart = appJs.indexOf('async function placeOrderTx(');
  assert.ok(txStart >= 0, 'placeOrderTx must exist in app.js');
  const txEnd = appJs.indexOf('\n}\n', txStart);
  assert.ok(txEnd > txStart, 'placeOrderTx body must end');
  const txBody = appJs.slice(txStart, txEnd);
  assert.ok(txBody.includes('runOrderTxWithRetries('), 'placeOrderTx must retry the transaction');
  assert.ok(txBody.includes('stampOrderLineCosts(lines)'), 'placeOrderTx must stamp line costs');
  assert.ok(txBody.includes('missingCostCount'), 'placeOrderTx must write missingCostCount on the order');
  assert.ok(txBody.includes("ORDER_RETRY"), 'repeated contention must surface as ORDER_RETRY');
});
