import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { execute } from '@/lib/db';

const RuleSchema = z.object({
  programId: z.string().min(1),
  partnerTypeId: z.string().min(1),
  targetTypeId: z.string().min(1),
  allowed: z.boolean(),
  rewardTypeId: z.string().nullable().optional(),
  rewardAmount: z.number().nonnegative().nullable().optional(),
  currency: z.string().length(3).optional(),
  restrictionNote: z.string().max(500).nullable().optional(),
  active: z.boolean().optional(),
});

// POST /api/referrals/rules — upsert one matrix cell (program x partner x target)
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  let body: z.infer<typeof RuleSchema>;
  try {
    body = RuleSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid rule data', code: 'INVALID_DATA' }, { status: 400 });
  }

  try {
    const existing = await execute(`UPDATE "HATCH"."REFERRAL_RULES" SET "ALLOWED" = ?, "REWARD_TYPE_ID" = ?, "REWARD_AMOUNT" = ?, "CURRENCY" = ?, "RESTRICTION_NOTE" = ?, "ACTIVE" = ? WHERE "PROGRAM_ID" = ? AND "PARTNER_TYPE_ID" = ? AND "TARGET_TYPE_ID" = ?`, [
      body.allowed ? 'Y' : 'N',
      body.allowed ? (body.rewardTypeId ?? null) : null,
      body.allowed ? (body.rewardAmount ?? null) : null,
      body.currency ?? 'SGD',
      body.allowed ? (body.restrictionNote ?? null) : null,
      body.active === false ? 0 : 1,
      body.programId, body.partnerTypeId, body.targetTypeId,
    ]);

    if (existing.rowsAffected === 0) {
      await execute(
        'INSERT INTO "HATCH"."REFERRAL_RULES" ("ID", "PROGRAM_ID", "PARTNER_TYPE_ID", "TARGET_TYPE_ID", "ALLOWED", "REWARD_TYPE_ID", "REWARD_AMOUNT", "CURRENCY", "RESTRICTION_NOTE", "ACTIVE", "CREATED_AT") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)',
        [uuidv4(), body.programId, body.partnerTypeId, body.targetTypeId, body.allowed ? 'Y' : 'N', body.allowed ? (body.rewardTypeId ?? null) : null, body.allowed ? (body.rewardAmount ?? null) : null, body.currency ?? 'SGD', body.allowed ? (body.restrictionNote ?? null) : null, body.active === false ? 0 : 1]
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[POST /api/referrals/rules]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}