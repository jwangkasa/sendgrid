import { NextRequest, NextResponse } from 'next/server';
import { requireReferrerAuth, ReferrerIdentity } from '@/lib/referralAuth';
import { AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import { referrerLinksWithStats } from '@/lib/referralEngine';

// GET /api/referrals/me — referrer profile, program memberships, links
export async function GET(req: NextRequest): Promise<NextResponse> {
  let ident: ReferrerIdentity;
  try {
    ident = await requireReferrerAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  try {
    const [profileRes, memberships, links] = await Promise.all([
      query<{ FULL_NAME: string; COMPANY: string | null; PHONE: string | null; STATUS: string; CREATED_AT: string }>(
        'SELECT "FULL_NAME", "COMPANY", "PHONE", "STATUS", "CREATED_AT" FROM "HATCH"."REFERRERS" WHERE "ID" = ?',
        [ident.id]
      ),
      query<{ PROGRAM_ID: string; PROGRAM_NAME: string; SLUG: string; PARTNER_TYPE_ID: string; PARTNER_TYPE_NAME: string; STATUS: string; HERO_TITLE: string | null; TAGLINE: string | null; ACCENT_COLOR: string | null }>(
        `SELECT rp."PROGRAM_ID", p."NAME" AS PROGRAM_NAME, p."SLUG", rp."PARTNER_TYPE_ID", pt."NAME" AS PARTNER_TYPE_NAME,
                rp."STATUS", p."HERO_TITLE", p."TAGLINE", p."ACCENT_COLOR"
         FROM "HATCH"."REFERRER_PROGRAMS" rp
         JOIN "HATCH"."REFERRAL_PROGRAMS" p  ON p."ID" = rp."PROGRAM_ID"
         JOIN "HATCH"."PARTNER_TYPES"     pt ON pt."ID" = rp."PARTNER_TYPE_ID"
         WHERE rp."REFERRER_ID" = ?
         ORDER BY p."NAME"`,
        [ident.id]
      ),
      referrerLinksWithStats(ident.id),
    ]);

    const profile = profileRes.rows[0];
    return NextResponse.json({
      id: ident.id,
      email: ident.email,
      fullName: ident.fullName,
      company: profile?.COMPANY ?? null,
      phone: profile?.PHONE ?? null,
      status: profile?.STATUS ?? 'active',
      memberships,
      links,
    });
  } catch (err) {
    console.error('[GET /api/referrals/me]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}