import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { listReferrals } from '@/lib/referralEngine';

// GET /api/referrals?status=&programId=&search=&page=&pageSize=
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const status = sp.get('status') ?? undefined;
  const programId = sp.get('programId') ?? undefined;
  const search = sp.get('search') ?? undefined;
  const page = Math.max(1, parseInt(sp.get('page') ?? '1', 10));
  const pageSize = Math.min(100, Math.max(1, parseInt(sp.get('pageSize') ?? '25', 10)));

  try {
    const { rows, total } = await listReferrals(status, programId, search, page, pageSize);
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    return NextResponse.json({ referrals: rows, total, page, pageSize, pageCount });
  } catch (err) {
    console.error('[GET /api/referrals]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}