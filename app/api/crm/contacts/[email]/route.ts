import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, AuthError } from '@/lib/auth-middleware';
import { query } from '@/lib/db';
import type { CrmContact, CrmCampaignHistory } from '@/lib/types';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ email: string }> }
): Promise<NextResponse> {
  try { await requireAuth(req); }
  catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ message: err.message }, { status: err.statusCode });
    return NextResponse.json({ message: 'Authentication error' }, { status: 401 });
  }

  const { email: rawEmail } = await params;
  const email = decodeURIComponent(rawEmail);

  try {
    const [contactRes, historyRes] = await Promise.all([
      query<CrmContact>(
        `SELECT "ID", "EMAIL", "FIRST_NAME", "LAST_NAME", "COMPANY", "PHONE", "COMMENTS",
                "CONTACT_TYPE", "SOURCE",
                TO_VARCHAR("CREATED_AT", 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "CREATED_AT",
                TO_VARCHAR("UPDATED_AT", 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "UPDATED_AT"
         FROM "HATCH"."CRM_CONTACTS" WHERE "EMAIL" = ?`,
        [email]
      ),
      query<CrmCampaignHistory>(
        `SELECT "ID", "CONTACT_EMAIL", "BATCH_ID", "CAMPAIGN_NAME", "CONTACT_TYPE",
                TO_VARCHAR("SENT_AT", 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "SENT_AT",
                "STATUS"
         FROM "HATCH"."CRM_CAMPAIGN_HISTORY"
         WHERE "CONTACT_EMAIL" = ?
         ORDER BY "SENT_AT" DESC`,
        [email]
      ),
    ]);

    if (contactRes.rows.length === 0) {
      return NextResponse.json({ message: 'Contact not found' }, { status: 404 });
    }

    return NextResponse.json({ contact: contactRes.rows[0], history: historyRes.rows });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ message: `Database error: ${detail}` }, { status: 500 });
  }
}
