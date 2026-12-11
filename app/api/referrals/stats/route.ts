import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { adminStats } from '@/lib/referralEngine';

// GET /api/referrals/stats — KPI summary for the admin portal
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  try {
    const stats = await adminStats();
    return NextResponse.json({ stats });
  } catch (err) {
    console.error('[GET /api/referrals/stats]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}