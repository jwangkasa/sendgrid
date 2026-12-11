-- ============================================================
-- Migration: 008_create_referral_tables
-- Target:    SAP HANA Cloud  |  Schema: HATCH
-- Run via:   SAP HANA Database Explorer SQL Console or hdbsql
--
-- Referral Management v1 — data-driven rule engine.
-- Tables are guarded so the script is idempotent.
-- No FK constraints (consistent with existing migrations); integrity
-- is enforced in the service layer (lib/referralEngine.ts).
-- ============================================================

-- ── REFERRAL_PROGRAMS ─────────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRAL_PROGRAMS';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REFERRAL_PROGRAMS" (
        "ID"                  VARCHAR(36)   NOT NULL,
        "NAME"                NVARCHAR(200) NOT NULL,
        "SLUG"                NVARCHAR(100) NOT NULL,
        "MODE"                NVARCHAR(20)  NOT NULL DEFAULT ''link'',
        "STATUS"              NVARCHAR(20)  NOT NULL DEFAULT ''active'',
        "STARTS_AT"           TIMESTAMP     NULL,
        "EXPIRES_AT"          TIMESTAMP     NULL,
        "PROTECTION_DAYS"     INTEGER       NOT NULL DEFAULT 90,
        "ATTRIBUTION_DAYS"    INTEGER       NOT NULL DEFAULT 30,
        "EXTENSION_DAYS"      INTEGER       NOT NULL DEFAULT 90,
        "MATCH_SCOPE"         NVARCHAR(20)  NOT NULL DEFAULT ''exact'',
        "FORM_SCHEMA"         NVARCHAR(4000) NULL,
        "HERO_TITLE"          NVARCHAR(200) NULL,
        "TAGLINE"             NVARCHAR(500) NULL,
        "IMAGE_URL"           NVARCHAR(1000) NULL,
        "ACCENT_COLOR"        NVARCHAR(20)  NULL,
        "TERMS_TEXT"          NVARCHAR(4000) NULL,
        "TERMS_VERSION"       INTEGER       NOT NULL DEFAULT 1,
        "CREATED_AT"          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID"),
        UNIQUE ("SLUG")
      )
    ';
  END IF;
END;

-- ── PARTNER_TYPES ─────────────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'PARTNER_TYPES';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."PARTNER_TYPES" (
        "ID"          VARCHAR(36)   NOT NULL,
        "CODE"        NVARCHAR(50)  NOT NULL,
        "NAME"        NVARCHAR(100) NOT NULL,
        "DESCRIPTION" NVARCHAR(500) NULL,
        "ACTIVE"      INTEGER       NOT NULL DEFAULT 1,
        "CREATED_AT"  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID"),
        UNIQUE ("CODE")
      )
    ';
  END IF;
END;

-- ── TARGET_TYPES ──────────────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'TARGET_TYPES';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."TARGET_TYPES" (
        "ID"          VARCHAR(36)   NOT NULL,
        "CODE"        NVARCHAR(50)  NOT NULL,
        "NAME"        NVARCHAR(100) NOT NULL,
        "ACTIVE"      INTEGER       NOT NULL DEFAULT 1,
        "CREATED_AT"  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID"),
        UNIQUE ("CODE")
      )
    ';
  END IF;
END;

-- ── REWARD_TYPES ──────────────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REWARD_TYPES';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REWARD_TYPES" (
        "ID"          VARCHAR(36)   NOT NULL,
        "CODE"        NVARCHAR(50)  NOT NULL,
        "NAME"        NVARCHAR(100) NOT NULL,
        "ACTIVE"      INTEGER       NOT NULL DEFAULT 1,
        "CREATED_AT"  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID"),
        UNIQUE ("CODE")
      )
    ';
  END IF;
END;

-- ── REFERRAL_RULES (eligibility x reward matrix) ─────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRAL_RULES';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REFERRAL_RULES" (
        "ID"               VARCHAR(36)   NOT NULL,
        "PROGRAM_ID"       VARCHAR(36)   NOT NULL,
        "PARTNER_TYPE_ID"  VARCHAR(36)   NOT NULL,
        "TARGET_TYPE_ID"   VARCHAR(36)   NOT NULL,
        "ALLOWED"          CHAR(1)       NOT NULL DEFAULT ''N'',
        "REWARD_TYPE_ID"   VARCHAR(36)   NULL,
        "REWARD_AMOUNT"    DECIMAL(10,2) NULL,
        "CURRENCY"         CHAR(3)       NOT NULL DEFAULT ''SGD'',
        "RESTRICTION_NOTE" NVARCHAR(500) NULL,
        "ACTIVE"           INTEGER       NOT NULL DEFAULT 1,
        "CREATED_AT"       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID"),
        UNIQUE ("PROGRAM_ID", "PARTNER_TYPE_ID", "TARGET_TYPE_ID")
      )
    ';
  END IF;
END;

-- ── REFERRERS ─────────────────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRERS';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REFERRERS" (
        "ID"               VARCHAR(36)   NOT NULL,
        "EMAIL"            NVARCHAR(320) NOT NULL,
        "FULL_NAME"        NVARCHAR(200) NOT NULL,
        "COMPANY"          NVARCHAR(200) NULL,
        "PHONE"            NVARCHAR(50)  NULL,
        "SOURCE"           NVARCHAR(20)  NOT NULL DEFAULT ''public'',
        "STATUS"           NVARCHAR(20)  NOT NULL DEFAULT ''active'',
        "BLOCK_REASON"     NVARCHAR(500) NULL,
        "BLOCK_EXPIRES_AT" TIMESTAMP     NULL,
        "CREATED_AT"       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID"),
        UNIQUE ("EMAIL")
      )
    ';
  END IF;
END;

-- ── REFERRER_PROGRAMS (per-program partner type membership) ──
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRER_PROGRAMS';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REFERRER_PROGRAMS" (
        "ID"              VARCHAR(36)   NOT NULL,
        "REFERRER_ID"     VARCHAR(36)   NOT NULL,
        "PROGRAM_ID"      VARCHAR(36)   NOT NULL,
        "PARTNER_TYPE_ID" VARCHAR(36)   NOT NULL,
        "AGREEMENT_VERSION" INTEGER      NOT NULL DEFAULT 1,
        "CONSENT_AT"      TIMESTAMP     NULL,
        "STATUS"          NVARCHAR(20)  NOT NULL DEFAULT ''active'',
        "CREATED_AT"      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID"),
        UNIQUE ("REFERRER_ID", "PROGRAM_ID")
      )
    ';
  END IF;
END;

-- ── REFERRAL_LINKS ────────────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRAL_LINKS';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REFERRAL_LINKS" (
        "ID"          VARCHAR(36)   NOT NULL,
        "REFERRER_ID" VARCHAR(36)   NOT NULL,
        "PROGRAM_ID"  VARCHAR(36)   NOT NULL,
        "CODE"        NVARCHAR(20)  NOT NULL,
        "CAMPAIGN"    NVARCHAR(100) NULL,
        "CREATED_AT"  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID"),
        UNIQUE ("CODE"),
        UNIQUE ("REFERRER_ID", "PROGRAM_ID")
      )
    ';
  END IF;
END;

-- ── REFERRAL_TOUCHES ──────────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRAL_TOUCHES';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REFERRAL_TOUCHES" (
        "ID"          VARCHAR(36)   NOT NULL,
        "LINK_ID"     VARCHAR(36)   NOT NULL,
        "TS"          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "IP_HASH"     NVARCHAR(64)  NULL,
        "UA"          NVARCHAR(500) NULL,
        "LANDING_URL" NVARCHAR(1000) NULL,
        "COOKIE_ID"   VARCHAR(36)   NULL,
        PRIMARY KEY ("ID")
      )
    ';
  END IF;
END;

-- ── ORGANIZATIONS ─────────────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'ORGANIZATIONS';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."ORGANIZATIONS" (
        "ID"             VARCHAR(36)   NOT NULL,
        "DISPLAY_NAME"   NVARCHAR(300) NOT NULL,
        "NORM_NAME"      NVARCHAR(300) NOT NULL,
        "COUNTRY"        NVARCHAR(100) NULL,
        "IS_CUSTOMER"    INTEGER       NOT NULL DEFAULT 0,
        "PARENT_ORG_ID"  VARCHAR(36)   NULL,
        "CRM_ACCOUNT_ID" NVARCHAR(100) NULL,
        "CREATED_AT"     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID")
      )
    ';
  END IF;
END;

-- ── ORG_IDENTIFIERS ───────────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'ORG_IDENTIFIERS';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."ORG_IDENTIFIERS" (
        "ID"         VARCHAR(36)    NOT NULL,
        "ORG_ID"     VARCHAR(36)    NOT NULL,
        "ID_TYPE"    NVARCHAR(20)   NOT NULL,
        "NORM_VALUE" NVARCHAR(500)  NOT NULL,
        PRIMARY KEY ("ID"),
        UNIQUE ("ID_TYPE", "NORM_VALUE")
      )
    ';
  END IF;
END;

-- ── REFERRALS ─────────────────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRALS';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REFERRALS" (
        "ID"               VARCHAR(36)   NOT NULL,
        "PROGRAM_ID"       VARCHAR(36)   NOT NULL,
        "REFERRER_ID"      VARCHAR(36)   NOT NULL,
        "LINK_ID"          VARCHAR(36)   NULL,
        "RULE_ID"          VARCHAR(36)   NULL,
        "TARGET_TYPE_ID"   VARCHAR(36)   NULL,
        "ORG_ID"           VARCHAR(36)   NOT NULL,
        "PERSON_EMAIL"     NVARCHAR(320) NULL,
        "FULL_NAME"        NVARCHAR(200) NOT NULL,
        "COMPANY"          NVARCHAR(300) NULL,
        "PHONE"            NVARCHAR(50)  NULL,
        "CUSTOM_DATA"      NVARCHAR(4000) NULL,
        "STATUS"           NVARCHAR(20)  NOT NULL DEFAULT ''submitted'',
        "ACTIVE_FLAG"      CHAR(1)       NULL,
        "REASON"           NVARCHAR(50)  NULL,
        "PROTECTED_UNTIL"  TIMESTAMP     NULL,
        "TOUCH_ID"         VARCHAR(36)   NULL,
        "CONSENT_AT"       TIMESTAMP     NULL,
        "REWARD_TYPE"      NVARCHAR(20)  NULL,
        "REWARD_AMOUNT"    DECIMAL(10,2) NULL,
        "CURRENCY"         CHAR(3)       NULL,
        "RESTRICTION_NOTE" NVARCHAR(500) NULL,
        "DUPLICATE_OF"     VARCHAR(36)   NULL,
        "CREATED_AT"       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID"),
        UNIQUE ("ORG_ID", "ACTIVE_FLAG")
      )
    ';
  END IF;
END;

-- ── REFERRAL_EVENTS (append-only audit) ───────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRAL_EVENTS';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REFERRAL_EVENTS" (
        "ID"          VARCHAR(36)   NOT NULL,
        "REFERRAL_ID" VARCHAR(36)   NOT NULL,
        "FROM_STATUS" NVARCHAR(20)  NULL,
        "TO_STATUS"   NVARCHAR(20)  NOT NULL,
        "ACTOR"       NVARCHAR(200) NULL,
        "NOTE"        NVARCHAR(2000) NULL,
        "TS"          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID")
      )
    ';
  END IF;
END;

-- ── COMMISSION_LEDGER (append-only, idempotent) ───────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'COMMISSION_LEDGER';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."COMMISSION_LEDGER" (
        "ID"              VARCHAR(36)   NOT NULL,
        "REFERRAL_ID"     VARCHAR(36)   NOT NULL,
        "REFERRER_ID"     VARCHAR(36)   NOT NULL,
        "ORG_ID"          VARCHAR(36)   NOT NULL,
        "DEAL_ID"         NVARCHAR(100) NULL,
        "COMMISSION_TYPE" NVARCHAR(20)  NOT NULL DEFAULT ''bounty'',
        "PERIOD"          NVARCHAR(20)  NOT NULL DEFAULT '''',
        "AMOUNT"          DECIMAL(12,2) NOT NULL,
        "CURRENCY"        CHAR(3)       NOT NULL DEFAULT ''SGD'',
        "RULE_VERSION"    INTEGER       NOT NULL DEFAULT 1,
        "STATUS"          NVARCHAR(20)  NOT NULL DEFAULT ''pending'',
        "NOTE"            NVARCHAR(500) NULL,
        "CREATED_AT"      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "PAID_AT"         TIMESTAMP     NULL,
        PRIMARY KEY ("ID"),
        UNIQUE ("ORG_ID", "DEAL_ID", "COMMISSION_TYPE", "PERIOD", "REFERRER_ID")
      )
    ';
  END IF;
END;

-- ── PAYOUTS / PAYOUT_LINES ────────────────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'PAYOUTS';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."PAYOUTS" (
        "ID"         VARCHAR(36)   NOT NULL,
        "STATUS"     NVARCHAR(20)  NOT NULL DEFAULT ''draft'',
        "TOTAL"      DECIMAL(12,2) NOT NULL DEFAULT 0,
        "CURRENCY"   CHAR(3)       NOT NULL DEFAULT ''SGD'',
        "NOTE"       NVARCHAR(500) NULL,
        "CREATED_AT" TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "PAID_AT"    TIMESTAMP     NULL,
        PRIMARY KEY ("ID")
      )
    ';
  END IF;
END;

DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'PAYOUT_LINES';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."PAYOUT_LINES" (
        "ID"         VARCHAR(36)   NOT NULL,
        "PAYOUT_ID"  VARCHAR(36)   NOT NULL,
        "LEDGER_ID"  VARCHAR(36)   NOT NULL,
        "REFERRER_ID" VARCHAR(36)  NOT NULL,
        "AMOUNT"     DECIMAL(12,2) NOT NULL,
        "CURRENCY"   CHAR(3)       NOT NULL DEFAULT ''SGD'',
        PRIMARY KEY ("ID"),
        UNIQUE ("LEDGER_ID")
      )
    ';
  END IF;
END;

-- ── REFERRAL_RATE_LIMITS (anti-bot) ───────────────────────────
DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRAL_RATE_LIMITS';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."REFERRAL_RATE_LIMITS" (
        "ID"           VARCHAR(36)   NOT NULL,
        "BUCKET_KEY"   NVARCHAR(200) NOT NULL,
        "HIT_COUNT"    INTEGER       NOT NULL DEFAULT 1,
        "WINDOW_START" TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID"),
        UNIQUE ("BUCKET_KEY")
      )
    ';
  END IF;
END;

-- ── Indexes ───────────────────────────────────────────────────
DO BEGIN
  DECLARE idx_exists INT;
  SELECT COUNT(*) INTO idx_exists FROM SYS.INDEXES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRALS' AND INDEX_NAME = 'IDX_REFERRALS_STATUS';
  IF :idx_exists = 0 THEN
    EXEC 'CREATE INDEX "IDX_REFERRALS_STATUS" ON "HATCH"."REFERRALS" ("STATUS", "PROGRAM_ID", "CREATED_AT")';
  END IF;
END;

DO BEGIN
  DECLARE idx_exists INT;
  SELECT COUNT(*) INTO idx_exists FROM SYS.INDEXES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRAL_EVENTS' AND INDEX_NAME = 'IDX_REV_REFERRAL';
  IF :idx_exists = 0 THEN
    EXEC 'CREATE INDEX "IDX_REV_REFERRAL" ON "HATCH"."REFERRAL_EVENTS" ("REFERRAL_ID", "TS")';
  END IF;
END;

DO BEGIN
  DECLARE idx_exists INT;
  SELECT COUNT(*) INTO idx_exists FROM SYS.INDEXES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'REFERRAL_TOUCHES' AND INDEX_NAME = 'IDX_RT_LINK';
  IF :idx_exists = 0 THEN
    EXEC 'CREATE INDEX "IDX_RT_LINK" ON "HATCH"."REFERRAL_TOUCHES" ("LINK_ID", "TS")';
  END IF;
END;

-- ── Verification ──────────────────────────────────────────────
-- SELECT TABLE_NAME FROM SYS.TABLES WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME LIKE 'REFERRAL%'
--   ORDER BY TABLE_NAME;