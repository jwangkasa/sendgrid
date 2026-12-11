import { NextRequest, NextResponse } from 'next/server';
import { getProgramBySlug, programLive, partnerTypesForProgram } from '@/lib/referralEngine';
import { parseDesign } from '@/lib/referralDesign';

const CACHE = { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } };

type Ctx = { params: Promise<{ slug: string }> };

// GET /api/referrals/public/programs/[slug] — program detail incl. liveness
export async function GET(_req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const { slug } = await ctx.params;
  try {
    const program = await getProgramBySlug(slug);
    if (!program) return NextResponse.json({ message: 'Program not found' }, { status: 404 });

    const live = programLive(program);
    const pageDesign = parseDesign(program.PAGE_DESIGN);
    return NextResponse.json({
      program: {
        id: program.ID,
        slug: program.SLUG,
        name: program.NAME,
        heroTitle: program.HERO_TITLE,
        tagline: program.TAGLINE,
        imageUrl: program.IMAGE_URL,
        accentColor: program.ACCENT_COLOR,
        formSchema: program.FORM_SCHEMA ? JSON.parse(program.FORM_SCHEMA) : null,
        termsText: program.TERMS_TEXT,
        termsVersion: program.TERMS_VERSION,
        expiresAt: program.EXPIRES_AT,
        pageDesign,
      },
      live: live.ok,
      reason: live.ok ? null : (live.reason ?? null),
      partnerTypes: await partnerTypesForProgram(program.ID),
    }, CACHE);
  } catch (err) {
    console.error('[GET /api/referrals/public/programs/[slug]]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}