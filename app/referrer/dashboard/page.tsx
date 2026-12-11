'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import { firebaseAuth } from '@/lib/firebase-client';
import { Button, Field, Modal, StatusBadge, inputCls } from '@/app/referrals/components/ui';
import { Logo } from '@/app/components/Logo';
import { CopyIcon, LogOutIcon, QrCodeIcon, Share2Icon } from 'lucide-react';

interface Membership {
  PROGRAM_ID: string;
  PROGRAM_NAME: string;
  SLUG: string;
  PARTNER_TYPE_NAME: string;
  STATUS: string;
  HERO_TITLE: string | null;
  TAGLINE: string | null;
  ACCENT_COLOR: string | null;
}

interface LinkStats {
  id: string;
  code: string;
  programId: string;
  programName: string;
  campaign: string | null;
  url: string;
  clicks: number;
  signups: number;
  converted: number;
  created: string;
}

interface ReferralSummary {
  id: string;
  programName: string;
  fullName: string;
  company: string | null;
  targetType: string | null;
  status: string;
  rewardType: string | null;
  rewardAmount: number | null;
  currency: string | null;
  protectedUntil: string | null;
  createdAt: string;
  reason: string | null;
  duplicateOf: string | null;
  events: { toStatus: string; note: string | null; ts: string; actor: string | null }[];
}

interface OpenProgram {
  id: string;
  slug: string;
  name: string;
  partnerTypes: { id: string; code: string; name: string; description: string | null }[];
}

interface MeResponse {
  id: string;
  email: string;
  fullName: string;
  company: string | null;
  phone: string | null;
  status: string;
  memberships: Membership[];
  links: LinkStats[];
}

interface Earnings { pending: number; approved: number; paid: number; total: number; currency: string }

const STATUS_LABELS: Record<string, string> = {
  submitted: 'received', under_review: 'under review', accepted: 'accepted',
  converted: 'converted', commission_pending: 'commission approved', paid: 'paid',
  rejected: 'rejected', duplicate: 'duplicate', expired: 'expired', disputed: 'disputed',
};

function daysLeft(until: string | null): number | null {
  if (!until) return null;
  return Math.max(0, Math.ceil((new Date(until).getTime() - Date.now()) / 86400000));
}

export default function ReferrerDashboardPage() {
  const router = useRouter();
  const [idToken, setIdToken] = useState<string | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [referrals, setReferrals] = useState<ReferralSummary[]>([]);
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [openPrograms, setOpenPrograms] = useState<OpenProgram[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [qr, setQr] = useState<{ url: string; title: string } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinProgramId, setJoinProgramId] = useState('');
  const [joinPartnerTypeId, setJoinPartnerTypeId] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(firebaseAuth, async (user) => {
      if (!user) { router.replace('/referrer/login'); return; }
      try {
        const token = await user.getIdToken(true);
        setIdToken(token);

        const headers = { Authorization: `Bearer ${token}` };
        const [meRes, refRes, earnRes] = await Promise.all([
          fetch('/api/referrals/me', { headers, cache: 'no-store' }),
          fetch('/api/referrals/me/referrals', { headers, cache: 'no-store' }),
          fetch('/api/referrals/me/earnings', { headers, cache: 'no-store' }),
        ]);
        if (meRes.status === 403) { router.replace('/referrer/signup'); return; }
        const [meData, refData, earnData] = await Promise.all([
          meRes.json(), refRes.json(), earnRes.json(),
        ]);
        setMe(meData);
        setReferrals(refData.referrals ?? []);
        setEarnings(earnData.earnings);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load dashboard');
      } finally {
        setLoading(false);
      }
    });
    return unsub;
  }, [router]);

  useEffect(() => {
    if (!idToken) return;
    fetch('/api/referrals/public/programs', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { programs: OpenProgram[] }) => setOpenPrograms(d.programs))
      .catch(() => {});
  }, [idToken]);

  const showQr = async (url: string, title: string) => {
    const QRCode = (await import('qrcode')).default;
    try {
      const dataUrl = await QRCode.toDataURL(url, { width: 320, margin: 1 });
      setQrDataUrl(dataUrl);
      setQr({ url, title });
    } catch {
      setError('QR generation failed');
    }
  };

  const copy = (url: string, id: string) => {
    navigator.clipboard.writeText(url).then(() => { setCopied(id); setTimeout(() => setCopied(null), 1500); }).catch(() => {});
  };

  const openProgram = openPrograms.find((p) => p.id === joinProgramId);

  const join = async () => {
    if (!joinProgramId || !joinPartnerTypeId || !idToken) return;
    setJoining(true);
    setError(null);
    try {
      const res = await fetch('/api/referrals/me/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ programId: joinProgramId, partnerTypeId: joinPartnerTypeId, consent: true }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? 'Join failed');
      setJoinOpen(false);
      setJoinProgramId('');
      setJoinPartnerTypeId('');
      // refresh
      const meRes = await fetch('/api/referrals/me', { headers: { Authorization: `Bearer ${idToken}` }, cache: 'no-store' });
      setMe(await meRes.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Join failed');
    } finally {
      setJoining(false);
    }
  };

  const availablePrograms = openPrograms.filter((p) => !me?.memberships.some((m) => m.PROGRAM_ID === p.id));

  const signOut = async () => {
    await firebaseSignOut(firebaseAuth);
    router.replace('/referrer/login');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-sm text-gray-400">Loading your dashboard…</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-200 bg-white sticky top-0 z-20 shadow-sm">
        <div className="max-w-[1100px] mx-auto px-6 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Logo size="sm" />
            <span className="text-sm font-bold text-gray-900">Referrer Dashboard</span>
          </div>
          <div className="flex items-center gap-3">
            {me && <span className="text-xs text-gray-400 hidden md:block">{me.fullName} · {me.email}</span>}
            <button onClick={signOut} className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-gray-700">
              <LogOutIcon className="w-3.5 h-3.5" /> Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1100px] mx-auto px-6 py-6 flex flex-col gap-5">
        {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

        {/* Earnings */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {([
            ['Pending', earnings?.pending ?? 0, 'text-amber-600'],
            ['Approved', earnings?.approved ?? 0, 'text-blue-600'],
            ['Paid', earnings?.paid ?? 0, 'text-green-600'],
            ['Total earned', earnings?.total ?? 0, 'text-gray-900'],
          ] as [string, number, string][]).map(([label, value, color]) => (
            <div key={label} className="panel p-4 flex flex-col gap-1">
              <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-widest">{label}</p>
              <p className={`text-2xl font-bold tabular-nums ${color}`}>{earnings?.currency ?? 'SGD'} {value.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
            </div>
          ))}
        </div>

        {/* Link / membership cards */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-gray-900 uppercase tracking-widest">Your referral links</h2>
            <Button small onClick={() => setJoinOpen(true)} disabled={availablePrograms.length === 0}>+ Join another program</Button>
          </div>
          {me?.links.length === 0 ? (
            <div className="panel p-8 text-center text-sm text-gray-400">No links yet — join a program to get your referral link.</div>
          ) : (
            me?.links.map((l) => (
              <div key={l.id} className="panel p-4 flex items-center justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-gray-900">{l.programName}</span>
                    <StatusBadge status={(me.memberships.find((m) => m.PROGRAM_ID === l.programId)?.STATUS) ?? 'active'} />
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Partner type: {me.memberships.find((m) => m.PROGRAM_ID === l.programId)?.PARTNER_TYPE_NAME ?? '—'}
                  </p>
                  <p className="text-xs font-mono text-gray-700 mt-0.5 break-all">{l.url}</p>
                </div>
                <div className="flex items-center gap-3 text-xs text-gray-600 shrink-0">
                  <span className="flex flex-col items-center"><b className="text-gray-900">{l.clicks}</b>clicks</span>
                  <span className="flex flex-col items-center"><b className="text-gray-900">{l.signups}</b>signups</span>
                  <span className="flex flex-col items-center"><b className="text-gray-900">{l.converted}</b>converted</span>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <Button small variant="secondary" onClick={() => showQr(l.url, l.programName)}><QrCodeIcon className="w-3.5 h-3.5" /></Button>
                  <Button small variant="secondary" onClick={() => copy(l.url, l.id)}>
                    <CopyIcon className="w-3.5 h-3.5" /> {copied === l.id ? 'Copied!' : 'Copy'}
                  </Button>
                  <Button small variant="secondary" onClick={() => {
                    const msg = encodeURIComponent(`Join me on HatchEvent — ${l.url}`);
                    window.open(`https://api.whatsapp.com/send?text=${msg}`, '_blank');
                  }}>
                    <Share2Icon className="w-3.5 h-3.5" /> WhatsApp
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Referrals list */}
        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-bold text-gray-900 uppercase tracking-widest">My referrals</h2>
          {referrals.length === 0 ? (
            <div className="panel p-8 text-center text-sm text-gray-400">Share your link — references show up here with a status timeline.</div>
          ) : (
            referrals.map((r) => {
              const left = daysLeft(r.protectedUntil);
              return (
                <div key={r.id} className="panel p-4 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <span className="text-sm font-semibold text-gray-900">{r.fullName}</span>
                      {r.company && <span className="text-xs text-gray-500 ml-2">{r.company}</span>}
                      {r.targetType && <span className="text-xs text-gray-400 ml-2">({r.targetType})</span>}
                      <span className="text-xs text-gray-400 ml-2">{r.programName}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {r.status === 'accepted' && left != null && (
                        <span className="text-[11px] font-semibold text-green-700 bg-green-50 border border-green-200 px-2 py-0.5 rounded-full">
                          Protected for {left} more day{left === 1 ? '' : 's'}
                        </span>
                      )}
                      <StatusBadge status={r.status} />
                    </div>
                  </div>
                  {r.rewardAmount != null && (
                    <p className="text-xs text-gray-600">
                      Reward: <b>{r.currency} {Number(r.rewardAmount).toFixed(2)}</b> ({r.rewardType ?? 'cash'})
                    </p>
                  )}
                  {r.reason && r.status === 'rejected' && (
                    <p className="text-xs text-red-600">Reason: {r.reason.replace(/_/g, ' ')}</p>
                  )}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {r.events.slice(-4).map((e, i) => (
                      <span key={i} className="inline-flex items-center gap-1 text-[11px]">
                        <span className="text-gray-300">→</span>
                        <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 capitalize">{STATUS_LABELS[e.toStatus] ?? e.toStatus.replace(/_/g, ' ')}</span>
                        <span className="text-gray-400">{new Date(e.ts).toLocaleDateString()}</span>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </main>

      {/* QR modal */}
      <Modal open={qr !== null} onClose={() => setQr(null)} title={`QR — ${qr?.title ?? ''}`}>
        <div className="flex flex-col items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qrDataUrl ? <img src={qrDataUrl} alt="QR" className="w-48 h-48 rounded-lg border border-gray-200" /> : null}
          <p className="text-xs text-gray-500 font-mono break-all text-center">{qr?.url}</p>
          <Button variant="secondary" onClick={() => qr && copy(qr.url, 'qr')}><CopyIcon className="w-3.5 h-3.5" /> Copy link</Button>
        </div>
      </Modal>

      {/* Join another program */}
      <Modal open={joinOpen} onClose={() => setJoinOpen(false)} title="Join another program">
        <div className="flex flex-col gap-3">
          <Field label="Program">
            <select value={joinProgramId} onChange={(e) => { setJoinProgramId(e.target.value); setJoinPartnerTypeId(''); }} className={inputCls}>
              <option value="">Select…</option>
              {availablePrograms.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Partner type">
            <select value={joinPartnerTypeId} onChange={(e) => setJoinPartnerTypeId(e.target.value)} className={inputCls}>
              <option value="">Select…</option>
              {openProgram?.partnerTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setJoinOpen(false)}>Cancel</Button>
            <Button onClick={join} disabled={joining || !joinProgramId || !joinPartnerTypeId}>{joining ? 'Joining…' : 'Join'}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}