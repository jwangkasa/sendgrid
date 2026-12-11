/**
 * scripts/apply-migration.ts
 *
 * Applies one migration .sql file to SAP HANA (schema HATCH).
 * Usage: npx tsx scripts/apply-migration.ts migrations/009_seed_partnership_programs.sql
 *
 * Reads statements from the file (split on ';' after stripping '--' comments),
 * then executes each one sequentially via the shared connection pool. Stops on
 * the first failure. Intended for idempotent scripts (guarded / NOT EXISTS).
 */
import * as dotenv from 'dotenv';
import fs from 'fs';
dotenv.config({ path: '.env.local' });
import { execute } from '../lib/db';

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: npx tsx scripts/apply-migration.ts <migration.sql>');
    process.exit(1);
  }

  const raw = fs.readFileSync(file, 'utf8');
  // strip SQL line comments (-- ...) — none of the migration literals contain '--'
  const statements = raw
    .replace(/--[^\n]*/g, '\n')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  console.log(`Applying ${file} — ${statements.length} statement(s)`);
  for (let i = 0; i < statements.length; i++) {
    try {
      const r = await execute(statements[i], []);
      console.log(`  [ok ${i + 1}/${statements.length}] rowsAffected=${r.rowsAffected}`);
    } catch (err) {
      console.error(`  [FAIL ${i + 1}/${statements.length}] ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    }
  }
  console.log('Done.');
}

main().catch((e) => { console.error(e); process.exit(1); });