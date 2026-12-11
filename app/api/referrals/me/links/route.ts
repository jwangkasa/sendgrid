import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireReferrerAuth, ReferrerIdentity } from '@/lib/referralAuth';
import { AuthError } from '@/lib/auth-middleware';
import { onboardReferrer, ReferralError } from '@/lib/referralEngine';
import { query } from '@/lib/db';
import { notifyReferrerInvite } from '@/lib/referralNotifications';

// GET /api/referrals/me/links — covered by /api/referrals/me (links included).
// POST /api/referrals/me/links — join another program (per-program partner type).
export async function POST(req: NextRequest): Promise<NextResponse> {
  let ident: ReferrerIdentity;
  try {
    ident = await requireReferrerAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  const schema = z.object({ programId: z.string().min(1), partnerTypeId: z.string().min(1), consent: z.boolean() });
  let body: z.infer<typeof schema>;
  try {
    body = schema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid submission', code: 'INVALID_DATA' }, { status: 400 });
  }

  try {
    const result = await onboardReferrer({
      fullName: ident.fullName,
      email: ident.email,
      programId: body.programId,
      partnerTypeId: body.partnerTypeId,
      consent: body.consent,
      source: 'public',
    }, { req });
    try {
      const prog = (await query<{ NAME: string }>('SELECT "NAME" FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "ID" = ?', [body.programId])).rows[0];
      void notifyReferrerInvite(ident.email, ident.fullName, prog?.NAME ?? 'another program', result.code, result.linkUrl);
    } catch { /* non-fatal */ }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof ReferralError) {
      return NextResponse.json({ message: err.message, code: err.code }, { status: err.statusCode });
    }
    console.error('[POST /api/referrals/me/links]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}