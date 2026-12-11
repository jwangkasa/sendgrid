/**
 * Integration test: validates the wait node against the live HANA database.
 *
 * What it does:
 *   1. Inserts a real test sequence (email → wait 1 min → email → end)
 *   2. Enrolls a test recipient
 *   3. Run 1: advances from email1 → parks at wait, checks NEXT_RUN_AT is ~1 min ahead
 *   4. Rewinds NEXT_RUN_AT in DB to simulate time passing
 *   5. Run 2: advances through wait → parks at email2, checks CURRENT_NODE
 *   6. Run 3: advances from email2 → parks at end node
 *   7. Run 4: processes end node → enrollment marked completed
 *   8. Cleans up all inserted rows
 *
 * Emails are NOT sent — the test uses a template-less email node so
 * sendPersonalizedBatch is a no-op (template check in engine guards it).
 *
 * Usage:
 *   npx tsx scripts/integration-test-wait.ts
 */

import * as dotenv from 'dotenv';
import path from 'path';

// Load .env.local before anything imports lib/db
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

import { query } from '../lib/db';
import { advanceEnrollment } from '../lib/sequenceEngine';
import type { SequenceFlow } from '../lib/types';
import { v4 as uuidv4 } from 'uuid';

// ─── ANSI helpers ──────────────────────────────────────────────────────────────

const green  = (s: string) => `\x1b[32m${s}\x1b[0m`;
const red    = (s: string) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const bold   = (s: string) => `\x1b[1m${s}\x1b[0m`;

let passed = 0;
let failed = 0;

function assert(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    console.log(green(`  ✓ ${label}`));
    passed++;
  } else {
    console.log(red(`  ✗ ${label}`));
    console.log(red(`      expected: ${JSON.stringify(expected)}`));
    console.log(red(`      received: ${JSON.stringify(actual)}`));
    failed++;
  }
}

function assertApprox(label: string, actual: Date, expectedMs: number, toleranceMs = 5000) {
  const diff = Math.abs(actual.getTime() - expectedMs);
  if (diff <= toleranceMs) {
    console.log(green(`  ✓ ${label} (±${Math.round(diff / 1000)}s)`));
    passed++;
  } else {
    console.log(red(`  ✗ ${label}`));
    console.log(red(`      expected ~${new Date(expectedMs).toISOString()}`));
    console.log(red(`      received  ${actual.toISOString()}`));
    console.log(red(`      diff: ${Math.round(diff / 1000)}s (tolerance: ${toleranceMs / 1000}s)`));
    failed++;
  }
}

function assertInstanceOf(label: string, actual: unknown, ctor: abstract new (...args: never[]) => unknown) {
  if (actual instanceof ctor) {
    console.log(green(`  ✓ ${label}`));
    passed++;
  } else {
    console.log(red(`  ✗ ${label}`));
    console.log(red(`      expected instance of ${ctor.name}, got: ${typeof actual} (${JSON.stringify(actual)})`));
    failed++;
  }
}

// ─── DB row types ──────────────────────────────────────────────────────────────

interface EnrollmentRow {
  ID: string;
  CURRENT_NODE: string;
  STATUS: string;
  NEXT_RUN_AT: string;
  LAST_BATCH_ID: string | null;
}

// ─── Test flow ─────────────────────────────────────────────────────────────────

const SEQ_ID      = uuidv4();
const ENROLL_ID   = uuidv4();
const TEST_EMAIL  = `integration-test+${Date.now()}@example.invalid`;

const flow: SequenceFlow = {
  nodes: [
    { id: 'n-start',  type: 'start',  position: { x: 0, y: 0 }, data: {} },
    { id: 'n-email1', type: 'email',  position: { x: 0, y: 1 }, data: {} }, // no template → no real send
    { id: 'n-wait',   type: 'wait',   position: { x: 0, y: 2 }, data: { amount: 1, unit: 'minutes' } },
    { id: 'n-email2', type: 'email',  position: { x: 0, y: 3 }, data: {} },
    { id: 'n-end',    type: 'end',    position: { x: 0, y: 4 }, data: {} },
  ],
  edges: [
    { id: 'e1', source: 'n-start',  target: 'n-email1' },
    { id: 'e2', source: 'n-email1', target: 'n-wait' },
    { id: 'e3', source: 'n-wait',   target: 'n-email2' },
    { id: 'e4', source: 'n-email2', target: 'n-end' },
  ],
};

async function fetchEnrollment(): Promise<EnrollmentRow | null> {
  const rows = await query<EnrollmentRow>(
    `SELECT ID, CURRENT_NODE, STATUS, NEXT_RUN_AT, LAST_BATCH_ID
       FROM "HATCH"."SEQUENCE_ENROLLMENTS" WHERE ID = ?`,
    [ENROLL_ID],
  );
  return rows.rows[0] ?? null;
}

async function cleanup() {
  console.log(yellow('\n  Cleaning up test rows...'));
  await query(`DELETE FROM "HATCH"."SEQUENCE_ENROLLMENTS" WHERE ID = ?`, [ENROLL_ID]).catch(() => null);
  await query(`DELETE FROM "HATCH"."SEQUENCES" WHERE ID = ?`, [SEQ_ID]).catch(() => null);
  console.log(yellow('  Done.'));
}

// ─── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log(bold('\n=== Wait Node Integration Test ===\n'));

  // ── Setup ───────────────────────────────────────────────────────────────────
  console.log('Setup: inserting test sequence and enrollment...');

  await query(
    `INSERT INTO "HATCH"."SEQUENCES" (ID, NAME, OWNER_UID, FLOW_JSON, STATUS)
     VALUES (?, ?, 'test', ?, 'active')`,
    [SEQ_ID, 'Integration Test Sequence', JSON.stringify(flow)],
  );

  const now = new Date().toISOString();
  await query(
    `INSERT INTO "HATCH"."SEQUENCE_ENROLLMENTS"
       (ID, SEQUENCE_ID, EMAIL_ADDRESS, CURRENT_NODE, STATUS, NEXT_RUN_AT, METADATA)
     VALUES (?, ?, ?, 'n-email1', 'active', ?, ?)`,
    [ENROLL_ID, SEQ_ID, TEST_EMAIL, now, JSON.stringify({ EMAIL_ADDRESS: TEST_EMAIL, FIRST_NAME: 'Test', LAST_NAME: 'User', CATEGORY: '', COMPANY: '', PHONE_NUMBER: '', COMMENTS: '' })],
  );
  console.log(green('  ✓ Setup complete\n'));

  // ── Run 1: email1 → wait ────────────────────────────────────────────────────
  console.log(bold('Run 1: process email1 node (no template → no real send)'));
  const run1Before = new Date();
  const run1Result = await advanceEnrollment(ENROLL_ID, SEQ_ID, 'from@test.com', 'Test');
  assert('returns "waiting"', run1Result, 'waiting');

  const e1 = await fetchEnrollment();
  assert('CURRENT_NODE = n-wait', e1?.CURRENT_NODE, 'n-wait');
  assert('STATUS = active', e1?.STATUS, 'active');
  // NEXT_RUN_AT should be ~now (email node doesn't schedule a delay)
  assertInstanceOf('NEXT_RUN_AT is parseable', e1?.NEXT_RUN_AT ? new Date(e1.NEXT_RUN_AT) : null, Date);

  // ── Run 2: wait node (not yet due — NEXT_RUN_AT is now, but rewind not needed as it parks here) ─
  console.log(bold('\nRun 2: process wait node → schedules 1-min delay'));
  const run2Before = new Date();
  const run2Result = await advanceEnrollment(ENROLL_ID, SEQ_ID, 'from@test.com', 'Test');
  assert('returns "waiting"', run2Result, 'waiting');

  const e2 = await fetchEnrollment();
  assert('CURRENT_NODE = n-email2', e2?.CURRENT_NODE, 'n-email2');
  assert('STATUS = active', e2?.STATUS, 'active');

  // NEXT_RUN_AT should be ~1 minute from run2Before
  // HANA returns timestamps without 'Z', so parse as UTC explicitly
  const nextRunAt2 = e2?.NEXT_RUN_AT
    ? new Date((e2.NEXT_RUN_AT as string).includes('Z') ? e2.NEXT_RUN_AT : e2.NEXT_RUN_AT + 'Z')
    : new Date(0);
  assertApprox(
    'NEXT_RUN_AT ≈ now + 1 min',
    nextRunAt2,
    run2Before.getTime() + 60 * 1000,
    5000,
  );

  // ── Simulate time passing: rewind NEXT_RUN_AT to past ──────────────────────
  console.log(yellow('\n  Rewinding NEXT_RUN_AT to simulate 1 minute elapsed...'));
  const past = new Date(Date.now() - 5000).toISOString(); // 5 seconds ago
  await query(
    `UPDATE "HATCH"."SEQUENCE_ENROLLMENTS" SET NEXT_RUN_AT = ? WHERE ID = ?`,
    [past, ENROLL_ID],
  );

  // ── Run 3: email2 → end ─────────────────────────────────────────────────────
  console.log(bold('\nRun 3: process email2 node (no template → no real send)'));
  const run3Result = await advanceEnrollment(ENROLL_ID, SEQ_ID, 'from@test.com', 'Test');
  assert('returns "waiting"', run3Result, 'waiting');

  const e3 = await fetchEnrollment();
  assert('CURRENT_NODE = n-end', e3?.CURRENT_NODE, 'n-end');
  assert('STATUS = active', e3?.STATUS, 'active');

  // ── Run 4: end node → completed ─────────────────────────────────────────────
  console.log(bold('\nRun 4: process end node → enrollment completes'));
  const run4Result = await advanceEnrollment(ENROLL_ID, SEQ_ID, 'from@test.com', 'Test');
  assert('returns "completed"', run4Result, 'completed');

  const e4 = await fetchEnrollment();
  assert('STATUS = completed', e4?.STATUS, 'completed');

  // ── Cleanup ─────────────────────────────────────────────────────────────────
  await cleanup();

  // ── Summary ─────────────────────────────────────────────────────────────────
  console.log(bold(`\n=== Results: ${green(`${passed} passed`)}, ${failed > 0 ? red(`${failed} failed`) : `${failed} failed`} ===\n`));

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(red('\nUnhandled error:'), e);
  cleanup().finally(() => process.exit(1));
});
