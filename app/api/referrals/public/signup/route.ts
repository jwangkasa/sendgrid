import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { submitReferral, SignupInput, resolveLinkByCode, ReferralError, normalizeEmail } from '@/lib/referralEngine';
import { verifyNotBot } from '@/lib/referralAntiBot';
import { notifySignupReceipt, notifyStatusChange } from '@/lib/referralNotifications';

const SignupSchema = z.object({
  code: z.string().min(1),
  fullName: z.string().min(1).max(200),
  email: z.string().email().max(320),
  company: z.string().max(300).optional().or(z.literal('')),
  phone: z.string().max(50).optional().or(z.literal('')),
  targetTypeId: z.string().min(1),
  customData: z.record(z.string(), z.unknown()).optional(),
  uen: z.string().max(20).optional().or(z.literal('')),
  consent: z.boolean(),
  touchId: z.string().optional().nullable(),
  // anti-bot
  hp: z.unknown().optional(),
  startedAt: z.unknown().optional(),
  recaptchaToken: z.unknown().optional(),
});

// POST /api/referrals/public/signup — public lead capture behind anti-bot
export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: z.infer<typeof SignupSchema>;
  try {
    body = SignupSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid submission', code: 'INVALID_DATA' }, { status: 400 });
  }

  try {
    await verifyNotBot(body, req);
  } catch (err) {
    if (err instanceof ReferralError && err.code === 'BOT') {
      // Fake success for bots, no error leak
      return NextResponse.json({ ok: true, status: 'accepted', message: 'Thank you!' });
    }
    if (err instanceof ReferralError) {
      return NextResponse.json({ message: err.message, code: err.code }, { status: err.statusCode });
    }
    throw err;
  }

  try {
    const input: SignupInput = {
      code: body.code,
      fullName: body.fullName.trim(),
      email: normalizeEmail(body.email),
      company: body.company || undefined,
      phone: body.phone || undefined,
      targetTypeId: body.targetTypeId,
      customData: body.customData,
      uen: body.uen || undefined,
      consent: body.consent,
      touchId: body.touchId ?? null,
    };

    const result = await submitReferral(input);

    // ── Notifications (non-blocking) ─────────────────────────────
    if (result.status === 'accepted' || result.status === 'under_review') {
      if (body.consent) void notifySignupReceipt(input.email, 'the referral program');

      try {
        const link = await resolveLinkByCode(body.code);
        void notifyStatusChange(
          link.REFERRER_EMAIL,
          link.REFERRER_NAME,
          link.PROGRAM_NAME,
          input.company || null,
          result.status,
          result.reward?.amount ?? null,
          result.reward?.currency ?? null,
          result.reward?.restrictionNote ?? null
        );
      } catch { /* referrer email fetch failed — non-fatal */ }
    }

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ReferralError) {
      return NextResponse.json({ message: err.message, code: err.code }, { status: err.statusCode });
    }
    console.error('[POST /api/referrals/public/signup]', err);
    return NextResponse.json({ message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}