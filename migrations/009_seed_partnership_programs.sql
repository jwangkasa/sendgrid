-- ============================================================
-- Migration: 009_seed_partnership_programs
-- Target:    SAP HANA Cloud  |  Schema: HATCH
--
-- Seeds the HatchEvent Partnership Program sample data:
--   Egg / Hen / Nest programs, partner types, target types,
--   reward types and the $20 eligibility x reward matrix from
--   the sponsor's spreadsheet. Blank cells in the sheet are
--   seeded as inactive rules (ACTIVE = 0) so they can be filled
--   in later from the admin portal with zero code changes.
-- Idempotent: every insert is guarded by NOT EXISTS.
-- ============================================================

-- ── Reward types ──────────────────────────────────────────────
INSERT INTO "HATCH"."REWARD_TYPES" ("ID", "CODE", "NAME", "ACTIVE")
SELECT 'rt-cash', 'cash', 'Cash', 1 FROM DUMMY
WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REWARD_TYPES" WHERE "CODE" = 'cash');
INSERT INTO "HATCH"."REWARD_TYPES" ("ID", "CODE", "NAME", "ACTIVE")
SELECT 'rt-credits', 'credits', 'Credits', 1 FROM DUMMY
WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REWARD_TYPES" WHERE "CODE" = 'credits');

-- ── Target types ──────────────────────────────────────────────
INSERT INTO "HATCH"."TARGET_TYPES" ("ID", "CODE", "NAME", "ACTIVE")
SELECT 'tt-vendor', 'vendor', 'Vendor', 1 FROM DUMMY
WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."TARGET_TYPES" WHERE "CODE" = 'vendor');
INSERT INTO "HATCH"."TARGET_TYPES" ("ID", "CODE", "NAME", "ACTIVE")
SELECT 'tt-eo', 'event_organiser', 'Event Organiser', 1 FROM DUMMY
WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."TARGET_TYPES" WHERE "CODE" = 'event_organiser');

-- ── Partner types ─────────────────────────────────────────────
INSERT INTO "HATCH"."PARTNER_TYPES" ("ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE") SELECT 'pt-individual', 'individual_agent', 'Individual Agent', 'Individual person referring new sign-ups', 1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."PARTNER_TYPES" WHERE "CODE" = 'individual_agent');
INSERT INTO "HATCH"."PARTNER_TYPES" ("ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE") SELECT 'pt-influencer', 'influencer', 'Influencer', 'Social media / content influencer', 1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."PARTNER_TYPES" WHERE "CODE" = 'influencer');
INSERT INTO "HATCH"."PARTNER_TYPES" ("ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE") SELECT 'pt-corporate', 'corporate_agent', 'Corporate Agent', 'Company / corporate entity referring new sign-ups', 1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."PARTNER_TYPES" WHERE "CODE" = 'corporate_agent');
INSERT INTO "HATCH"."PARTNER_TYPES" ("ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE") SELECT 'pt-association', 'association', 'Association', 'Trade or professional association', 1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."PARTNER_TYPES" WHERE "CODE" = 'association');
INSERT INTO "HATCH"."PARTNER_TYPES" ("ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE") SELECT 'pt-club', 'club', 'Country / Business Club', 'Country club or business networking club', 1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."PARTNER_TYPES" WHERE "CODE" = 'club');
INSERT INTO "HATCH"."PARTNER_TYPES" ("ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE") SELECT 'pt-government', 'government', 'Government Body / Stat Board', 'Government body or statutory board', 1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."PARTNER_TYPES" WHERE "CODE" = 'government');
INSERT INTO "HATCH"."PARTNER_TYPES" ("ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE") SELECT 'pt-bronze', 'vendor_bronze', 'Bronze Vendor', 'Existing HatchEvent Bronze-tier vendor', 1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."PARTNER_TYPES" WHERE "CODE" = 'vendor_bronze');
INSERT INTO "HATCH"."PARTNER_TYPES" ("ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE") SELECT 'pt-silver-gold', 'vendor_silver_gold', 'Silver / Gold Vendor', 'Existing HatchEvent Silver or Gold-tier vendor', 1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."PARTNER_TYPES" WHERE "CODE" = 'vendor_silver_gold');
INSERT INTO "HATCH"."PARTNER_TYPES" ("ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE") SELECT 'pt-eo', 'event_organiser', 'Event Organiser', 'Existing HatchEvent event organiser', 1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."PARTNER_TYPES" WHERE "CODE" = 'event_organiser');
INSERT INTO "HATCH"."PARTNER_TYPES" ("ID", "CODE", "NAME", "DESCRIPTION", "ACTIVE") SELECT 'pt-charity', 'charity', 'Charity / Non-Profit', 'Charity or non-profit organisation', 1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."PARTNER_TYPES" WHERE "CODE" = 'charity');

-- ── Programs ──────────────────────────────────────────────────
INSERT INTO "HATCH"."REFERRAL_PROGRAMS"
  ("ID", "NAME", "SLUG", "MODE", "STATUS", "STARTS_AT", "EXPIRES_AT",
   "PROTECTION_DAYS", "ATTRIBUTION_DAYS", "EXTENSION_DAYS", "MATCH_SCOPE",
   "FORM_SCHEMA", "HERO_TITLE", "TAGLINE", "IMAGE_URL", "ACCENT_COLOR",
   "TERMS_TEXT", "TERMS_VERSION")
SELECT 'prog-egg', 'Egg Program', 'egg', 'link', 'active', NULL, NULL,
       90, 30, 90, 'exact',
       NULL,
       'Refer a Vendor or Event Organiser', 'Individuals and companies earn $20 CASH for every successful referral.', NULL, '#f59e0b',
       'By joining the Egg Program you confirm you have the consent of the people you refer and agree to the program terms.', 1
FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "SLUG" = 'egg');

INSERT INTO "HATCH"."REFERRAL_PROGRAMS"
  ("ID", "NAME", "SLUG", "MODE", "STATUS", "STARTS_AT", "EXPIRES_AT",
   "PROTECTION_DAYS", "ATTRIBUTION_DAYS", "EXTENSION_DAYS", "MATCH_SCOPE",
   "FORM_SCHEMA", "HERO_TITLE", "TAGLINE", "IMAGE_URL", "ACCENT_COLOR",
   "TERMS_TEXT", "TERMS_VERSION")
SELECT 'prog-hen', 'Hen Program', 'hen', 'link', 'active', NULL, NULL,
       90, 30, 90, 'exact',
       NULL,
       'Share your HatchEvent experience', 'Vendors earn $20 CREDITS; event organisers earn $20 CASH per referral.', NULL, '#16a34a',
       'By joining the Hen Program you confirm you have the consent of the people you refer and agree to the program terms.', 1
FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "SLUG" = 'hen');

INSERT INTO "HATCH"."REFERRAL_PROGRAMS"
  ("ID", "NAME", "SLUG", "MODE", "STATUS", "STARTS_AT", "EXPIRES_AT",
   "PROTECTION_DAYS", "ATTRIBUTION_DAYS", "EXTENSION_DAYS", "MATCH_SCOPE",
   "FORM_SCHEMA", "HERO_TITLE", "TAGLINE", "IMAGE_URL", "ACCENT_COLOR",
   "TERMS_TEXT", "TERMS_VERSION")
SELECT 'prog-nest', 'Nest Program', 'nest', 'link', 'active', NULL, NULL,
       90, 30, 90, 'exact',
       NULL,
       'Grow the HatchEvent community', 'Associations, charities, clubs, government bodies and influencers earn $20 CASH per referral.', NULL, '#6366f1',
       'By joining the Nest Program you confirm you have the consent of the people you refer and agree to the program terms.', 1
FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_PROGRAMS" WHERE "SLUG" = 'nest');

-- ── Rules: EGG PROGRAM ────────────────────────────────────────
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-ind-v','prog-egg','pt-individual','tt-vendor','Y','rt-cash',20.00,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-individual' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-ind-eo','prog-egg','pt-individual','tt-eo','Y','rt-cash',20.00,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-individual' AND "TARGET_TYPE_ID"='tt-eo');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-corp-v','prog-egg','pt-corporate','tt-vendor','Y','rt-cash',20.00,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-corporate' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-corp-eo','prog-egg','pt-corporate','tt-eo','Y','rt-cash',20.00,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-corporate' AND "TARGET_TYPE_ID"='tt-eo');
-- Blank rows in the sheet (Influencer, Association, Club, Government in Egg): inactive placeholders
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-inf-v','prog-egg','pt-influencer','tt-vendor','N',NULL,NULL,'SGD',NULL,0 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-influencer' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-inf-eo','prog-egg','pt-influencer','tt-eo','N',NULL,NULL,'SGD',NULL,0 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-influencer' AND "TARGET_TYPE_ID"='tt-eo');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-assoc-v','prog-egg','pt-association','tt-vendor','N',NULL,NULL,'SGD',NULL,0 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-association' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-assoc-eo','prog-egg','pt-association','tt-eo','N',NULL,NULL,'SGD',NULL,0 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-association' AND "TARGET_TYPE_ID"='tt-eo');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-club-v','prog-egg','pt-club','tt-vendor','N',NULL,NULL,'SGD',NULL,0 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-club' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-club-eo','prog-egg','pt-club','tt-eo','N',NULL,NULL,'SGD',NULL,0 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-club' AND "TARGET_TYPE_ID"='tt-eo');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-gov-v','prog-egg','pt-government','tt-vendor','N',NULL,NULL,'SGD',NULL,0 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-government' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-e-gov-eo','prog-egg','pt-government','tt-eo','N',NULL,NULL,'SGD',NULL,0 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-egg' AND "PARTNER_TYPE_ID"='pt-government' AND "TARGET_TYPE_ID"='tt-eo');

-- ── Rules: HEN PROGRAM ────────────────────────────────────────
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-h-bronze-v','prog-hen','pt-bronze','tt-vendor','Y','rt-credits',20.00,'SGD','Can use referral credits, cannot buy credits',1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-hen' AND "PARTNER_TYPE_ID"='pt-bronze' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-h-bronze-eo','prog-hen','pt-bronze','tt-eo','N',NULL,NULL,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-hen' AND "PARTNER_TYPE_ID"='pt-bronze' AND "TARGET_TYPE_ID"='tt-eo');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-h-sg-v','prog-hen','pt-silver-gold','tt-vendor','Y','rt-credits',20.00,'SGD','Vendors earn $20 credits, not cash',1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-hen' AND "PARTNER_TYPE_ID"='pt-silver-gold' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-h-sg-eo','prog-hen','pt-silver-gold','tt-eo','N',NULL,NULL,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-hen' AND "PARTNER_TYPE_ID"='pt-silver-gold' AND "TARGET_TYPE_ID"='tt-eo');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-h-eo-v','prog-hen','pt-eo','tt-vendor','N',NULL,NULL,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-hen' AND "PARTNER_TYPE_ID"='pt-eo' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-h-eo-eo','prog-hen','pt-eo','tt-eo','Y','rt-cash',20.00,'SGD','Event organisers earn $20 CASH',1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-hen' AND "PARTNER_TYPE_ID"='pt-eo' AND "TARGET_TYPE_ID"='tt-eo');

-- ── Rules: NEST PROGRAM ───────────────────────────────────────
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-n-assoc-v','prog-nest','pt-association','tt-vendor','Y','rt-cash',20.00,'SGD','Associations can only refer vendors',1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-nest' AND "PARTNER_TYPE_ID"='pt-association' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-n-assoc-eo','prog-nest','pt-association','tt-eo','N',NULL,NULL,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-nest' AND "PARTNER_TYPE_ID"='pt-association' AND "TARGET_TYPE_ID"='tt-eo');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-n-char-v','prog-nest','pt-charity','tt-vendor','N',NULL,NULL,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-nest' AND "PARTNER_TYPE_ID"='pt-charity' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-n-char-eo','prog-nest','pt-charity','tt-eo','Y','rt-cash',20.00,'SGD','Charities can only refer event organisers',1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-nest' AND "PARTNER_TYPE_ID"='pt-charity' AND "TARGET_TYPE_ID"='tt-eo');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-n-inf-v','prog-nest','pt-influencer','tt-vendor','Y','rt-cash',20.00,'SGD','Influencers can refer both',1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-nest' AND "PARTNER_TYPE_ID"='pt-influencer' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-n-inf-eo','prog-nest','pt-influencer','tt-eo','Y','rt-cash',20.00,'SGD','Influencers can refer both',1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-nest' AND "PARTNER_TYPE_ID"='pt-influencer' AND "TARGET_TYPE_ID"='tt-eo');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-n-gov-v','prog-nest','pt-government','tt-vendor','N',NULL,NULL,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-nest' AND "PARTNER_TYPE_ID"='pt-government' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-n-gov-eo','prog-nest','pt-government','tt-eo','Y','rt-cash',20.00,'SGD','Government bodies can only refer event organisers',1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-nest' AND "PARTNER_TYPE_ID"='pt-government' AND "TARGET_TYPE_ID"='tt-eo');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-n-club-v','prog-nest','pt-club','tt-vendor','N',NULL,NULL,'SGD',NULL,1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-nest' AND "PARTNER_TYPE_ID"='pt-club' AND "TARGET_TYPE_ID"='tt-vendor');
INSERT INTO "HATCH"."REFERRAL_RULES" ("ID","PROGRAM_ID","PARTNER_TYPE_ID","TARGET_TYPE_ID","ALLOWED","REWARD_TYPE_ID","REWARD_AMOUNT","CURRENCY","RESTRICTION_NOTE","ACTIVE")
SELECT 'r-n-club-eo','prog-nest','pt-club','tt-eo','Y','rt-cash',20.00,'SGD','Clubs can only refer event organisers',1 FROM DUMMY WHERE NOT EXISTS (SELECT 1 FROM "HATCH"."REFERRAL_RULES" WHERE "PROGRAM_ID"='prog-nest' AND "PARTNER_TYPE_ID"='pt-club' AND "TARGET_TYPE_ID"='tt-eo');

-- ── Verification ──────────────────────────────────────────────
-- SELECT p."NAME", pt."NAME" AS PARTNER, tt."NAME" AS TARGET, r."ALLOWED", rt."NAME" AS REWARD, r."REWARD_AMOUNT" AS AMT, r."ACTIVE"
--   FROM "HATCH"."REFERRAL_RULES" r
--   JOIN "HATCH"."REFERRAL_PROGRAMS" p  ON p."ID"  = r."PROGRAM_ID"
--   JOIN "HATCH"."PARTNER_TYPES"     pt ON pt."ID" = r."PARTNER_TYPE_ID"
--   JOIN "HATCH"."TARGET_TYPES"      tt ON tt."ID" = r."TARGET_TYPE_ID"
--   LEFT JOIN "HATCH"."REWARD_TYPES" rt ON rt."ID" = r."REWARD_TYPE_ID"
--  ORDER BY p."NAME", pt."NAME", tt."NAME";