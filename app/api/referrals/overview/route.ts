import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query, execute } from '@/lib/db';
import {
  sanitizeFlow, sanitizeTemplates, invalidateOverviewCache,
  DEFAULT_FLOW, DEFAULT_TEMPLATES, TEMPLATE_TOKENS,
  type FlowConfig, type TemplateMap,
} from '@/lib/referralTemplates';

// GET /api/referrals/overview — staff-only editable "How it works" content.
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  let flow: FlowConfig = DEFAULT_FLOW;
  let templates: TemplateMap = DEFAULT_TEMPLATES;
  try {
    const res = await query<{ FLOW_JSON: string | null; EMAIL_TEMPLATES: string | null }>(
      `SELECT "FLOW_JSON", "EMAIL_TEMPLATES" FROM "HATCH"."REFERRAL_OVERVIEW_CONFIG" WHERE "ID" = 'global'`
    );
    const row = res.rows[0];
    if (row) {
      if (row.FLOW_JSON) flow = sanitizeFlow(JSON.parse(row.FLOW_JSON));
      if (row.EMAIL_TEMPLATES) templates = sanitizeTemplates(JSON.parse(row.EMAIL_TEMPLATES));
    }
  } catch (err) {
    // Missing table/row/columns (migration not applied yet) → serve defaults.
    console.warn('[GET /api/referrals/overview] falling back to defaults:', err instanceof Error ? err.message : err);
  }

  return NextResponse.json({ flow, templates, tokens: TEMPLATE_TOKENS });
}

const PatchSchema = z.object({
  flow: z.string().max(40000).optional(),
  templates: z.string().max(40000).optional(),
});

// PATCH /api/referrals/overview — persist edited flow and/or email templates.
export async function PATCH(req: NextRequest): Promise<NextResponse> {
  try {
    await requireAuth(req);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  let body: z.infer<typeof PatchSchema>;
  try {
    body = PatchSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid payload', code: 'INVALID_DATA' }, { status: 400 });
  }

  if (body.flow === undefined && body.templates === undefined) {
    return NextResponse.json({ ok: true });
  }

  try {
    let flowJson: string | null = null;
    let templatesJson: string | null = null;
    if (body.flow !== undefined) {
      try { flowJson = JSON.stringify(sanitizeFlow(JSON.parse(body.flow))); }
      catch { return NextResponse.json({ message: 'flow is not valid JSON', code: 'INVALID_DATA' }, { status: 400 }); }
    }
    if (body.templates !== undefined) {
      try { templatesJson = JSON.stringify(sanitizeTemplates(JSON.parse(body.templates))); }
      catch { return NextResponse.json({ message: 'templates is not valid JSON', code: 'INVALID_DATA' }, { status: 400 }); }
    }

    // Ensure the singleton row exists, then update only the provided columns.
    const exists = await query('SELECT 1 AS X FROM "HATCH"."REFERRAL_OVERVIEW_CONFIG" WHERE "ID" = ?', ['global']);
    if (exists.rows.length === 0) {
      await execute('INSERT INTO "HATCH"."REFERRAL_OVERVIEW_CONFIG" ("ID", "FLOW_JSON", "EMAIL_TEMPLATES") VALUES (?, ?, ?)', ['global', flowJson, templatesJson]);
    } else {
      const sets: string[] = ['"UPDATED_AT" = CURRENT_TIMESTAMP'];
      const params: unknown[] = [];
      if (flowJson !== null) { sets.push('"FLOW_JSON" = ?'); params.push(flowJson); }
      if (templatesJson !== null) { sets.push('"EMAIL_TEMPLATES" = ?'); params.push(templatesJson); }
      params.push('global');
      await execute(`UPDATE "HATCH"."REFERRAL_OVERVIEW_CONFIG" SET ${sets.join(', ')} WHERE "ID" = ?`, params);
    }

    invalidateOverviewCache();
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[PATCH /api/referrals/overview]', err);
    return NextResponse.json({ message: 'Database error' }, { status: 500 });
  }
}