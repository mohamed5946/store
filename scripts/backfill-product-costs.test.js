/* Backfill planner tests (1.1.6 Task 11) — no Firebase needed.
 * The backfill script copies inventory.costPrice ->
 * productCosts/{productId} for every product, idempotent by
 * productId, with a dry-run mode. DO NOT RUN the script itself
 * (deploy step, owner go-ahead). Run:
 * node --test scripts/backfill-product-costs.test.js
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planBackfill, parseArgs } = require('./backfill-product-costs');

test('backfill: copies costPrice for every product that has one', () => {
  const plan = planBackfill([
    { id: 'prod-1', costPrice: 300 },
    { id: 'prod-2', costPrice: 100 },
  ]);
  assert.deepEqual(plan.writes, [
    { productId: 'prod-1', costPrice: 300 },
    { productId: 'prod-2', costPrice: 100 },
  ]);
  assert.deepEqual(plan.skipped, []);
});

test('backfill: skips inventory docs with no usable costPrice (never writes 0 for them)', () => {
  const plan = planBackfill([
    { id: 'prod-1', costPrice: 300 },
    { id: 'prod-nocost' },
    { id: 'prod-null', costPrice: null },
    { id: 'prod-neg', costPrice: -5 },
    { id: 'prod-str', costPrice: '300' },
  ]);
  assert.deepEqual(plan.writes, [{ productId: 'prod-1', costPrice: 300 }]);
  assert.deepEqual(plan.skipped, ['prod-nocost', 'prod-null', 'prod-neg', 'prod-str']);
});

test('backfill: a zero costPrice is a real cost, not a skip', () => {
  const plan = planBackfill([{ id: 'prod-free', costPrice: 0 }]);
  assert.deepEqual(plan.writes, [{ productId: 'prod-free', costPrice: 0 }]);
  assert.deepEqual(plan.skipped, []);
});

test('backfill: empty inventory plans nothing', () => {
  assert.deepEqual(planBackfill([]), { writes: [], skipped: [] });
  assert.deepEqual(planBackfill(null), { writes: [], skipped: [] });
});

test('backfill: planning twice gives the same plan (idempotent by productId)', () => {
  const docs = [
    { id: 'prod-1', costPrice: 300 },
    { id: 'prod-2', costPrice: 100 },
    { id: 'prod-nocost' },
  ];
  assert.deepEqual(planBackfill(docs), planBackfill(docs));
});

test('backfill: dry-run is the default; --live opts in, --credentials takes a path', () => {
  assert.deepEqual(parseArgs([]), { live: false, credentials: null });
  assert.deepEqual(parseArgs(['--live']), { live: true, credentials: null });
  assert.deepEqual(
    parseArgs(['--live', '--credentials', 'svc.json']),
    { live: true, credentials: 'svc.json' },
  );
});
