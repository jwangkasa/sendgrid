import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { onboardReferrer, ReferralError } from '@/lib/referralEngine';
import { verifyNotBot } from '@/lib/referralAntiBot';

const OnboardSchema = z.object({
  fullName: z.string().min(1).max(200),
  email: z.string().email().max(320),
  company: z.string().max(200).optional().or(z.literal('')),
  phone: z.string().max(50).optional().or(z.literal('')),
  programId: z.string().min(1),
  partnerTypeId: z.string().min(1),
  consent: z.boolean(),
  // anti-bot
  hp: z.unknown().optional(),
  startedAt: z.unknown().optional(),
  recaptchaToken: z.unknown().optional(),
});

// POST /api/referrals/public/referrers — open referrer onboarding (T&C + code)
export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: z.infer<typeof OnboardSchema>;
  try {
    body = OnboardSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid submission', code: 'INVALID_DATA' }, { status: 400 });
  }

  try {
    await verifyNotBot(body, req);
  } catch (err) {
    if (err instanceof ReferralError && err.code === 'BOT') {
      return NextResponse.json({ ok: true, linkUrl: '#' });
    }
    if (err instanceof ReferralError) {
      return NextResponse.json({ message: err.message, code: err.code }, { status: err.statusCode });
    }
    throw err;
  }

  try {
    const result = await onboardReferrer({
      fullName: body.fullName.trim(),
      email: body.email.trim().toLowerCase(),
      company: body.company || undefined,
      phone: body.phone || undefined,
      programId: body.programId,
      partnerTypeId: body.partnerTypeId,
      consent: body.consent,
      source: 'public',
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof ReferralError) {
      return NextResponse.json({ message: err.message, code: err.code }, { status: err.statusCode });
    }
    console.error('[POST /api/referrals/public/referrers]', err);
    return NextResponse.json({ message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}