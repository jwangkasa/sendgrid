/**
 * lib/referralAuth.ts
 *
 * Referrer-tier authentication for the public referral program.
 * Unlike staff APIs (lib/auth-middleware.ts requireAuth, gated by the
 * Firestore `allowedUsers` allowlist), any Firebase-authenticated user with
 * a row in REFERRERS may use these endpoints — bypassing the allowlist.
 *
 * Blocked referrer accounts are rejected here.
 */

import { NextRequest } from 'next/server';
import { getAdminAuth } from '@/lib/firebase-admin';
import { query } from '@/lib/db';
import { AuthError } from '@/lib/auth-middleware';

export interface ReferrerIdentity {
  id: string;
  email: string;
  fullName: string;
  status: string;
}

export interface ReferrerRow {
  ID: string;
  EMAIL: string;
  FULL_NAME: string;
  COMPANY: string | null;
  PHONE: string | null;
  STATUS: string;
  BLOCK_REASON: string | null;
  BLOCK_EXPIRES_AT: string | null;
}

export async function requireReferrerAuth(req: NextRequest): Promise<ReferrerIdentity> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new AuthError('Missing or malformed Authorization header');
  }

  const idToken = authHeader.slice(7);

  let email: string | undefined;
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken, true);
    email = decoded.email;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Token verification failed';
    throw new AuthError(`Invalid Firebase ID token: ${msg}`);
  }

  if (!email) {
    throw new AuthError('Token has no email claim', 403);
  }

  const res = await query<ReferrerRow>(
    'SELECT "ID", "EMAIL", "FULL_NAME", "COMPANY", "PHONE", "STATUS", "BLOCK_REASON", "BLOCK_EXPIRES_AT" ' +
      'FROM "HATCH"."REFERRERS" WHERE LOWER("EMAIL") = LOWER(?)',
    [email]
  );

  const ref = res.rows[0];
  if (!ref) {
    throw new AuthError('No referrer account found for this email. Please sign up first.', 403);
  }

  const now = new Date();
  const blocked = ref.STATUS === 'blocked' &&
    (!ref.BLOCK_EXPIRES_AT || new Date(ref.BLOCK_EXPIRES_AT) > now);
  if (blocked) {
    throw new AuthError('This referrer account is blocked. Contact support for details.', 403);
  }

  return {
    id: ref.ID,
    email: ref.EMAIL,
    fullName: ref.FULL_NAME,
    status: blocked ? 'blocked' : 'active',
  };
}