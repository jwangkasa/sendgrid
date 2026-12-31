import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { z } from 'zod';

const FIELD_TYPE_TO_DDL: Record<string, string> = {
  String:  'NVARCHAR(500)',
  Number:  'DECIMAL(18,4)',
  Boolean: 'TINYINT',
  Date:    'TIMESTAMP',
  Image:   'NCLOB',
};

const BodySchema = z.object({
  tableName: z.string().min(1).max(128).regex(/^[A-Z_][A-Z0-9_]{0,127}$/),
  fields: z.array(z.object({
    fieldLabel:    z.string().regex(/^[A-Z_][A-Z0-9_]{0,127}$/),
    fieldType:     z.enum(['String', 'Number', 'Boolean', 'Date', 'Image']),
    ddlConstraint: z.string().max(100).optional().default(''),
    defaultValue:  z.string().max(500).optional().default(''),
  })).min(1),
});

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

  const schema = process.env.HANA_SCHEMA ?? 'HATCH';

  const columnDefs = body.fields.map(f => {
    const type       = FIELD_TYPE_TO_DDL[f.fieldType]!;
    const constraint = f.ddlConstraint && f.ddlConstraint !== 'None' ? ` ${f.ddlConstraint}` : '';
    const def        = f.defaultValue ? ` DEFAULT '${f.defaultValue.replace(/'/g, "''")}'` : '';
    return `  "${f.fieldLabel}" ${type}${constraint}${def}`;
  }).join(',\n');

  const hanaDdl = body.fields.map(f => {
    const type       = FIELD_TYPE_TO_DDL[f.fieldType]!;
    const constraint = f.ddlConstraint && f.ddlConstraint !== 'None' ? ` ${f.ddlConstraint}` : '';
    const def        = f.defaultValue ? ` DEFAULT '${f.defaultValue.replace(/'/g, "''")}'` : '';
    return `ALTER TABLE "${schema}"."${body.tableName}" ADD ("${f.fieldLabel}" ${type}${constraint}${def});`;
  }).join('\n');

  const sqliteDdl = body.fields.map(f => {
    const sqliteType: Record<string, string> = {
      String:  'TEXT', Number: 'REAL', Boolean: 'INTEGER', Date: 'TEXT', Image: 'TEXT',
    };
    const def = f.defaultValue ? ` DEFAULT '${f.defaultValue.replace(/'/g, "''")}'` : '';
    return `ALTER TABLE "${body.tableName}" ADD COLUMN "${f.fieldLabel}" ${sqliteType[f.fieldType]}${def};`;
  }).join('\n');

  return NextResponse.json({ hanaDdl, sqliteDdl, columnDefs });
}
