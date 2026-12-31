import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { z } from 'zod';

const BodySchema = z.object({
  prompt:  z.string().min(1).max(2000),
  schema:  z.string().optional().default(''),
  context: z.array(z.object({ TABLE_NAME: z.string(), columns: z.array(z.object({ COLUMN_NAME: z.string(), DATA_TYPE_NAME: z.string() })) })).optional().default([]),
});

async function getAiToken(): Promise<string> {
  const tokenUrl = process.env.SAP_AI_TOKEN_URL ?? '';
  const clientId = process.env.SAP_AI_CLIENT_ID ?? '';
  const secret   = process.env.SAP_AI_CLIENT_SECRET ?? '';
  if (!tokenUrl || !clientId || !secret) throw new Error('SAP AI credentials not configured');

  const res = await fetch(tokenUrl, {
    method: 'POST',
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

  const schemaContext = body.context.length > 0
    ? body.context.map(t => `${t.TABLE_NAME}(${t.columns.map(c => `${c.COLUMN_NAME} ${c.DATA_TYPE_NAME}`).join(', ')})`).join('\n')
    : body.schema;

  const systemPrompt = `You are an expert SAP HANA SQL assistant.
Schema (${process.env.HANA_SCHEMA ?? 'HATCH'}):
${schemaContext}

Rules:
- Output ONLY valid SAP HANA SQL, no explanations.
- Qualify table names as "HATCH"."TABLE_NAME".
- Use HANA date functions (CURRENT_TIMESTAMP, ADD_DAYS, etc.).
- For string matching use LIKE with UPPER().
- Never generate DROP TABLE, DROP SCHEMA, or TRUNCATE.`;

  try {
    const token       = await getAiToken();
    const orchestUrl  = process.env.SAP_AI_ORCHESTRATION_URL ?? '';
    const deployId    = process.env.SAP_AI_DEPLOYMENT_ID ?? '';

    const aiRes = await fetch(`${orchestUrl}/v2/inference/deployments/${deployId}/chat/completions`, {
      method:  'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user',   content: body.prompt },
        ],
        max_tokens: 1024,
        temperature: 0,
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      return NextResponse.json({ message: `AI request failed: ${errText}` }, { status: 502 });
    }

    const data = await aiRes.json() as { choices: { message: { content: string } }[] };
    const sql = data.choices?.[0]?.message?.content?.trim() ?? '';
    return NextResponse.json({ sql });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `AI error: ${detail}` }, { status: 500 });
  }
}
