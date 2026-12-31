import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import type { CrmCampaignHistory } from '@/lib/types';

interface CountRow { TOTAL: number }
interface HistoryRow extends CrmCampaignHistory { RECIPIENT_COUNT: number }

export async function GET(req: NextRequest): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const page        = Math.max(1, parseInt(searchParams.get('page')    ?? '1', 10));
  const pageSize    = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') ?? '25', 10)));
  const offset      = (page - 1) * pageSize;
  const contactType = searchParams.get('contactType') ?? '';
  const status      = searchParams.get('status')      ?? '';
  const dateFrom    = searchParams.get('dateFrom')    ?? '';
  const dateTo      = searchParams.get('dateTo')      ?? '';

  const conditions: string[]  = [];
  const params:     unknown[] = [];

  if (contactType) { conditions.push('"CONTACT_TYPE" = ?'); params.push(contactType); }
  if (status)      { conditions.push('"STATUS" = ?');       params.push(status); }
  if (dateFrom)    { conditions.push('"SENT_AT" >= ?');     params.push(`${dateFrom} 00:00:00`); }
  if (dateTo)      { conditions.push('"SENT_AT" <= ?');     params.push(`${dateTo} 23:59:59`); }

  const batchWhere = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const [countRes, rowsRes] = await Promise.all([
      query<CountRow>(
        `SELECT COUNT(DISTINCT "BATCH_ID") AS "TOTAL" FROM "HATCH"."CRM_CAMPAIGN_HISTORY" ${batchWhere}`,
        params
      ),
      query<HistoryRow>(
        `SELECT "BATCH_ID", "CAMPAIGN_NAME", "CONTACT_TYPE",
                TO_VARCHAR(MIN("SENT_AT"), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "SENT_AT",
                MAX("STATUS") AS "STATUS",
                COUNT(*) AS "RECIPIENT_COUNT",
                MIN("ID") AS "ID",
                '' AS "CONTACT_EMAIL"
         FROM "HATCH"."CRM_CAMPAIGN_HISTORY"
         ${batchWhere}
         GROUP BY "BATCH_ID", "CAMPAIGN_NAME", "CONTACT_TYPE"
         ORDER BY MIN("SENT_AT") DESC
         LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      ),
    ]);

    const total = Number(countRes.rows[0]?.TOTAL ?? 0);
    return NextResponse.json({ history: rowsRes.rows, total, page, pageSize, pageCount: Math.ceil(total / pageSize) });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `Database error: ${detail}` }, { status: 500 });
  }
}
