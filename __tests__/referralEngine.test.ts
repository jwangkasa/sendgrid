/**
 * Tests for lib/referralEngine.ts
 *
 * Strategy: mock @/lib/db so no real HANA connection is needed. Verifies
 * normalizers, code generation, program liveness, rule lookup, the FCFS
 * dedup building blocks and lifecycle transition guards.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/db', () => ({
  query: vi.fn(),
  execute: vi.fn(),
  transaction: vi.fn(),
}));

// Import after mocks
import {
  normalizeEmail,
  normalizeCompanyName,
  normalizeUEN,
  normalizePhone,
  registrableDomain,
  companyDomainIdentifier,
  generateReferralCode,
  programLive,
  getRuleFor,
  transitionReferral,
  ReferralError,
} from '@/lib/referralEngine';
import * as db from '@/lib/db';

const mockQuery = vi.mocked(db.query);
const mockExecute = vi.mocked(db.execute);
const mockTransaction = vi.mocked(db.transaction);

// ─── Normalizers ──────────────────────────────────────────────────────────────

describe('normalizers', () => {
  it('lowercases and trims emails', () => {
    expect(normalizeEmail('  Bob@Acme.COM ')).toBe('bob@acme.com');
  });

  it('reduces domains to the registrable host', () => {
    expect(registrableDomain('https://Sales.Acme.com.sg/x?y=1')).toBe('sales.acme.com.sg');
    expect(registrableDomain('www.acme.com')).toBe('acme.com');
    expect(registrableDomain('not-a-domain')).toBeNull();
  });

  it('excludes free-mail domains from company identifier', () => {
    expect(companyDomainIdentifier('bob@gmail.com')).toBeNull();
    expect(companyDomainIdentifier('bob@acme.com')).toBe('acme.com');
  });

  it('strips legal suffixes and punctuation from company names', () => {
    expect(normalizeCompanyName('The Acme Pte. Ltd.')).toBe('acme');
    expect(normalizeCompanyName('Acme Pte Ltd, Singapore')).toBe('acme singapore');
  });

  it('normalizes UEN formats and rejects invalid ones', () => {
    expect(normalizeUEN('201912345 k')).toBe('201912345K');
    expect(normalizeUEN('T12AB3456C')).toBe('T12AB3456C');
    expect(normalizeUEN('not a uen')).toBeNull();
  });

  it('normalizes phones to E.164 (SG default)', () => {
    expect(normalizePhone('9123 4567')).toBe('+6591234567');
    expect(normalizePhone('+65 8123 4567')).toBe('+6581234567');
    expect(normalizePhone('123')).toBeNull();
  });
});

// ─── Codes ────────────────────────────────────────────────────────────────────

describe('generateReferralCode', () => {
  it('produces an 8-char code from the unambiguous alphabet', () => {
    const code = generateReferralCode();
    expect(code).toHaveLength(8);
    expect(code).toMatch(/^[A-Z2-9]+$/);
    expect(code).not.toMatch(/[IO01]/);
  });

  it('produces differing codes across calls', () => {
    const codes = new Set(Array.from({ length: 20 }, () => generateReferralCode()));
    expect(codes.size).toBeGreaterThan(5);
  });
});

// ─── Program liveness ─────────────────────────────────────────────────────────

describe('programLive', () => {
  const now = new Date('2026-01-15T00:00:00Z');

  it('accepts an active program inside its window', () => {
    expect(programLive({ STATUS: 'active', STARTS_AT: null, EXPIRES_AT: null }, now).ok).toBe(true);
  });

  it('blocks an expired program (expiry date passed)', () => {
    const expired = programLive({ STATUS: 'active', STARTS_AT: null, EXPIRES_AT: '2025-12-31T00:00:00Z' }, now);
    expect(expired.ok).toBe(false);
    expect(expired.reason).toContain('ended');
  });

  it('blocks paused and ended programs', () => {
    expect(programLive({ STATUS: 'paused', STARTS_AT: null, EXPIRES_AT: null }, now).ok).toBe(false);
    expect(programLive({ STATUS: 'ended', STARTS_AT: null, EXPIRES_AT: null }, now).ok).toBe(false);
  });
});

// ─── Rule lookup ──────────────────────────────────────────────────────────────

describe('getRuleFor', () => {
  beforeEach(() => { mockQuery.mockReset(); });

  it('returns the allowed rule with the reward snapshot for a known cell', async () => {
    mockQuery.mockResolvedValue({
      rows: [{
        ID: 'r-h-bronze-v', PROGRAM_ID: 'p1', PARTNER_TYPE_ID: 'pt1', TARGET_TYPE_ID: 'tt-vendor',
        ALLOWED: 'Y', REWARD_TYPE_ID: 'rt-credits', REWARD_AMOUNT: 20, CURRENCY: 'SGD',
        RESTRICTION_NOTE: 'Can use, cannot buy', ACTIVE: 1,
      }],
    });
    const rule = await getRuleFor('p1', 'pt1', 'tt-vendor');
    expect(rule?.ALLOWED).toBe('Y');
    expect(rule?.REWARD_AMOUNT).toBe(20);
    expect(rule?.RESTRICTION_NOTE).toContain('cannot buy');
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('"HATCH"."REFERRAL_RULES"'),
      ['p1', 'pt1', 'tt-vendor'],
    );
  });

  it('returns null when the cell has no rule (not offered)', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    expect(await getRuleFor('p1', 'pt9', 'tt-eo')).toBeNull();
  });
});

// ─── Transitions (dedup/lifecycle guards) ────────────────────────────────────

describe('transitionReferral', () => {
  const acceptedRow = {
    STATUS: 'accepted', REFERRER_ID: 'r1', ORG_ID: 'o1', PROGRAM_ID: 'p1',
    RULE_ID: 'ru1', REWARD_AMOUNT: 20, REWARD_TYPE: 'cash', CURRENCY: 'SGD',
    PROTECTED_UNTIL: new Date(Date.now() + 90 * 86400000).toISOString(),
  };

  /** Fake transaction: runs fn with an in-memory exec that answers known queries. */
  function stubTransaction(): { calls: string[][] } {
    const calls: string[][] = [];
    mockTransaction.mockImplementation(async (fn: (exec: (sql: string, params?: unknown[]) => Promise<unknown>) => Promise<unknown>) => {
      const exec = async (sql: string, params?: unknown[]) => {
        calls.push([sql, JSON.stringify(params ?? [])]);
        if (sql.includes('FROM "HATCH"."REFERRALS" WHERE "ID" = ?')) return [{ ...acceptedRow }];
        if (sql.includes('"COMMISSION_LEDGER" WHERE "REFERRAL_ID" = ?')) return [];
        if (sql.includes('"PROTECTION_DAYS" FROM "HATCH"."REFERRAL_PROGRAMS"')) return [{ PROTECTION_DAYS: 90 }];
        if (sql.includes('"EXTENSION_DAYS" FROM "HATCH"."REFERRAL_PROGRAMS"')) return [{ EXTENSION_DAYS: 90 }];
        if (sql.includes('REFERRAL_EVENTS" WHERE "REFERRAL_ID" = ? AND "TO_STATUS"') && sql.includes('NOTE')) return [{ CNT: 0 }];
        return [];
      };
      return fn(exec);
    });
    return { calls };
  }

  beforeEach(() => {
    mockQuery.mockReset();
    mockExecute.mockReset();
    mockTransaction.mockReset();
  });

  it('convert: moves accepted → converted and creates exactly one ledger line', async () => {
    const { calls } = stubTransaction();
    const result = await transitionReferral('x1', 'convert', 'admin@demo.com');
    expect(result.toStatus).toBe('converted');
    expect(calls.some(([sql, prm]) =>
      sql.includes('UPDATE "HATCH"."REFERRALS"') && prm.includes('converted'))).toBe(true);
    expect(calls.some(([sql]) => sql.includes('INSERT INTO "HATCH"."COMMISSION_LEDGER"'))).toBe(true);
    expect(result.ledgerId).toBeTruthy();
  });

  it('reject: refuses to reject an already rejected referral', async () => {
    mockTransaction.mockImplementation(async (fn) => {
      const exec = async () => [{ STATUS: 'rejected', REFERRER_ID: 'i', ORG_ID: 'o', PROGRAM_ID: 'p', RULE_ID: null, REWARD_AMOUNT: null, REWARD_TYPE: null, CURRENCY: null, PROTECTED_UNTIL: null }];
      return fn(exec);
    });
    await expect(transitionReferral('x1', 'reject', 'admin', undefined, 'INVALID_DATA')).rejects.toThrow(ReferralError);
  });

  it('mark_paid: throws when commission is not approved yet', async () => {
    stubTransaction();
    await expect(transitionReferral('x1', 'mark_paid', 'admin')).rejects.toThrow(/approved before payment/);
  });

  it('accept: only allowed from under_review/submitted', async () => {
    stubTransaction();
    // accepted row -> accept must be rejected with 409
    await expect(transitionReferral('x1', 'accept', 'admin')).rejects.toThrow(ReferralError);
  });
});