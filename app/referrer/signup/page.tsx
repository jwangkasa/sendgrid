'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { firebaseAuth } from '@/lib/firebase-client';
import { Button, Field, Modal, inputCls } from '@/app/referrals/components/ui';
import { CheckCircle2Icon, CopyIcon, QrCodeIcon } from 'lucide-react';
import { Logo } from '@/app/components/Logo';

interface OpenProgram {
  id: string;
  slug: string;
  name: string;
  heroTitle: string | null;
  tagline: string | null;
  imageUrl: string | null;
  accentColor: string | null;
  partnerTypes: { id: string; code: string; name: string; description: string | null }[];
}

const RECAPTCHA_SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || '';

export default function ReferrerSignupPage() {
  const router = useRouter();
  const [programs, setPrograms] = useState<OpenProgram[]>([]);
  const [loading, setLoading] = useState(true);
  const [programId, setProgramId] = useState('');
  const [partnerTypeId, setPartnerTypeId] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [hp, setHp] = useState('');
  const startedAt = useRef<number>(Date.now());
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ code: string; linkUrl: string } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/referrals/public/programs', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { programs: OpenProgram[] }) => {
        setPrograms(d.programs);
        if (d.programs[0]) {
          setProgramId(d.programs[0].id);
          if (d.programs[0].partnerTypes[0]) setPartnerTypeId(d.programs[0].partnerTypes[0].id);
        }
      })
      .catch(() => setError('Could not load programs.'))
      .finally(() => setLoading(false));
  }, []);

  const program = programs.find((p) => p.id === programId);

  const fillGoogle = async () => {
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(firebaseAuth, provider);
      if (cred.user.email) { setEmail(cred.user.email); setFullName(cred.user.displayName ?? fullName); }
    } catch { /* cancelled */ }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consent) { setError('Please accept the terms to continue.'); return; }
    setSubmitting(true);
    setError(null);

    let recaptchaToken: string | null = null;
    if (RECAPTCHA_SITE_KEY) {
      const win = window as unknown as { grecaptcha?: { execute: (k: string, o: { action: string }) => Promise<string> } };
      if (win.grecaptcha?.execute) {
        recaptchaToken = await win.grecaptcha.execute(RECAPTCHA_SITE_KEY, { action: 'submit' }).catch(() => null);
      }
    }

    const res = await fetch('/api/referrals/public/referrers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName, email, company: company || undefined, phone: phone || undefined, programId, partnerTypeId, consent, hp, startedAt: startedAt.current, recaptchaToken }),
    });
    const body = await res.json().catch(() => ({}));
    setSubmitting(false);
    if (!res.ok) { setError(body.message ?? 'Sign-up failed. Please try again.'); return; }
    setResult({ code: body.code, linkUrl: body.linkUrl });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const showQr = async () => {
    if (!result) return;
    const QRCode = (await import('qrcode')).default;
    const url = await QRCode.toDataURL(result.linkUrl, { width: 320, margin: 1 });
    setQrDataUrl(url);
    setQrOpen(true);
  };

  if (result) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="panel max-w-lg w-full p-8 flex flex-col items-center gap-4 text-center">
          <CheckCircle2Icon className="w-10 h-10 text-green-500" />
          <h1 className="text-lg font-bold text-gray-900">Welcome to the program!</h1>
          <p className="text-sm text-gray-600">Your unique referral code for <strong>{program?.name}</strong>:</p>
          <div className="px-6 py-3 rounded-xl bg-brand-50 border border-brand-200 font-mono text-2xl font-bold text-brand-700 tracking-widest">{result.code}</div>
          <p className="text-xs text-gray-400 font-mono break-all">{result.linkUrl}</p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={showQr}><QrCodeIcon className="w-3.5 h-3.5" /> QR</Button>
            <Button variant="secondary" onClick={() => { navigator.clipboard.writeText(result.linkUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}>
              <CopyIcon className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy link'}
            </Button>
          </div>
          <Button onClick={() => router.push('/referrer/login')}>Continue to your dashboard</Button>
          <p className="text-[11px] text-gray-400">You can join more programs later from your dashboard.</p>
        </div>
        <Modal open={qrOpen} onClose={() => setQrOpen(false)} title="Your QR code">
          <div className="flex flex-col items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {qrDataUrl ? <img src={qrDataUrl} alt="QR" className="w-48 h-48 rounded-lg border border-gray-200" /> : null}
            <p className="text-xs text-gray-500 font-mono break-all text-center">{result.linkUrl}</p>
          </div>
        </Modal>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-md mx-auto px-6 py-10 flex flex-col items-center gap-5">
        <Logo size="md" />
        <div className="text-center">
          <h1 className="text-xl font-bold text-gray-900 tracking-tight">Become a HatchEvent referrer</h1>
          <p className="text-sm text-gray-500 mt-1">Earn rewards for every successful referral — sign up in under a minute.</p>
        </div>

        <div className="panel w-full p-6 flex flex-col gap-3">
          {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
          {loading ? (
            <div className="text-center text-sm text-gray-400 py-6">Loading programs…</div>
          ) : programs.length === 0 ? (
            <div className="text-center text-sm text-gray-500 py-6">No referral programs are open right now.</div>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-3">
              <Field label="Which program?">
                <select value={programId} onChange={(e) => setProgramId(e.target.value)} className={inputCls}>
                  {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="How are you joining?">
                <select value={partnerTypeId} onChange={(e) => setPartnerTypeId(e.target.value)} className={inputCls}>
                  {program?.partnerTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </Field>

              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Field label="Email">
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder="you@example.com" required />
                  </Field>
                </div>
                <Button type="button" variant="secondary" onClick={fillGoogle}>Google</Button>
              </div>
              <Field label="Full name">
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} required />
              </Field>
              <Field label="Company (optional)">
                <input value={company} onChange={(e) => setCompany(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Phone (optional)">
                <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} />
              </Field>

              <input tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} className="hidden" aria-hidden="true" />

              <label className="flex items-start gap-2 text-xs text-gray-600 cursor-pointer">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 accent-brand-600" />
                <span>
                  I agree to the HatchEvent Partnership Program terms{program?.tagline ? ` (${program.heroTitle ?? program.name})` : ''} and confirm I have consent from anyone I refer.
                </span>
              </label>

              <Button type="submit" disabled={submitting || !fullName.trim() || !email.trim() || !consent || !programId || !partnerTypeId}>
                {submitting ? 'Joining…' : 'Join & get my referral code'}
              </Button>
              <p className="text-xs text-gray-400 text-center">
                Already a referrer? <a href="/referrer/login" className="text-brand-600 underline">Log in</a>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}