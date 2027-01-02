import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { execute } from '@/lib/db';
import { createPmaSession, runSql } from '@/app/api/hatchdb/lib/pma';
import { z } from 'zod';

const BodySchema = z.object({
  sql:         z.string().min(10).max(50_000),
  targetTable: z.string().regex(/^[A-Z0-9_]{1,64}$/i, 'Invalid table name'),
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  let body: z.infer<typeof BodySchema>;
  try { body = BodySchema.parse(await req.json()); }
  catch (err) {
    const message = err instanceof z.ZodError ? err.errors.map((e) => e.message).join('; ') : 'Invalid body';
    return NextResponse.json({ message }, { status: 400 });
  }

  const { sql, targetTable } = body;
  const qualifiedName = `"HATCH"."${targetTable.toUpperCase()}"`;

  // Block any accidental mutation keywords in the SELECT
  if (/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE)\b/i.test(sql)) {
    return NextResponse.json({ message: 'SELECT portion must not contain DDL/DML statements' }, { status: 400 });
  }

  try {
    // 1. Dry-run the SELECT via PMA (MySQL) to validate + get row count
    const { session, token } = await createPmaSession();
    const countSql = `SELECT COUNT(*) AS cnt FROM (${sql}) AS _canvas_count`;
    let rowCount = 0;
    try {
      const countHtml = await runSql(session, token, 'heapi', countSql);
      const match = countHtml.match(/>(\d+)</);
      if (match) rowCount = parseInt(match[1]!, 10);
    } catch {
      // Non-fatal — proceed even if count fails
    }

    // 2. Drop existing HANA table if present
    try {
      await execute(`DROP TABLE ${qualifiedName}`, []);
    } catch {
      // Table may not exist — ignore
    }

    // 3. CREATE COLUMN TABLE in HANA using the MySQL SELECT result
    //    We materialise by fetching all rows from MySQL and inserting into HANA.
    //    For large result sets the SELECT is paginated 500 rows at a time.
    const PAGE = 500;
    let offset  = 0;
    let columns: string[] = [];
    let tableCreated = false;
    let totalInserted = 0;

    while (true) {
      const pageSql  = `${sql} LIMIT ${PAGE} OFFSET ${offset}`;
      const html     = await runSql(session, token, 'heapi', pageSql);

      // Parse columns from <th> headers
      if (!tableCreated) {
        const thRegex = /<th[^>]*>([\s\S]*?)<\/th>/gi;
        const SKIP    = new Set(['edit','copy','delete','','sort']);
        let m: RegExpExecArray | null;
        while ((m = thRegex.exec(html)) !== null) {
          const raw = m[1]!.replace(/<[^>]+>/g, '').trim();
          if (!SKIP.has(raw.toLowerCase()) && raw.length > 0) columns.push(raw);
        }
        if (columns.length === 0) break; // no data

        // Create HANA table with all columns as NVARCHAR(500)
        const colDefs = columns.map((c) => `"${c.replace(/"/g, '""')}" NVARCHAR(500)`).join(', ');
        await execute(`CREATE COLUMN TABLE ${qualifiedName} (${colDefs})`, []);
        tableCreated = true;
      }

      // Parse data rows
      const rows: string[][] = [];
      const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
      let tr: RegExpExecArray | null;
      while ((tr = trRegex.exec(html)) !== null) {
        const tdRegex = /<td[^>]*class=["'][^"']*data[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi;
        const cells: string[] = [];
        let td: RegExpExecArray | null;
        while ((td = tdRegex.exec(tr[1]!)) !== null) {
          cells.push(td[1]!.replace(/<[^>]+>/g, '').trim());
        }
        if (cells.length === columns.length) rows.push(cells);
      }

      if (rows.length === 0) break;

      // Batch insert into HANA using UNION ALL SELECT FROM DUMMY
      const BATCH = 50;
      for (let b = 0; b < rows.length; b += BATCH) {
        const slice    = rows.slice(b, b + BATCH);
        const colList  = columns.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
        const unionRows = slice
          .map((row) => `SELECT ${row.map((v) => `?`).join(', ')} FROM DUMMY`)
          .join(' UNION ALL ');
        const params   = slice.flat();
        await execute(
          `INSERT INTO ${qualifiedName} (${colList}) ${unionRows}`,
          params
        );
        totalInserted += slice.length;
      }

      if (rows.length < PAGE) break;
      offset += PAGE;
    }

    return NextResponse.json({ ok: true, table: targetTable.toUpperCase(), rowCount: totalInserted || rowCount });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `Canvas run failed: ${detail}` }, { status: 500 });
  }
}
