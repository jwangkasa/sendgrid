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
  nullPct:       number;
  distinctCount: number | null;
  minVal:        string | null;
  maxVal:        string | null;
  anomalies:     string[];
}

export interface TableProfile {
  tableName:    string;
  domain:       string;
  rowCount:     number;
  colCount:     number;
  dupePkCount:  number;
  staleCount:   number;
  emptyStrCols: string[];
  columns:      ColProfile[];
  anomalies:    string[];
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
    if (cells.length >= 20) break;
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

  const cols = await fetchTableColumns(session, token, db, tableName);

  const rowCountRaw = await scalarSql(session, token, db, `SELECT COUNT(*) FROM \`${tableName}\``);
  const rowCount = parseInt(rowCountRaw ?? '0', 10);

  const pkCol = cols.find((c) => c.key === 'PRI');
  let dupePkCount = 0;
  if (pkCol && rowCount > 0) {
    const dupeRaw = await scalarSql(session, token, db,
      `SELECT COUNT(*) FROM (SELECT \`${pkCol.name}\` FROM \`${tableName}\` GROUP BY \`${pkCol.name}\` HAVING COUNT(*) > 1) AS _d`);
    dupePkCount = parseInt(dupeRaw ?? '0', 10);
  }

  const hasUpdatedAt = cols.some((c) => c.name === 'updated_at');
  let staleCount = 0;
  if (hasUpdatedAt && rowCount > 0) {
    const staleRaw = await scalarSql(session, token, db,
      `SELECT COUNT(*) FROM \`${tableName}\` WHERE \`updated_at\` < DATE_SUB(NOW(), INTERVAL 2 YEAR)`);
    staleCount = parseInt(staleRaw ?? '0', 10);
  }

  const nullCounts: Record<string, number> = {};
  const BATCH = 15;
  for (let i = 0; i < cols.length; i += BATCH) {
    const slice = cols.slice(i, i + BATCH);
    if (rowCount === 0) { slice.forEach((c) => { nullCounts[c.name] = 0; }); continue; }
    const selectParts = slice
      .map((c, j) => `SUM(CASE WHEN \`${c.name}\` IS NULL THEN 1 ELSE 0 END) AS _n${j}`)
      .join(', ');
    const html = await runSql(session, token, db, `SELECT ${selectParts} FROM \`${tableName}\``);
    const cells = parseFirstRow(html);
    slice.forEach((c, j) => { nullCounts[c.name] = parseInt(cells[j] ?? '0', 10); });
  }

  const colProfiles: ColProfile[] = [];
  const emptyStrCols: string[] = [];

  for (const col of cols) {
    const nullCount = nullCounts[col.name] ?? 0;
    const nullPct   = rowCount > 0 ? Math.round((nullCount / rowCount) * 1000) / 10 : 0;
    const anomalies: string[] = [];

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
        const emptyRaw = await scalarSql(session, token, db,
          `SELECT COUNT(*) FROM \`${tableName}\` WHERE \`${col.name}\` = ''`);
        const emptyCount = parseInt(emptyRaw ?? '0', 10);
        if (emptyCount === rowCount && rowCount > 0) emptyStrCols.push(col.name);
        if (emptyCount > 0 && emptyCount < rowCount) anomalies.push(`${emptyCount} empty strings`);
      }
    }

    if (nullPct >= 80 && rowCount > 10) anomalies.push(`${nullPct}% null`);
    if (nullCount === rowCount && rowCount > 0) anomalies.push('all null');

    colProfiles.push({ name: col.name, type: col.type, key: col.key, nullCount, nullPct, distinctCount: null, minVal, maxVal, anomalies });
  }

  const tableAnomalies: string[] = [];
  if (rowCount === 0)        tableAnomalies.push('empty table');
  if (dupePkCount > 0)       tableAnomalies.push(`${dupePkCount} duplicate PKs`);
  if (staleCount > rowCount * 0.5 && rowCount > 0) tableAnomalies.push(`${staleCount} stale rows (>2yr)`);
  if (!pkCol)                tableAnomalies.push('no primary key');
  if (!hasUpdatedAt)         tableAnomalies.push('no updated_at column');
  const highNullCols = colProfiles.filter((c) => c.nullPct >= 80 && rowCount > 10);
  if (highNullCols.length > 3) tableAnomalies.push(`${highNullCols.length} high-null cols`);

  return { tableName, domain, rowCount, colCount: cols.length, dupePkCount, staleCount, emptyStrCols, columns: colProfiles, anomalies: tableAnomalies, profiledAt };
}

// ─── HANA row types ───────────────────────────────────────────────────────────

interface ProfileCacheRow {
  TABLE_NAME:   string;
  PROFILE_JSON: string;
  PROFILED_AT:  string;
}

interface RunRow {
  RUN_ID:      string;
  STARTED_AT:  string;
  TABLE_COUNT: number;
  TOTAL_ROWS:  number;
}

// ─── POST — run a fresh snapshot, write cache + history ───────────────────────

export async function POST(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  const body = await req.json().catch(() => ({})) as { db?: string; tables?: string[] };
  const db           = body.db ?? DEFAULT_DB;
  const targetTables = body.tables;

  try {
    const { session, token } = await createPmaSession();
    const allTables = targetTables ?? (await listTables(session, token, db));
    if (allTables.length === 0) return NextResponse.json({ error: 'No tables found' }, { status: 502 });

    const runId    = randomUUID();
    const startedAt = new Date().toISOString().replace('T', ' ').replace('Z', '');

    // Record the run header immediately so the row exists even if profiling is partial
    await execute(
      `INSERT INTO "HATCH"."HATCHDB_SNAPSHOT_RUNS" ("RUN_ID","DB_NAME","STARTED_AT","TABLE_COUNT","TOTAL_ROWS")
       VALUES (?,?,?,?,?)`,
      [runId, db, startedAt, 0, 0]
    );

    const profiles: TableProfile[] = [];
    for (const tableName of allTables) {
      try {
        const p = await profileTable(session, token, db, tableName);
        profiles.push(p);

        // Update latest cache (overwrite)
        await execute(
          `DELETE FROM "HATCH"."HATCHDB_PROFILE_CACHE" WHERE "DB_NAME" = ? AND "TABLE_NAME" = ?`,
          [db, tableName]
        );
        await execute(
          `INSERT INTO "HATCH"."HATCHDB_PROFILE_CACHE" ("ID","DB_NAME","TABLE_NAME","PROFILE_JSON","PROFILED_AT")
           VALUES (?,?,?,?,?)`,
          [randomUUID(), db, tableName, JSON.stringify(p), p.profiledAt]
        );

        // Append to immutable history
        await execute(
          `INSERT INTO "HATCH"."HATCHDB_PROFILE_HISTORY" ("ID","RUN_ID","DB_NAME","TABLE_NAME","PROFILE_JSON","PROFILED_AT")
           VALUES (?,?,?,?,?,?)`,
          [randomUUID(), runId, db, tableName, JSON.stringify(p), p.profiledAt]
        );
      } catch {
        // skip failing tables
      }
    }

    // Update run header with final counts
    const totalRows = profiles.reduce((s, p) => s + p.rowCount, 0);
    await execute(
      `UPDATE "HATCH"."HATCHDB_SNAPSHOT_RUNS" SET "TABLE_COUNT" = ?, "TOTAL_ROWS" = ? WHERE "RUN_ID" = ?`,
      [profiles.length, totalRows, runId]
    );

    return NextResponse.json({ ok: true, db, runId, tableCount: profiles.length, totalRows, profiles });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// ─── GET — read a snapshot (latest cache or specific historical run) ──────────

export async function GET(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  const { searchParams } = new URL(req.url);
  const db    = searchParams.get('db')    ?? DEFAULT_DB;
  const runId = searchParams.get('runId');  // if set, read from history; else latest cache

  try {
    // List all runs for this DB (always returned so the UI can populate the selector)
    const { rows: runRows } = await query<RunRow>(
      `SELECT "RUN_ID","STARTED_AT","TABLE_COUNT","TOTAL_ROWS"
       FROM "HATCH"."HATCHDB_SNAPSHOT_RUNS"
       WHERE "DB_NAME" = ?
       ORDER BY "STARTED_AT" DESC`,
      [db]
    );
    const runs = runRows.map((r) => ({
      runId:      r.RUN_ID,
      startedAt:  String(r.STARTED_AT),
      tableCount: Number(r.TABLE_COUNT),
      totalRows:  Number(r.TOTAL_ROWS),
    }));

    // Load profiles — from history table if runId supplied, else from cache
    let profileRows: ProfileCacheRow[] = [];
    if (runId) {
      const { rows } = await query<ProfileCacheRow>(
        `SELECT "TABLE_NAME","PROFILE_JSON","PROFILED_AT"
         FROM "HATCH"."HATCHDB_PROFILE_HISTORY"
         WHERE "DB_NAME" = ? AND "RUN_ID" = ?
         ORDER BY "TABLE_NAME"`,
        [db, runId]
      );
      profileRows = rows;
    } else {
      const { rows } = await query<ProfileCacheRow>(
        `SELECT "TABLE_NAME","PROFILE_JSON","PROFILED_AT"
         FROM "HATCH"."HATCHDB_PROFILE_CACHE"
         WHERE "DB_NAME" = ?
         ORDER BY "TABLE_NAME"`,
        [db]
      );
      profileRows = rows;
    }

    const profiles = profileRows.map((r) => JSON.parse(r.PROFILE_JSON) as TableProfile);
    const profiledAt = profileRows[0]?.PROFILED_AT ? String(profileRows[0].PROFILED_AT) : null;

    return NextResponse.json({ db, runId: runId ?? runs[0]?.runId ?? null, profiles, profiledAt, runs });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

