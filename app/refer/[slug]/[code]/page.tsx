'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { firebaseAuth } from '@/lib/firebase-client';
import { Button, Field, Modal, inputCls } from '@/app/referrals/components/ui';
import type { PageDesign } from '@/lib/referralDesign';
import { CheckCircle2Icon, CopyIcon, QrCodeIcon, AlertTriangleIcon } from 'lucide-react';

interface FormField {
  key: string;
  label: string;
  type?: 'text' | 'email' | 'tel' | 'select';
  required?: boolean;
  options?: string[];
}

interface TargetOption {
  targetTypeId: string;
  code: string;
  name: string;
  rewardType: string | null;
  rewardAmount: number | null;
  currency: string;
  restrictionNote: string | null;
}

interface LandingData {
  ok: boolean;
  reason?: string;
  referrerName?: string;
  program?: {
    name: string;
    slug: string;
    heroTitle: string | null;
    tagline: string | null;
    imageUrl: string | null;
    accentColor: string | null;
    formSchema: FormField[] | null;
    termsText: string | null;
    termsVersion: number;
    pageDesign?: PageDesign | null;
    ended?: boolean;
  };
  targets?: TargetOption[];
}

interface SubmitResult {
  ok: boolean;
  status: string;
  message: string;
  reward?: { type: string; amount: number | null; currency: string; restrictionNote: string | null } | null;
}

const RECAPTCHA_SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || '';

function loadRecaptcha(): Promise<string | null> {
  if (!RECAPTCHA_SITE_KEY) return Promise.resolve(null);
  return new Promise((resolve) => {
    const win = window as unknown as { grecaptcha?: { execute: (key: string, opts: { action: string }) => Promise<string> } };
    const tryGet = () => {
      if (win.grecaptcha?.execute) {
        win.grecaptcha.execute(RECAPTCHA_SITE_KEY, { action: 'submit' }).then(resolve).catch(() => resolve(null));
      } else {
        setTimeout(tryGet, 300);
      }
    };
    if (!document.querySelector('#recaptcha-script')) {
      const s = document.createElement('script');
      s.id = 'recaptcha-script';
      s.src = `https://www.google.com/recaptcha/api.js?render=${RECAPTCHA_SITE_KEY}`;
      s.async = true;
      s.onload = tryGet;
      document.head.appendChild(s);
    } else {
      tryGet();
    }
    setTimeout(() => resolve(null), 8000);
  });
}

export default function ReferLandingPage() {
  const { code } = useParams<{ slug: string; code: string }>();
  const [data, setData] = useState<LandingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [touchId, setTouchId] = useState<string | null>(null);

  // form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('');
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [targetTypeId, setTargetTypeId] = useState('');
  const [consent, setConsent] = useState(false);
  const [hp, setHp] = useState('');
  const startedAt = useRef<number>(Date.now());
  const [availability, setAvailability] = useState<'checking' | 'available' | 'unavailable' | 'idle'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const appBase = process.env.NEXT_PUBLIC_APP_URL ?? '';
  const linkUrl = `${appBase}/r/${code}`;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setTouchId(params.get('t'));
    fetch(`/api/referrals/public/links/${encodeURIComponent(code)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: LandingData) => {
        setData(d);
        if (d.targets && d.targets.length > 0 && !targetTypeId) setTargetTypeId(d.targets[0].targetTypeId);
      })
      .catch(() => setError('Could not load this referral link.'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Live availability hint (debounced)
  useEffect(() => {
    if (!company.trim() && !email.trim()) { setAvailability('idle'); return; }
    setAvailability('checking');
    const t = setTimeout(() => {
      const p = new URLSearchParams();
      if (company.trim()) p.set('company', company.trim());
      if (email.trim()) p.set('email', email.trim());
      fetch(`/api/referrals/public/availability?${p.toString()}`)
        .then((r) => r.json())
        .then((d: { status: string }) => setAvailability(d.status === 'unavailable' ? 'unavailable' : 'available'))
        .catch(() => setAvailability('idle'));
    }, 600);
    return () => clearTimeout(t);
  }, [company, email]);

  const fillGoogle = useCallback(async () => {
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(firebaseAuth, provider);
      if (cred.user.email) { setEmail(cred.user.email); setFullName(cred.user.displayName ?? fullName); }
    } catch { /* user cancelled */ }
  }, [fullName]);

  const showQr = async () => {
    const QRCode = (await import('qrcode')).default;
    try {
      const url = await QRCode.toDataURL(linkUrl, { width: 320, margin: 1 });
      setQrDataUrl(url);
      setQrOpen(true);
    } catch {
      setError('QR generation failed');
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(linkUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* noop */ }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consent) { setError('Please tick the consent box to continue.'); return; }
    setSubmitting(true);
    setError(null);

    const recaptchaToken = await loadRecaptcha();

    const res = await fetch('/api/referrals/public/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        company: company.trim() || undefined,
        phone: phone.trim() || undefined,
        targetTypeId,
        customData: Object.keys(custom).length ? custom : undefined,
        consent,
        touchId,
        hp,
        startedAt: startedAt.current,
        recaptchaToken,
      }),
    });
    const body = (await res.json()) as SubmitResult & { code?: string };
    setSubmitting(false);
    if (!res.ok) {
      setError(body.message ?? 'Something went wrong. Please try again.');
      return;
    }
    setResult(body);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-sm text-gray-400">Loading…</div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="panel max-w-md w-full p-8 text-center">
          <AlertTriangleIcon className="w-8 h-8 text-amber-500 mx-auto mb-3" />
          <p className="text-sm text-gray-700">{error}</p>
        </div>
      </div>
    );
  }

  if (!data?.ok) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="panel max-w-md w-full p-8 text-center">
          <AlertTriangleIcon className="w-8 h-8 text-amber-500 mx-auto mb-3" />
          <p className="text-sm text-gray-700">{data?.reason ?? 'This referral link is not available.'}</p>
        </div>
      </div>
    );
  }

  const prog = data.program!;
  const accent = prog.accentColor ?? '#f59e0b';
  const targets = data.targets ?? [];

  // ── Landing-page designer blocks (rendered above the signup form) ─────────
  const design = prog.pageDesign ?? null;
  const hasDesign = !!design && design.blocks.length > 0;
  const hasFormBlock = hasDesign && design.blocks.some((b) => b.type === 'form');

  const scrollToForm = () => {
    document.getElementById('signup-form')?.scrollIntoView({ behavior: 'smooth' });
  };

  const renderSignupForm = () => (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {targets.length > 1 && (
        <Field label="I am referring a…">
          <select value={targetTypeId} onChange={(e) => setTargetTypeId(e.target.value)} className={inputCls}>
            {targets.map((t) => (
              <option key={t.targetTypeId} value={t.targetTypeId}>
                {t.name}
                {t.rewardAmount != null ? ` — reward ${t.currency} ${Number(t.rewardAmount).toFixed(2)} (${t.rewardType ?? 'cash'})` : ''}
              </option>
            ))}
          </select>
        </Field>
      )}

      <div className="flex items-end gap-2">
        <div className="flex-1">
          <Field label="Your details (Google or manual)">
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={inputCls} />
          </Field>
        </div>
        <Button type="button" variant="secondary" onClick={fillGoogle}>Google</Button>
      </div>

      <Field label="Full name">
        <input value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} placeholder="Your name" required />
      </Field>
      <Field label="Organisation / company">
        <input value={company} onChange={(e) => setCompany(e.target.value)} className={inputCls} placeholder="Company name" />
      </Field>
      <Field label="Phone (optional)">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} placeholder="+65…" />
      </Field>

      {prog.formSchema?.map((f) => (
        <Field key={f.key} label={f.label}>
          {f.type === 'select' && f.options ? (
            <select value={custom[f.key] ?? ''} onChange={(e) => setCustom({ ...custom, [f.key]: e.target.value })} className={inputCls} required={f.required}>
              <option value="">Select…</option>
              {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : (
            <input
              type={f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : 'text'}
              value={custom[f.key] ?? ''}
              onChange={(e) => setCustom({ ...custom, [f.key]: e.target.value })}
              className={inputCls}
              required={f.required}
            />
          )}
        </Field>
      ))}

      {/* Honeypot (hidden from humans) */}
      <input tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} className="hidden" aria-hidden="true" />

      <label className="flex items-start gap-2 text-xs text-gray-600 cursor-pointer">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 accent-brand-600" />
        <span>
          I confirm I wish to sign up, and I consent to HatchEvent contacting me about this referral. {prog.termsText ? <a href="#" onClick={(ev) => { ev.preventDefault(); window.alert(prog.termsText ?? ''); }} className="text-brand-600 underline">Read terms</a> : null}
        </span>
      </label>

      <Button type="submit" disabled={submitting || !fullName.trim() || !email.trim() || !consent}>
        {submitting ? 'Submitting…' : 'Submit sign-up'}
      </Button>
    </form>
  );

  const renderBlocks = () =>
    (design?.blocks ?? []).map((b) => {
      switch (b.type) {
        case 'text':
          return <div key={b.id} className="px-1" dangerouslySetInnerHTML={{ __html: b.content ?? '' }} />;
        case 'image':
          return b.url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={b.id} src={b.url} alt={b.alt ?? ''} className="w-full rounded-xl object-contain" />
          ) : null;
        case 'button':
          return (
            <div key={b.id} className={`flex justify-${b.align ?? 'left'}`}>
              <a
                href={b.linkType === 'url' && b.href ? b.href : '#signup-form'}
                target={b.linkType === 'url' && b.href ? '_blank' : undefined}
                rel="noreferrer"
                onClick={(e) => { if (b.linkType !== 'url') { e.preventDefault(); scrollToForm(); } }}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold shadow-sm"
                style={{ background: b.bgColor ?? '#0284c7', color: b.textColor ?? '#ffffff', borderRadius: b.borderRadius ?? 10 }}
              >
                {b.label ?? 'Join now'}
              </a>
            </div>
          );
        case 'divider':
          return <hr key={b.id} style={{ borderTop: `${b.thickness ?? 1}px solid ${b.color ?? '#e5e7eb'}`, borderBottom: 'none', margin: 0 }} />;
        case 'spacer':
          return <div key={b.id} style={{ height: b.height ?? 32 }} />;
        case 'form':
          return (
            <div key={b.id} id="signup-form" className="panel p-6">
              {renderSignupForm()}
            </div>
          );
        default:
          return null;
      }
    });

  // Success screen
  if (result) {
    const isGood = result.status === 'accepted' || result.status === 'under_review';
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="panel max-w-lg w-full p-8 text-center flex flex-col items-center gap-4">
          <CheckCircle2Icon className={`w-10 h-10 ${isGood ? 'text-green-500' : 'text-amber-500'}`} />
          <h1 className="text-lg font-bold text-gray-900">{isGood ? 'Thank you!' : result.status === 'duplicate' ? 'Already claimed' : 'Sign-up not accepted'}</h1>
          <p className="text-sm text-gray-600">{result.message}</p>
          {result.status === 'accepted' && result.reward && (
            <p className="text-xs text-gray-500">
              Reward for {data.referrerName}: <strong>{result.reward.currency} {result.reward.amount?.toFixed(2)}</strong> ({result.reward.type})
              {result.reward.restrictionNote ? ` — ${result.reward.restrictionNote}` : ''}
            </p>
          )}
          <div className="flex gap-2 mt-2">
            <Button onClick={showQr} variant="secondary"><QrCodeIcon className="w-3.5 h-3.5" /> Get QR</Button>
            <Button onClick={copyLink} variant="secondary"><CopyIcon className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy link'}</Button>
            <a href="/referrer/signup"><Button>Become a referrer</Button></a>
          </div>
        </div>
        <QrModal open={qrOpen} onClose={() => setQrOpen(false)} qrDataUrl={qrDataUrl} linkUrl={linkUrl} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {!hasDesign && (
      /* Hero */
      <div className="w-full" style={{ background: `linear-gradient(135deg, ${accent}22, ${accent}0d 60%, #ffffff)` }}>
        <div className="max-w-2xl mx-auto px-6 py-10 flex flex-col items-center text-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={prog.imageUrl ?? 'https://hatchevent.com/wp-content/uploads/2026/03/ChatGPT-Image-Mar-31-2026-10_50_02-AM.png'} alt="" className="w-16 h-16 rounded-xl object-contain" />
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">{prog.heroTitle ?? prog.name}</h1>
          {prog.tagline && <p className="text-sm text-gray-600 max-w-md">{prog.tagline}</p>}
          <p className="text-[11px] text-gray-400">Invited by <strong>{data.referrerName}</strong></p>
        </div>
      </div>
      )}

      <div className="max-w-2xl mx-auto px-6 pb-12 flex flex-col gap-6 pt-8">
        {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
        {availability === 'unavailable' && (
          <div className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-800">
            This organisation is already registered in our program or is an existing customer.
          </div>
        )}

        {hasDesign && (
          <div className="flex flex-col gap-4">{renderBlocks()}</div>
        )}

        {!hasFormBlock && (
        <div id="signup-form" className="panel p-6">
          {renderSignupForm()}
        </div>
        )}
      </div>

      <QrModal open={qrOpen} onClose={() => setQrOpen(false)} qrDataUrl={qrDataUrl} linkUrl={linkUrl} />
    </div>
  );
}

function QrModal({ open, onClose, qrDataUrl, linkUrl }: { open: boolean; onClose: () => void; qrDataUrl: string; linkUrl: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="Share this referral">
      <div className="flex flex-col items-center gap-3">
        {qrDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qrDataUrl} alt="QR code" className="w-48 h-48 rounded-lg border border-gray-200" />
        ) : (
          <div className="w-48 h-48 rounded-lg bg-gray-100 flex items-center justify-center text-xs text-gray-400">Generating…</div>
        )}
        <p className="text-xs text-gray-500 break-all font-mono text-center">{linkUrl}</p>
        <Button
          variant="secondary"
          onClick={() => {
            navigator.clipboard.writeText(linkUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {});
          }}
        >
          <CopyIcon className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy link'}
        </Button>
      </div>
    </Modal>
  );
}