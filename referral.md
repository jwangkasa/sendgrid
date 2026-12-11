# Referral Management v1 — Build Plan

> Source-of-truth plan for the Referral Management feature (new "Referrals" tab).
> Reference spec: `C:\Users\New\Documents\referral-management-spec.md` (general spec) plus the
> HatchEvent Egg / Hen / Nest reward matrix (spreadsheet) which seeds the rule engine.

## Locked decisions
- **Mode B (Share-a-Link + lead capture) only** for v1; Mode A (partner lead registration) deferred.
- **Database:** SAP HANA Cloud (existing `lib/db.ts`, schema `HATCH`); migrations follow the
  guarded `DO BEGIN` pattern in `migrations/006_*`.
- **Triggers:** manual transitions in the admin portal (no CRM/billing webhooks in v1).
- **Referrers:** open self-onboarding with anti-bot/DOS hardening; per-program partner type.
- **Rewards:** data-driven matrix; sample Egg/Hen/Nest seeded; CASH and CREDITS reward types
  (credits tracked only, redemption later); SGD default, configurable per program.
- **Windows:** protection 90 days, attribution 30 days, one +90d extension — all configurable per program.
- **Program expiry:** `starts_at` / `expires_at` per program; expired programs block new signups.
- **UX (marketing user):** branded public landing per program, referrer self-service dashboard,
  one-tap share (copy / QR / WhatsApp / LinkedIn / email), protection countdown, earnings breakdown.
- **Notifications (SendGrid):** signup receipt, status changes, payout paid.
- **Auth:** staff/admin APIs use existing `requireAuth` (Firebase + `allowedUsers` allowlist);
  referrer APIs use new `requireReferrerAuth` (Firebase token + REFERRERS lookup, no allowlist).

## Data model (migrations/008, seed 009)
- `REFERRAL_PROGRAMS` — slug, status `active|paused|ended`, starts_at, expires_at,
  protection_days, attribution_days, extension_days, match_scope, form_schema (JSON), branding
  (hero_title, tagline, image_url, accent_color), terms_version.
- `PARTNER_TYPES` / `TARGET_TYPES` / `REWARD_TYPES` — admin-editable enums (vendor, event_organiser;
  cash, credits, …).
- `REFERRAL_RULES` — (program × partner_type × target_type) → allowed Y/N, reward_type, amount,
  currency, restriction_note; UNIQUE(program, partner_type, target_type).
- `REFERRERS` — email unique, name, company, phone, status `active|blocked`, block_reason,
  block_expires_at.
- `REFERRER_PROGRAMS` — referrer × program × partner_type, agreement_version, consent_at,
  UNIQUE(referrer, program).
- `REFERRAL_LINKS` — per referrer+program unique code (crypto), campaign.
- `REFERRAL_TOUCHES` — ts, ip_hash, ua, landing_url, cookie_id.
- `ORGANIZATIONS` + `ORG_IDENTIFIERS` — canonical entity; UNIQUE(id_type, norm_value).
- `REFERRALS` — program, referrer, link, rule + reward snapshot at acceptance, target_type,
  org/person, status, active_flag, reason, protected_until, consent_at, duplicate_of, created_at.
- `REFERRAL_EVENTS` — append-only audit log (pattern: SEQUENCE_AUDIT_LOGS).
- `COMMISSION_LEDGER` — idempotent UNIQUE(org_id, deal_id, commission_type, period, referrer_id);
  clawbacks = negative lines.
- `PAYOUTS` / `PAYOUT_LINES` — batch + finance approval.
- `REFERRAL_RATE_LIMITS` — ip_hash, window, hits (anti-bot).
- One active claim per org: computed `ACTIVE_FLAG CHAR(1)` ('Y' when active else NULL) +
  `UNIQUE(ORG_ID, ACTIVE_FLAG)` (emulates partial unique index on HANA).

## Lifecycle
`Submitted → Accepted → Converted → Commission Pending → Paid`
branches: Under Review · Rejected (reason enum) · Duplicate (auto) · Expired · Disputed (minimal).
Every transition → audit event + SendGrid email.

## Dedup engine (lib/referralEngine.ts)
Normalizers (registrable domain, free-mail exclusion, UEN, company-name canonical, E.164 phone,
email). Hard identifiers = 100 → auto-block (FCFS, earliest wins). Probable name match via HANA
`CONTAINS(…, FUZZY)` → under_review. Weak → accept. Self-referral + existing-customer auto-reject.
Squatting cooldown. Live availability endpoint (never reveals owner).

## Anti-bot / DOS
Optional reCAPTCHA v3 (env keys, silent fallback) · honeypot · time-trap · table-backed IP+email
rate limits · disposable-domain blocklist · zod validation · idempotency keys.

## Pages
- Public: `/r/[code]` (touch + cookie, redirect) → `/refer/[slug]/[code]` (branded landing +
  dynamic form + target-type picker + Google prefill + QR) · `/referrer/signup` · `/referrer/login`
  · `/referrer/dashboard` (timeline, countdown, earnings, link stats, share buttons).
- Admin: `/referrals` (new tab) — KPIs, Review Queue, Referrals, Referrers, Programs (+ matrix
  editor), Payouts (XLSX export).

## API routes
Public: programs list/[slug] · links/[code] · availability · signup (POST) · referrers (POST).
Referrer (`requireReferrerAuth`): /me · /me/referrals · /me/links (+stats) · /me/earnings.
Admin (`requireAuth`): programs/types/rules CRUD · referrals list + PATCH transitions ·
review-queue/decision · referrers list/PATCH · org merge · payouts create/list/export · KPIs.

## Files
New: `migrations/008_create_referral_tables.sql`, `migrations/009_seed_partnership_programs.sql`,
`lib/referralEngine.ts`, `lib/referralAuth.ts`, `lib/referralNotifications.ts`,
`app/referrals/page.tsx` + `app/referrals/components/*`, `app/refer/[slug]/[code]/page.tsx`,
`app/r/[code]/route.ts`, `app/referrer/{signup,login,dashboard}/page.tsx`,
`app/api/referrals/**`, `__tests__/referralEngine.test.ts`.
Modified: `app/components/AppNav.tsx`, `contexts/AuthContext.tsx` (skip allowlist sign-out on
referral routes), `package.json` (+`qrcode`).
Reuses: `lib/db.ts`, `lib/auth-middleware.ts`, `lib/firebase-*.ts`, `lib/sendgrid.ts`, `xlsx`.

## Verification
1. `npm run type-check` + `npm run lint`; `npm run test` (new vitest suite).
2. Apply migrations 008/009; verify seed (Egg/Hen/Nest + matrix).
3. E2E: referrer onboard → branded landing → signup → portal Submitted → same-company resubmit →
   Duplicate (FCFS) → approve/convert → ledger + email → payout batch → mark paid → XLSX export.
4. Manual UX pass: countdown, share/QR, expired-program landing, matrix editor edits.

## Out of scope v1
Mode A partner claims · CRM/billing webhooks · KYC/tax · payment-provider push · credit wallet
spending · full dispute console · tiered/recurring commissions · corporate-group match scope.