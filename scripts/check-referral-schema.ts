/**
 * scripts/check-referral-schema.ts
 *
 * Read-only verification for the Referral Management migrations:
 * lists the expected tables in schema HATCH and key seed counts.
 * Usage: npx tsx scripts/check-referral-schema.ts
 */
import * as dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { query } from '../lib/db';

const TABLES = [
  'REFERRAL_PROGRAMS', 'PARTNER_TYPES', 'TARGET_TYPES', 'REWARD_TYPES',
  'REFERRAL_RULES', 'REFERRERS', 'REFERRER_PROGRAMS', 'REFERRAL_LINKS',
  'REFERRAL_TOUCHES', 'ORGANIZATIONS', 'ORG_IDENTIFIERS', 'REFERRALS',
  'REFERRAL_EVENTS', 'COMMISSION_LEDGER', 'PAYOUTS', 'PAYOUT_LINES',
  'REFERRAL_RATE_LIMITS',
];

async function main() {
  const tablesRes = await query<{ TABLE_NAME: string; SCHEMA_NAME: string }>(
    `SELECT TABLE_NAME, SCHEMA_NAME FROM SYS.TABLES
     WHERE TABLE_NAME IN (${TABLES.map(() => '?').join(',')})
     ORDER BY SCHEMA_NAME, TABLE_NAME`,
    TABLES
  );
  const found = new Set(tablesRes.rows.map((r) => r.TABLE_NAME));
  const missing = TABLES.filter((t) => !found.has(t));
  const schemas = [...new Set(tablesRes.rows.map((r) => r.SCHEMA_NAME))];

  console.log('Referral tables found in schemas:', schemas.join(', ') || '(none)');
  if (missing.length > 0) {
    console.log('MISSING TABLES (all schemas):', missing.join(', '));
  } else {
    console.log(`All ${TABLES.length} referral tables exist ✓`);
  }

  const countsSchema = schemas[0] ?? 'HATCH';
  const seed = {
    programs: 'REFERRAL_PROGRAMS',
    partnerTypes: 'PARTNER_TYPES',
    targetTypes: 'TARGET_TYPES',
    rewardTypes: 'REWARD_TYPES',
    rules: 'REFERRAL_RULES',
  };

  for (const [label, table] of Object.entries(seed)) {
    if (!found.has(table)) continue;
    const r = await query<{ CNT: number }>(`SELECT COUNT(*) AS CNT FROM "${countsSchema}"."${table}"`);
    console.log(`  ${label}: ${Number(r.rows[0]?.CNT ?? 0)}`);
  }

  if (found.has('REFERRAL_RULES')) {
    const active = await query<{ CNT: number }>(
      `SELECT COUNT(*) AS CNT FROM "HATCH"."REFERRAL_RULES" WHERE "ACTIVE" = 1 AND "ALLOWED" = 'Y'`
    );
    console.log(`  live reward cells (allowed='Y', active): ${Number(active.rows[0]?.CNT ?? 0)}`);
  }
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });