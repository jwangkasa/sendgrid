import { NextResponse } from 'next/server';
import { listOpenPrograms, partnerTypesForProgram } from '@/lib/referralEngine';

// GET /api/referrals/public/programs — open programs with their eligible partner types
export async function GET(): Promise<NextResponse> {
  try {
    const programs = await listOpenPrograms();
    const out = await Promise.all(
      programs.map(async (p) => ({
        id: p.ID,
        slug: p.SLUG,
        name: p.NAME,
        heroTitle: p.HERO_TITLE,
        tagline: p.TAGLINE,
        imageUrl: p.IMAGE_URL,
        accentColor: p.ACCENT_COLOR,
        expiresAt: p.EXPIRES_AT,
        partnerTypes: await partnerTypesForProgram(p.ID),
      }))
    );
    return NextResponse.json({ programs: out });
  } catch (err) {
    console.error('[GET /api/referrals/public/programs]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}