/**
 * scripts/apply-migration.ts
 *
 * Applies one migration .sql file to SAP HANA (schema HATCH).
 * Usage: npx tsx scripts/apply-migration.ts migrations/009_seed_partnership_programs.sql
 *
 * Reads statements from the file and executes each sequentially via the
 * shared connection pool. The splitter is block/string aware so guarded
 * `DO BEGIN ... END;` migrations (which contain inner semicolons) and
 * plain DML migrations both work. Intended for idempotent scripts.
 */
import * as dotenv from 'dotenv';
import fs from 'fs';
import { pathToFileURL } from 'url';
dotenv.config({ path: '.env.local' });
import { execute } from '../lib/db';

/**
 * Splits a SQL script into top-level statements:
 *  - honours single-quoted strings (and '' escapes)
 *  - skips `--` line comments
 *  - tracks DO BEGIN / END nesting so inner semicolons never split a block
 */
export function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let inString = false;

  const isWord = (i: number, word: string): boolean => {
    if (i + word.length > sql.length) return false;
    const before = i === 0 ? '' : sql[i - 1];
    const after = sql[i + word.length] ?? '';
    return (
      !/[A-Za-z0-9_]/.test(before) &&
      !/[A-Za-z0-9_]/.test(after) &&
      sql.slice(i, i + word.length).toUpperCase() === word
    );
  };

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];

    if (inString) {
      cur += ch;
      if (ch === "'") {
        if (sql[i + 1] === "'") { cur += "'"; i++; } else inString = false;
      }
      continue;
    }

    if (ch === "'") { inString = true; cur += ch; continue; }

    if (ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++; // skip the comment, don't emit it
      continue; // the newline itself is appended on the next iteration
    }

    if (isWord(i, 'DO') && isWord(i + 3, 'BEGIN')) {
      depth++;
      cur += 'DO BEGIN';
      i += 8;
      continue;
    }

    if (isWord(i, 'END') && depth > 0) {
      // A DO-block closer is END followed by (spaces then) `;` or end-of-line;
      // `END IF` / `END WHILE` are NOT closers.
      let j = i + 3;
      while (j < sql.length && sql[j] === ' ') j++;
      const closesBlock = j >= sql.length || sql[j] === ';' || sql[j] === '\n' || sql[j] === '\r';
      if (closesBlock) depth = Math.max(0, depth - 1);
      cur += 'END';
      i += 2;
      continue;
    }

    if (ch === ';' && depth === 0) {
      const trimmed = cur.trim();
      if (trimmed.length > 0) out.push(trimmed);
      cur = '';
      continue;
    }

    cur += ch;
  }

  const trailing = cur.trim();
  if (trailing.length > 0) out.push(trailing);
  return out;
}

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: npx tsx scripts/apply-migration.ts <migration.sql>');
    process.exit(1);
  }

  const raw = fs.readFileSync(file, 'utf8');
  const statements = splitStatements(raw);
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

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  main().catch((e) => { console.error(e); process.exit(1); });
}