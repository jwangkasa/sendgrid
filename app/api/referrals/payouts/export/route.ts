import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import * as XLSX from 'xlsx';

// GET /api/referrals/payouts/export?batchId= — XLSX of paid/approved payout lines
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  const batchId = req.nextUrl.searchParams.get('batchId') ?? undefined;
  try {
    const res = await query<Record<string, unknown>>(
      `SELECT po."ID" AS BATCH_ID, po."STATUS" AS BATCH_STATUS, po."CREATED_AT" AS BATCH_CREATED,
              ref."FULL_NAME" AS REFERRER, ref."EMAIL" AS REFERRER_EMAIL, ref."COMPANY" AS REFERRER_COMPANY,
              pl."AMOUNT", pl."CURRENCY", r."FULL_NAME" AS REFERRED, r."COMPANY" AS REFERRED_COMPANY,
              c."REFERRAL_ID", c."PAID_AT"
       FROM "HATCH"."PAYOUT_LINES" pl
       JOIN "HATCH"."PAYOUTS" po ON po."ID" = pl."PAYOUT_ID"
       JOIN "HATCH"."COMMISSION_LEDGER" c ON c."ID" = pl."LEDGER_ID"
       JOIN "HATCH"."REFERRERS" ref ON ref."ID" = pl."REFERRER_ID"
       LEFT JOIN "HATCH"."REFERRALS" r ON r."ID" = c."REFERRAL_ID"
       ${batchId ? 'WHERE po."ID" = ?' : ''}
       ORDER BY po."CREATED_AT" DESC, ref."EMAIL"`,
      batchId ? [batchId] : []
    );

    const rows = res.rows.map((r) => ({
      'Batch ID': String(r.BATCH_ID),
      'Batch Status': String(r.BATCH_STATUS),
      'Batch Created': String(r.BATCH_CREATED),
      'Referrer': String(r.REFERRER),
      'Referrer Email': String(r.REFERRER_EMAIL),
      'Referrer Company': r.REFERRER_COMPANY ? String(r.REFERRER_COMPANY) : '',
      'Referee': r.REFERRED ? String(r.REFERRED) : '',
      'Referee Company': r.REFERRED_COMPANY ? String(r.REFERRED_COMPANY) : '',
      'Amount': Number(r.AMOUNT),
      'Currency': String(r.CURRENCY),
      'Paid At': r.PAID_AT ? String(r.PAID_AT) : '',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Payouts');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    return new NextResponse(buf, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="payouts${batchId ? '-' + batchId.slice(0, 8) : ''}.xlsx"`,
      },
    });
  } catch (err) {
    console.error('[GET /api/referrals/payouts/export]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}