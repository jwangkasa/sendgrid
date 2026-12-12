-- ============================================================
-- Migration: 011_create_referral_overview_config
-- Target:    SAP HANA Cloud  |  Schema: HATCH
-- Run via:   SAP HANA Database Explorer SQL Console or hdbsql
--            (or: npx tsx scripts/apply-migration.ts migrations/011_create_referral_overview_config.sql)
--
-- Global, staff-editable "How it works" content: a guided referral-flow
-- diagram + the transactional email templates whose wording drives the
-- ACTUAL emails sent by lib/referralNotifications.ts.
-- Single row, ID = 'global'. Nullable JSON columns; the service layer
-- (lib/referralTemplates.ts) supplies defaults when null.
-- ============================================================

-- ── REFERRAL_OVERVIEW_CONFIG ──────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRAL_OVERVIEW_CONFIG';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REFERRAL_OVERVIEW_CONFIG" (
        "ID"               VARCHAR(36)   NOT NULL,
        "FLOW_JSON"        NCLOB         NULL,
        "EMAIL_TEMPLATES"  NCLOB         NULL,
        "UPDATED_AT"       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID")
      )
    ';
  END IF;
END;

-- ── Seed the singleton row (idempotent) ───────────────────────
INSERT INTO "HATCH"."REFERRAL_OVERVIEW_CONFIG" ("ID", "FLOW_JSON", "EMAIL_TEMPLATES")
SELECT 'global', NULL, NULL FROM DUMMY
WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_OVERVIEW_CONFIG" WHERE "ID" = 'global');

-- ── Verification ──────────────────────────────────────────────
-- SELECT "ID", "UPDATED_AT",
--        LENGTH("FLOW_JSON") AS FLOW_LEN,
--        LENGTH("EMAIL_TEMPLATES") AS TPL_LEN
--   FROM "HATCH"."REFERRAL_OVERVIEW_CONFIG";