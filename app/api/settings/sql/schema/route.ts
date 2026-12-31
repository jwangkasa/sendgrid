import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';

const EXCLUDED_TABLES = new Set(['CRM_CUSTOM_FIELD_DEFS']);

interface SchemaTable {
  TABLE_NAME:   string;
  RECORD_COUNT: number;
  columns:      { COLUMN_NAME: string; DATA_TYPE_NAME: string; IS_NULLABLE: string; POSITION: number }[];
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  const schema = process.env.HANA_SCHEMA ?? 'HATCH';

  const [tablesRes, columnsRes] = await Promise.all([
    query<{ TABLE_NAME: string; RECORD_COUNT: number }>(
      `SELECT "TABLE_NAME", "RECORD_COUNT"
       FROM SYS.TABLES
       WHERE "SCHEMA_NAME" = ? AND "TABLE_TYPE" = 'ROW'
       ORDER BY "TABLE_NAME"`,
      [schema]
    ).catch(() => ({ rows: [] as { TABLE_NAME: string; RECORD_COUNT: number }[] })),

    query<{ TABLE_NAME: string; COLUMN_NAME: string; DATA_TYPE_NAME: string; IS_NULLABLE: string; POSITION: number }>(
      `SELECT "TABLE_NAME", "COLUMN_NAME", "DATA_TYPE_NAME", "IS_NULLABLE", "POSITION"
       FROM SYS.TABLE_COLUMNS
       WHERE "SCHEMA_NAME" = ?
       ORDER BY "TABLE_NAME", "POSITION"`,
      [schema]
    ).catch(() => ({ rows: [] as { TABLE_NAME: string; COLUMN_NAME: string; DATA_TYPE_NAME: string; IS_NULLABLE: string; POSITION: number }[] })),
  ]);

  const colsByTable = new Map<string, SchemaTable['columns']>();
  for (const col of columnsRes.rows) {
    if (!colsByTable.has(col.TABLE_NAME)) colsByTable.set(col.TABLE_NAME, []);
    colsByTable.get(col.TABLE_NAME)!.push({
      COLUMN_NAME:    col.COLUMN_NAME,
      DATA_TYPE_NAME: col.DATA_TYPE_NAME,
      IS_NULLABLE:    col.IS_NULLABLE,
      POSITION:       col.POSITION,
    });
  }

  const tables: SchemaTable[] = tablesRes.rows
    .filter(t => !EXCLUDED_TABLES.has(t.TABLE_NAME))
    .map(t => ({
      TABLE_NAME:   t.TABLE_NAME,
      RECORD_COUNT: t.RECORD_COUNT,
      columns:      colsByTable.get(t.TABLE_NAME) ?? [],
    }));

  return NextResponse.json({ schema, tables, tableCount: tables.length });
}
