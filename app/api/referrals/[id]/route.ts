import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { transitionReferral, adjustReward, ReferralError, TransitionAction } from '@/lib/referralEngine';

type Ctx = { params: Promise<{ id: string }> };

const TransitionSchema = z.object({
  action: z.enum(['accept', 'reject', 'convert', 'approve_commission', 'mark_paid', 'dispute', 'resolve_dispute', 'extend', 'adjust_reward']),
  note: z.string().max(2000).optional().nullable(),
  reason: z.string().max(50).optional().nullable(),
  rewardAmount: z.number().nonnegative().optional(),
  currency: z.string().length(3).optional(),
});

// PATCH /api/referrals/[id] — manual lifecycle transition (admin)
export async function PATCH(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  let email: string;
  try {
    const auth = await requireAuth(req);
    email = auth.email ?? 'admin';
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  const { id } = await ctx.params;

  let body: z.infer<typeof TransitionSchema>;
  try {
    body = TransitionSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid action', code: 'INVALID_DATA' }, { status: 400 });
  }

  try {
    if (body.action === 'adjust_reward') {
      if (body.rewardAmount == null || !body.currency) {
        return NextResponse.json({ message: 'rewardAmount and currency are required', code: 'INVALID_DATA' }, { status: 400 });
      }
      await adjustReward(id, body.rewardAmount, body.currency, body.note ?? null);
      return NextResponse.json({ ok: true, id });
    }

    const result = await transitionReferral(id, body.action as TransitionAction, email, body.note ?? undefined, body.reason ?? undefined);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof ReferralError) {
      return NextResponse.json({ message: err.message, code: err.code }, { status: err.statusCode });
    }
    console.error('[PATCH /api/referrals/[id]]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}