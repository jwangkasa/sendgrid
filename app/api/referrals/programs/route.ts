import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query, execute } from '@/lib/db';

const ProgramCreateSchema = z.object({
  name: z.string().min(1).max(200),
  slug: z.string().min(1).max(100),
  protectionDays: z.number().int().positive().default(90),
  attributionDays: z.number().int().positive().default(30),
  extensionDays: z.number().int().positive().default(90),
  heroTitle: z.string().max(200).optional().or(z.literal('')),
  tagline: z.string().max(500).optional().or(z.literal('')),
  imageUrl: z.string().max(1000).optional().or(z.literal('')),
  accentColor: z.string().max(20).optional().or(z.literal('')),
  expiresAt: z.string().optional().nullable(),
  termsText: z.string().max(4000).optional().or(z.literal('')),
  formSchema: z.array(z.record(z.string(), z.unknown())).optional(),
});

// GET /api/referrals/programs — programs with rule counts (admin)
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  try {
    const res = await query<Record<string, unknown>>(
      `SELECT p."ID", p."NAME", p."SLUG", p."STATUS", p."STARTS_AT", p."EXPIRES_AT", p."PROTECTION_DAYS",
              p."ATTRIBUTION_DAYS", p."EXTENSION_DAYS", p."HERO_TITLE", p."TAGLINE", p."IMAGE_URL",
              p."ACCENT_COLOR", p."TERMS_TEXT", p."TERMS_VERSION", p."CREATED_AT",
              (SELECT COUNT(*) FROM "HATCH"."REFERRAL_RULES" r WHERE r."PROGRAM_ID" = p."ID") AS RULE_COUNT,
              (SELECT COUNT(*) FROM "HATCH"."REFERRALS" r2 WHERE r2."PROGRAM_ID" = p."ID") AS REFERRAL_COUNT
       FROM "HATCH"."REFERRAL_PROGRAMS" p
       ORDER BY p."CREATED_AT" DESC`
    );
    return NextResponse.json({ programs: res.rows });
  } catch (err) {
    console.error('[GET /api/referrals/programs]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}

// POST /api/referrals/programs — create program
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  let body: z.infer<typeof ProgramCreateSchema>;
  try {
    body = ProgramCreateSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid program data', code: 'INVALID_DATA' }, { status: 400 });
  }

  const slug = body.slug.trim().toLowerCase();
  const dup = await query('SELECT 1 AS X FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "SLUG" = ?', [slug]);
  if (dup.rows.length > 0) {
    return NextResponse.json({ message: 'A program with this slug already exists', code: 'DUPLICATE_SLUG' }, { status: 409 });
  }

  try {
    const id = uuidv4();
    await execute(
      'INSERT INTO "HATCH"."REFERRAL_PROGRAMS" ("ID", "NAME", "SLUG", "MODE", "STATUS", "STARTS_AT", "EXPIRES_AT", "PROTECTION_DAYS", "ATTRIBUTION_DAYS", "EXTENSION_DAYS", "MATCH_SCOPE", "FORM_SCHEMA", "HERO_TITLE", "TAGLINE", "IMAGE_URL", "ACCENT_COLOR", "TERMS_TEXT", "TERMS_VERSION") VALUES (?, ?, ?, \'link\', \'active\', NULL, ?, ?, ?, ?, \'exact\', ?, ?, ?, ?, ?, ?, 1)',
      [id, body.name.trim(), slug, body.expiresAt ? new Date(body.expiresAt).toISOString() : null, body.protectionDays, body.attributionDays, body.extensionDays, body.formSchema ? JSON.stringify(body.formSchema) : null, body.heroTitle || null, body.tagline || null, body.imageUrl || null, body.accentColor || null, body.termsText || null]
    );
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    if (err instanceof Error && /duplicate/i.test(err.message)) {
      return NextResponse.json({ message: 'A program with this slug already exists', code: 'DUPLICATE_SLUG' }, { status: 409 });
    }
    console.error('[POST /api/referrals/programs]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}