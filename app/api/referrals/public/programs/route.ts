import { NextResponse } from 'next/server';
import { listOpenProgramsWithPartnerTypes } from '@/lib/referralEngine';

// GET /api/referrals/public/programs — open programs with their eligible partner types
export async function GET(): Promise<NextResponse> {
  try {
    const programs = await listOpenProgramsWithPartnerTypes();
    return NextResponse.json(
      { programs },
      { headers: { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300' } }
    );
  } catch (err) {
    console.error('[GET /api/referrals/public/programs]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}