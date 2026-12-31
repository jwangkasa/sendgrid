import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import { createPmaSession, runSql } from '@/app/api/hatchdb/lib/pma';
import { randomUUID } from 'crypto';
import type { EtlPipeline, EtlJoin, EtlMapping } from '@/lib/types';

interface PipelineRow {
  ID: string; NAME: string; TARGET_TYPE: string; ROOT_TABLE: string;
  JOINS_JSON: string; MAPPING_JSON: string;
}

function parseHtmlTableSimple(html: string): { columns: string[]; rows: string[][] } {
  const columns: string[] = [];
  const rows: string[][] = [];
  const SKIP = new Set(['edit', 'copy', 'delete', '', 'sort']);
  const thRegex = /<th[^>]*>([\s\S]*?)<\/th>/gi;
  let m: RegExpExecArray | null;
  while ((m = thRegex.exec(html)) !== null) {
    const raw = m[1]!.replace(/<[^>]+>/g, '').trim();
    if (!SKIP.has(raw.toLowerCase()) && raw.length > 0) columns.push(raw);
  }
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  while ((m = trRegex.exec(html)) !== null) {
    const tdRegex = /<td[^>]*class=["'][^"']*data[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi;
    const cells: string[] = [];
    let td: RegExpExecArray | null;
    while ((td = tdRegex.exec(m[1]!)) !== null) {
      cells.push(td[1]!.replace(/<[^>]+>/g, '').trim());
    }
    if (cells.length > 0) rows.push(cells);
  }
  return { columns, rows };
}

function buildJoinSql(rootTable: string, joins: EtlJoin[]): string {
  const rootAlias = 'r0';
  let sql = `SELECT * FROM \`${rootTable}\` AS ${rootAlias}`;
  joins.forEach((j, i) => {
    const alias = `j${i}`;
    sql += ` LEFT JOIN \`${j.table}\` AS ${alias} ON ${alias}.\`${j.fkCol}\` = ${rootAlias}.\`${j.pkCol}\``;
  });
  return sql;
}

function mapRow(
  columns: string[],
  cells: string[],
  rootTable: string,
  joins: EtlJoin[],
  mapping: EtlMapping[],
): Record<string, string | null> | null {
  const rowObj: Record<string, string> = {};
  columns.forEach((col, i) => { rowObj[col] = cells[i] ?? ''; });

  const record: Record<string, string | null> = {};
  for (const m of mapping) {
    // srcExpr is like "vendors.email" or plain "email"
    const parts = m.srcExpr.split('.');
    const colName = parts.length > 1 ? parts[1]! : parts[0]!;
    const val = rowObj[colName] ?? null;
    record[m.crmCol] = val === '' ? null : val;
  }

  // Require at minimum an email to create a CRM record
  if (!record['EMAIL']) return null;
  return record;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  const { id } = await context.params;

  try {
    const pipelineRes = await query<PipelineRow>(
      `SELECT "ID","NAME","TARGET_TYPE","ROOT_TABLE","JOINS_JSON","MAPPING_JSON"
       FROM "HATCH"."CRM_ETL_PIPELINES" WHERE "ID"=?`,
      [id]
    );
    const pipelineRow = pipelineRes.rows[0];
    if (!pipelineRow) return NextResponse.json({ message: 'Pipeline not found' }, { status: 404 });

    const pipeline: EtlPipeline = {
      ...pipelineRow,
      TARGET_TYPE:  pipelineRow.TARGET_TYPE as EtlPipeline['TARGET_TYPE'],
      JOINS_JSON:   JSON.parse(pipelineRow.JOINS_JSON)   as EtlJoin[],
      MAPPING_JSON: JSON.parse(pipelineRow.MAPPING_JSON) as EtlMapping[],
      LAST_RUN_AT:  null,
      LAST_ROW_COUNT: null,
      CREATED_AT:   '',
      UPDATED_AT:   '',
    };

    const { session, token } = await createPmaSession();

    // Build paginated JOIN query
    const baseSQL = buildJoinSql(pipeline.ROOT_TABLE, pipeline.JOINS_JSON);
    const PAGE_SIZE = 500;
    let offset = 0;
    const allRecords: Array<Record<string, string | null>> = [];
    let columns: string[] = [];

    while (true) {
      const sql = `${baseSQL} LIMIT ${PAGE_SIZE} OFFSET ${offset}`;
      const html = await runSql(session, token, 'heapi', sql);
      const page = parseHtmlTableSimple(html);
      if (columns.length === 0 && page.columns.length > 0) columns = page.columns;
      for (const cells of page.rows) {
        const rec = mapRow(columns, cells, pipeline.ROOT_TABLE, pipeline.JOINS_JSON, pipeline.MAPPING_JSON);
        if (rec) allRecords.push(rec);
      }
      if (page.rows.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }

    // Upsert into CRM_CONTACTS in batches of 50
    let inserted = 0;
    let upserted = 0;
    const source = `ETL:${pipeline.NAME}`;

    for (const rec of allRecords) {
      const email = rec['EMAIL']!;

      // Check existence
      const existRes = await query<{ ID: string }>(
        `SELECT "ID" FROM "HATCH"."CRM_CONTACTS" WHERE "EMAIL"=?`,
        [email]
      );

      if (existRes.rows.length > 0) {
        // Update — only source-of-truth fields, never PHONE/COMMENTS
        await query(
          `UPDATE "HATCH"."CRM_CONTACTS" SET
             "FIRST_NAME" = COALESCE(?, "FIRST_NAME"),
             "LAST_NAME"  = COALESCE(?, "LAST_NAME"),
             "COMPANY"    = COALESCE(?, "COMPANY"),
             "SOURCE"     = ?,
             "UPDATED_AT" = CURRENT_TIMESTAMP
           WHERE "EMAIL" = ?`,
          [
            rec['FIRST_NAME'] ?? null,
            rec['LAST_NAME']  ?? null,
            rec['COMPANY']    ?? null,
            source,
            email,
          ]
        );
        upserted++;
      } else {
        await query(
          `INSERT INTO "HATCH"."CRM_CONTACTS"
             ("ID","EMAIL","FIRST_NAME","LAST_NAME","COMPANY","PHONE","CONTACT_TYPE","SOURCE","CREATED_AT","UPDATED_AT")
           VALUES (?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
          [
            randomUUID(),
            email,
            rec['FIRST_NAME'] ?? null,
            rec['LAST_NAME']  ?? null,
            rec['COMPANY']    ?? null,
            rec['PHONE']      ?? null,
            pipeline.TARGET_TYPE,
            source,
          ]
        );
        inserted++;
      }
    }

    // Update pipeline run metadata
    await query(
      `UPDATE "HATCH"."CRM_ETL_PIPELINES"
       SET "LAST_RUN_AT"=CURRENT_TIMESTAMP,"LAST_ROW_COUNT"=?,"UPDATED_AT"=CURRENT_TIMESTAMP
       WHERE "ID"=?`,
      [inserted + upserted, id]
    );

    return NextResponse.json({ ok: true, inserted, upserted, total: inserted + upserted });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `ETL run failed: ${detail}` }, { status: 500 });
  }
}
