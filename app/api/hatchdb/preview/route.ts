import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { createPmaSession, runSql } from '../lib/pma';

const DEFAULT_DB = process.env.PMA_DEFAULT_DB ?? 'heapi';

async function authOrError(req: NextRequest): Promise<NextResponse | null> {
  try { await requireAuth(req); return null; }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
}

function parseHtmlGrid(html: string): { columns: string[]; rows: string[][] } {
  const columns: string[] = [];
  const rows: string[][] = [];

  // Extract column headers from <th> elements (skip checkbox/action columns)
  const SKIP = new Set(['edit', 'copy', 'delete', '', 'sort']);
  const thRe = /<th[^>]*>([\s\S]*?)<\/th>/gi;
  let m: RegExpExecArray | null;
  while ((m = thRe.exec(html)) !== null) {
    const text = m[1]!.replace(/<[^>]+>/g, '').trim();
    if (!SKIP.has(text.toLowerCase()) && text.length > 0) columns.push(text);
  }

  // Extract data rows — only <td class="data ..."> cells
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  while ((m = trRe.exec(html)) !== null) {
    const tdRe = /<td[^>]*class=["'][^"']*\bdata\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi;
    const cells: string[] = [];
    let td: RegExpExecArray | null;
    while ((td = tdRe.exec(m[1]!)) !== null) {
      cells.push(td[1]!.replace(/<[^>]+>/g, '').trim());
    }
    if (cells.length > 0) rows.push(cells);
  }

  return { columns, rows };
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  const { searchParams } = new URL(req.url);
  const db     = searchParams.get('db')     ?? DEFAULT_DB;
  const table  = searchParams.get('table')  ?? '';
  const limit  = Math.min(parseInt(searchParams.get('limit')  ?? '100', 10), 500);
  const offset = Math.max(parseInt(searchParams.get('offset') ?? '0',   10), 0);

  if (!table) {
    return NextResponse.json({ error: 'table param required' }, { status: 400 });
  }

  try {
    const { session, token } = await createPmaSession();

    // Get total row count
    const countHtml = await runSql(session, token, db,
      `SELECT COUNT(*) FROM \`${table}\``);
    const countMatch = countHtml.match(/<td[^>]*class=["'][^"']*\bdata\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
    const total = parseInt(countMatch?.[1]?.replace(/<[^>]+>/g, '').trim() ?? '0', 10);

    // Fetch the page
    const pageHtml = await runSql(session, token, db,
      `SELECT * FROM \`${table}\` LIMIT ${limit} OFFSET ${offset}`);
    const { columns, rows } = parseHtmlGrid(pageHtml);

    return NextResponse.json({ db, table, columns, rows, total, offset, limit });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

