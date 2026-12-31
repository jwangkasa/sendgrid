import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import type { CrmContact } from '@/lib/types';

interface CountRow { TOTAL: number }

export async function GET(req: NextRequest): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const page        = Math.max(1, parseInt(searchParams.get('page')     ?? '1',  10));
  const pageSize    = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') ?? '25', 10)));
  const offset      = (page - 1) * pageSize;
  const search      = (searchParams.get('search')      ?? '').trim();
  const contactType = searchParams.get('contactType')  ?? '';

  const conditions: string[]  = [];
  const params:     unknown[] = [];

  if (search) {
    const like = `%${search}%`;
    conditions.push('(LOWER("EMAIL") LIKE LOWER(?) OR LOWER("FIRST_NAME") LIKE LOWER(?) OR LOWER("LAST_NAME") LIKE LOWER(?) OR LOWER("COMPANY") LIKE LOWER(?))');
    params.push(like, like, like, like);
  }
  if (contactType) {
    conditions.push('"CONTACT_TYPE" = ?');
    params.push(contactType);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const [countRes, rowsRes] = await Promise.all([
      query<CountRow>(`SELECT COUNT(*) AS "TOTAL" FROM "HATCH"."CRM_CONTACTS" ${where}`, params),
      query<CrmContact>(
        `SELECT "ID", "EMAIL", "FIRST_NAME", "LAST_NAME", "COMPANY", "PHONE", "COMMENTS",
                "CONTACT_TYPE", "SOURCE",
                TO_VARCHAR("CREATED_AT", 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "CREATED_AT",
                TO_VARCHAR("UPDATED_AT", 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "UPDATED_AT"
         FROM "HATCH"."CRM_CONTACTS" ${where}
         ORDER BY "UPDATED_AT" DESC
         LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      ),
    ]);

    const total = Number(countRes.rows[0]?.TOTAL ?? 0);
    return NextResponse.json({ contacts: rowsRes.rows, total, page, pageSize, pageCount: Math.ceil(total / pageSize) });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `Database error: ${detail}` }, { status: 500 });
  }
}
