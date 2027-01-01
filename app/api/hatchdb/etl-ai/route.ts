import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { z } from 'zod';
import type { EtlMapping } from '@/lib/types';

const BodySchema = z.object({
  targetType: z.string(),
  tables: z.array(z.object({
    tableName: z.string(),
    columns:   z.array(z.string()),
  })),
});

async function getAiToken(): Promise<string> {
  const tokenUrl = process.env.SAP_AI_TOKEN_URL ?? '';
  const clientId = process.env.SAP_AI_CLIENT_ID ?? '';
  const secret   = process.env.SAP_AI_CLIENT_SECRET ?? '';
  if (!tokenUrl || !clientId || !secret) throw new Error('SAP AI credentials not configured');
  const res = await fetch(tokenUrl, {
    method:  'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: secret }),
  });
  if (!res.ok) throw new Error(`Token fetch failed: ${res.status}`);
  const data = await res.json() as { access_token: string };
  return data.access_token;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  let body: z.infer<typeof BodySchema>;
  try { body = BodySchema.parse(await req.json()); }
  catch (err) {
    const message = err instanceof z.ZodError ? err.errors.map(e => e.message).join('; ') : 'Invalid body';
    return NextResponse.json({ message }, { status: 400 });
  }

  const tableContext = body.tables
    .map(t => `${t.tableName}: ${t.columns.join(', ')}`)
    .join('\n');

  const systemPrompt = `You are an ETL mapping expert. Given MySQL table columns, suggest the best column-to-CRM field mappings.
CRM fields available: EMAIL, FIRST_NAME, LAST_NAME, COMPANY, PHONE.
Rules:
- Only map columns that clearly match a CRM field (e.g. email → EMAIL, first_name → FIRST_NAME).
- Use "tableName.columnName" format for srcExpr.
- EMAIL mapping is required if any email column exists.
- Do NOT map ID, timestamp, or foreign key columns.
- Return ONLY a JSON array of objects with keys "srcExpr" and "crmCol", nothing else.
Example: [{"srcExpr":"vendors.email","crmCol":"EMAIL"},{"srcExpr":"vendors.first_name","crmCol":"FIRST_NAME"}]`;

  const userPrompt = `Target CRM type: ${body.targetType}
Tables and columns:
${tableContext}

Return the JSON mapping array.`;

  try {
    const token      = await getAiToken();
    const orchestUrl = process.env.SAP_AI_ORCHESTRATION_URL ?? '';
    const deployId   = process.env.SAP_AI_DEPLOYMENT_ID ?? '';

    const aiRes = await fetch(`${orchestUrl}/v2/inference/deployments/${deployId}/chat/completions`, {
      method:  'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user',   content: userPrompt },
        ],
        max_tokens: 512,
        temperature: 0,
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      return NextResponse.json({ message: `AI request failed: ${errText}` }, { status: 502 });
    }

    const data = await aiRes.json() as { choices: { message: { content: string } }[] };
    const raw  = data.choices?.[0]?.message?.content?.trim() ?? '[]';

    // Strip markdown code fences if present
    const jsonStr = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const mappings = JSON.parse(jsonStr) as EtlMapping[];

    // Validate shape
    const valid: EtlMapping[] = mappings.filter(
      (m) => typeof m.srcExpr === 'string' && typeof m.crmCol === 'string'
    );

    return NextResponse.json({ mappings: valid });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `AI error: ${detail}` }, { status: 500 });
  }
}
