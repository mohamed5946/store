/* One-time backfill (1.1.6 Task 11): copies inventory.costPrice ->
 * productCosts/{productId} for every product.
 *
 * productCosts is the read source for the cost column (a role without
 * cost.view cannot read it — Firestore rules cannot hide a field
 * inside a document, so cost lives in its own document). The writer
 * is this backfill at deploy + the product create/edit flow, which
 * writes productCosts in the same batched write that updates
 * inventory.costPrice. Precedence: inventory.costPrice is the
 * transactional source for stamping; if the two disagree,
 * inventory.costPrice wins and the disagreement is logged.
 *
 * Idempotent by productId: a re-run sets the same documents to the
 * same values (set with merge). Inventory docs with no usable
 * costPrice are SKIPPED, never written as 0 — a skipped product
 * simply has no productCosts doc until its cost is set in the
 * product flow. Stale productCosts docs (no inventory doc any more)
 * are left untouched.
 *
 * DO NOT RUN without the owner's go-ahead (deploy step, D5). Dry-run
 * is the DEFAULT — it reads inventory and prints what it WOULD write
 * but writes nothing. Both modes read Firestore, so both need Admin
 * SDK credentials (GOOGLE_APPLICATION_CREDENTIALS or a service-account
 * JSON via --credentials); only --live writes. firebase-admin is
 * resolved from functions/node_modules (already installed); if that
 * fails it asks for `npm install firebase-admin` in scripts/.
 *
 *   node scripts/backfill-product-costs.js            # dry run
 *   node scripts/backfill-product-costs.js --live     # write
 *   node scripts/backfill-product-costs.js --live --credentials svc.json
 *
 * Pure planner exported for the unit test — run it with `node --test
 * scripts/backfill-product-costs.test.js` (no Firebase needed).
 */

const fs = require('node:fs');
const path = require('node:path');

try {
  module.paths.push(path.join(__dirname, '..', 'functions', 'node_modules'));
} catch (_) { /* resolved at require time, with a clear error */ }

/* Firestore batched writes hold at most 500 operations. */
const BATCH_SIZE = 500;

/* Pure planner: which productCosts docs to write, which inventory
 * docs to skip. A usable cost is a finite number >= 0 (0 is a real
 * cost, not a skip); anything else is skipped, never stamped as 0.
 * A fractional costPrice is copied verbatim — the storefront
 * truncates to an integer only for the stamped unitCost. */
function planBackfill(inventoryDocs) {
  const writes = [];
  const skipped = [];
  for (const doc of Array.isArray(inventoryDocs) ? inventoryDocs : []) {
    if (!doc || typeof doc.id !== 'string' || !doc.id) continue;
    const cost = doc.costPrice;
    if (typeof cost === 'number' && Number.isFinite(cost) && cost >= 0) {
      writes.push({ productId: doc.id, costPrice: cost });
    } else {
      skipped.push(doc.id);
    }
  }
  return { writes, skipped };
}

function parseArgs(argv) {
  const args = { live: false, credentials: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--live') args.live = true;
    else if (argv[i] === '--credentials' && argv[i + 1]) args.credentials = argv[++i];
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let admin;
  try {
    admin = require('firebase-admin');
  } catch (e) {
    console.error('[backfill-product-costs] firebase-admin is not installed. Run `npm install firebase-admin` in scripts/ (or use functions/node_modules).');
    process.exit(1);
  }
  if (args.credentials) {
    const svc = JSON.parse(fs.readFileSync(args.credentials, 'utf8'));
    admin.initializeApp({ credential: admin.credential.cert(svc) });
  } else {
    admin.initializeApp();
  }
  const db = admin.firestore();
  const snap = await db.collection('inventory').get();
  const docs = snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
  const plan = planBackfill(docs);
  if (!args.live) {
    console.log('[backfill-product-costs] DRY RUN — nothing is written. Pass --live to write.');
    console.log(`[backfill-product-costs] Would write ${plan.writes.length} productCosts docs from ${docs.length} inventory docs.`);
    if (plan.skipped.length > 0) {
      console.log(`[backfill-product-costs] Would skip ${plan.skipped.length} (no usable costPrice): ${plan.skipped.join(', ')}`);
    }
    for (const w of plan.writes.slice(0, 10)) {
      console.log(`[backfill-product-costs]   productCosts/${w.productId} { costPrice: ${w.costPrice} }`);
    }
    if (plan.writes.length > 10) {
      console.log(`[backfill-product-costs]   ... and ${plan.writes.length - 10} more.`);
    }
    return;
  }
  let written = 0;
  for (let i = 0; i < plan.writes.length; i += BATCH_SIZE) {
    const batch = db.batch();
    for (const w of plan.writes.slice(i, i + BATCH_SIZE)) {
      batch.set(
        db.collection('productCosts').doc(w.productId),
        { costPrice: w.costPrice, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
        { merge: true },
      );
    }
    await batch.commit();
    written += Math.min(BATCH_SIZE, plan.writes.length - i);
  }
  console.log(`[backfill-product-costs] Wrote ${written} productCosts docs from ${docs.length} inventory docs.`);
  if (plan.skipped.length > 0) {
    console.log(`[backfill-product-costs] Skipped ${plan.skipped.length} (no usable costPrice): ${plan.skipped.join(', ')}`);
  }
  console.log('[backfill-product-costs] Re-running is safe (idempotent by productId).');
}

if (require.main === module) {
  main().catch((e) => {
    console.error('[backfill-product-costs] failed:', e && e.message ? e.message : e);
    process.exit(1);
  });
}

module.exports = { planBackfill, parseArgs, BATCH_SIZE };
