import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { setReferrerBlock, regenerateLinkCode, ReferralError } from '@/lib/referralEngine';

type Ctx = { params: Promise<{ id: string }> };

const ReferrerPatchSchema = z.object({
  action: z.enum(['block', 'unblock', 'regenerate']),
  reason: z.string().max(500).optional(),
  expiresAt: z.string().nullable().optional(),
  programId: z.string().optional(),
});

// PATCH /api/referrals/referrers/[id] — block / unblock / regenerate link code
export async function PATCH(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  const { id } = await ctx.params;

  let body: z.infer<typeof ReferrerPatchSchema>;
  try {
    body = ReferrerPatchSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid action', code: 'INVALID_DATA' }, { status: 400 });
  }

  try {
    if (body.action === 'block') {
      await setReferrerBlock(id, true, body.reason ?? undefined, body.expiresAt ?? undefined);
      return NextResponse.json({ ok: true });
    }
    if (body.action === 'unblock') {
      await setReferrerBlock(id, false);
      return NextResponse.json({ ok: true });
    }
    if (body.action === 'regenerate') {
      if (!body.programId) {
        return NextResponse.json({ message: 'programId is required', code: 'INVALID_DATA' }, { status: 400 });
      }
      const code = await regenerateLinkCode(id, body.programId);
      return NextResponse.json({ ok: true, code });
    }
    return NextResponse.json({ message: 'Unknown action' }, { status: 400 });
  } catch (err) {
    if (err instanceof ReferralError) {
      return NextResponse.json({ message: err.message, code: err.code }, { status: err.statusCode });
    }
    console.error('[PATCH /api/referrals/referrers/[id]]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}