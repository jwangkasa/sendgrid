-- ============================================================
-- Migration: 012_create_crm_etl_pipelines
-- Target:    SAP HANA Cloud  |  Schema: HATCH
-- Run via:   SAP HANA Database Explorer SQL Console or hdbsql
-- ============================================================

DO BEGIN
  DECLARE table_exists INT;
  SELECT COUNT(*) INTO table_exists FROM SYS.TABLES
   WHERE SCHEMA_NAME = 'HATCH' AND TABLE_NAME = 'CRM_ETL_PIPELINES';
  IF :table_exists = 0 THEN
    EXEC '
      CREATE COLUMN TABLE "HATCH"."CRM_ETL_PIPELINES" (
        "ID"            VARCHAR(36)    NOT NULL,
        "NAME"          NVARCHAR(255)  NOT NULL,
        "TARGET_TYPE"   NVARCHAR(64)   NOT NULL,
        "ROOT_TABLE"    NVARCHAR(128)  NOT NULL,
        "JOINS_JSON"    NCLOB          NOT NULL DEFAULT ''[]'',
        "MAPPING_JSON"  NCLOB          NOT NULL DEFAULT ''[]'',
        "LAST_RUN_AT"   TIMESTAMP,
        "LAST_ROW_COUNT" INTEGER,
        "CREATED_AT"    TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "UPDATED_AT"    TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY ("ID")
      )
    ';
  END IF;
END;
