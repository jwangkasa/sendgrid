import { NextRequest, NextResponse } from 'next/server';
import { availability } from '@/lib/referralEngine';

// GET /api/referrals/public/availability?company=&email=
export async function GET(req: NextRequest): Promise<NextResponse> {
  const company = req.nextUrl.searchParams.get('company') ?? undefined;
  const email = req.nextUrl.searchParams.get('email') ?? undefined;
  try {
    const result = await availability(company, email);
    return NextResponse.json(result, { headers: { 'Cache-Control': 'public, s-maxage=60' } });
  } catch (err) {
    console.error('[GET /api/referrals/public/availability]', err);
    return NextResponse.json({ status: 'available' }); // fail open for a UX hint
  }
}