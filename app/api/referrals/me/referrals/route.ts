import { NextRequest, NextResponse } from 'next/server';
import { requireReferrerAuth, ReferrerIdentity } from '@/lib/referralAuth';
import { AuthError } from '@/lib/auth-middleware';
import { referrerReferrals } from '@/lib/referralEngine';

// GET /api/referrals/me/referrals — referrer's own referrals with timelines
export async function GET(req: NextRequest): Promise<NextResponse> {
  let ident: ReferrerIdentity;
  try {
    ident = await requireReferrerAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  try {
    const referrals = await referrerReferrals(ident.id);
    return NextResponse.json({ referrals });
  } catch (err) {
    console.error('[GET /api/referrals/me/referrals]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}