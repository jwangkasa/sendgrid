import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import { onboardReferrer, ReferralError, linkUrl } from '@/lib/referralEngine';
import { notifyReferrerInvite } from '@/lib/referralNotifications';

const AddReferrerSchema = z.object({
  fullName: z.string().min(1).max(200),
  email: z.string().email().max(320),
  company: z.string().max(200).optional().or(z.literal('')),
  phone: z.string().max(50).optional().or(z.literal('')),
  programId: z.string().min(1),
  partnerTypeId: z.string().min(1),
});

// GET /api/referrals/referrers — list referrers (admin)
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
  try {
    const res = await query<Record<string, unknown>>(
      `SELECT r."ID", r."EMAIL", r."FULL_NAME", r."COMPANY", r."PHONE", r."SOURCE", r."STATUS",
              r."BLOCK_REASON", r."BLOCK_EXPIRES_AT", r."CREATED_AT",
              (SELECT COUNT(*) FROM "HATCH"."REFERRER_PROGRAMS" rp WHERE rp."REFERRER_ID" = r."ID") AS PROGRAMS,
              (SELECT COUNT(*) FROM "HATCH"."REFERRALS" rr WHERE rr."REFERRER_ID" = r."ID") AS REFERRALS
       FROM "HATCH"."REFERRERS" r
       ORDER BY r."CREATED_AT" DESC
       LIMIT 500`
    );
    const linksRes = await query<Record<string, unknown>>(
      `SELECT l."REFERRER_ID", l."ID", l."CODE", l."PROGRAM_ID", l."CREATED_AT", p."NAME" AS PROGRAM_NAME
       FROM "HATCH"."REFERRAL_LINKS" l
       JOIN "HATCH"."REFERRAL_PROGRAMS" p ON p."ID" = l."PROGRAM_ID"
       ORDER BY l."CREATED_AT" DESC`
    );
    const linksByReferrer = new Map<string, { id: string; code: string; programId: string; programName: string; url: string }[]>();
    for (const l of linksRes.rows) {
      const key = String(l.REFERRER_ID);
      if (!linksByReferrer.has(key)) linksByReferrer.set(key, []);
      linksByReferrer.get(key)!.push({
        id: String(l.ID),
        code: String(l.CODE),
        programId: String(l.PROGRAM_ID),
        programName: String(l.PROGRAM_NAME),
        url: linkUrl(String(l.CODE), req),
      });
    }
    return NextResponse.json({
      appBase: process.env.NEXT_PUBLIC_APP_URL ?? null,
      referrers: res.rows.map((r) => ({ ...r, links: linksByReferrer.get(String(r.ID)) ?? [] })),
    });
  } catch (err) {
    console.error('[GET /api/referrals/referrers]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}

// POST /api/referrals/referrers — add an internal referrer (staff-created)
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  let body: z.infer<typeof AddReferrerSchema>;
  try {
    body = AddReferrerSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid referrer data', code: 'INVALID_DATA' }, { status: 400 });
  }

  try {
    const result = await onboardReferrer({
      fullName: body.fullName.trim(),
      email: body.email.trim().toLowerCase(),
      company: body.company || undefined,
      phone: body.phone || undefined,
      programId: body.programId,
      partnerTypeId: body.partnerTypeId,
      consent: true,
      source: 'internal',
    }, { req });
    // Welcome email with link + QR to the new referrer (non-blocking)
    try {
      const prog = (await query<{ NAME: string }>('SELECT "NAME" FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "ID" = ?', [body.programId])).rows[0];
      void notifyReferrerInvite(
        body.email.trim().toLowerCase(),
        body.fullName.trim(),
        prog?.NAME ?? 'HatchEvent property program',
        result.code,
        result.linkUrl
      );
    } catch { /* non-fatal */ }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof ReferralError) {
      return NextResponse.json({ message: err.message, code: err.code }, { status: err.statusCode });
    }
    console.error('[POST /api/referrals/referrers]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}