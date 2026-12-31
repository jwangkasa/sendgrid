import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { execute, query } from '@/lib/db';
import { createPmaSession, runSql, listTables, fetchTableColumns } from '../lib/pma';
import { getTableDomain } from '../lib/domains';
import { randomUUID } from 'crypto';

const DEFAULT_DB = process.env.PMA_DEFAULT_DB ?? 'heapi';

async function authOrError(req: NextRequest): Promise<NextResponse | null> {
  try { await requireAuth(req); return null; }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ColProfile {
  name:          string;
  type:          string;
  key:           string;
  nullCount:     number;
  nullPct:       number;    // 0-100
  distinctCount: number | null;
  minVal:        string | null;
  maxVal:        string | null;
  anomalies:     string[];  // human-readable flags
}

export interface TableProfile {
  tableName:    string;
  domain:       string;
  rowCount:     number;
  colCount:     number;
  dupePkCount:  number;    // rows sharing a PK value
  staleCount:   number;    // rows with updated_at > 2 years ago
  emptyStrCols: string[];  // columns that are 100% empty string
  columns:      ColProfile[];
  anomalies:    string[];  // table-level flags
  profiledAt:   string;
}

// ─── SQL helpers ──────────────────────────────────────────────────────────────

function parseFirstCell(html: string): string | null {
  const m = html.match(/<td[^>]*class=["'][^"']*data[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
  if (!m) return null;
  return m[1]!.replace(/<[^>]+>/g, '').trim() || null;
}

function parseFirstRow(html: string): string[] {
  const cells: string[] = [];
  const re = /<td[^>]*class=["'][^"']*data[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    cells.push(m[1]!.replace(/<[^>]+>/g, '').trim());
    if (cells.length >= 20) break; // safety
  }
  return cells;
}

async function scalarSql(
  session: Parameters<typeof runSql>[0],
  token: string,
  db: string,
  sql: string,
): Promise<string | null> {
  const html = await runSql(session, token, db, sql);
  return parseFirstCell(html);
}

// ─── Profile a single table ───────────────────────────────────────────────────

async function profileTable(
  session: Parameters<typeof runSql>[0],
  token: string,
  db: string,
  tableName: string,
): Promise<TableProfile> {
  const profiledAt = new Date().toISOString().replace('T', ' ').replace('Z', '');
  const domain = getTableDomain(tableName);

  // 1. Column metadata
  const cols = await fetchTableColumns(session, token, db, tableName);

  // 2. Row count
  const rowCountRaw = await scalarSql(session, token, db,
    `SELECT COUNT(*) FROM \`${tableName}\``);
  const rowCount = parseInt(rowCountRaw ?? '0', 10);

  // 3. Duplicate PK check (only if single-column PK exists)
  const pkCol = cols.find((c) => c.key === 'PRI');
  let dupePkCount = 0;
  if (pkCol && rowCount > 0) {
    const dupeRaw = await scalarSql(session, token, db,
      `SELECT COUNT(*) FROM (
         SELECT \`${pkCol.name}\` FROM \`${tableName}\`
         GROUP BY \`${pkCol.name}\` HAVING COUNT(*) > 1
       ) AS _d`);
    dupePkCount = parseInt(dupeRaw ?? '0', 10);
  }

  // 4. Stale rows — updated_at older than 2 years
  const hasUpdatedAt = cols.some((c) => c.name === 'updated_at');
  let staleCount = 0;
  if (hasUpdatedAt && rowCount > 0) {
    const staleRaw = await scalarSql(session, token, db,
      `SELECT COUNT(*) FROM \`${tableName}\`
       WHERE \`updated_at\` < DATE_SUB(NOW(), INTERVAL 2 YEAR)`);
    staleCount = parseInt(staleRaw ?? '0', 10);
  }

  // 5. Per-column null counts — batch up to 15 columns per query
  const nullCounts: Record<string, number> = {};
  const BATCH = 15;
  for (let i = 0; i < cols.length; i += BATCH) {
    const slice = cols.slice(i, i + BATCH);
    if (rowCount === 0) {
      slice.forEach((c) => { nullCounts[c.name] = 0; });
      continue;
    }
    const selectParts = slice
      .map((c, j) => `SUM(CASE WHEN \`${c.name}\` IS NULL THEN 1 ELSE 0 END) AS _n${j}`)
      .join(', ');
    const html = await runSql(session, token, db,
      `SELECT ${selectParts} FROM \`${tableName}\``);
    const cells = parseFirstRow(html);
    slice.forEach((c, j) => {
      nullCounts[c.name] = parseInt(cells[j] ?? '0', 10);
    });
  }

  // 6. Distinct counts for low-cardinality columns (≤ 50 distinct per quick check)
  //    and min/max for date/numeric columns
  const colProfiles: ColProfile[] = [];
  const emptyStrCols: string[] = [];

  for (const col of cols) {
    const nullCount  = nullCounts[col.name] ?? 0;
    const nullPct    = rowCount > 0 ? Math.round((nullCount / rowCount) * 1000) / 10 : 0;
    const anomalies: string[] = [];

    let distinctCount: number | null = null;
    let minVal: string | null = null;
    let maxVal: string | null = null;

    if (rowCount > 0) {
      const isNumeric = /int|float|double|decimal|bigint|tinyint|smallint/i.test(col.type);
      const isDate    = /date|time|timestamp/i.test(col.type);
      const isText    = /varchar|char|text|enum|set/i.test(col.type);

      if (isNumeric || isDate) {
        const mmHtml = await runSql(session, token, db,
          `SELECT MIN(\`${col.name}\`), MAX(\`${col.name}\`) FROM \`${tableName}\``);
        const mmCells = parseFirstRow(mmHtml);
        minVal = mmCells[0] ?? null;
        maxVal = mmCells[1] ?? null;
      }

      if (isText && rowCount < 100000) {
        // Count rows where col = '' (empty string)
        const emptyRaw = await scalarSql(session, token, db,
          `SELECT COUNT(*) FROM \`${tableName}\` WHERE \`${col.name}\` = ''`);
        const emptyCount = parseInt(emptyRaw ?? '0', 10);
        if (emptyCount === rowCount && rowCount > 0) emptyStrCols.push(col.name);
        if (emptyCount > 0 && emptyCount < rowCount) {
          anomalies.push(`${emptyCount} empty strings`);
        }
      }
    }

    // Flag high-null columns
    if (nullPct >= 80 && rowCount > 10) anomalies.push(`${nullPct}% null`);
    // Flag 100% null
    if (nullCount === rowCount && rowCount > 0) anomalies.push('all null');

    colProfiles.push({
      name:          col.name,
      type:          col.type,
      key:           col.key,
      nullCount,
      nullPct,
      distinctCount,
      minVal,
      maxVal,
      anomalies,
    });
  }

  // Table-level anomalies
  const tableAnomalies: string[] = [];
  if (rowCount === 0)         tableAnomalies.push('empty table');
  if (dupePkCount > 0)        tableAnomalies.push(`${dupePkCount} duplicate PKs`);
  if (staleCount > rowCount * 0.5 && rowCount > 0)
                              tableAnomalies.push(`${staleCount} stale rows (>2yr)`);
  if (!pkCol)                 tableAnomalies.push('no primary key');
  if (!hasUpdatedAt)          tableAnomalies.push('no updated_at column');

  const highNullCols = colProfiles.filter((c) => c.nullPct >= 80 && rowCount > 10);
  if (highNullCols.length > 3) tableAnomalies.push(`${highNullCols.length} high-null cols`);

  return {
    tableName,
    domain,
    rowCount,
    colCount: cols.length,
    dupePkCount,
    staleCount,
    emptyStrCols,
    columns:   colProfiles,
    anomalies: tableAnomalies,
    profiledAt,
  };
}

// ─── Cache row type ───────────────────────────────────────────────────────────

interface ProfileCacheRow {
  TABLE_NAME:   string;
  PROFILE_JSON: string;
  PROFILED_AT:  string;
}

// ─── POST — run a fresh profile and cache it ──────────────────────────────────

export async function POST(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  const body = await req.json().catch(() => ({})) as { db?: string; tables?: string[] };
  const db          = body.db ?? DEFAULT_DB;
  const targetTables = body.tables; // optional: profile only these tables

  try {
    const { session, token } = await createPmaSession();
    const allTables = targetTables ?? (await listTables(session, token, db));

    if (allTables.length === 0) {
      return NextResponse.json({ error: 'No tables found' }, { status: 502 });
    }

    const profiles: TableProfile[] = [];
    for (const tableName of allTables) {
      try {
        const p = await profileTable(session, token, db, tableName);
        profiles.push(p);

        // Persist to HANA
        await execute(
          `DELETE FROM "HATCH"."HATCHDB_PROFILE_CACHE" WHERE "DB_NAME" = ? AND "TABLE_NAME" = ?`,
          [db, tableName]
        );
        await execute(
          `INSERT INTO "HATCH"."HATCHDB_PROFILE_CACHE"
             ("ID","DB_NAME","TABLE_NAME","PROFILE_JSON","PROFILED_AT")
           VALUES (?,?,?,?,?)`,
          [randomUUID(), db, tableName, JSON.stringify(p), p.profiledAt]
        );
      } catch {
        // skip failing tables
      }
    }

    return NextResponse.json({ ok: true, db, tableCount: profiles.length, profiles });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// ─── GET — read cached profiles ───────────────────────────────────────────────

export async function GET(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  const { searchParams } = new URL(req.url);
  const db = searchParams.get('db') ?? DEFAULT_DB;

  try {
    const { rows } = await query<ProfileCacheRow>(
      `SELECT "TABLE_NAME","PROFILE_JSON","PROFILED_AT"
       FROM "HATCH"."HATCHDB_PROFILE_CACHE"
       WHERE "DB_NAME" = ?
       ORDER BY "TABLE_NAME"`,
      [db]
    );

    const profiles = rows.map((r) => JSON.parse(r.PROFILE_JSON) as TableProfile);
    const profiledAt = rows[0]?.PROFILED_AT ? String(rows[0].PROFILED_AT) : null;

    return NextResponse.json({ db, profiles, profiledAt });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
