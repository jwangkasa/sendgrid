import { NextRequest, NextResponse } from 'next/server';
import { resolveLinkByCode, referrerIsBlocked, programLive, allowedTargets, ReferralError } from '@/lib/referralEngine';
import { parseDesign } from '@/lib/referralDesign';

// Prevent every visitor from paying the cold HANA connection cost; the
// landing payload only changes when the program/admin edits branding.
// Short CDN cache: beats cold-HANA latency on repeat visits while keeping a
// freshly saved design visible within ~1 minute.
const CACHE = { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } };

type Ctx = { params: Promise<{ code: string }> };

// GET /api/referrals/public/links/[code] — landing-page payload for a referral link.
// Never reveals who holds the claim; a blocked referrer link just looks inactive.
export async function GET(_req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const { code } = await ctx.params;
  try {
    const link = await resolveLinkByCode(code);
    const blocked = referrerIsBlocked(link);
    const live = programLive({
      STATUS: link.PROGRAM_STATUS,
      STARTS_AT: link.PROGRAM_STARTS_AT,
      EXPIRES_AT: link.PROGRAM_EXPIRES_AT,
    });

    if (blocked || !live.ok) {
      return NextResponse.json({
        ok: false,
        reason: blocked
          ? 'This referral link is no longer active.'
          : (live.reason ?? 'This program is not accepting referrals right now.'),
        program: { name: link.PROGRAM_NAME, slug: link.PROGRAM_SLUG, ended: !live.ok },
      }, CACHE);
    }

    const referrerName = link.REFERRER_NAME.trim().split(/\s+/);
    const masked = referrerName[0]
      ? referrerName[0] + (referrerName.length > 1 ? ' ' + referrerName[referrerName.length - 1][0] + '.' : '')
      : 'your friend';

    return NextResponse.json({
      ok: true,
      program: {
        name: link.PROGRAM_NAME,
        slug: link.PROGRAM_SLUG,
        heroTitle: link.HERO_TITLE,
        tagline: link.TAGLINE,
        imageUrl: link.IMAGE_URL,
        accentColor: link.ACCENT_COLOR,
        formSchema: link.FORM_SCHEMA ? JSON.parse(link.FORM_SCHEMA) : null,
        termsText: link.TERMS_TEXT,
        termsVersion: link.TERMS_VERSION,
        expiresAt: link.PROGRAM_EXPIRES_AT,
        pageDesign: parseDesign(link.PAGE_DESIGN),
      },
      referrerName: masked,
      targets: await allowedTargets(link.PROGRAM_ID, link.PARTNER_TYPE_ID),
    }, CACHE);
  } catch (err) {
    if (err instanceof ReferralError && err.statusCode === 404) {
      return NextResponse.json({ message: 'Invalid referral link' }, { status: 404 });
    }
    console.error('[GET /api/referrals/public/links/[code]]', err);
    return NextResponse.json({ message: 'Invalid referral link' }, { status: 404 });
  }
}