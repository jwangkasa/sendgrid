import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import { z } from 'zod';

const BodySchema = z.object({
  sql:       z.string().min(1).max(32_000),
  writeMode: z.boolean().optional().default(false),
});

const SELECT_RE    = /^\s*(SELECT|WITH)\b/i;
const DESTRUCTIVE_RE = /\b(DROP\s+TABLE|DROP\s+SCHEMA|TRUNCATE\s+TABLE|DELETE\s+FROM\s+"HATCH"\."CRM_CUSTOM_FIELD_DEFS"|DROP\s+INDEX)\b/i;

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

  if (DESTRUCTIVE_RE.test(body.sql)) {
    return NextResponse.json({ message: 'Destructive statements are not permitted.' }, { status: 403 });
  }

  if (!body.writeMode && !SELECT_RE.test(body.sql)) {
    return NextResponse.json({
      message: 'Only SELECT / WITH queries are allowed in read-only mode. Enable Write Mode to run DML/DDL.',
    }, { status: 403 });
  }

  if (body.writeMode) {
    const adminPwd = process.env.SETTINGS_ADMIN_PASSWORD;
    if (!adminPwd) {
      return NextResponse.json({ message: 'Write mode is not configured on this server.' }, { status: 503 });
    }
    const headerPwd = req.headers.get('X-Admin-Password') ?? '';
    if (headerPwd !== adminPwd) {
      return NextResponse.json({ message: 'Invalid admin password.' }, { status: 403 });
    }
  }

  const start = Date.now();
  try {
    const result = await query<Record<string, unknown>>(body.sql, []);
    const elapsed = Date.now() - start;
    return NextResponse.json({ rows: result.rows, rowCount: result.rows.length, elapsed });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `Query failed: ${detail}` }, { status: 500 });
  }
}
