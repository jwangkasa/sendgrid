/**
 * lib/referralAntiBot.ts
 *
 * Bot / DOS hardening for the public referral forms:
 *  - honeypot field (silent reject)
 *  - time-trap (submission faster than 2s is rejected)
 *  - optional Google reCAPTCHA v3 (only enforced when RECAPTCHA_SECRET_KEY is set)
 *  - per-IP and per-email rate limits (REFERRAL_RATE_LIMITS table)
 */

import { NextRequest } from 'next/server';
import { ReferralError, checkRateLimit, hashIp, normalizeEmail } from '@/lib/referralEngine';

export interface AntiBotInput {
  hp?: unknown;
  startedAt?: unknown;
  recaptchaToken?: unknown;
  email?: unknown;
}

const MIN_FILL_MS = 2000;

export async function verifyNotBot(fields: AntiBotInput, req: NextRequest): Promise<void> {
  if (fields.hp) {
    // Honeypot filled — pretend everything is fine, drop silently.
    throw new ReferralError('Submission rejected', 400, 'BOT');
  }

  const started = Number(fields.startedAt ?? 0);
  if (!started || Date.now() - started < MIN_FILL_MS) {
    throw new ReferralError('Submission too fast — please try again.', 400, 'TOO_FAST');
  }

  const secret = process.env.RECAPTCHA_SECRET_KEY;
  if (secret) {
    const token = typeof fields.recaptchaToken === 'string' ? fields.recaptchaToken : '';
    if (!token) throw new ReferralError('Missing security token', 400, 'CAPTCHA');
    const res = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `secret=${encodeURIComponent(secret)}&response=${encodeURIComponent(token)}`,
    });
    const data = (await res.json()) as { success?: boolean; score?: number };
    if (!data.success || Number(data.score ?? 0) < 0.5) {
      throw new ReferralError('Security check failed', 400, 'CAPTCHA');
    }
  }

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const kind = req.nextUrl.pathname.includes('/signup') ? 'signup' : 'onboard';
  const ipOk = await checkRateLimit(`ref:${kind}:ip:${hashIp(ip)}`, 10);
  if (!ipOk) throw new ReferralError('Too many attempts. Please try again later.', 429, 'RATE_LIMITED');

  if (typeof fields.email === 'string' && fields.email) {
    const emOk = await checkRateLimit(`ref:${kind}:em:${normalizeEmail(fields.email)}`, 5);
    if (!emOk) {
      throw new ReferralError('Too many attempts for this email. Please try again later.', 429, 'RATE_LIMITED');
    }
  }
}