import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { createPmaSession, runSql } from '@/app/api/hatchdb/lib/pma';
import { query } from '@/lib/db';
import type { FkEdge } from '@/lib/types';

// Logical relationships that exist in the app layer but have no declared FK constraint in MySQL.
const IMPLICIT_EDGES: FkEdge[] = [
  { fromTable: 'vendor_listings',               fromCol: 'user_id',              toTable: 'vendors',           toCol: 'id' },
  { fromTable: 'vendor_listings',               fromCol: 'primary_category_id',  toTable: 'vendor_categories', toCol: 'id' },
  { fromTable: 'vendor_listing_offers',         fromCol: 'listing_id',           toTable: 'vendor_listings',   toCol: 'id' },
  { fromTable: 'vendor_listing_features',       fromCol: 'listing_id',           toTable: 'vendor_listings',   toCol: 'id' },
  { fromTable: 'vendor_listing_media',          fromCol: 'listing_id',           toTable: 'vendor_listings',   toCol: 'id' },
  { fromTable: 'vendor_listing_amenities',      fromCol: 'listing_id',           toTable: 'vendor_listings',   toCol: 'id' },
  { fromTable: 'vendor_listing_service_areas',  fromCol: 'listing_id',           toTable: 'vendor_listings',   toCol: 'id' },
  { fromTable: 'vendor_listing_usps',           fromCol: 'listing_id',           toTable: 'vendor_listings',   toCol: 'id' },
  { fromTable: 'rfq_vendors',                   fromCol: 'rfq_id',               toTable: 'rfqs',              toCol: 'id' },
  { fromTable: 'rfq_vendors',                   fromCol: 'vendor_id',            toTable: 'vendors',           toCol: 'id' },
  { fromTable: 'rfqs',                          fromCol: 'event_id',             toTable: 'events',            toCol: 'id' },
  { fromTable: 'rfqs',                          fromCol: 'user_id',              toTable: 'users',             toCol: 'id' },
  { fromTable: 'events',                        fromCol: 'user_id',              toTable: 'users',             toCol: 'id' },
  { fromTable: 'orders',                        fromCol: 'user_id',              toTable: 'users',             toCol: 'id' },
  { fromTable: 'eo_vendor_reviews',             fromCol: 'vendor_id',            toTable: 'vendors',           toCol: 'id' },
  { fromTable: 'user_vendor',                   fromCol: 'user_id',              toTable: 'users',             toCol: 'id' },
  { fromTable: 'user_vendor',                   fromCol: 'vendor_id',            toTable: 'vendors',           toCol: 'id' },
];

interface SchemaRow { TABLE_NAME: string; COLUMNS_JSON: string }

function parseHtmlTableSimple(html: string): string[][] {
  const rows: string[][] = [];
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(html)) !== null) {
    const tdRegex = /<td[^>]*class=["'][^"']*data[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi;
    const cells: string[] = [];
    let tdMatch: RegExpExecArray | null;
    while ((tdMatch = tdRegex.exec(trMatch[1]!)) !== null) {
      cells.push(tdMatch[1]!.replace(/<[^>]+>/g, '').trim());
    }
    if (cells.length >= 4) rows.push(cells);
  }
  return rows;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  try {
    // Load column definitions from already-synced HATCHDB_SCHEMA_CACHE
    const schemaRes = await query<SchemaRow>(
      `SELECT "TABLE_NAME", "COLUMNS_JSON" FROM "HATCH"."HATCHDB_SCHEMA_CACHE" WHERE "DB_NAME" = 'heapi'`,
      []
    );
    const columnsByTable: Record<string, string[]> = {};
    for (const row of schemaRes.rows) {
      try {
        const cols = JSON.parse(row.COLUMNS_JSON) as Array<{ name: string }>;
        columnsByTable[row.TABLE_NAME] = cols.map((c) => c.name);
      } catch {
        columnsByTable[row.TABLE_NAME] = [];
      }
    }

    // Fetch FK relationships from information_schema via PMA
    const { session, token } = await createPmaSession();
    const fkSql = `
      SELECT
        TABLE_NAME,
        COLUMN_NAME,
        REFERENCED_TABLE_NAME,
        REFERENCED_COLUMN_NAME
      FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = 'heapi'
        AND REFERENCED_TABLE_NAME IS NOT NULL
      ORDER BY TABLE_NAME, COLUMN_NAME
    `;
    const html = await runSql(session, token, 'information_schema', fkSql);

    const fkRows = parseHtmlTableSimple(html);
    const declaredEdges: FkEdge[] = fkRows
      .filter((r) => r[0] && r[1] && r[2] && r[3])
      .map((r) => ({
        fromTable: r[0]!,
        fromCol:   r[1]!,
        toTable:   r[2]!,
        toCol:     r[3]!,
      }));

    // Merge implicit edges, skipping any already covered by a declared FK
    const declaredKeys = new Set(declaredEdges.map((e) => `${e.fromTable}.${e.fromCol}`));
    const extraEdges = IMPLICIT_EDGES.filter((e) => !declaredKeys.has(`${e.fromTable}.${e.fromCol}`));
    const edges = [...declaredEdges, ...extraEdges];

    return NextResponse.json({ edges, columnsByTable });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `Error fetching relations: ${detail}` }, { status: 500 });
  }
}
