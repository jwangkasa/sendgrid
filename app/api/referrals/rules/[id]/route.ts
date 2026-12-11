import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { execute } from '@/lib/db';

type Ctx = { params: Promise<{ id: string }> };

const RulePatchSchema = z.object({
  allowed: z.boolean().optional(),
  rewardTypeId: z.string().nullable().optional(),
  rewardAmount: z.number().nonnegative().nullable().optional(),
  currency: z.string().length(3).optional(),
  restrictionNote: z.string().max(500).nullable().optional(),
  active: z.boolean().optional(),
});

// PATCH /api/referrals/rules/[id] — update one rule
export async function PATCH(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  const { id } = await ctx.params;

  let body: z.infer<typeof RulePatchSchema>;
  try {
    body = RulePatchSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid rule data', code: 'INVALID_DATA' }, { status: 400 });
  }

  try {
    await execute(
      'UPDATE "HATCH"."REFERRAL_RULES" SET "ALLOWED" = ?, "REWARD_TYPE_ID" = ?, "REWARD_AMOUNT" = ?, "CURRENCY" = ?, "RESTRICTION_NOTE" = ?, "ACTIVE" = ? WHERE "ID" = ?',
      [
        body.allowed !== undefined ? (body.allowed ? 'Y' : 'N') : undefined,
        body.allowed === true ? (body.rewardTypeId ?? null) : undefined,
        body.allowed === true ? (body.rewardAmount ?? null) : body.rewardAmount !== undefined && !body.allowed ? null : undefined,
        body.currency ?? 'SGD',
        body.restrictionNote !== undefined ? body.restrictionNote : undefined,
        body.active !== undefined ? (body.active ? 1 : 0) : undefined,
        id,
      ]
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[PATCH /api/referrals/rules/[id]]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}

// DELETE /api/referrals/rules/[id] — deactivate
export async function DELETE(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  const { id } = await ctx.params;
  try {
    await execute('UPDATE "HATCH"."REFERRAL_RULES" SET "ACTIVE" = 0 WHERE "ID" = ?', [id]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[DELETE /api/referrals/rules/[id]]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}