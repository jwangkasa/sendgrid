import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { payoutTransition, ReferralError } from '@/lib/referralEngine';
import { query } from '@/lib/db';
import { notifyPayoutPaid } from '@/lib/referralNotifications';

type Ctx = { params: Promise<{ id: string }> };

const Schema = z.object({ action: z.enum(['approve', 'pay']) });

// PATCH /api/referrals/payouts/[id] — finance approval / payment
export async function PATCH(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  const { id } = await ctx.params;

  let body: z.infer<typeof Schema>;
  try {
    body = Schema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid action', code: 'INVALID_DATA' }, { status: 400 });
  }

  try {
    const batch = await payoutTransition(id, body.action);

    if (body.action === 'pay') {
      // Notify each referrer with a line in this batch
      const lines = await query<{ EMAIL: string; FULL_NAME: string; TOTAL: number; CURRENCY: string }>(
        `SELECT ref."EMAIL", ref."FULL_NAME", SUM(pl."AMOUNT") AS TOTAL, MAX(pl."CURRENCY") AS CURRENCY
         FROM "HATCH"."PAYOUT_LINES" pl
         JOIN "HATCH"."REFERRERS" ref ON ref."ID" = pl."REFERRER_ID"
         WHERE pl."PAYOUT_ID" = ?
         GROUP BY ref."EMAIL", ref."FULL_NAME"`,
        [id]
      );
      for (const l of lines.rows) {
        void notifyPayoutPaid(l.EMAIL, l.FULL_NAME, Number(l.TOTAL), l.CURRENCY ?? 'SGD', id);
      }
    }

    return NextResponse.json({ ok: true, batch });
  } catch (err) {
    if (err instanceof ReferralError) {
      return NextResponse.json({ message: err.message, code: err.code }, { status: err.statusCode });
    }
    console.error('[PATCH /api/referrals/payouts/[id]]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}