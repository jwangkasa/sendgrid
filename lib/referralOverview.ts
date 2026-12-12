/**
 * lib/referralOverview.ts  (client-safe: NO database imports)
 *
 * Pure model + defaults + rendering for the referral "How it works" overview:
 * the guided-flow diagram and the transactional email templates. Shared by the
 * server (lib/referralTemplates.ts adds the DB read/cache) and the client
 * (app/referrals/components/OverviewFlowPanel.tsx).
 *
 * Defaults reproduce the original hardcoded emails byte-for-byte, so a fresh
 * install behaves exactly as before.
 */

import { sanitizeRichText } from '@/lib/referralDesign';

// ─── Flow diagram ─────────────────────────────────────────────────────────────

export type EmailKey = 'invite' | 'receipt' | 'status' | 'payout';

export interface FlowNode {
  id: string;
  label: string;
  description: string;
  color?: string;
  hidden?: boolean;
  emailKey?: EmailKey | null;
}

export interface FlowConfig {
  title: string;
  intro: string;
  nodes: FlowNode[];
}

export const FLOW_NODE_IDS = [
  'share', 'click', 'invite', 'signup', 'dedup',
  'accepted', 'under_review', 'duplicate', 'status', 'convert', 'commission', 'payout', 'payout_email',
] as const;

export const DEFAULT_FLOW: FlowConfig = {
  title: 'How the referral programme works',
  intro:
    'A referrer shares their unique link or QR code. Someone signs up through it, the system dedupes against existing organisations, and on conversion the referrer earns a reward that is paid out in a batch.',
  nodes: [
    { id: 'share', label: 'Referrer shares link / QR', description: 'Each referrer gets a unique code, e.g. /r/JONI42, tied to a programme.', color: '#0284c7' },
    { id: 'click', label: 'Invitee clicks → touch logged', description: 'The click is recorded (IP hash, user-agent) and a first-party cookie starts the attribution window.', color: '#0284c7' },
    { id: 'invite', label: 'Welcome email sent to referrer', description: 'The referrer receives their code, share link and a QR attachment.', color: '#7c3aed', emailKey: 'invite' },
    { id: 'signup', label: 'Invitee submits the sign-up form', description: 'Built-in fields (name, email, organisation, phone) plus any custom designer fields are captured with consent.', color: '#16a34a' },
    { id: 'dedup', label: 'Deduplication engine', description: 'Resolves the sign-up to a canonical organisation and scores it against existing claims, customers and self-referrals.', color: '#16a34a' },
    { id: 'accepted', label: 'Accepted', description: 'Clean match — the claim is protected for the programme window.', color: '#16a34a', emailKey: 'status' },
    { id: 'under_review', label: 'Under review', description: 'Probable duplicate — held for a human decision; the claim stays protected meanwhile.', color: '#d97706', emailKey: 'status' },
    { id: 'duplicate', label: 'Duplicate (first-come, first-served)', description: 'The organisation is already claimed, so no second reward is issued.', color: '#dc2626', emailKey: 'status' },
    { id: 'status', label: 'Status email to referrer', description: 'The referrer is notified of every lifecycle change with the reward detail.', color: '#7c3aed', emailKey: 'status' },
    { id: 'convert', label: 'Converted', description: 'The referral converted (deal closed / first payment) — an admin marks it in the portal.', color: '#4f46e5' },
    { id: 'commission', label: 'Commission ledger line', description: 'An idempotent ledger entry is created for the earned reward (cash or credits).', color: '#4f46e5' },
    { id: 'payout', label: 'Paid out in a batch', description: 'Approved lines are grouped into a payout batch and marked paid.', color: '#059669' },
    { id: 'payout_email', label: 'Payout email to referrer', description: 'The referrer is told the amount and batch when payment completes.', color: '#7c3aed', emailKey: 'payout' },
  ],
};

const FLOW_EMAIL_KEYS: (EmailKey | null | undefined)[] = [undefined, null, 'invite', 'receipt', 'status', 'payout'];
const FLOW_COLORS = /^#[0-9a-fA-F]{3,8}$/;

export function cloneFlow(f: FlowConfig): FlowConfig {
  return JSON.parse(JSON.stringify(f)) as FlowConfig;
}

export function sanitizeFlow(raw: unknown): FlowConfig {
  if (!raw || typeof raw !== 'object') return cloneFlow(DEFAULT_FLOW);
  const r = raw as Partial<FlowConfig>;
  const out: FlowConfig = {
    title: typeof r.title === 'string' ? r.title.slice(0, 160) : DEFAULT_FLOW.title,
    intro: typeof r.intro === 'string' ? r.intro.slice(0, 600) : DEFAULT_FLOW.intro,
    nodes: [],
  };
  if (Array.isArray(r.nodes)) {
    for (const n of r.nodes) {
      if (!n || typeof n !== 'object') continue;
      const node = n as Partial<FlowNode>;
      if (typeof node.id !== 'string' || node.id.length === 0) continue;
      out.nodes.push({
        id: node.id.slice(0, 40),
        label: typeof node.label === 'string' ? node.label.slice(0, 160) : '',
        description: typeof node.description === 'string' ? node.description.slice(0, 500) : '',
        color: typeof node.color === 'string' && FLOW_COLORS.test(node.color) ? node.color : undefined,
        hidden: !!node.hidden,
        emailKey: FLOW_EMAIL_KEYS.includes(node.emailKey) ? (node.emailKey as EmailKey | null) : null,
      });
    }
  }
  if (out.nodes.length === 0) return cloneFlow(DEFAULT_FLOW);
  return out;
}

// ─── Email templates ──────────────────────────────────────────────────────────

export interface EmailTemplate { subject: string; body: string; }
export type TemplateMap = Record<EmailKey, EmailTemplate>;
export interface TemplateToken { key: string; sample: string; }

export const TEMPLATE_TOKENS: Record<EmailKey, TemplateToken[]> = {
  invite: [
    { key: 'name', sample: 'Joni' },
    { key: 'programName', sample: 'Nest Program' },
    { key: 'code', sample: '8XN8A6Y8' },
    { key: 'url', sample: 'https://sendgrid-j1qm.vercel.app/r/8XN8A6Y8' },
    { key: 'dashboardUrl', sample: 'https://sendgrid-j1qm.vercel.app/referrer/login' },
  ],
  receipt: [{ key: 'programName', sample: 'Nest Program' }],
  status: [
    { key: 'referrerName', sample: 'Joni' },
    { key: 'programName', sample: 'Nest Program' },
    { key: 'referredCompany', sample: 'Acme Pte Ltd' },
    { key: 'statusLabel', sample: 'accepted' },
    { key: 'rewardLine', sample: 'SGD 20.00 (cash)' },
    { key: 'dashboardUrl', sample: 'https://sendgrid-j1qm.vercel.app/referrer/dashboard' },
  ],
  payout: [
    { key: 'referrerName', sample: 'Joni' },
    { key: 'amount', sample: '20.00' },
    { key: 'currency', sample: 'SGD' },
    { key: 'batchId', sample: 'a1b2c3d4' },
  ],
};

export const DEFAULT_TEMPLATES: TemplateMap = {
  invite: {
    subject: 'Your {{programName}} referral link is ready 🎉',
    body: `<p>Hi {{name}},</p>
<p>Welcome to the <strong>{{programName}}</strong>! Your unique referral code:</p>
<p style="font-size:24px;font-weight:800;letter-spacing:4px;text-align:center;color:#0284c7;">{{code}}</p>
<p style="text-align:center;"><a href="{{url}}">{{url}}</a></p>
<p>Share the link (or the attached QR code) with the people you want to refer — every successful referral earns you a reward.</p>
<p>Track your referrals and earnings in your <a href="{{dashboardUrl}}">referrer dashboard</a>.</p>`,
  },
  receipt: {
    subject: 'Thanks — your {{programName}} referral has been received',
    body: `<p>Thank you! Your details have been received by the <strong>{{programName}}</strong>.</p>
<p>Our team will be in touch shortly. If you were referred by someone, they may earn a reward once your sign-up is confirmed.</p>`,
  },
  status: {
    subject: '[{{programName}}] Your referral is {{statusLabel}}',
    body: `<p>Hi {{referrerName}},</p>
<p>Your referral for <strong>{{referredCompany}}</strong> in the <strong>{{programName}}</strong> is now <strong>{{statusLabel}}</strong>.</p>
<p>Reward: <strong>{{rewardLine}}</strong></p>
<p>Track everything in your <a href="{{dashboardUrl}}">referral dashboard</a>.</p>`,
  },
  payout: {
    subject: 'Your referral payout of {{currency}} {{amount}} has been paid',
    body: `<p>Hi {{referrerName}},</p>
<p>Great news — your referral reward of <strong>{{currency}} {{amount}}</strong> has been paid (batch #{{batchId}}).</p>
<p>Thank you for growing the HatchEvent community!</p>`,
  },
};

const EMAIL_KEYS: EmailKey[] = ['invite', 'receipt', 'status', 'payout'];

export function cloneTemplates(t: TemplateMap): TemplateMap {
  return JSON.parse(JSON.stringify(t)) as TemplateMap;
}

export function sanitizeTemplates(raw: unknown): TemplateMap {
  const out = cloneTemplates(DEFAULT_TEMPLATES);
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<Record<EmailKey, Partial<EmailTemplate>>>;
  for (const k of EMAIL_KEYS) {
    const t = r[k];
    if (!t || typeof t !== 'object') continue;
    if (typeof t.subject === 'string') out[k].subject = t.subject.slice(0, 200);
    if (typeof t.body === 'string') out[k].body = sanitizeRichText(t.body, 6000);
  }
  return out;
}

// ─── Rendering ────────────────────────────────────────────────────────────────

export function escapeHtml(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Replace {{token}} with HTML-escaped values; unknown tokens are left intact. */
export function renderTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? escapeHtml(vars[key]) : whole
  );
}

/** Preview with sample values, for the editor pane. */
export function previewTemplate(t: EmailTemplate, key: EmailKey): { subject: string; body: string } {
  const vars: Record<string, string> = {};
  for (const tk of TEMPLATE_TOKENS[key]) vars[tk.key] = tk.sample;
  return { subject: renderTemplate(t.subject, vars), body: renderTemplate(t.body, vars) };
}

export const LAYOUT_WRAPPER = (body: string) => `
  <div style="font-family: Arial, Helvetica, sans-serif; color:#1f2937; max-width:560px; margin:0 auto;">
    <h2 style="color:#111827;">HatchEvent Partnership Program</h2>
    ${body}
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0 12px;" />
    <p style="color:#9ca3af; font-size:12px;">This is an automated message from the HatchEvent referral program.</p>
  </div>`;
