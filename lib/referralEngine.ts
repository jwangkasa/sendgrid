/**
 * lib/referralEngine.ts
 *
 * Referral Management v1 — service layer on SAP HANA (schema HATCH).
 *
 * Implements the data-driven rule engine (programs × partner types × target
 * types × rewards), the first-come-first-served dedup transaction, the
 * referral lifecycle and the commission ledger. All reads/writes go through
 * lib/db.ts; every state-changing operation appends to REFERRAL_EVENTS.
 */

import { randomBytes, createHash } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { query, execute, transaction } from '@/lib/db';

// ─── Shared row types ─────────────────────────────────────────────────────────

export interface ProgramRow {
  ID: string;
  NAME: string;
  SLUG: string;
  MODE: string;
  STATUS: string;
  STARTS_AT: string | null;
  EXPIRES_AT: string | null;
  PROTECTION_DAYS: number;
  ATTRIBUTION_DAYS: number;
  EXTENSION_DAYS: number;
  MATCH_SCOPE: string;
  FORM_SCHEMA: string | null;
  HERO_TITLE: string | null;
  TAGLINE: string | null;
  IMAGE_URL: string | null;
  ACCENT_COLOR: string | null;
  TERMS_TEXT: string | null;
  TERMS_VERSION: number;
  PAGE_DESIGN: string | null;
  CREATED_AT: string;
}

export interface RuleRow {
  ID: string;
  PROGRAM_ID: string;
  PARTNER_TYPE_ID: string;
  TARGET_TYPE_ID: string;
  ALLOWED: string;             // 'Y' | 'N'
  REWARD_TYPE_ID: string | null;
  REWARD_AMOUNT: number | null;
  CURRENCY: string;
  RESTRICTION_NOTE: string | null;
  ACTIVE: number;
}

export interface ResolvedLink {
  LINK_ID: string;
  REFERRER_ID: string;
  PROGRAM_ID: string;
  CODE: string;
  PARTNER_TYPE_ID: string;
  AGREEMENT_VERSION: number;
  REFERRER_NAME: string;
  REFERRER_EMAIL: string;
  REFERRER_COMPANY: string | null;
  REFERRER_STATUS: string;
  BLOCK_EXPIRES_AT: string | null;
  PROGRAM_NAME: string;
  PROGRAM_SLUG: string;
  PROGRAM_STATUS: string;
  PROGRAM_STARTS_AT: string | null;
  PROGRAM_EXPIRES_AT: string | null;
  FORM_SCHEMA: string | null;
  HERO_TITLE: string | null;
  TAGLINE: string | null;
  IMAGE_URL: string | null;
  ACCENT_COLOR: string | null;
  TERMS_TEXT: string | null;
  TERMS_VERSION: number;
  PROTECTION_DAYS: number;
  ATTRIBUTION_DAYS: number;
  PAGE_DESIGN: string | null;
}

export class ReferralError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
    public readonly code?: string
  ) {
    super(message);
    this.name = 'ReferralError';
  }
}

// ─── Normalization (Section 5.1 of the spec) ─────────────────────────────────

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function emailDomain(email: string): string | null {
  const e = normalizeEmail(email);
  const at = e.lastIndexOf('@');
  if (at <= 0 || at === e.length - 1) return null;
  return e.slice(at + 1);
}

/** Strip scheme, www., path/query — v1 keeps the registrable host (no PSL lib). */
export function registrableDomain(input: string): string | null {
  let d = input.trim().toLowerCase();
  d = d.replace(/^https?:\/\//, '');
  d = d.replace(/^www\./, '');
  d = d.split('/')[0].split('?')[0].split('#')[0];
  if (!d || !d.includes('.')) return null;
  return d;
}

const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com',
  'yahoo.com', 'yahoo.com.sg', 'icloud.com', 'me.com', 'proton.me',
  'protonmail.com', 'aol.com', 'zoho.com', 'qq.com', '163.com', '126.com',
  'foxmail.com', 'naver.com', 'daum.net', 'yandex.com', 'gmx.com',
  'mail.com', 'tutanota.com', 'hey.com', 'fastmail.com',
]);

export function isFreeMailDomain(domain: string): boolean {
  return FREE_MAIL.has(domain);
}

/** Corporate registrable domain derived from a contact email (NULL for free mail). */
export function companyDomainIdentifier(email: string): string | null {
  const d = emailDomain(email);
  if (!d) return null;
  const rd = registrableDomain(d);
  if (!rd || isFreeMailDomain(rd)) return null;
  return rd;
}

const LEGAL_SUFFIXES = [
  'pte ltd', 'pte. ltd.', 'pty ltd', 'sdn bhd', 'ltd', 'limited', 'inc',
  'incorporated', 'llc', 'llp', 'corp', 'corporation', 'co', 'gmbh', 'ag',
  'plc', 'bhd', 'pt', 'holdings', 'holding',
];

export function normalizeCompanyName(name: string): string {
  let n = name.trim().toLowerCase();
  n = n.replace(/[^a-z0-9\s]/g, ' ');
  n = n.replace(/\s+/g, ' '); // collapse before suffix matching (punctuation leaves gaps)
  n = n.replace(/\b(?:the|a|an)\b/g, ' ');
  for (const s of LEGAL_SUFFIXES) {
    const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    n = n.replace(new RegExp(`\\b${esc}\\b`, 'g'), ' ');
  }
  n = n.replace(/\s+/g, ' ').trim();
  return n.slice(0, 300);
}

/** Uppercase, strip spaces/punctuation; validate SG UEN shapes. */
export function normalizeUEN(input: string): string | null {
  const u = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  // Local company/business (8–9 digits + check letter) or entity forms
  // (e.g. T12LL1234A for partnerships/LLPs).
  if (!/^(?:\d{8,9}[A-Z]|[TLS]\d{2}[A-Z]{2}\d{4}[A-Z])$/.test(u)) return null;
  return u;
}

/** E.164-ish: 8-digit local -> +65 (SG default); otherwise prefix +. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return digits.length === 8 ? `+65${digits}` : `+${digits}`;
}

// ─── Codes, hashing, URLs ─────────────────────────────────────────────────────

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I,O,0,1

export function generateReferralCode(len = 8): string {
  const bytes = randomBytes(len);
  let code = '';
  for (let i = 0; i < len; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return code;
}

export async function generateUniqueCode(): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = generateReferralCode();
    const res = await query('SELECT COUNT(*) AS CNT FROM "HATCH"."REFERRAL_LINKS" WHERE "CODE" = ?', [code]);
    if (Number(res.rows[0]?.CNT ?? 0) === 0) return code;
  }
  throw new ReferralError('Could not generate a unique referral code', 500);
}

export function hashIp(ip: string): string {
  return createHash('sha256').update(`ref:${ip}`).digest('hex');
}

export interface ReqLike { headers?: { get?: (name: string) => string | null } }

/** App base URL. Env first; falls back to the request's own host (Vercel
 *  forwards `x-forwarded-host`) so links are correct on ANY deployment even
 *  when the env var is missing or stale (localhost). */
export function appUrl(req?: ReqLike): string {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env && !/^https?:\/\/localhost/.test(env)) return env.replace(/\/+$/, '');
  const host = req?.headers?.get?.('x-vercel-forwarded-host')
    ?? req?.headers?.get?.('x-forwarded-host');
  if (host) return `https://${host.split(',')[0].trim()}`.replace(/\/+$/, '');
  return 'http://localhost:3000';
}

export function linkUrl(code: string, req?: ReqLike): string {
  return `${appUrl(req)}/r/${code}`;
}

// ─── Program liveness ─────────────────────────────────────────────────────────

export function programLive(
  p: { STATUS: string; STARTS_AT: string | null; EXPIRES_AT: string | null },
  now: Date = new Date()
): { ok: boolean; reason?: string } {
  if (p.STATUS !== 'active') {
    return { ok: false, reason: p.STATUS === 'ended' ? 'This program has ended.' : 'This program is currently paused.' };
  }
  if (p.STARTS_AT && new Date(p.STARTS_AT) > now) {
    return { ok: false, reason: 'This program has not started yet.' };
  }
  if (p.EXPIRES_AT && new Date(p.EXPIRES_AT) < now) {
    return { ok: false, reason: 'This program has ended.' };
  }
  return { ok: true };
}

// ─── Rate limiting (anti-bot) ─────────────────────────────────────────────────

export async function checkRateLimit(bucketKey: string, max: number): Promise<boolean> {
  const windowStart = new Date(Date.now() - 60 * 60 * 1000);
  const res = await query<{ HIT_COUNT: number; WINDOW_START: string }>(
    'SELECT "HIT_COUNT", "WINDOW_START" FROM "HATCH"."REFERRAL_RATE_LIMITS" WHERE "BUCKET_KEY" = ?',
    [bucketKey]
  );
  const row = res.rows[0];
  if (!row) {
    await execute(
      'INSERT INTO "HATCH"."REFERRAL_RATE_LIMITS" ("ID", "BUCKET_KEY", "HIT_COUNT", "WINDOW_START") VALUES (?, ?, 1, ?)',
      [uuidv4(), bucketKey, new Date().toISOString()]
    );
    return true;
  }
  if (new Date(row.WINDOW_START) < windowStart) {
    await execute(
      'UPDATE "HATCH"."REFERRAL_RATE_LIMITS" SET "HIT_COUNT" = 1, "WINDOW_START" = ? WHERE "BUCKET_KEY" = ?',
      [new Date().toISOString(), bucketKey]
    );
    return true;
  }
  if (Number(row.HIT_COUNT) >= max) return false;
  await execute(
    'UPDATE "HATCH"."REFERRAL_RATE_LIMITS" SET "HIT_COUNT" = "HIT_COUNT" + 1 WHERE "BUCKET_KEY" = ?',
    [bucketKey]
  );
  return true;
}

// ─── Link resolution ──────────────────────────────────────────────────────────

export async function resolveLinkByCode(code: string): Promise<ResolvedLink> {
  const res = await query<ResolvedLink>(
    `SELECT l."ID" AS LINK_ID, l."REFERRER_ID", l."PROGRAM_ID", l."CODE",
            rp."PARTNER_TYPE_ID", rp."AGREEMENT_VERSION",
            ref."FULL_NAME" AS REFERRER_NAME, ref."EMAIL" AS REFERRER_EMAIL,
            ref."COMPANY" AS REFERRER_COMPANY, ref."STATUS" AS REFERRER_STATUS,
            ref."BLOCK_EXPIRES_AT",
            p."NAME" AS PROGRAM_NAME, p."SLUG" AS PROGRAM_SLUG, p."STATUS" AS PROGRAM_STATUS,
            p."STARTS_AT" AS PROGRAM_STARTS_AT, p."EXPIRES_AT" AS PROGRAM_EXPIRES_AT,
            p."FORM_SCHEMA", p."HERO_TITLE", p."TAGLINE", p."IMAGE_URL", p."ACCENT_COLOR",
            p."TERMS_TEXT", p."TERMS_VERSION", p."PROTECTION_DAYS", p."ATTRIBUTION_DAYS",
            p."PAGE_DESIGN"
     FROM "HATCH"."REFERRAL_LINKS" l
     JOIN "HATCH"."REFERRER_PROGRAMS" rp
       ON rp."REFERRER_ID" = l."REFERRER_ID" AND rp."PROGRAM_ID" = l."PROGRAM_ID"
     JOIN "HATCH"."REFERRERS" ref ON ref."ID" = l."REFERRER_ID"
     JOIN "HATCH"."REFERRAL_PROGRAMS" p ON p."ID" = l."PROGRAM_ID"
     WHERE l."CODE" = ?`,
    [code]
  );
  const link = res.rows[0];
  if (!link) throw new ReferralError('Invalid referral link', 404, 'LINK_NOT_FOUND');
  return link;
}

export function referrerIsBlocked(link: ResolvedLink, now: Date = new Date()): boolean {
  if (link.REFERRER_STATUS !== 'blocked') return false;
  return !link.BLOCK_EXPIRES_AT || new Date(link.BLOCK_EXPIRES_AT) > now;
}

// ─── Rules ────────────────────────────────────────────────────────────────────

export async function getRuleFor(
  programId: string,
  partnerTypeId: string,
  targetTypeId: string
): Promise<RuleRow | null> {
  const res = await query<RuleRow>(
    'SELECT "ID", "PROGRAM_ID", "PARTNER_TYPE_ID", "TARGET_TYPE_ID", "ALLOWED", ' +
      '"REWARD_TYPE_ID", "REWARD_AMOUNT", "CURRENCY", "RESTRICTION_NOTE", "ACTIVE" ' +
      'FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID" = ? AND "PARTNER_TYPE_ID" = ? AND "TARGET_TYPE_ID" = ?',
    [programId, partnerTypeId, targetTypeId]
  );
  return res.rows[0] ?? null;
}

export interface TargetOption {
  targetTypeId: string;
  code: string;
  name: string;
  rewardType: string | null;
  rewardAmount: number | null;
  currency: string;
  restrictionNote: string | null;
}

interface RawTargetOption {
  TARGET_TYPE_ID: string;
  TARGET_CODE: string;
  TARGET_NAME: string;
  RT_CODE: string | null;
  REWARD_AMOUNT: number | null;
  CURRENCY: string;
  RESTRICTION_NOTE: string | null;
}

export async function allowedTargets(programId: string, partnerTypeId: string): Promise<TargetOption[]> {
  const res = await query<RawTargetOption>(
    `SELECT r."TARGET_TYPE_ID", tt."CODE" AS TARGET_CODE, tt."NAME" AS TARGET_NAME,
            rt."CODE" AS RT_CODE, r."REWARD_AMOUNT", r."CURRENCY", r."RESTRICTION_NOTE"
     FROM "HATCH"."REFERRAL_RULES" r
     JOIN "HATCH"."TARGET_TYPES" tt ON tt."ID" = r."TARGET_TYPE_ID"
     LEFT JOIN "HATCH"."REWARD_TYPES" rt ON rt."ID" = r."REWARD_TYPE_ID"
     WHERE r."PROGRAM_ID" = ? AND r."PARTNER_TYPE_ID" = ? AND r."ALLOWED" = 'Y' AND r."ACTIVE" = 1
     ORDER BY tt."NAME"`,
    [programId, partnerTypeId]
  );
  return res.rows.map((r) => ({
    targetTypeId: r.TARGET_TYPE_ID,
    code: r.TARGET_CODE,
    name: r.TARGET_NAME,
    rewardType: r.RT_CODE,
    rewardAmount: r.REWARD_AMOUNT,
    currency: r.CURRENCY,
    restrictionNote: r.RESTRICTION_NOTE,
  }));
}

// ─── Public lookups ───────────────────────────────────────────────────────────

export async function listOpenPrograms(): Promise<ProgramRow[]> {
  const now = new Date();
  const res = await query<ProgramRow>(
    'SELECT * FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "STATUS" = \'active\' ORDER BY "NAME"'
  );
  return res.rows.filter((p) => programLive(p, now).ok);
}

export async function getProgramBySlug(slug: string): Promise<ProgramRow | null> {
  const res = await query<ProgramRow>(
    'SELECT * FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "SLUG" = ?',
    [slug]
  );
  return res.rows[0] ?? null;
}

export interface PartnerTypeOption {
  id: string;
  code: string;
  name: string;
  description: string | null;
}

export async function partnerTypesForProgram(programId: string): Promise<PartnerTypeOption[]> {
  const res = await query<{ ID: string; CODE: string; NAME: string; DESCRIPTION: string | null }>(
    `SELECT DISTINCT pt."ID", pt."CODE", pt."NAME", pt."DESCRIPTION"
     FROM "HATCH"."REFERRAL_RULES" r
     JOIN "HATCH"."PARTNER_TYPES" pt ON pt."ID" = r."PARTNER_TYPE_ID"
     WHERE r."PROGRAM_ID" = ? AND r."ACTIVE" = 1 AND pt."ACTIVE" = 1
     ORDER BY pt."NAME"`,
    [programId]
  );
  return res.rows.map((r) => ({ id: r.ID, code: r.CODE, name: r.NAME, description: r.DESCRIPTION }));
}

// ─── Referrer onboarding ──────────────────────────────────────────────────────

export interface PublicProgramOption {
  id: string;
  slug: string;
  name: string;
  heroTitle: string | null;
  tagline: string | null;
  imageUrl: string | null;
  accentColor: string | null;
  expiresAt: string | null;
  partnerTypes: PartnerTypeOption[];
}

interface JoinedProgramRow extends ProgramRow {
  PT_ID: string | null;
  PT_CODE: string | null;
  PT_NAME: string | null;
  PT_DESC: string | null;
}

/**
 * Programs + their eligible partner types in a SINGLE round trip (the old
 * list-open-then-query-per-program pattern was 1+N cross-region queries).
 */
export async function listOpenProgramsWithPartnerTypes(): Promise<PublicProgramOption[]> {
  const now = new Date();
  const res = await query<JoinedProgramRow>(
    `SELECT p."ID", p."NAME", p."SLUG", p."MODE", p."STATUS", p."STARTS_AT", p."EXPIRES_AT",
            p."PROTECTION_DAYS", p."ATTRIBUTION_DAYS", p."EXTENSION_DAYS", p."MATCH_SCOPE",
            p."FORM_SCHEMA", p."HERO_TITLE", p."TAGLINE", p."IMAGE_URL", p."ACCENT_COLOR",
            p."TERMS_TEXT", p."TERMS_VERSION", p."PAGE_DESIGN", p."CREATED_AT",
            pt."ID" AS PT_ID, pt."CODE" AS PT_CODE, pt."NAME" AS PT_NAME, pt."DESCRIPTION" AS PT_DESC
     FROM "HATCH"."REFERRAL_PROGRAMS" p
     LEFT JOIN "HATCH"."REFERRAL_RULES" r
       ON r."PROGRAM_ID" = p."ID" AND r."ACTIVE" = 1
     LEFT JOIN "HATCH"."PARTNER_TYPES" pt
       ON pt."ID" = r."PARTNER_TYPE_ID" AND pt."ACTIVE" = 1
     WHERE p."STATUS" = 'active'
     ORDER BY p."NAME", pt."NAME"`
  );

  const byId = new Map<string, { row: ProgramRow; partnerTypes: PartnerTypeOption[] }>();
  for (const r of res.rows) {
    let entry = byId.get(r.ID);
    if (!entry) {
      entry = { row: r, partnerTypes: [] };
      byId.set(r.ID, entry);
    }
    if (r.PT_ID && !entry.partnerTypes.some((x) => x.id === r.PT_ID)) {
      entry.partnerTypes.push({ id: r.PT_ID, code: r.PT_CODE ?? '', name: r.PT_NAME ?? '', description: r.PT_DESC ?? null });
    }
  }

  const out: PublicProgramOption[] = [];
  for (const { row, partnerTypes } of byId.values()) {
    if (!programLive(row, now).ok) continue;
    out.push({
      id: row.ID, slug: row.SLUG, name: row.NAME, heroTitle: row.HERO_TITLE, tagline: row.TAGLINE,
      imageUrl: row.IMAGE_URL, accentColor: row.ACCENT_COLOR, expiresAt: row.EXPIRES_AT, partnerTypes,
    });
  }
  return out;
}

export interface OnboardInput {
  fullName: string;
  email: string;
  company?: string;
  phone?: string;
  programId: string;
  partnerTypeId: string;
  consent: boolean;
  source?: 'public' | 'internal';
  termsVersion?: number;
}

export interface OnboardResult {
  referrerId: string;
  programId: string;
  partnerTypeId: string;
  code: string;
  linkUrl: string;
}

export async function onboardReferrer(input: OnboardInput, options?: { req?: ReqLike }): Promise<OnboardResult> {
  if (!input.consent) throw new ReferralError('Consent is required', 400, 'NO_CONSENT');
  if (!input.fullName?.trim() || !input.email?.trim()) {
    throw new ReferralError('Name and email are required', 400, 'INVALID_DATA');
  }

  const program = (await query<ProgramRow>('SELECT * FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "ID" = ?', [input.programId])).rows[0];
  if (!program) throw new ReferralError('Program not found', 404, 'NOT_FOUND');
  if (!programLive(program).ok) throw new ReferralError(programLive(program).reason ?? 'Program not open', 400, 'PROGRAM_CLOSED');

  const eligible = await query('SELECT 1 AS X FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID" = ? AND "PARTNER_TYPE_ID" = ? AND "ACTIVE" = 1 LIMIT 1', [input.programId, input.partnerTypeId]);
  if (eligible.rows.length === 0) {
    throw new ReferralError('This partner type is not eligible for this program', 400, 'NOT_ELIGIBLE');
  }

  const email = normalizeEmail(input.email);

  // Code uniqueness is guaranteed three ways: crypto-random 32^8 space, a
  // pre-insert check, and the DB UNIQUE("CODE") constraint on REFERRAL_LINKS.
  // The retry loop turns the only remaining race (two requests picking the
  // same code in the same instant) into an automatic re-roll instead of a 500.
  const attempt = async (): Promise<OnboardResult> => {
    const code = await generateUniqueCode();

    const referrerId = await transaction<string>(async (exec) => {
      const existing = (await exec(
        'SELECT "ID" FROM "HATCH"."REFERRERS" WHERE LOWER("EMAIL") = LOWER(?)',
        [email]
      )) as { ID: string }[];

      let refId: string;
      if (existing.length > 0) {
        refId = (existing[0] as { ID: string }).ID;
      } else {
        refId = uuidv4();
        await exec(
          'INSERT INTO "HATCH"."REFERRERS" ("ID", "EMAIL", "FULL_NAME", "COMPANY", "PHONE", "SOURCE", "STATUS") VALUES (?, ?, ?, ?, ?, ?, \'active\')',
          [refId, email, input.fullName.trim(), input.company?.trim() || null, input.phone?.trim() || null, input.source ?? 'public']
        );
      }

      const membershipExists = (await exec(
        'SELECT "ID" FROM "HATCH"."REFERRER_PROGRAMS" WHERE "REFERRER_ID" = ? AND "PROGRAM_ID" = ?',
        [refId, input.programId]
      )) as { ID: string }[];

      if (membershipExists.length === 0) {
        await exec(
          'INSERT INTO "HATCH"."REFERRER_PROGRAMS" ("ID", "REFERRER_ID", "PROGRAM_ID", "PARTNER_TYPE_ID", "AGREEMENT_VERSION", "CONSENT_AT", "STATUS") VALUES (?, ?, ?, ?, ?, ?, \'active\')',
          [uuidv4(), refId, input.programId, input.partnerTypeId, input.termsVersion ?? 1, new Date().toISOString()]
        );
      }

      await exec(
        'INSERT INTO "HATCH"."REFERRAL_LINKS" ("ID", "REFERRER_ID", "PROGRAM_ID", "CODE") VALUES (?, ?, ?, ?)',
        [uuidv4(), refId, input.programId, code]
      );

      return refId;
    });

    return { referrerId, programId: input.programId, partnerTypeId: input.partnerTypeId, code, linkUrl: linkUrl(code, options?.req) };
  };

  for (let attemptNo = 0; attemptNo < 6; attemptNo++) {
    try {
      return await attempt();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isDuplicateRace = /duplicate/i.test(msg);
      if (isDuplicateRace && attemptNo < 5) continue; // rare collision — re-roll with a fresh code
      throw err;
    }
  }
  throw new ReferralError('Could not generate a unique referral code', 500);
}

// ─── Signup / dedup transaction (FCFS) ───────────────────────────────────────

export interface SignupInput {
  code: string;
  fullName: string;
  email: string;
  company?: string;
  phone?: string;
  targetTypeId: string;
  customData?: Record<string, unknown>;
  consent: boolean;
  touchId?: string | null;
  uen?: string;
}

export interface SignupResult {
  ok: boolean;
  status: 'accepted' | 'under_review' | 'duplicate' | 'rejected';
  referralId: string | null;
  duplicateOf: string | null;
  reason?: string;
  message: string;
  reward?: { type: string; amount: number | null; currency: string; restrictionNote: string | null } | null;
}

export async function submitReferral(input: SignupInput): Promise<SignupResult> {
  const link = await resolveLinkByCode(input.code);
  if (referrerIsBlocked(link)) {
    throw new ReferralError('This referral link is no longer active.', 403, 'LINK_BLOCKED');
  }
  if (!programLive({
    STATUS: link.PROGRAM_STATUS,
    STARTS_AT: link.PROGRAM_STARTS_AT,
    EXPIRES_AT: link.PROGRAM_EXPIRES_AT,
  }).ok) {
    throw new ReferralError('This program is not accepting referrals right now.', 400, 'PROGRAM_CLOSED');
  }
  if (!input.consent) throw new ReferralError('Consent is required', 400, 'NO_CONSENT');
  if (!input.fullName?.trim() || !input.email?.trim()) {
    throw new ReferralError('Name and email are required', 400, 'INVALID_DATA');
  }

  const targetTypeId = input.targetTypeId;
  const rule = await getRuleFor(link.PROGRAM_ID, link.PARTNER_TYPE_ID, targetTypeId);
  if (!rule || rule.ALLOWED !== 'Y' || rule.ACTIVE !== 1) {
    throw new ReferralError('This program does not accept that type of referral.', 400, 'OUT_OF_PROGRAM_SCOPE');
  }

  const contactEmail = normalizeEmail(input.email);
  const domain = companyDomainIdentifier(contactEmail);
  const companyNorm = input.company?.trim() ? normalizeCompanyName(input.company) : null;
  const phoneNorm = input.phone?.trim() ? normalizePhone(input.phone) : null;
  const uenNorm = input.uen?.trim() ? normalizeUEN(input.uen) : null;

  const identifiers: { type: string; value: string }[] = [];
  if (domain) identifiers.push({ type: 'domain', value: domain });
  if (companyNorm) identifiers.push({ type: 'name', value: companyNorm });
  if (phoneNorm) identifiers.push({ type: 'phone', value: phoneNorm });
  if (uenNorm) identifiers.push({ type: 'reg_no', value: uenNorm });
  identifiers.push({ type: 'email', value: contactEmail });

  const now = new Date();

  return transaction<SignupResult>(async (exec) => {
    // 1. Resolve or create the canonical organization
    let orgId: string | null = null;
    for (const id of identifiers) {
      const found = (await exec(
        'SELECT "ORG_ID" FROM "HATCH"."ORG_IDENTIFIERS" WHERE "ID_TYPE" = ? AND "NORM_VALUE" = ?',
        [id.type, id.value]
      )) as { ORG_ID: string }[];
      if (found.length > 0) {
        orgId = found[0].ORG_ID;
        break;
      }
    }

    if (!orgId && companyNorm) {
      const exact = (await exec(
        'SELECT "ID" FROM "HATCH"."ORGANIZATIONS" WHERE "NORM_NAME" = ?',
        [companyNorm]
      )) as { ID: string }[];
      if (exact.length > 0) orgId = exact[0].ID;
    }

    if (!orgId) {
      orgId = uuidv4();
      const display = input.company?.trim() || domain || contactEmail;
      await exec(
        'INSERT INTO "HATCH"."ORGANIZATIONS" ("ID", "DISPLAY_NAME", "NORM_NAME", "COUNTRY", "IS_CUSTOMER") VALUES (?, ?, ?, NULL, 0)',
        [orgId, display, companyNorm ?? domain ?? contactEmail]
      );
      for (const id of identifiers) {
        await exec(
          'INSERT INTO "HATCH"."ORG_IDENTIFIERS" ("ID", "ORG_ID", "ID_TYPE", "NORM_VALUE") VALUES (?, ?, ?, ?)',
          [uuidv4(), orgId, id.type, id.value]
        );
      }
    }

    // 2. Existing customer check (v1: no CRM sync, flag is manual)
    const cust = (await exec(
      'SELECT "IS_CUSTOMER" FROM "HATCH"."ORGANIZATIONS" WHERE "ID" = ?',
      [orgId]
    )) as { IS_CUSTOMER: number }[];
    if (cust.length > 0 && Number(cust[0].IS_CUSTOMER) === 1) {
      return { ok: true, status: 'rejected', referralId: null, duplicateOf: null, reason: 'EXISTING_CUSTOMER', message: 'This organisation is already a customer of HatchEvent.' };
    }

    // 3. Self-referral check
    if (companyNorm && link.REFERRER_COMPANY) {
      const refCompanyNorm = normalizeCompanyName(link.REFERRER_COMPANY);
      if (refCompanyNorm && refCompanyNorm === companyNorm) {
        return { ok: true, status: 'rejected', referralId: null, duplicateOf: null, reason: 'SELF_REFERRAL', message: 'You cannot refer your own organisation.' };
      }
    }
    if (domain && link.REFERRER_COMPANY) {
      const refDomain = companyDomainIdentifier(link.REFERRER_EMAIL);
      if (refDomain && refDomain === domain) {
        return { ok: true, status: 'rejected', referralId: null, duplicateOf: null, reason: 'SELF_REFERRAL', message: 'You cannot refer your own organisation.' };
      }
    }

    // 4. FCFS — one active claim per organization
    const claim = (await exec(
      'SELECT "ID" FROM "HATCH"."REFERRALS" WHERE "ORG_ID" = ? AND "ACTIVE_FLAG" = \'Y\'',
      [orgId]
    )) as { ID: string }[];

    const duplicateOf = claim.length > 0 ? claim[0].ID : null;

    if (duplicateOf) {
      const dupId = uuidv4();
      await exec(
        'INSERT INTO "HATCH"."REFERRALS" ("ID", "PROGRAM_ID", "REFERRER_ID", "LINK_ID", "RULE_ID", "TARGET_TYPE_ID", "ORG_ID", "PERSON_EMAIL", "FULL_NAME", "COMPANY", "PHONE", "CUSTOM_DATA", "STATUS", "ACTIVE_FLAG", "REASON", "TOUCH_ID", "CONSENT_AT", "DUPLICATE_OF") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'duplicate\', NULL, \'DUPLICATE_ACTIVE_CLAIM\', ?, ?, ?)',
        [dupId, link.PROGRAM_ID, link.REFERRER_ID, link.LINK_ID, rule.ID, targetTypeId, orgId, contactEmail, input.fullName.trim(), input.company?.trim() || null, input.phone?.trim() || null, input.customData ? JSON.stringify(input.customData) : null, input.touchId ?? null, now.toISOString(), duplicateOf]
      );
      await exec('INSERT INTO "HATCH"."REFERRAL_EVENTS" ("ID", "REFERRAL_ID", "FROM_STATUS", "TO_STATUS", "ACTOR", "NOTE") VALUES (?, ?, NULL, \'duplicate\', \'system\', ?)', [uuidv4(), dupId, `Duplicate of ${duplicateOf}`]);
      // Referee still becomes a referrer (they may refer others)
      await ensureReferrerAccount(exec, contactEmail, input.fullName.trim());
      return { ok: true, status: 'duplicate', referralId: dupId, duplicateOf, message: 'This organisation has already been referred. Only the first referral earns a reward.' };
    }

    // 5. Probable-match check (exact normalized name on an org that is not claimed) -> under_review
    const probable = companyNorm
      ? ((await exec(
          'SELECT "ID" FROM "HATCH"."ORGANIZATIONS" WHERE "NORM_NAME" = ? AND "ID" <> ?',
          [companyNorm, orgId]
        )) as { ID: string }[])
      : [];
    const status = probable.length > 0 ? 'under_review' : 'accepted';

    const referralId = uuidv4();
    const rewardType = rule.REWARD_TYPE_ID === 'rt-cash' ? 'cash' : rule.REWARD_TYPE_ID === 'rt-credits' ? 'credits' : null;
    const activeFlag = status === 'accepted' ? 'Y' : 'Y'; // under_review also holds the claim
    const protectedUntil = new Date(now.getTime() + Number(link.PROTECTION_DAYS) * 86400000);

    await exec(
      'INSERT INTO "HATCH"."REFERRALS" ("ID", "PROGRAM_ID", "REFERRER_ID", "LINK_ID", "RULE_ID", "TARGET_TYPE_ID", "ORG_ID", "PERSON_EMAIL", "FULL_NAME", "COMPANY", "PHONE", "CUSTOM_DATA", "STATUS", "ACTIVE_FLAG", "REASON", "PROTECTED_UNTIL", "TOUCH_ID", "CONSENT_AT", "REWARD_TYPE", "REWARD_AMOUNT", "CURRENCY", "RESTRICTION_NOTE") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)',
      [referralId, link.PROGRAM_ID, link.REFERRER_ID, link.LINK_ID, rule.ID, targetTypeId, orgId, contactEmail, input.fullName.trim(), input.company?.trim() || null, input.phone?.trim() || null, input.customData ? JSON.stringify(input.customData) : null, status, activeFlag, protectedUntil.toISOString(), input.touchId ?? null, now.toISOString(), rewardType, rule.REWARD_AMOUNT, rule.CURRENCY, rule.RESTRICTION_NOTE]
    );
    await exec('INSERT INTO "HATCH"."REFERRAL_EVENTS" ("ID", "REFERRAL_ID", "FROM_STATUS", "TO_STATUS", "ACTOR", "NOTE") VALUES (?, ?, NULL, ?, \'system\', ?)', [uuidv4(), referralId, status, status === 'under_review' ? 'Possible duplicate organisation — awaiting review' : 'Clean submission']);

    await ensureReferrerAccount(exec, contactEmail, input.fullName.trim());

    return {
      ok: true,
      status: status as 'accepted' | 'under_review',
      referralId,
      duplicateOf: null,
      message: status === 'accepted'
        ? 'Thank you! Your referral has been recorded.'
        : 'Your referral needs a quick review by our team.',
      reward: { type: rewardType ?? 'cash', amount: rule.REWARD_AMOUNT, currency: rule.CURRENCY, restrictionNote: rule.RESTRICTION_NOTE },
    };
  });
}

async function ensureReferrerAccount(
  exec: (sql: string, params?: unknown[]) => Promise<unknown>,
  email: string,
  fullName: string
): Promise<void> {
  const found = (await exec('SELECT "ID" FROM "HATCH"."REFERRERS" WHERE LOWER("EMAIL") = LOWER(?)', [email])) as { ID: string }[];
  if (found.length === 0) {
    await exec(
      'INSERT INTO "HATCH"."REFERRERS" ("ID", "EMAIL", "FULL_NAME", "SOURCE", "STATUS") VALUES (?, ?, ?, \'public\', \'active\')',
      [uuidv4(), email, fullName]
    );
  }
}

// ─── Availability (live check, never reveals the owner) ───────────────────────

export async function availability(company?: string, email?: string): Promise<{ status: 'available' | 'unavailable' | 'needs_review' }> {
  const companyNorm = company?.trim() ? normalizeCompanyName(company) : null;
  const domain = email ? companyDomainIdentifier(email) : null;

  const identifiers: { type: string; value: string }[] = [];
  if (domain) identifiers.push({ type: 'domain', value: domain });
  if (companyNorm) identifiers.push({ type: 'name', value: companyNorm });

  for (const id of identifiers) {
    const found = await query<{ ORG_ID: string }>(
      'SELECT "ORG_ID" FROM "HATCH"."ORG_IDENTIFIERS" WHERE "ID_TYPE" = ? AND "NORM_VALUE" = ?',
      [id.type, id.value]
    );
    if (found.rows.length > 0) {
      const orgId = found.rows[0].ORG_ID;
      const claim = await query('SELECT "ID" FROM "HATCH"."REFERRALS" WHERE "ORG_ID" = ? AND "ACTIVE_FLAG" = \'Y\'', [orgId]);
      const cust = await query('SELECT "IS_CUSTOMER" FROM "HATCH"."ORGANIZATIONS" WHERE "ID" = ?', [orgId]);
      if (claim.rows.length > 0 || Number(cust.rows[0]?.IS_CUSTOMER ?? 0) === 1) return { status: 'unavailable' };
    }
  }
  return { status: 'available' };
}

// ─── Lifecycle transitions (admin, manual) ────────────────────────────────────

export type TransitionAction =
  | 'accept' | 'reject' | 'convert' | 'approve_commission' | 'mark_paid'
  | 'dispute' | 'resolve_dispute' | 'extend';

const ACTIVE_STATUSES = ['submitted', 'under_review', 'accepted', 'converted', 'commission_pending', 'disputed'];

function activeFlagFor(status: string): string | null {
  return ACTIVE_STATUSES.includes(status) ? 'Y' : null;
}

export interface TransitionResult {
  id: string;
  fromStatus: string;
  toStatus: string;
  ledgerId: string | null;
}

export async function transitionReferral(
  id: string,
  action: TransitionAction,
  actor: string,
  note?: string,
  reason?: string
): Promise<TransitionResult> {
  return transaction<TransitionResult>(async (exec) => {
    const rows = (await exec('SELECT * FROM "HATCH"."REFERRALS" WHERE "ID" = ?', [id])) as Record<string, unknown>[];
    const ref = rows[0];
    if (!ref) throw new ReferralError('Referral not found', 404, 'NOT_FOUND');

    const fromStatus = String(ref.STATUS);
    let toStatus = fromStatus;
    let reasonCol: string | null = null;
    let protectedUntil: string | null = null;
    let ledgerId: string | null = null;

    if (action === 'accept') {
      if (!['under_review', 'submitted'].includes(fromStatus)) throw new ReferralError('Only under-review or submitted referrals can be accepted', 409);
      toStatus = 'accepted';
      const days = Number(await programDaysFor(exec, String(ref.PROGRAM_ID)));
      protectedUntil = new Date(Date.now() + days * 86400000).toISOString();
    } else if (action === 'reject') {
      if (fromStatus === 'paid' || fromStatus === 'rejected') throw new ReferralError('This referral cannot be rejected', 409);
      toStatus = 'rejected';
      reasonCol = reason ?? 'INVALID_DATA';
    } else if (action === 'convert') {
      if (fromStatus !== 'accepted') throw new ReferralError('Only accepted referrals can be converted', 409);
      toStatus = 'converted';
      // Reward snapshot (already set at signup; backfill if missing)
      let amount = ref.REWARD_AMOUNT as number | null;
      let currency = ref.CURRENCY as string | null;
      let rewardType = ref.REWARD_TYPE as string | null;
      if (amount == null && ref.RULE_ID) {
        const rule = await getRuleForId(exec, String(ref.RULE_ID));
        if (rule) {
          amount = rule.REWARD_AMOUNT;
          currency = rule.CURRENCY;
          rewardType = rule.REWARD_TYPE_ID === 'rt-cash' ? 'cash' : rule.REWARD_TYPE_ID === 'rt-credits' ? 'credits' : null;
          await exec('UPDATE "HATCH"."REFERRALS" SET "REWARD_TYPE" = ?, "REWARD_AMOUNT" = ?, "CURRENCY" = ? WHERE "ID" = ?', [rewardType, amount, currency, id]);
        }
      }
      const hasLedger = (await exec('SELECT "ID" FROM "HATCH"."COMMISSION_LEDGER" WHERE "REFERRAL_ID" = ?', [id])) as { ID: string }[];
      if (hasLedger.length === 0) {
        ledgerId = uuidv4();
        await exec(
          'INSERT INTO "HATCH"."COMMISSION_LEDGER" ("ID", "REFERRAL_ID", "REFERRER_ID", "ORG_ID", "DEAL_ID", "COMMISSION_TYPE", "PERIOD", "AMOUNT", "CURRENCY", "RULE_VERSION", "STATUS") VALUES (?, ?, ?, ?, ?, \'bounty\', \'\', ?, ?, 1, \'pending\')',
          [ledgerId, id, String(ref.REFERRER_ID), String(ref.ORG_ID), id, amount ?? 0, currency ?? 'SGD']
        );
      } else {
        ledgerId = hasLedger[0].ID;
      }
    } else if (action === 'approve_commission') {
      const lines = (await exec('SELECT "ID" FROM "HATCH"."COMMISSION_LEDGER" WHERE "REFERRAL_ID" = ? AND "STATUS" = \'pending\'', [id])) as { ID: string }[];
      if (lines.length === 0) throw new ReferralError('No pending commission for this referral', 409);
      ledgerId = lines[0].ID;
      await exec('UPDATE "HATCH"."COMMISSION_LEDGER" SET "STATUS" = \'approved\' WHERE "ID" = ?', [ledgerId]);
      toStatus = 'commission_pending';
    } else if (action === 'mark_paid') {
      const lines = (await exec('SELECT "ID" FROM "HATCH"."COMMISSION_LEDGER" WHERE "REFERRAL_ID" = ? AND "STATUS" = \'approved\'', [id])) as { ID: string }[];
      if (lines.length === 0) throw new ReferralError('Commission must be approved before payment', 409);
      ledgerId = lines[0].ID;
      await exec('UPDATE "HATCH"."COMMISSION_LEDGER" SET "STATUS" = \'paid\', "PAID_AT" = ? WHERE "ID" = ?', [new Date().toISOString(), ledgerId]);
      toStatus = 'paid';
    } else if (action === 'dispute') {
      if (!['accepted', 'converted', 'commission_pending'].includes(fromStatus)) throw new ReferralError('This referral cannot be disputed', 409);
      toStatus = 'disputed';
    } else if (action === 'resolve_dispute') {
      if (fromStatus !== 'disputed') throw new ReferralError('Only disputed referrals can be resolved', 409);
      toStatus = reason ? 'rejected' : 'accepted';
      if (reason) {
        reasonCol = reason;
      } else {
        const days = Number(await programDaysFor(exec, String(ref.PROGRAM_ID)));
        protectedUntil = new Date(Date.now() + days * 86400000).toISOString();
      }
    } else if (action === 'extend') {
      if (fromStatus !== 'accepted') throw new ReferralError('Only accepted referrals can be extended', 409);
      const alreadyExtended = (await exec('SELECT COUNT(*) AS CNT FROM "HATCH"."REFERRAL_EVENTS" WHERE "REFERRAL_ID" = ? AND "TO_STATUS" = \'accepted\' AND "NOTE" = \'extended\'', [id])) as { CNT: number }[];
      if (Number(alreadyExtended[0]?.CNT ?? 0) > 0) throw new ReferralError('Protection was already extended once', 409);
      const extensionDays = Number(await programExtensionDaysFor(exec, String(ref.PROGRAM_ID)));
      const base = ref.PROTECTED_UNTIL ? new Date(String(ref.PROTECTED_UNTIL)) : new Date();
      protectedUntil = new Date(Math.max(base.getTime(), Date.now() + extensionDays * 86400000)).toISOString();
      toStatus = 'accepted';
    }

    await exec('UPDATE "HATCH"."REFERRALS" SET "STATUS" = ?, "ACTIVE_FLAG" = ?, "REASON" = ?, "PROTECTED_UNTIL" = ? WHERE "ID" = ?', [
      toStatus, activeFlagFor(toStatus), reasonCol, protectedUntil, id,
    ]);
    await exec('INSERT INTO "HATCH"."REFERRAL_EVENTS" ("ID", "REFERRAL_ID", "FROM_STATUS", "TO_STATUS", "ACTOR", "NOTE") VALUES (?, ?, ?, ?, ?, ?)', [
      uuidv4(), id, fromStatus, toStatus, actor, note ?? null,
    ]);

    return { id, fromStatus, toStatus, ledgerId };
  });
}

async function getRuleForId(exec: (sql: string, params?: unknown[]) => Promise<unknown>, ruleId: string): Promise<RuleRow | null> {
  const rows = (await exec('SELECT "ID", "PROGRAM_ID", "PARTNER_TYPE_ID", "TARGET_TYPE_ID", "ALLOWED", "REWARD_TYPE_ID", "REWARD_AMOUNT", "CURRENCY", "RESTRICTION_NOTE", "ACTIVE" FROM "HATCH"."REFERRAL_RULES" WHERE "ID" = ?', [ruleId])) as RuleRow[];
  return rows[0] ?? null;
}

async function programDaysFor(exec: (sql: string, params?: unknown[]) => Promise<unknown>, programId: string): Promise<number> {
  const rows = (await exec('SELECT "PROTECTION_DAYS" FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "ID" = ?', [programId])) as { PROTECTION_DAYS: number }[];
  return Number(rows[0]?.PROTECTION_DAYS ?? 90);
}

async function programExtensionDaysFor(exec: (sql: string, params?: unknown[]) => Promise<unknown>, programId: string): Promise<number> {
  const rows = (await exec('SELECT "EXTENSION_DAYS" FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "ID" = ?', [programId])) as { EXTENSION_DAYS: number }[];
  return Number(rows[0]?.EXTENSION_DAYS ?? 90);
}

// ─── Referrer management (admin) ──────────────────────────────────────────────

/** Manually override a referral's reward snapshot (before conversion/payment). */
export async function adjustReward(id: string, amount: number, currency: string, note?: string | null): Promise<void> {
  return transaction(async (exec) => {
    const rows = (await exec('SELECT "STATUS" FROM "HATCH"."REFERRALS" WHERE "ID" = ?', [id])) as { STATUS: string }[];
    if (!rows[0]) throw new ReferralError('Referral not found', 404, 'NOT_FOUND');
    if (['paid', 'rejected'].includes(rows[0].STATUS)) {
      throw new ReferralError('Reward can no longer be adjusted', 409);
    }
    await exec('UPDATE "HATCH"."REFERRALS" SET "REWARD_AMOUNT" = ?, "CURRENCY" = ? WHERE "ID" = ?', [amount, currency, id]);
    await exec(
      'INSERT INTO "HATCH"."REFERRAL_EVENTS" ("ID", "REFERRAL_ID", "FROM_STATUS", "TO_STATUS", "ACTOR", "NOTE") VALUES (?, ?, ?, ?, ?, ?)',
      [uuidv4(), id, rows[0].STATUS, rows[0].STATUS, 'admin', note ? `Reward adjusted: ${currency} ${amount} (${note})` : `Reward adjusted: ${currency} ${amount}`]
    );
  });
}

export async function setReferrerBlock(
  referrerId: string,
  block: boolean,
  reason?: string,
  expiresAt?: string | null
): Promise<void> {
  if (block && !reason?.trim()) throw new ReferralError('A block reason is required', 400);
  await execute(
    'UPDATE "HATCH"."REFERRERS" SET "STATUS" = ?, "BLOCK_REASON" = ?, "BLOCK_EXPIRES_AT" = ? WHERE "ID" = ?',
    [block ? 'blocked' : 'active', block ? reason : null, block ? (expiresAt ? new Date(expiresAt).toISOString() : null) : null, referrerId]
  );
}

export async function regenerateLinkCode(referrerId: string, programId: string): Promise<string> {
  const res = await query('SELECT COUNT(*) AS CNT FROM "HATCH"."REFERRALS" WHERE "LINK_ID" IN (SELECT "ID" FROM "HATCH"."REFERRAL_LINKS" WHERE "REFERRER_ID" = ? AND "PROGRAM_ID" = ?)', [referrerId, programId]);
  if (Number(res.rows[0]?.CNT ?? 0) > 0) {
    throw new ReferralError('Cannot regenerate — this link already has referrals. Create a new campaign instead.', 409);
  }

  // Retry loop: a concurrent regeneration could win the race on the UNIQUE("CODE")
  // constraint — re-roll with a fresh code instead of surfacing a 500.
  for (let attemptNo = 0; attemptNo < 6; attemptNo++) {
    const code = await generateUniqueCode();
    try {
      const result = await execute('UPDATE "HATCH"."REFERRAL_LINKS" SET "CODE" = ? WHERE "REFERRER_ID" = ? AND "PROGRAM_ID" = ?', [code, referrerId, programId]);
      if ((result.rowsAffected ?? 0) === 0) {
        throw new ReferralError('No referral link found for this referrer and program', 404, 'NOT_FOUND');
      }
      return code;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isDuplicateRace = /duplicate/i.test(msg);
      if (isDuplicateRace && attemptNo < 5) continue;
      throw err;
    }
  }
  throw new ReferralError('Could not generate a unique referral code', 500);
}

// ─── Referrer self-service ────────────────────────────────────────────────────

export interface LinkWithStats {
  id: string;
  code: string;
  programId: string;
  programName: string;
  campaign: string | null;
  url: string;
  clicks: number;
  signups: number;
  converted: number;
  created: string;
}

export async function referrerLinksWithStats(referrerId: string): Promise<LinkWithStats[]> {
  const res = await query<Record<string, unknown>>(
    `SELECT l."ID", l."CODE", l."PROGRAM_ID", l."CAMPAIGN", l."CREATED_AT", p."NAME" AS PROGRAM_NAME,
            (SELECT COUNT(*) FROM "HATCH"."REFERRAL_TOUCHES" t WHERE t."LINK_ID" = l."ID") AS CLICKS,
            (SELECT COUNT(*) FROM "HATCH"."REFERRALS" r WHERE r."LINK_ID" = l."ID" AND r."STATUS" <> 'duplicate') AS SIGNUPS,
            (SELECT COUNT(*) FROM "HATCH"."REFERRALS" r WHERE r."LINK_ID" = l."ID" AND r."STATUS" IN ('converted','paid','commission_pending')) AS CONVERTED
     FROM "HATCH"."REFERRAL_LINKS" l
     JOIN "HATCH"."REFERRAL_PROGRAMS" p ON p."ID" = l."PROGRAM_ID"
     WHERE l."REFERRER_ID" = ?
     ORDER BY l."CREATED_AT" DESC`,
    [referrerId]
  );
  return res.rows.map((r) => ({
    id: String(r.ID),
    code: String(r.CODE),
    programId: String(r.PROGRAM_ID),
    programName: String(r.PROGRAM_NAME),
    campaign: r.CAMPAIGN ? String(r.CAMPAIGN) : null,
    url: linkUrl(String(r.CODE)),
    clicks: Number(r.CLICKS ?? 0),
    signups: Number(r.SIGNUPS ?? 0),
    converted: Number(r.CONVERTED ?? 0),
    created: String(r.CREATED_AT),
  }));
}

export interface ReferralSummary {
  id: string;
  programName: string;
  fullName: string;
  company: string | null;
  targetType: string | null;
  status: string;
  rewardType: string | null;
  rewardAmount: number | null;
  currency: string | null;
  protectedUntil: string | null;
  createdAt: string;
  reason: string | null;
  duplicateOf: string | null;
  events: { toStatus: string; note: string | null; ts: string; actor: string | null }[];
}

export async function referrerReferrals(referrerId: string): Promise<ReferralSummary[]> {
  const res = await query<Record<string, unknown>>(
    `SELECT r."ID", r."FULL_NAME", r."COMPANY", r."STATUS", r."REWARD_TYPE", r."REWARD_AMOUNT", r."CURRENCY",
            r."PROTECTED_UNTIL", r."CREATED_AT", r."REASON", r."DUPLICATE_OF",
            p."NAME" AS PROGRAM_NAME, tt."NAME" AS TARGET_TYPE
     FROM "HATCH"."REFERRALS" r
     JOIN "HATCH"."REFERRAL_PROGRAMS" p ON p."ID" = r."PROGRAM_ID"
     LEFT JOIN "HATCH"."TARGET_TYPES" tt ON tt."ID" = r."TARGET_TYPE_ID"
     WHERE r."REFERRER_ID" = ?
     ORDER BY r."CREATED_AT" DESC`,
    [referrerId]
  );
  const out: ReferralSummary[] = [];
  for (const r of res.rows) {
    const events = await query<{ TO_STATUS: string; NOTE: string | null; TS: string; ACTOR: string | null }>(
      'SELECT "TO_STATUS", "NOTE", "TS", "ACTOR" FROM "HATCH"."REFERRAL_EVENTS" WHERE "REFERRAL_ID" = ? ORDER BY "TS"',
      [String(r.ID)]
    );
    out.push({
      id: String(r.ID),
      programName: String(r.PROGRAM_NAME),
      fullName: String(r.FULL_NAME),
      company: r.COMPANY ? String(r.COMPANY) : null,
      targetType: r.TARGET_TYPE ? String(r.TARGET_TYPE) : null,
      status: String(r.STATUS),
      rewardType: r.REWARD_TYPE ? String(r.REWARD_TYPE) : null,
      rewardAmount: r.REWARD_AMOUNT != null ? Number(r.REWARD_AMOUNT) : null,
      currency: r.CURRENCY ? String(r.CURRENCY) : null,
      protectedUntil: r.PROTECTED_UNTIL ? String(r.PROTECTED_UNTIL) : null,
      createdAt: String(r.CREATED_AT),
      reason: r.REASON ? String(r.REASON) : null,
      duplicateOf: r.DUPLICATE_OF ? String(r.DUPLICATE_OF) : null,
      events: events.rows.map((e) => ({ toStatus: e.TO_STATUS, note: e.NOTE, ts: e.TS, actor: e.ACTOR })),
    });
  }
  return out;
}

export async function referrerEarnings(referrerId: string): Promise<{ pending: number; approved: number; paid: number; total: number; currency: string }> {
  const res = await query<{ STATUS: string; TOTAL: number; CURRENCY: string }>(
    'SELECT "STATUS", COALESCE(SUM("AMOUNT"), 0) AS TOTAL, MAX("CURRENCY") AS CURRENCY FROM "HATCH"."COMMISSION_LEDGER" WHERE "REFERRER_ID" = ? GROUP BY "STATUS"',
    [referrerId]
  );
  let pending = 0, approved = 0, paid = 0;
  for (const r of res.rows) {
    if (r.STATUS === 'pending') pending += Number(r.TOTAL);
    else if (r.STATUS === 'approved') approved += Number(r.TOTAL);
    else if (r.STATUS === 'paid') paid += Number(r.TOTAL);
  }
  const currency = res.rows[0]?.CURRENCY ?? 'SGD';
  return { pending, approved, paid, total: pending + approved + paid, currency };
}

// ─── Admin queries ────────────────────────────────────────────────────────────

export interface AdminReferralRow {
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
  TOTAL: number;
}

export async function listReferrals(
  status?: string,
  programId?: string,
  search?: string,
  pageNum = 1,
  pageSize = 25,
  referrerId?: string
): Promise<{ rows: AdminReferralRow[]; total: number }> {
  const conds: string[] = [];
  const params: unknown[] = [];
  if (status) { conds.push('r."STATUS" = ?'); params.push(status); }
  if (programId) { conds.push('r."PROGRAM_ID" = ?'); params.push(programId); }
  if (referrerId) { conds.push('r."REFERRER_ID" = ?'); params.push(referrerId); }
  if (search) {
    const like = `%${search}%`;
    conds.push('(LOWER(r."FULL_NAME") LIKE LOWER(?) OR LOWER(r."COMPANY") LIKE LOWER(?) OR LOWER(r."PERSON_EMAIL") LIKE LOWER(?) OR LOWER(ref."EMAIL") LIKE LOWER(?))');
    params.push(like, like, like, like);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

  const countRes = await query<{ TOTAL: number }>(
    `SELECT COUNT(*) AS TOTAL FROM "HATCH"."REFERRALS" r LEFT JOIN "HATCH"."REFERRERS" ref ON ref."ID" = r."REFERRER_ID" ${where}`,
    params
  );
  const total = Number(countRes.rows[0]?.TOTAL ?? 0);

  const offset = (pageNum - 1) * pageSize;
  const res = await query<AdminReferralRow>(
    `SELECT r."ID", p."NAME" AS PROGRAM_NAME, ref."FULL_NAME" AS REFERRER_NAME, ref."EMAIL" AS REFERRER_EMAIL,
            r."FULL_NAME", r."COMPANY", tt."NAME" AS TARGET_TYPE, r."STATUS", r."REASON",
            r."REWARD_TYPE", r."REWARD_AMOUNT", r."CURRENCY", r."PROTECTED_UNTIL", r."CREATED_AT", r."DUPLICATE_OF"
     FROM "HATCH"."REFERRALS" r
     JOIN "HATCH"."REFERRAL_PROGRAMS" p ON p."ID" = r."PROGRAM_ID"
     LEFT JOIN "HATCH"."REFERRERS" ref ON ref."ID" = r."REFERRER_ID"
     LEFT JOIN "HATCH"."TARGET_TYPES" tt ON tt."ID" = r."TARGET_TYPE_ID"
     ${where}
     ORDER BY r."CREATED_AT" DESC
     LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  return { rows: res.rows, total };
}

// ─── Payouts ──────────────────────────────────────────────────────────────────

export interface PayoutBatch {
  id: string;
  status: string;
  total: number;
  currency: string;
  note: string | null;
  createdAt: string;
  paidAt: string | null;
  lines: { ledgerId: string; referrerId: string; amount: number; currency: string }[];
}

export async function payoutList(): Promise<PayoutBatch[]> {
  const res = await query<Record<string, unknown>>(
    'SELECT "ID", "STATUS", "TOTAL", "CURRENCY", "NOTE", "CREATED_AT", "PAID_AT" FROM "HATCH"."PAYOUTS" ORDER BY "CREATED_AT" DESC'
  );
  const out: PayoutBatch[] = [];
  for (const r of res.rows) {
    const lines = await query<{ LEDGER_ID: string; REFERRER_ID: string; AMOUNT: number; CURRENCY: string }>(
      'SELECT "LEDGER_ID", "REFERRER_ID", "AMOUNT", "CURRENCY" FROM "HATCH"."PAYOUT_LINES" WHERE "PAYOUT_ID" = ?',
      [String(r.ID)]
    );
    // keep only CASH lines (credits are tracked, not paid out)
    out.push({
      id: String(r.ID),
      status: String(r.STATUS),
      total: Number(r.TOTAL),
      currency: String(r.CURRENCY),
      note: r.NOTE ? String(r.NOTE) : null,
      createdAt: String(r.CREATED_AT),
      paidAt: r.PAID_AT ? String(r.PAID_AT) : null,
      lines: lines.rows.filter((l) => l.CURRENCY === 'SGD').map((l) => ({ ledgerId: l.LEDGER_ID, referrerId: l.REFERRER_ID, amount: Number(l.AMOUNT), currency: l.CURRENCY })),
    });
  }
  return out;
}

export async function payoutCreate(note?: string): Promise<PayoutBatch> {
  const eligible = await query<{ ID: string; REFERRER_ID: string; AMOUNT: number; CURRENCY: string }>(
    `SELECT l."ID", l."REFERRER_ID", l."AMOUNT", l."CURRENCY"
     FROM "HATCH"."COMMISSION_LEDGER" l
     JOIN "HATCH"."REFERRALS" r ON r."ID" = l."REFERRAL_ID"
     WHERE l."STATUS" = 'approved' AND l."AMOUNT" > 0
       AND NOT EXISTS (SELECT 1 FROM "HATCH"."PAYOUT_LINES" pl WHERE pl."LEDGER_ID" = l."ID")`
  );
  const lines = eligible.rows;
  if (lines.length === 0) throw new ReferralError('No approved commissions awaiting payout', 409);

  const total = lines.reduce((s, l) => s + Number(l.AMOUNT), 0);
  const currency = lines[0]?.CURRENCY ?? 'SGD';

  return transaction<PayoutBatch>(async (exec) => {
    const payoutId = uuidv4();
    await exec('INSERT INTO "HATCH"."PAYOUTS" ("ID", "STATUS", "TOTAL", "CURRENCY", "NOTE") VALUES (?, \'draft\', ?, ?, ?)', [payoutId, total, currency, note ?? null]);
    for (const l of lines) {
      await exec('INSERT INTO "HATCH"."PAYOUT_LINES" ("ID", "PAYOUT_ID", "LEDGER_ID", "REFERRER_ID", "AMOUNT", "CURRENCY") VALUES (?, ?, ?, ?, ?, ?)', [uuidv4(), payoutId, l.ID, l.REFERRER_ID, Number(l.AMOUNT), l.CURRENCY]);
    }
    return { id: payoutId, status: 'draft', total, currency, note: note ?? null, createdAt: new Date().toISOString(), paidAt: null, lines: lines.map((l) => ({ ledgerId: l.ID, referrerId: l.REFERRER_ID, amount: Number(l.AMOUNT), currency: l.CURRENCY })) };
  });
}

export async function payoutTransition(batchId: string, action: 'approve' | 'pay'): Promise<PayoutBatch> {
  return transaction<PayoutBatch>(async (exec) => {
    const rows = (await exec('SELECT * FROM "HATCH"."PAYOUTS" WHERE "ID" = ?', [batchId])) as Record<string, unknown>[];
    const batch = rows[0];
    if (!batch) throw new ReferralError('Payout batch not found', 404, 'NOT_FOUND');

    if (action === 'approve') {
      if (batch.STATUS !== 'draft') throw new ReferralError('Only draft batches can be approved', 409);
      await exec('UPDATE "HATCH"."PAYOUTS" SET "STATUS" = \'approved\' WHERE "ID" = ?', [batchId]);
    } else if (action === 'pay') {
      if (batch.STATUS !== 'approved') throw new ReferralError('Batch must be approved before payment', 409);
      const lines = (await exec('SELECT "LEDGER_ID" FROM "HATCH"."PAYOUT_LINES" WHERE "PAYOUT_ID" = ?', [batchId])) as { LEDGER_ID: string }[];
      for (const l of lines) {
        await exec('UPDATE "HATCH"."COMMISSION_LEDGER" SET "STATUS" = \'paid\', "PAID_AT" = ? WHERE "ID" = ?', [new Date().toISOString(), l.LEDGER_ID]);
      }
      await exec('UPDATE "HATCH"."PAYOUTS" SET "STATUS" = \'paid\', "PAID_AT" = ? WHERE "ID" = ?', [new Date().toISOString(), batchId]);
      await exec(`UPDATE "HATCH"."REFERRALS" SET "STATUS" = 'paid', "ACTIVE_FLAG" = NULL WHERE "ID" IN (SELECT r."ID" FROM "HATCH"."REFERRALS" r JOIN "HATCH"."COMMISSION_LEDGER" c ON c."REFERRAL_ID" = r."ID" WHERE c."STATUS" = 'paid' AND r."STATUS" = 'commission_pending')`, []);
    }

    const updated = (await exec('SELECT * FROM "HATCH"."PAYOUTS" WHERE "ID" = ?', [batchId])) as Record<string, unknown>[];
    const u = updated[0];
    const lines = (await exec('SELECT "LEDGER_ID", "REFERRER_ID", "AMOUNT", "CURRENCY" FROM "HATCH"."PAYOUT_LINES" WHERE "PAYOUT_ID" = ?', [batchId])) as { LEDGER_ID: string; REFERRER_ID: string; AMOUNT: number; CURRENCY: string }[];
    return {
      id: batchId,
      status: String(u.STATUS),
      total: Number(u.TOTAL),
      currency: String(u.CURRENCY),
      note: u.NOTE ? String(u.NOTE) : null,
      createdAt: String(u.CREATED_AT),
      paidAt: u.PAID_AT ? String(u.PAID_AT) : null,
      lines: lines.map((l) => ({ ledgerId: l.LEDGER_ID, referrerId: l.REFERRER_ID, amount: Number(l.AMOUNT), currency: l.CURRENCY })),
    };
  });
}

// ─── KPIs ─────────────────────────────────────────────────────────────────────

export async function adminStats(): Promise<Record<string, number | string>> {
  const byStatus = await query<{ STATUS: string; CNT: number }>(
    'SELECT "STATUS", COUNT(*) AS CNT FROM "HATCH"."REFERRALS" GROUP BY "STATUS"'
  );
  const counts: Record<string, number> = {};
  let total = 0;
  for (const r of byStatus.rows) {
    counts[r.STATUS] = Number(r.CNT);
    total += Number(r.CNT);
  }
  const accepted = (counts.accepted ?? 0) + (counts.under_review ?? 0) + (counts.converted ?? 0) + (counts.commission_pending ?? 0) + (counts.paid ?? 0) + (counts.disputed ?? 0);
  const converted = (counts.converted ?? 0) + (counts.commission_pending ?? 0) + (counts.paid ?? 0);
  const duplicateRate = total > 0 ? Math.round(((counts.duplicate ?? 0) / total) * 1000) / 10 : 0;
  const acceptRate = total > 0 ? Math.round((accepted / total) * 1000) / 10 : 0;
  const conversionRate = accepted > 0 ? Math.round((converted / accepted) * 1000) / 10 : 0;

  const pending = await query<{ TOTAL: number }>(
    "SELECT COALESCE(SUM(\"AMOUNT\"), 0) AS TOTAL FROM \"HATCH\".\"COMMISSION_LEDGER\" WHERE \"STATUS\" IN ('pending','approved')"
  );

  const referrers = await query<{ CNT: number }>('SELECT COUNT(*) AS CNT FROM "HATCH"."REFERRERS"');

  return {
    total,
    byStatus: JSON.stringify(counts),
    acceptedCount: accepted,
    convertedCount: converted,
    duplicateRate,
    acceptRate,
    conversionRate,
    pendingPayout: Number(pending.rows[0]?.TOTAL ?? 0),
    referrerCount: Number(referrers.rows[0]?.CNT ?? 0),
  };
}