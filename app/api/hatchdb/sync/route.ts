import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { execute } from '@/lib/db';
import { createPmaSession, listTables, fetchTableColumns, fetchAllRows } from '../lib/pma';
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

export async function POST(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  const body = await req.json().catch(() => ({})) as { db?: string; backup?: boolean };
  const db     = body.db ?? DEFAULT_DB;
  const backup = body.backup === true;

  try {
    const { session, token } = await createPmaSession();
    const tables = await listTables(session, token, db);

    if (tables.length === 0) {
      return NextResponse.json({ error: 'No tables found — check PMA credentials' }, { status: 502 });
    }

    // ── Schema sync (always) ──────────────────────────────────────────────────
    const CHUNK = 20;
    const columnMap: Record<string, { name: string; type: string; nullable: string; key: string }[]> = {};

    for (let i = 0; i < tables.length; i += CHUNK) {
      const slice = tables.slice(i, i + CHUNK);
      const results = await Promise.all(
        slice.map(async (t) => {
          const cols = await fetchTableColumns(session, token, db, t);
          return { table: t, cols };
        })
      );
      for (const { table, cols } of results) {
        columnMap[table] = cols;
      }
    }

    const now = new Date().toISOString().replace('T', ' ').replace('Z', '');

    await execute(`DELETE FROM "HATCH"."HATCHDB_SCHEMA_CACHE" WHERE "DB_NAME" = ?`, [db]);

    const schemaEntries = Object.entries(columnMap);
    const SCHEMA_BATCH = 20;
    for (let i = 0; i < schemaEntries.length; i += SCHEMA_BATCH) {
      const slice = schemaEntries.slice(i, i + SCHEMA_BATCH);
      const unionRows = slice.map(() => 'SELECT ?,?,?,?,?,?,? FROM DUMMY').join(' UNION ALL ');
      const params: unknown[] = [];
      slice.forEach(([tableName, cols]) => {
        params.push(randomUUID(), db, tableName, JSON.stringify(cols), null, getTableDomain(tableName), now);
      });
      await execute(
        `INSERT INTO "HATCH"."HATCHDB_SCHEMA_CACHE" ("ID","DB_NAME","TABLE_NAME","COLUMNS_JSON","ROW_COUNT","DOMAIN","SYNCED_AT") ${unionRows}`,
        params
      );
    }

    // ── Data backup (optional) ────────────────────────────────────────────────
    if (!backup) {
      return NextResponse.json({ ok: true, db, tableCount: tables.length, syncedAt: now });
    }

    const backupId = randomUUID();
    let rowsBackedUp = 0;

    // Process tables sequentially to keep HANA connection pressure manageable
    for (const tableName of tables) {
      const cols = columnMap[tableName] ?? [];
      const pkCols = cols.filter((c) => c.key === 'PRI').map((c) => c.name);

      let pageRows: string[][] = [];
      let pageColumns: string[] = [];

      try {
        const fetched = await fetchAllRows(session, token, db, tableName);
        pageRows    = fetched.rows;
        pageColumns = fetched.columns;
      } catch {
        // If a table fails, skip it rather than aborting the whole backup
        continue;
      }

      if (pageRows.length === 0) continue;

      // Delete existing snapshot for this table
      await execute(
        `DELETE FROM "HATCH"."HATCHDB_DATA" WHERE "DB_NAME" = ? AND "TABLE_NAME" = ?`,
        [db, tableName]
      );

      // Build row objects once
      const rowObjects = pageRows.map((row) => {
        const rowObj: Record<string, string> = {};
        pageColumns.forEach((col, i) => { rowObj[col] = row[i] ?? ''; });
        const pkObj: Record<string, string> = {};
        pkCols.forEach((pk) => { pkObj[pk] = rowObj[pk] ?? ''; });
        return {
          rowPk:   pkCols.length > 0 ? JSON.stringify(pkObj) : null,
          rowData: JSON.stringify(rowObj),
        };
      });

      // Batch insert — 50 rows per statement to stay under HANA param limits
      const BATCH = 50;
      for (let b = 0; b < rowObjects.length; b += BATCH) {
        const slice = rowObjects.slice(b, b + BATCH);

        // HATCHDB_DATA (current snapshot)
        const dataUnionRows = slice.map(() => 'SELECT ?,?,?,?,?,? FROM DUMMY').join(' UNION ALL ');
        const dataParams: unknown[] = [];
        slice.forEach(({ rowPk, rowData }) => {
          dataParams.push(randomUUID(), db, tableName, rowPk, rowData, now);
        });
        await execute(
          `INSERT INTO "HATCH"."HATCHDB_DATA" ("ID","DB_NAME","TABLE_NAME","ROW_PK","ROW_DATA","SYNCED_AT") ${dataUnionRows}`,
          dataParams
        );

        // HATCHDB_DATA_BACKUP (immutable history)
        const backupUnionRows = slice.map(() => 'SELECT ?,?,?,?,?,?,? FROM DUMMY').join(' UNION ALL ');
        const backupParams: unknown[] = [];
        slice.forEach(({ rowPk, rowData }) => {
          backupParams.push(randomUUID(), backupId, db, tableName, rowPk, rowData, now);
        });
        await execute(
          `INSERT INTO "HATCH"."HATCHDB_DATA_BACKUP" ("ID","BACKUP_ID","DB_NAME","TABLE_NAME","ROW_PK","ROW_DATA","BACKUP_AT") ${backupUnionRows}`,
          backupParams
        );

        rowsBackedUp += slice.length;
      }
    }

    return NextResponse.json({
      ok:           true,
      db,
      tableCount:   tables.length,
      rowsBackedUp,
      backupId,
      syncedAt:     now,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

