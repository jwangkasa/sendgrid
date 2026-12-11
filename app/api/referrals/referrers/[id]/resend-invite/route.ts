import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import { linkUrl } from '@/lib/referralEngine';
import { notifyReferrerInvite } from '@/lib/referralNotifications';

type Ctx = { params: Promise<{ id: string }> };

const Schema = z.object({
  programId: z.string().min(1).optional(),
});

// POST /api/referrals/referrers/[id]/resend-invite
// Re-sends the welcome email (code + share link + QR) to an existing referrer.
export async function POST(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  const { id } = await ctx.params;

  let body: z.infer<typeof Schema>;
  try {
    body = Schema.parse(await req.json());
  } catch {
    body = {};
  }

  try {
    const referrers = await query<{ EMAIL: string; FULL_NAME: string }>(
      'SELECT "EMAIL", "FULL_NAME" FROM "HATCH"."REFERRERS" WHERE "ID" = ?',
      [id]
    );
    const referrer = referrers.rows[0];
    if (!referrer) return NextResponse.json({ message: 'Referrer not found' }, { status: 404 });

    const linkRes = await query<{ CODE: string; PROGRAM_ID: string }>(
      body.programId
        ? 'SELECT "CODE", "PROGRAM_ID" FROM "HATCH"."REFERRAL_LINKS" WHERE "REFERRER_ID" = ? AND "PROGRAM_ID" = ?'
        : 'SELECT "CODE", "PROGRAM_ID" FROM "HATCH"."REFERRAL_LINKS" WHERE "REFERRER_ID" = ? ORDER BY "CREATED_AT" DESC LIMIT 1',
      body.programId ? [id, body.programId] : [id]
    );
    const link = linkRes.rows[0];
    if (!link) return NextResponse.json({ message: 'This referrer has no share link yet' }, { status: 404 });

    const prog = (await query<{ NAME: string }>('SELECT "NAME" FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "ID" = ?', [link.PROGRAM_ID])).rows[0];

    await notifyReferrerInvite(
      referrer.EMAIL,
      referrer.FULL_NAME,
      prog?.NAME ?? 'HatchEvent referral program',
      link.CODE,
      linkUrl(link.CODE, req)
    );
    return NextResponse.json({ ok: true, sentTo: referrer.EMAIL });
  } catch (err) {
    console.error('[POST /api/referrals/referrers/[id]/resend-invite]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}