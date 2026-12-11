/**
 * lib/referralNotifications.ts
 *
 * Transactional emails for the referral program, sent via SendGrid's REST
 * v3 API (same auth pattern as lib/sendgrid.ts). All senders swallow errors
 * — notifications must never break the business flow.
 */

interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  text?: string;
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
  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: payload.to }], subject: payload.subject }],
      from: { email: fromEmail, name: fromName },
      content: [
        { type: 'text/plain', value: payload.text ?? payload.html.replace(/<[^>]+>/g, ' ') },
        { type: 'text/html', value: payload.html },
      ],
    }),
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

/** Receipt to the referred contact (requires their consent at signup). */
export async function notifySignupReceipt(to: string, programName: string): Promise<void> {
  try {
    await send({
      to,
      subject: `Thanks — your ${programName} referral has been received`,
      html: LAYOUT(`
        <p>Thank you! Your details have been received by the <strong>${programName}</strong>.</p>
        <p>Our team will be in touch shortly. If you were referred by someone, they may earn a reward once your sign-up is confirmed.</p>
      `),
    });
  } catch (err) {
    console.error('[referral-notify] signup receipt failed:', err instanceof Error ? err.message : err);
  }
}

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
  const statusLabels: Record<string, string> = {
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
  const label = statusLabels[newStatus] ?? newStatus;
  const rewardLine = amount != null
    ? `<p>Reward: <strong>${currency ?? 'SGD'} ${Number(amount).toFixed(2)}</strong>${restrictionNote ? ` <span style="color:#6b7280;">(${restrictionNote})</span>` : ''}</p>`
    : '';
  try {
    await send({
      to,
      subject: `[${programName}] Your referral is ${label}`,
      html: LAYOUT(`
        <p>Hi ${referrerName},</p>
        <p>Your referral${referredCompany ? ` for <strong>${referredCompany}</strong>` : ''} in the <strong>${programName}</strong> is now <strong>${label}</strong>.</p>
        ${rewardLine}
        <p>Track everything in your <a href="${process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'}/referrer/dashboard">referral dashboard</a>.</p>
      `),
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
    await send({
      to,
      subject: `Your referral payout of ${currency} ${Number(amount).toFixed(2)} has been paid`,
      html: LAYOUT(`
        <p>Hi ${referrerName},</p>
        <p>Great news — your referral reward of <strong>${currency} ${Number(amount).toFixed(2)}</strong> has been paid (batch #${batchId.slice(0, 8)}).</p>
        <p>Thank you for growing the HatchEvent community!</p>
      `),
    });
  } catch (err) {
    console.error('[referral-notify] payout paid failed:', err instanceof Error ? err.message : err);
  }
}