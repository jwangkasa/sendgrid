/**
 * lib/referralTemplates.ts
 *
 * Server-side wrapper around the pure overview model (lib/referralOverview.ts):
 * reads the staff-editable flow + email templates from HANA
 * (HATCH.REFERRAL_OVERVIEW_CONFIG, single row id='global') with a short
 * per-instance cache, falling back to code defaults so sending never breaks.
 *
 * The pure types/defaults/render/sanitize helpers are re-exported here so
 * existing imports keep working; client code should import from
 * '@/lib/referralOverview' to avoid pulling the database layer into the bundle.
 */

import { query } from '@/lib/db';
import {
  DEFAULT_FLOW, DEFAULT_TEMPLATES, sanitizeFlow, sanitizeTemplates, cloneFlow, cloneTemplates,
  type FlowConfig, type TemplateMap,
} from '@/lib/referralOverview';

export * from '@/lib/referralOverview';

export interface OverviewConfig { flow: FlowConfig; templates: TemplateMap; }

interface CacheSlot { value: OverviewConfig; expires: number; }
declare global {
  var __referralOverviewCache: CacheSlot | undefined;
}

const CACHE_TTL_MS = 60_000;

export function invalidateOverviewCache(): void {
  globalThis.__referralOverviewCache = undefined;
}

/**
 * Reads the stored overview config, memoised per serverless instance for ~60s
 * so a burst of notifications does not pay a cross-region query each time.
 * Any failure (no table, no row, bad JSON) returns the safe defaults.
 */
export async function getOverviewConfig(): Promise<OverviewConfig> {
  const now = Date.now();
  const hit = globalThis.__referralOverviewCache;
  if (hit && hit.expires > now) return hit.value;

  let value: OverviewConfig = { flow: cloneFlow(DEFAULT_FLOW), templates: cloneTemplates(DEFAULT_TEMPLATES) };
  try {
    const res = await query<{ FLOW_JSON: string | null; EMAIL_TEMPLATES: string | null }>(
      `SELECT "FLOW_JSON", "EMAIL_TEMPLATES" FROM "HATCH"."REFERRAL_OVERVIEW_CONFIG" WHERE "ID" = 'global'`
    );
    const row = res.rows[0];
    if (row) {
      const flow = row.FLOW_JSON ? sanitizeFlow(JSON.parse(row.FLOW_JSON)) : cloneFlow(DEFAULT_FLOW);
      const templates = row.EMAIL_TEMPLATES ? sanitizeTemplates(JSON.parse(row.EMAIL_TEMPLATES)) : cloneTemplates(DEFAULT_TEMPLATES);
      value = { flow, templates };
    }
  } catch {
    value = { flow: cloneFlow(DEFAULT_FLOW), templates: cloneTemplates(DEFAULT_TEMPLATES) };
  }

  globalThis.__referralOverviewCache = { value, expires: now + CACHE_TTL_MS };
  return value;
}

export async function getTemplates(): Promise<TemplateMap> {
  return (await getOverviewConfig()).templates;
}