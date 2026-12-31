import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { execute } from '@/lib/db';
import { createPmaSession, listTables, fetchTableColumns } from '../lib/pma';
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

  const body = await req.json().catch(() => ({})) as { db?: string };
  const db   = body.db ?? DEFAULT_DB;

  try {
    const { session, token } = await createPmaSession();
    const tables = await listTables(session, token, db);

    if (tables.length === 0) {
      return NextResponse.json({ error: 'No tables found — check PMA credentials' }, { status: 502 });
    }

    // Fetch columns for all tables concurrently (20 at a time to avoid flooding PMA)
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

    // Delete existing rows for this db first
    await execute(`DELETE FROM "HATCH"."HATCHDB_SCHEMA_CACHE" WHERE "DB_NAME" = ?`, [db]);

    // Insert new rows
    for (const [tableName, cols] of Object.entries(columnMap)) {
      const domain = getTableDomain(tableName);
      await execute(
        `INSERT INTO "HATCH"."HATCHDB_SCHEMA_CACHE"
           ("ID","DB_NAME","TABLE_NAME","COLUMNS_JSON","ROW_COUNT","DOMAIN","SYNCED_AT")
         VALUES (?,?,?,?,?,?,?)`,
        [randomUUID(), db, tableName, JSON.stringify(cols), null, domain, now]
      );
    }

    return NextResponse.json({
      ok:         true,
      db,
      tableCount: tables.length,
      syncedAt:   now,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
