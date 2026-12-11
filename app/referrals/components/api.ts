'use client';

// Typed API client + shared row types for the referral admin portal.

import type { PageDesign } from '@/lib/referralDesign';

export interface ReferralAdminRow {
  ID: string;
  PROGRAM_NAME: string;
  REFERRER_NAME: string;
  REFERRER_EMAIL: string;
  FULL_NAME: string;
  COMPANY: string | null;
  TARGET_TYPE: string | null;
  STATUS: string;
  REASON: string | null;
  REWARD_TYPE: string | null;
  REWARD_AMOUNT: number | null;
  CURRENCY: string | null;
  PROTECTED_UNTIL: string | null;
  CREATED_AT: string;
  DUPLICATE_OF: string | null;
}

export interface ProgramAdmin {
  ID: string;
  NAME: string;
  SLUG: string;
  STATUS: string;
  STARTS_AT: string | null;
  EXPIRES_AT: string | null;
  PROTECTION_DAYS: number;
  ATTRIBUTION_DAYS: number;
  EXTENSION_DAYS: number;
  HERO_TITLE: string | null;
  TAGLINE: string | null;
  IMAGE_URL: string | null;
  ACCENT_COLOR: string | null;
  TERMS_TEXT: string | null;
  TERMS_VERSION: number;
  FORM_SCHEMA?: string | null;
  CREATED_AT: string;
  RULE_COUNT?: number;
  REFERRAL_COUNT?: number;
  pageDesign?: PageDesign | null;
}

export interface RuleAdmin {
  ID: string;
  PROGRAM_ID: string;
  PARTNER_TYPE_ID: string;
  TARGET_TYPE_ID: string;
  ALLOWED: string;
  REWARD_TYPE_ID: string | null;
  REWARD_AMOUNT: number | null;
  CURRENCY: string;
  RESTRICTION_NOTE: string | null;
  ACTIVE: number;
  PARTNER_TYPE_NAME: string;
  TARGET_TYPE_NAME: string;
  REWARD_CODE: string | null;
}

export interface TypeRow {
  ID: string;
  CODE: string;
  NAME: string;
  ACTIVE: number;
  DESCRIPTION?: string | null;
}

export interface ReferrerLink {
  id: string;
  code: string;
  programId: string;
  programName: string;
  url: string;
}

export interface ReferrerAdmin {
  ID: string;
  EMAIL: string;
  FULL_NAME: string;
  COMPANY: string | null;
  PHONE: string | null;
  SOURCE: string;
  STATUS: string;
  BLOCK_REASON: string | null;
  BLOCK_EXPIRES_AT: string | null;
  CREATED_AT: string;
  PROGRAMS: number;
  REFERRALS: number;
  links?: ReferrerLink[];
}

export interface PayoutLineFlat {
  ledgerId: string;
  referrerId: string;
  amount: number;
  currency: string;
}

export interface PayoutBatch {
  id: string;
  status: string;
  total: number;
  currency: string;
  note: string | null;
  createdAt: string;
  paidAt: string | null;
  lines: PayoutLineFlat[];
}

export async function apiGet<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(body.message ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function apiSend<T>(url: string, token: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(payload.message ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}