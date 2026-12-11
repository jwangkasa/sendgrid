-- ============================================================
-- Migration: 010_add_program_page_design
-- Target:    SAP HANA Cloud  |  Schema: HATCH
-- Adds PAGE_DESIGN (NCLOB JSON) to REFERRAL_PROGRAMS for the
-- Canva-style landing-page designer (blocks rendered above the
-- signup form on /refer/<slug>/<code>). Guarded/idempotent.
-- ============================================================

DO BEGIN
  DECLARE col_exists INT;
  SELECT COUNT(*) INTO col_exists
    FROM SYS.TABLE_COLUMNS
   WHERE SCHEMA_NAME = 'HATCH'
     AND TABLE_NAME  = 'REFERRAL_PROGRAMS'
     AND COLUMN_NAME = 'PAGE_DESIGN';

  IF :col_exists = 0 THEN
    EXEC 'ALTER TABLE "HATCH"."REFERRAL_PROGRAMS" ADD ("PAGE_DESIGN" NCLOB)';
  END IF;
END;

-- ── Verification ──────────────────────────────────────────────
-- SELECT COLUMN_NAME, DATA_TYPE_NAME
--   FROM SYS.TABLE_COLUMNS
--  WHERE SCHEMA_NAME = 'HATCH'
--    AND TABLE_NAME  = 'REFERRAL_PROGRAMS'
--    AND COLUMN_NAME = 'PAGE_DESIGN';