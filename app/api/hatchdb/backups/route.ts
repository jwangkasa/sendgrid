import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';

const DEFAULT_DB = process.env.PMA_DEFAULT_DB ?? 'heapi';

async function authOrError(req: NextRequest): Promise<NextResponse | null> {
  try { await requireAuth(req); return null; }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
}

interface BackupRunRow {
  BACKUP_ID:  string;
  BACKUP_AT:  string;
  ROW_COUNT:  number;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  const { searchParams } = new URL(req.url);
  const db    = searchParams.get('db')    ?? DEFAULT_DB;
  const limit = Math.min(parseInt(searchParams.get('limit') ?? '20', 10), 100);

  try {
    const { rows } = await query<BackupRunRow>(
      `SELECT "BACKUP_ID", MIN("BACKUP_AT") AS "BACKUP_AT", COUNT(*) AS "ROW_COUNT"
       FROM "HATCH"."HATCHDB_DATA_BACKUP"
       WHERE "DB_NAME" = ?
       GROUP BY "BACKUP_ID"
       ORDER BY "BACKUP_AT" DESC
       LIMIT ?`,
      [db, limit]
    );

    const runs = rows.map((r) => ({
      backupId:  r.BACKUP_ID,
      backupAt:  r.BACKUP_AT ? String(r.BACKUP_AT) : null,
      rowCount:  Number(r.ROW_COUNT),
    }));

    return NextResponse.json({ db, runs });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
