/**
 * lib/referralNotifications.ts
 *
 * Transactional emails for the referral program, sent via SendGrid's REST
 * v3 API (same auth pattern as lib/sendgrid.ts). All senders swallow errors
 * — notifications must never break the business flow.
 *
 * Subject/body wording is DB-editable (see lib/referralTemplates.ts); these
 * functions render the stored templates with escaped {{token}} values so staff
 * edits change what is actually sent.
 */

import { getTemplates, renderTemplate, type EmailTemplate } from '@/lib/referralTemplates';

interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: { content: string; filename: string; type: string; disposition: string }[];
}

function getConfig(): { apiKey: string; fromEmail: string; fromName: string } {
  const apiKey = process.env.SENDGRID_API_KEY;
  if (!apiKey) throw new Error('Missing SENDGRID_API_KEY');
  const fromEmail = process.env.SENDGRID_FROM_EMAIL ?? 'noreply@hatchevent.com';
  const fromName = process.env.SENDGRID_FROM_NAME ?? 'HatchEvent';
  return { apiKey, fromEmail, fromName };
}

async function send(payload: EmailPayload): Promise<void> {
  const { apiKey, fromEmail, fromName } = getConfig();
  const message: Record<string, unknown> = {
    personalizations: [{ to: [{ email: payload.to }], subject: payload.subject }],
    from: { email: fromEmail, name: fromName },
    content: [
      { type: 'text/plain', value: payload.text ?? payload.html.replace(/<[^>]+>/g, ' ') },
      { type: 'text/html', value: payload.html },
    ],
  };
  if (payload.attachments?.length) {
    message.attachments = payload.attachments;
  }
  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(message),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.error(`[referral-notify] HTTP ${res.status}: ${body}`);
  }
}

const LAYOUT = (body: string) => `
  <div style="font-family: Arial, Helvetica, sans-serif; color:#1f2937; max-width:560px; margin:0 auto;">
    <h2 style="color:#111827;">HatchEvent Partnership Program</h2>
    ${body}
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0 12px;" />
    <p style="color:#9ca3af; font-size:12px;">This is an automated message from the HatchEvent referral program.</p>
  </div>`;

const appBase = () => process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

// Resolve a stored template (getTemplates falls back to the code default).
async function tpl(key: 'invite' | 'receipt' | 'status' | 'payout'): Promise<EmailTemplate> {
  const t = await getTemplates();
  return t[key];
}

/** Receipt to the referred contact (requires their consent at signup). */
export async function notifySignupReceipt(to: string, programName: string): Promise<void> {
  try {
    const t = await tpl('receipt');
    const vars = { programName };
    await send({
      to,
      subject: renderTemplate(t.subject, vars),
      html: LAYOUT(renderTemplate(t.body, vars)),
    });
  } catch (err) {
    console.error('[referral-notify] signup receipt failed:', err instanceof Error ? err.message : err);
  }
}

/** Welcome email to a new referrer with their code, share link and QR attachment. */
export async function notifyReferrerInvite(
  to: string,
  name: string,
  programName: string,
  code: string,
  url: string
): Promise<void> {
  try {
    let attachment: { content: string; filename: string; type: string; disposition: string } | undefined;
    try {
      const QRCode = (await import('qrcode')).default;
      const buf = await QRCode.toBuffer(url, { width: 320, margin: 1 });
      attachment = { content: buf.toString('base64'), filename: `${code}-qr.png`, type: 'image/png', disposition: 'attachment' };
    } catch (qrErr) {
      console.error('[referral-notify] QR attach failed:', qrErr instanceof Error ? qrErr.message : qrErr);
    }

    const t = await tpl('invite');
    const vars = { name, programName, code, url, dashboardUrl: `${appBase()}/referrer/login` };
    await send({
      to,
      subject: renderTemplate(t.subject, vars),
      html: LAYOUT(renderTemplate(t.body, vars)),
      attachments: attachment ? [attachment] : undefined,
    });
  } catch (err) {
    console.error('[referral-notify] invite failed:', err instanceof Error ? err.message : err);
  }
}

const STATUS_LABELS: Record<string, string> = {
  submitted: 'received',
  accepted: 'accepted',
  under_review: 'requires a quick review',
  converted: 'converted',
  commission_pending: 'approved for commission',
  paid: 'paid',
  rejected: 'rejected',
  duplicate: 'a duplicate',
  expired: 'expired',
  disputed: 'disputed',
};

/** Status change to the referrer who owns the referral. */
export async function notifyStatusChange(
  to: string,
  referrerName: string,
  programName: string,
  referredCompany: string | null,
  newStatus: string,
  amount: number | null,
  currency: string | null,
  restrictionNote: string | null
): Promise<void> {
  const label = STATUS_LABELS[newStatus] ?? newStatus;
  const rewardLine = amount != null
    ? `${currency ?? 'SGD'} ${Number(amount).toFixed(2)}${restrictionNote ? ` (${restrictionNote})` : ''}`
    : '—';
  try {
    const t = await tpl('status');
    const vars = {
      referrerName,
      programName,
      referredCompany: referredCompany ?? '',
      statusLabel: label,
      rewardLine,
      dashboardUrl: `${appBase()}/referrer/dashboard`,
    };
    await send({
      to,
      subject: renderTemplate(t.subject, vars),
      html: LAYOUT(renderTemplate(t.body, vars)),
    });
  } catch (err) {
    console.error('[referral-notify] status change failed:', err instanceof Error ? err.message : err);
  }
}

/** Payout notification to the referrer. */
export async function notifyPayoutPaid(
  to: string,
  referrerName: string,
  amount: number,
  currency: string,
  batchId: string
): Promise<void> {
  try {
    const t = await tpl('payout');
    const vars = { referrerName, amount: Number(amount).toFixed(2), currency, batchId: batchId.slice(0, 8) };
    await send({
      to,
      subject: renderTemplate(t.subject, vars),
      html: LAYOUT(renderTemplate(t.body, vars)),
    });
  } catch (err) {
    console.error('[referral-notify] payout paid failed:', err instanceof Error ? err.message : err);
  }
}