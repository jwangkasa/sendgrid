import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import { DOMAIN_MAP, SEED_TABLE_META } from '../lib/domains';

const DEFAULT_DB = process.env.PMA_DEFAULT_DB ?? 'heapi';

async function authOrError(req: NextRequest): Promise<NextResponse | null> {
  try { await requireAuth(req); return null; }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
}

interface CacheRow {
  TABLE_NAME:   string;
  COLUMNS_JSON: string;
  ROW_COUNT:    number | null;
  DOMAIN:       string;
  SYNCED_AT:    string | null;
}

interface TableMeta {
  tableName: string;
  domain:    string;
  rowCount:  number | null;
  syncedAt:  string | null;
  columns:   { name: string; type: string; nullable: string; key: string }[];
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  const { searchParams } = new URL(req.url);
  const db = searchParams.get('db') ?? DEFAULT_DB;

  try {
    const { rows } = await query<CacheRow>(
      `SELECT "TABLE_NAME","COLUMNS_JSON","ROW_COUNT","DOMAIN","SYNCED_AT"
       FROM "HATCH"."HATCHDB_SCHEMA_CACHE"
       WHERE "DB_NAME" = ?
       ORDER BY "TABLE_NAME"`,
      [db]
    );

    const tableMap: Record<string, TableMeta> = {};
    let lastSyncedAt: string | null = null;

    if (rows.length > 0) {
      for (const row of rows) {
        const tName  = row.TABLE_NAME;
        const cols   = JSON.parse(row.COLUMNS_JSON) as { name: string; type: string; nullable: string; key: string }[];
        const synced = row.SYNCED_AT ? String(row.SYNCED_AT) : null;
        if (synced && (!lastSyncedAt || synced > lastSyncedAt)) lastSyncedAt = synced;
        tableMap[tName] = {
          tableName: tName,
          domain:    row.DOMAIN ?? 'other',
          rowCount:  row.ROW_COUNT != null ? Number(row.ROW_COUNT) : null,
          syncedAt:  synced,
          columns:   cols,
        };
      }
    } else {
      // Fall back to seed data
      for (const [tName, meta] of Object.entries(SEED_TABLE_META)) {
        tableMap[tName] = {
          tableName: tName,
          domain:    'other',
          rowCount:  meta.rows,
          syncedAt:  null,
          columns:   meta.cols.map((c) => ({ name: c, type: 'unknown', nullable: 'YES', key: '' })),
        };
      }
      // Set domain from DOMAIN_MAP
      for (const [domainId, domain] of Object.entries(DOMAIN_MAP)) {
        for (const t of domain.tables) {
          if (tableMap[t]) tableMap[t].domain = domainId;
        }
      }
    }

    // Build domain-grouped response
    const domains = Object.entries(DOMAIN_MAP).map(([id, domain]) => ({
      id,
      label:  domain.label,
      emoji:  domain.emoji,
      tables: domain.tables.flatMap((t) => (tableMap[t] ? [tableMap[t]] : [])),
    })).filter((d) => d.tables.length > 0);

    const knownTables = new Set(Object.values(DOMAIN_MAP).flatMap((d) => d.tables));
    const uncategorized = Object.values(tableMap).filter((t) => !knownTables.has(t.tableName));

    return NextResponse.json({ db, domains, uncategorized, lastSyncedAt });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
