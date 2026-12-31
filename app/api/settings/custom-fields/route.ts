import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query, execute } from '@/lib/db';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import type { CrmCustomFieldDef } from '@/lib/types';

const FIELD_TYPE_TO_DDL: Record<string, string> = {
  String:  'NVARCHAR(500)',
  Number:  'DECIMAL(18,4)',
  Boolean: 'BOOLEAN',
  Date:    'TIMESTAMP',
  Image:   'NCLOB',
};

const COLUMN_NAME_RE = /^[A-Z_][A-Z0-9_]{0,127}$/;

const FieldDefSchema = z.object({
  tableName:     z.string().min(1).max(128).regex(/^[A-Z_][A-Z0-9_]{0,127}$/),
  fieldLabel:    z.string().min(1).max(100).regex(/^[A-Z_][A-Z0-9_]{0,127}$/, 'Field label must be uppercase with underscores (e.g. MY_FIELD)'),
  fieldType:     z.enum(['String', 'Number', 'Boolean', 'Date', 'Image']),
  ddlConstraint: z.string().max(100).optional().default(''),
  defaultValue:  z.string().max(500).optional().default(''),
  description:   z.string().max(500).optional().default(''),
  dependency:    z.string().max(200).optional().default(''),
  aiAccess:      z.enum(['AI Read Only', 'AI Read/Write', 'Hidden']).default('AI Read Only'),
  visibility:    z.enum(['All Roles', 'Admin Only']).default('All Roles'),
});

async function authOrError(req: NextRequest): Promise<NextResponse | null> {
  try { await requireAuth(req); return null; }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  const tableName = new URL(req.url).searchParams.get('tableName') ?? '';
  if (!tableName) return NextResponse.json({ message: 'tableName is required' }, { status: 400 });

  const defsRes = await query<CrmCustomFieldDef>(
    `SELECT "ID", "TABLE_NAME", "FIELD_LABEL", "FIELD_TYPE", "DDL_CONSTRAINT", "DEFAULT_VALUE",
            "DESCRIPTION", "DEPENDENCY", "AI_ACCESS", "VISIBILITY", "FIELD_ORDER", "IS_LOCKED",
            TO_VARCHAR("CREATED_AT", 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "CREATED_AT"
     FROM "HATCH"."CRM_CUSTOM_FIELD_DEFS"
     WHERE "TABLE_NAME" = ?
     ORDER BY "FIELD_ORDER"`,
    [tableName]
  ).catch(() => ({ rows: [] as CrmCustomFieldDef[] }));

  const sysRes = await query<{ COLUMN_NAME: string; DATA_TYPE_NAME: string; POSITION: number; IS_NULLABLE: string }>(
    `SELECT "COLUMN_NAME", "DATA_TYPE_NAME", "POSITION", "IS_NULLABLE"
     FROM SYS.TABLE_COLUMNS
     WHERE "SCHEMA_NAME" = ? AND "TABLE_NAME" = ?
     ORDER BY "POSITION"`,
    [process.env.HANA_SCHEMA ?? 'HATCH', tableName]
  ).catch(() => ({ rows: [] as { COLUMN_NAME: string; DATA_TYPE_NAME: string; POSITION: number; IS_NULLABLE: string }[] }));

  return NextResponse.json({ fields: defsRes.rows, sysColumns: sysRes.rows });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const authErr = await authOrError(req);
  if (authErr) return authErr;

  let body: z.infer<typeof FieldDefSchema>;
  try { body = FieldDefSchema.parse(await req.json()); }
  catch (err) {
    const message = err instanceof z.ZodError ? err.errors.map(e => `${e.path.join('.')}: ${e.message}`).join('; ') : 'Invalid body';
    return NextResponse.json({ message }, { status: 400 });
  }

  if (!COLUMN_NAME_RE.test(body.fieldLabel)) {
    return NextResponse.json({ message: 'Field label must be uppercase letters, digits and underscores only' }, { status: 400 });
  }

  const ddlType       = FIELD_TYPE_TO_DDL[body.fieldType]!;
  const constraint    = body.ddlConstraint && body.ddlConstraint !== 'None' ? ` ${body.ddlConstraint}` : '';
  const defaultClause = body.defaultValue ? ` DEFAULT '${body.defaultValue.replace(/'/g, "''")}'` : '';

  const countRes = await query<{ CNT: number }>(
    `SELECT COUNT(*) AS "CNT" FROM "HATCH"."CRM_CUSTOM_FIELD_DEFS" WHERE "TABLE_NAME" = ?`,
    [body.tableName]
  );
  const nextOrder = Number(countRes.rows[0]?.CNT ?? 0) + 1;

  try {
    await execute(
      `ALTER TABLE "HATCH"."${body.tableName}" ADD ("${body.fieldLabel}" ${ddlType}${constraint}${defaultClause})`,
      []
    );
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `ALTER TABLE failed: ${detail}` }, { status: 500 });
  }

  const id  = uuidv4();
  const now = new Date().toISOString();
  try {
    await execute(
      `INSERT INTO "HATCH"."CRM_CUSTOM_FIELD_DEFS"
         ("ID","TABLE_NAME","FIELD_LABEL","FIELD_TYPE","DDL_CONSTRAINT","DEFAULT_VALUE",
          "DESCRIPTION","DEPENDENCY","AI_ACCESS","VISIBILITY","FIELD_ORDER","IS_LOCKED","CREATED_AT")
       VALUES (?,?,?,?,?,?,?,?,?,?,?,TRUE,?)`,
      [id, body.tableName, body.fieldLabel, body.fieldType,
       body.ddlConstraint || null, body.defaultValue || null,
       body.description || null, body.dependency || null,
       body.aiAccess, body.visibility, nextOrder, now]
    );
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `Metadata write failed: ${detail}` }, { status: 500 });
  }

  return NextResponse.json({ ok: true, id }, { status: 201 });
}
