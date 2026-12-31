import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { createPmaSession, fetchTableRows } from '../lib/pma';

const DEFAULT_DB = process.env.PMA_DEFAULT_DB ?? 'heapi';

async function authOrError(req: NextRequest): Promise<NextResponse | null> {
  try { await requireAuth(req); return null; }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  const { searchParams } = new URL(req.url);
  const db    = searchParams.get('db')    ?? DEFAULT_DB;
  const table = searchParams.get('table') ?? '';
  const limit = Math.min(parseInt(searchParams.get('limit') ?? '25', 10), 100);

  if (!table) {
    return NextResponse.json({ error: 'table param required' }, { status: 400 });
  }

  try {
    const { session, token } = await createPmaSession();
    const { columns, rows }  = await fetchTableRows(session, token, db, table, limit);

    return NextResponse.json({ db, table, columns, rows, count: rows.length });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
