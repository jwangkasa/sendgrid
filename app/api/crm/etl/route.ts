import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import { randomUUID } from 'crypto';
import type { EtlPipeline, EtlJoin, EtlMapping } from '@/lib/types';

interface PipelineRow {
  ID: string;
  NAME: string;
  TARGET_TYPE: string;
  ROOT_TABLE: string;
  JOINS_JSON: string;
  MAPPING_JSON: string;
  LAST_RUN_AT: string | null;
  LAST_ROW_COUNT: number | null;
  CREATED_AT: string;
  UPDATED_AT: string;
}

function toEtlPipeline(row: PipelineRow): EtlPipeline {
  return {
    ...row,
    TARGET_TYPE: row.TARGET_TYPE as EtlPipeline['TARGET_TYPE'],
    JOINS_JSON:  JSON.parse(row.JOINS_JSON)   as EtlJoin[],
    MAPPING_JSON: JSON.parse(row.MAPPING_JSON) as EtlMapping[],
  };
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  try {
    const res = await query<PipelineRow>(
      `SELECT "ID","NAME","TARGET_TYPE","ROOT_TABLE","JOINS_JSON","MAPPING_JSON",
              TO_VARCHAR("LAST_RUN_AT",'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "LAST_RUN_AT",
              "LAST_ROW_COUNT",
              TO_VARCHAR("CREATED_AT",'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "CREATED_AT",
              TO_VARCHAR("UPDATED_AT",'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "UPDATED_AT"
       FROM "HATCH"."CRM_ETL_PIPELINES"
       ORDER BY "UPDATED_AT" DESC`,
      []
    );
    return NextResponse.json({ pipelines: res.rows.map(toEtlPipeline) });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `Database error: ${detail}` }, { status: 500 });
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  try {
    const body = await req.json() as Partial<EtlPipeline> & { id?: string };
    const { id, NAME, TARGET_TYPE, ROOT_TABLE, JOINS_JSON, MAPPING_JSON } = body;

    if (!NAME || !TARGET_TYPE || !ROOT_TABLE || !JOINS_JSON || !MAPPING_JSON) {
      return NextResponse.json({ message: 'Missing required fields' }, { status: 400 });
    }

    const joinsStr   = JSON.stringify(JOINS_JSON);
    const mappingStr = JSON.stringify(MAPPING_JSON);
    const now        = 'CURRENT_TIMESTAMP';

    if (id) {
      // Update existing
      await query(
        `UPDATE "HATCH"."CRM_ETL_PIPELINES"
         SET "NAME"=?,"TARGET_TYPE"=?,"ROOT_TABLE"=?,"JOINS_JSON"=?,"MAPPING_JSON"=?,"UPDATED_AT"=${now}
         WHERE "ID"=?`,
        [NAME, TARGET_TYPE, ROOT_TABLE, joinsStr, mappingStr, id]
      );
      return NextResponse.json({ id });
    } else {
      const newId = randomUUID();
      await query(
        `INSERT INTO "HATCH"."CRM_ETL_PIPELINES"
           ("ID","NAME","TARGET_TYPE","ROOT_TABLE","JOINS_JSON","MAPPING_JSON","CREATED_AT","UPDATED_AT")
         VALUES (?,?,?,?,?,?,${now},${now})`,
        [newId, NAME, TARGET_TYPE, ROOT_TABLE, joinsStr, mappingStr]
      );
      return NextResponse.json({ id: newId }, { status: 201 });
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `Database error: ${detail}` }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ message: 'Missing id' }, { status: 400 });
  try {
    await query(`DELETE FROM "HATCH"."CRM_ETL_PIPELINES" WHERE "ID"=?`, [id]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `Database error: ${detail}` }, { status: 500 });
  }
}
