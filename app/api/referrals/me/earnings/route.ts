import { NextRequest, NextResponse } from 'next/server';
import { requireReferrerAuth, ReferrerIdentity } from '@/lib/referralAuth';
import { AuthError } from '@/lib/auth-middleware';
import { referrerEarnings } from '@/lib/referralEngine';

// GET /api/referrals/me/earnings — pending / approved / paid by currency
export async function GET(req: NextRequest): Promise<NextResponse> {
  let ident: ReferrerIdentity;
  try {
    ident = await requireReferrerAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  try {
    const earnings = await referrerEarnings(ident.id);
    return NextResponse.json({ earnings });
  } catch (err) {
    console.error('[GET /api/referrals/me/earnings]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}