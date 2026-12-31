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

    for (const [tableName, cols] of Object.entries(columnMap)) {
      const domain = getTableDomain(tableName);
      await execute(
        `INSERT INTO "HATCH"."HATCHDB_SCHEMA_CACHE"
           ("ID","DB_NAME","TABLE_NAME","COLUMNS_JSON","ROW_COUNT","DOMAIN","SYNCED_AT")
         VALUES (?,?,?,?,?,?,?)`,
        [randomUUID(), db, tableName, JSON.stringify(cols), null, domain, now]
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

      // Insert current snapshot + backup history rows
      for (const row of pageRows) {
        const rowObj: Record<string, string> = {};
        pageColumns.forEach((col, i) => { rowObj[col] = row[i] ?? ''; });

        // Build PK JSON for quick lookup
        const pkObj: Record<string, string> = {};
        pkCols.forEach((pk) => { pkObj[pk] = rowObj[pk] ?? ''; });
        const rowPk = pkCols.length > 0 ? JSON.stringify(pkObj) : null;
        const rowData = JSON.stringify(rowObj);

        await execute(
          `INSERT INTO "HATCH"."HATCHDB_DATA"
             ("ID","DB_NAME","TABLE_NAME","ROW_PK","ROW_DATA","SYNCED_AT")
           VALUES (?,?,?,?,?,?)`,
          [randomUUID(), db, tableName, rowPk, rowData, now]
        );

        await execute(
          `INSERT INTO "HATCH"."HATCHDB_DATA_BACKUP"
             ("ID","BACKUP_ID","DB_NAME","TABLE_NAME","ROW_PK","ROW_DATA","BACKUP_AT")
           VALUES (?,?,?,?,?,?,?)`,
          [randomUUID(), backupId, db, tableName, rowPk, rowData, now]
        );

        rowsBackedUp++;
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

