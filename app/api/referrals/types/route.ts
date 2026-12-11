import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';

// GET /api/referrals/types — partner / target / reward type catalogs
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  try {
    const [partnerTypes, targetTypes, rewardTypes] = await Promise.all([
      query('SELECT "ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE" FROM "HATCH"."PARTNER_TYPES" ORDER BY "NAME"'),
      query('SELECT "ID", "CODE", "NAME", "ACTIVE" FROM "HATCH"."TARGET_TYPES" ORDER BY "NAME"'),
      query('SELECT "ID", "CODE", "NAME", "ACTIVE" FROM "HATCH"."REWARD_TYPES" ORDER BY "NAME"'),
    ]);
    return NextResponse.json({
      partnerTypes: partnerTypes.rows,
      targetTypes: targetTypes.rows,
      rewardTypes: rewardTypes.rows,
    });
  } catch (err) {
    console.error('[GET /api/referrals/types]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}