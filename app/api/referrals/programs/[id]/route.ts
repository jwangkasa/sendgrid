import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query, execute } from '@/lib/db';
import { parseDesign, sanitizePageDesign, serializeDesign } from '@/lib/referralDesign';

type Ctx = { params: Promise<{ id: string }> };

const ProgramPatchSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  status: z.enum(['active', 'paused', 'ended']).optional(),
  expiresAt: z.string().nullable().optional(),
  protectionDays: z.number().int().positive().optional(),
  attributionDays: z.number().int().positive().optional(),
  extensionDays: z.number().int().positive().optional(),
  heroTitle: z.string().max(200).nullable().optional(),
  tagline: z.string().max(500).nullable().optional(),
  imageUrl: z.string().max(1000).nullable().optional(),
  accentColor: z.string().max(20).nullable().optional(),
  termsText: z.string().max(4000).nullable().optional(),
  termsVersion: z.number().int().optional(),
  formSchema: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
  pageDesign: z.string().max(20000).nullable().optional(),
});

async function adminOr401(req: NextRequest): Promise<boolean> {
  try {
    await requireAuth(req);
    return true;
  } catch (err) {
    if (err instanceof AuthError) {
      return false;
    }
    return false;
  }
}

function storePageDesign(raw: string | null): string | null {
  if (!raw) return null;
  try {
    return serializeDesign(sanitizePageDesign(JSON.parse(raw)));
  } catch {
    return null;
  }
}

// GET /api/referrals/programs/[id] — detail incl. reward matrix rows
export async function GET(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  if (!(await adminOr401(req))) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const program = (await query('SELECT * FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "ID" = ?', [id])).rows[0];
    if (!program) return NextResponse.json({ message: 'Not found' }, { status: 404 });
    const { PAGE_DESIGN, ...programRest } = program as Record<string, unknown>;
    const rules = await query<Record<string, unknown>>(
      `SELECT r."ID", r."PROGRAM_ID", r."PARTNER_TYPE_ID", r."TARGET_TYPE_ID", r."ALLOWED", r."REWARD_TYPE_ID",
              r."REWARD_AMOUNT", r."CURRENCY", r."RESTRICTION_NOTE", r."ACTIVE",
              pt."NAME" AS PARTNER_TYPE_NAME, tt."NAME" AS TARGET_TYPE_NAME, rt."CODE" AS REWARD_CODE
       FROM "HATCH"."REFERRAL_RULES" r
       JOIN "HATCH"."PARTNER_TYPES" pt ON pt."ID" = r."PARTNER_TYPE_ID"
       JOIN "HATCH"."TARGET_TYPES" tt ON tt."ID" = r."TARGET_TYPE_ID"
       LEFT JOIN "HATCH"."REWARD_TYPES" rt ON rt."ID" = r."REWARD_TYPE_ID"
       WHERE r."PROGRAM_ID" = ?
       ORDER BY pt."NAME", tt."NAME"`,
      [id]
    );
    return NextResponse.json({ appBase: process.env.NEXT_PUBLIC_APP_URL ?? null, program: { ...programRest, pageDesign: parseDesign(typeof PAGE_DESIGN === 'string' ? PAGE_DESIGN : null) }, rules: rules.rows });
  } catch (err) {
    console.error('[GET /api/referrals/programs/[id]]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}

// PATCH /api/referrals/programs/[id] — update program config
export async function PATCH(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  if (!(await adminOr401(req))) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const { id } = await ctx.params;

  let body: z.infer<typeof ProgramPatchSchema>;
  try {
    body = ProgramPatchSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid program data', code: 'INVALID_DATA' }, { status: 400 });
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  const push = (col: string, val: unknown) => { sets.push(`"${col}" = ?`); params.push(val); };

  if (body.name !== undefined) push('NAME', body.name.trim());
  if (body.status !== undefined) push('STATUS', body.status);
  if (body.expiresAt !== undefined) push('EXPIRES_AT', body.expiresAt ? new Date(body.expiresAt).toISOString() : null);
  if (body.protectionDays !== undefined) push('PROTECTION_DAYS', body.protectionDays);
  if (body.attributionDays !== undefined) push('ATTRIBUTION_DAYS', body.attributionDays);
  if (body.extensionDays !== undefined) push('EXTENSION_DAYS', body.extensionDays);
  if (body.heroTitle !== undefined) push('HERO_TITLE', body.heroTitle);
  if (body.tagline !== undefined) push('TAGLINE', body.tagline);
  if (body.imageUrl !== undefined) push('IMAGE_URL', body.imageUrl);
  if (body.accentColor !== undefined) push('ACCENT_COLOR', body.accentColor);
  if (body.termsText !== undefined) push('TERMS_TEXT', body.termsText);
  if (body.termsVersion !== undefined) push('TERMS_VERSION', body.termsVersion);
  if (body.formSchema !== undefined) push('FORM_SCHEMA', body.formSchema ? JSON.stringify(body.formSchema) : null);
  if (body.pageDesign !== undefined) push('PAGE_DESIGN', storePageDesign(body.pageDesign));

  if (sets.length === 0) return NextResponse.json({ ok: true });

  try {
    await execute(`UPDATE "HATCH"."REFERRAL_PROGRAMS" SET ${sets.join(', ')} WHERE "ID" = ?`, [...params, id]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[PATCH /api/referrals/programs/[id]]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}

// DELETE /api/referrals/programs/[id] — soft: end the program if it has history
export async function DELETE(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  if (!(await adminOr401(req))) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const refs = await query('SELECT COUNT(*) AS CNT FROM "HATCH"."REFERRALS" WHERE "PROGRAM_ID" = ?', [id]);
    if (Number(refs.rows[0]?.CNT ?? 0) > 0) {
      await execute('UPDATE "HATCH"."REFERRAL_PROGRAMS" SET "STATUS" = \'ended\' WHERE "ID" = ?', [id]);
      return NextResponse.json({ ok: true, ended: true });
    }
    await execute('DELETE FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "ID" = ?', [id]);
    return NextResponse.json({ ok: true, ended: false });
  } catch (err) {
    console.error('[DELETE /api/referrals/programs/[id]]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}