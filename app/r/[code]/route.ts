import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { resolveLinkByCode, referrerIsBlocked, hashIp, appUrl } from '@/lib/referralEngine';
import { execute } from '@/lib/db';

type Ctx = { params: Promise<{ code: string }> };

// GET /r/[code] — log the click (touch), drop a first-party cookie, redirect
// to the branded landing page with the touch id attached.
export async function GET(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const { code } = await ctx.params;

  try {
    const link = await resolveLinkByCode(code);
    const touchId = uuidv4();
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

    await execute(
      'INSERT INTO "HATCH"."REFERRAL_TOUCHES" ("ID", "LINK_ID", "TS", "IP_HASH", "UA", "LANDING_URL", "COOKIE_ID") VALUES (?, ?, ?, ?, ?, ?, ?)',
      [touchId, link.LINK_ID, new Date().toISOString(), hashIp(ip), req.headers.get('user-agent')?.slice(0, 500) ?? null, '/r/' + code, touchId]
    );

    const res = NextResponse.redirect(
      new URL(`/refer/${link.PROGRAM_SLUG}/${code}?t=${touchId}`, appUrl(req))
    );
    // Visible to JS on the landing page so the signup POST can carry the touch id.
    res.cookies.set('ref_touch', touchId, { path: '/', sameSite: 'lax', maxAge: 60 * 60 * 24 * 30 });
    void referrerIsBlocked(link);
    return res;
  } catch {
    return NextResponse.redirect(new URL('/refer/invalid', appUrl(req)));
  }
}