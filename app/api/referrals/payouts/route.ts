import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { payoutList, payoutCreate, ReferralError } from '@/lib/referralEngine';

// GET /api/referrals/payouts — payout batches with lines
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  try {
    const batches = await payoutList();
    return NextResponse.json({ batches });
  } catch (err) {
    console.error('[GET /api/referrals/payouts]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}

// POST /api/referrals/payouts — build a batch from approved, unpaid ledger lines
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  const schema = z.object({ note: z.string().max(500).optional().or(z.literal('')) });
  let body: { note?: string };
  try {
    body = schema.parse(await req.json());
  } catch {
    body = {};
  }

  try {
    const batch = await payoutCreate(body.note || undefined);
    return NextResponse.json({ ok: true, batch });
  } catch (err) {
    if (err instanceof ReferralError) {
      return NextResponse.json({ message: err.message, code: err.code }, { status: err.statusCode });
    }
    console.error('[POST /api/referrals/payouts]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}