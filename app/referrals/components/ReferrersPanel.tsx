'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiSend, ProgramAdmin, ReferrerAdmin, ReferrerLink, TypeRow } from './api';
import { Button, Field, Modal, StatusBadge, inputCls } from './ui';
import { Link2Icon, MailIcon, RefreshCwIcon, ShieldOffIcon, ShieldIcon } from 'lucide-react';

interface ReferrersResponse { referrers: ReferrerAdmin[] }
interface TypesResponse { partnerTypes: TypeRow[]; targetTypes: TypeRow[]; rewardTypes: TypeRow[] }
interface ProgramsResponse { programs: ProgramAdmin[] }

export function ReferrersPanel({ token }: { token: string }) {
  const [referrers, setReferrers] = useState<ReferrerAdmin[]>([]);
  const [programs, setPrograms] = useState<ProgramAdmin[]>([]);
  const [partnerTypes, setPartnerTypes] = useState<TypeRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [blockTarget, setBlockTarget] = useState<ReferrerAdmin | null>(null);
  // add-form
  const [fName, setFName] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fCompany, setFCompany] = useState('');
  const [fProgram, setFProgram] = useState('');
  const [fPartnerType, setFParterType] = useState('');
  // block-form
  const [blockReason, setBlockReason] = useState('');
  const [blockExpiry, setBlockExpiry] = useState('');
  const [shareTarget, setShareTarget] = useState<ReferrerAdmin | null>(null);
  const [shareQr, setShareQr] = useState<Record<string, string>>({});
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [linkMsg, setLinkMsg] = useState<Record<string, string>>({});
  const [busyLink, setBusyLink] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const [r, t, p] = await Promise.all([
        apiGet<ReferrersResponse>('/api/referrals/referrers', token),
        apiGet<TypesResponse>('/api/referrals/types', token),
        apiGet<ProgramsResponse>('/api/referrals/programs', token),
      ]);
      setReferrers(r.referrers);
      setPartnerTypes(t.partnerTypes);
      setPrograms(p.programs);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setBusy(false);
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  const post = async (url: string, body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiSend<{ ok: boolean; code?: string }>(url, token, 'POST', body);
      return res;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const patch = async (url: string, body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiSend<{ ok: boolean; code?: string }>(url, token, 'PATCH', body);
      return res;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const addReferrer = async () => {
    if (!fName.trim() || !fEmail.trim() || !fProgram || !fPartnerType) return;
    const res = await post('/api/referrals/referrers', {
      fullName: fName.trim(), email: fEmail.trim(), company: fCompany.trim() || undefined,
      programId: fProgram, partnerTypeId: fPartnerType,
    });
    if (res) { setAddOpen(false); setFName(''); setFEmail(''); setFCompany(''); setFParterType(''); setFProgram(''); await load(); }
  };

  const doBlock = async () => {
    if (!blockTarget) return;
    const res = await patch(`/api/referrals/referrers/${blockTarget.ID}`, {
      action: blockTarget.STATUS === 'blocked' ? 'unblock' : 'block',
      reason: blockReason || undefined,
      expiresAt: blockExpiry || null,
    });
    if (res) { setBlockTarget(null); setBlockReason(''); setBlockExpiry(''); await load(); }
  };

  const regenerateLink = async (link: ReferrerLink) => {
    if (!shareTarget) return;
    setBusyLink(link.id);
    setLinkMsg({});
    let res: { ok?: boolean; code?: string; message?: string } | null = null;
    try {
      res = await apiSend<{ ok: boolean; code?: string }>(`/api/referrals/referrers/${shareTarget.ID}`, token, 'PATCH', {
        action: 'regenerate', programId: link.programId,
      });
    } catch (e) {
      res = { ok: false, message: e instanceof Error ? e.message : 'Failed' };
    }
    if (res?.ok && res.code) {
      const base = (process.env.NEXT_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '');
      const newUrl = `${base}/r/${res.code}`;
      setShareTarget((cur) => (cur
        ? { ...cur, links: cur.links?.map((l) => (l.id === link.id ? { ...l, code: res!.code!, url: newUrl } : l)) }
        : cur));
      try {
        const QRCode = (await import('qrcode')).default;
        const qr = await QRCode.toDataURL(canonicalUrl(newUrl), { width: 240, margin: 1 });
        setShareQr((m) => ({ ...m, [link.id]: qr }));
      } catch { /* QR optional */ }
      setLinkMsg({ [link.id]: 'Regenerated ✓' });
      void load();
    } else {
      setLinkMsg({ [link.id]: res?.message ?? 'Could not regenerate — this link may already have referrals.' });
    }
    setBusyLink(null);
  };

  const sendInvite = async (link: ReferrerLink) => {
    if (!shareTarget) return;
    setBusyLink(link.id);
    setLinkMsg({});
    try {
      const res = await apiSend<{ ok: boolean; sentTo?: string }>(`/api/referrals/referrers/${shareTarget.ID}/resend-invite`, token, 'POST', { programId: link.programId });
      setLinkMsg({ [link.id]: res.sentTo ? `Email sent ✓ (${res.sentTo})` : 'Email sent ✓' });
    } catch (e) {
      setLinkMsg({ [link.id]: e instanceof Error ? e.message : 'Email failed' });
    }
    setBusyLink(null);
  };

  const openShare = async (r: ReferrerAdmin) => {
    setShareTarget(r);
    setShareQr({});
    setCopiedLink(null);
    setLinkMsg({});
    if (r.links?.length) {
      const QRCode = (await import('qrcode')).default;
      const map: Record<string, string> = {};
      for (const l of r.links) {
        try { map[l.id] = await QRCode.toDataURL(l.url, { width: 240, margin: 1 }); } catch { /* QR optional */ }
      }
      setShareQr(map);
    }
  };

  const copyLink = (url: string, id: string) => {
    navigator.clipboard.writeText(url).then(() => { setCopiedLink(id); setTimeout(() => setCopiedLink(null), 1500); }).catch(() => {});
  };

  /** Never show a localhost link to a referrer — canonical base wins. */
  const canonicalUrl = (u: string): string => {
    if (/^https?:\/\/localhost/.test(u)) {
      const base = (process.env.NEXT_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '');
      return `${base}${u.replace(/^https?:\/\/[^/]+/, '')}`;
    }
    return u;
  };

  return (
    <div className="flex flex-col gap-3">
      {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

      <div className="flex justify-end">
        <Button onClick={() => setAddOpen(true)}>+ Add referrer</Button>
      </div>

      <div className="panel overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase tracking-wider text-[10px]">
              <th className="px-3 py-2.5 font-semibold">Referrer</th>
              <th className="px-3 py-2.5 font-semibold">Contact</th>
              <th className="px-3 py-2.5 font-semibold">Source</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5 font-semibold">Programs</th>
              <th className="px-3 py-2.5 font-semibold">Refs</th>
              <th className="px-3 py-2.5 font-semibold">Joined</th>
              <th className="px-3 py-2.5 font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {busy && referrers.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-gray-400">Loading…</td></tr>
            ) : referrers.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-gray-400">No referrers yet.</td></tr>
            ) : (
              referrers.map((r) => (
                <tr key={r.ID} className="border-b border-gray-100 hover:bg-gray-50/60">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-gray-900">{r.FULL_NAME}</div>
                    {r.COMPANY && <div className="text-gray-500">{r.COMPANY}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-gray-600">{r.EMAIL}{r.PHONE ? <div className="text-gray-400">{r.PHONE}</div> : null}</td>
                  <td className="px-3 py-2.5 capitalize text-gray-500">{r.SOURCE}</td>
                  <td className="px-3 py-2.5">
                    <StatusBadge status={r.STATUS} />
                    {r.BLOCK_REASON && <div className="text-[10px] text-red-500 mt-0.5">{r.BLOCK_REASON}</div>}
                    {r.BLOCK_EXPIRES_AT && <div className="text-[10px] text-gray-400">until {new Date(r.BLOCK_EXPIRES_AT).toLocaleDateString()}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-gray-700">{r.PROGRAMS}</td>
                  <td className="px-3 py-2.5 text-gray-700">{r.REFERRALS}</td>
                  <td className="px-3 py-2.5 text-gray-500">{new Date(r.CREATED_AT).toLocaleDateString()}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex gap-1.5 flex-wrap">
                      <Button small variant="secondary" onClick={() => void openShare(r)} title="View code, email it or regenerate">
                        <Link2Icon className="w-3 h-3 text-gray-400" /> New code
                      </Button>
                      <Button small variant={r.STATUS === 'blocked' ? 'secondary' : 'danger'} onClick={() => { setBlockTarget(r); setBlockReason(''); setBlockExpiry(''); }}>
                        {r.STATUS === 'blocked' ? <><ShieldIcon className="w-3 h-3" /> Unblock</> : <><ShieldOffIcon className="w-3 h-3" /> Block</>}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add referrer */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add referrer (internal)">
        <div className="flex flex-col gap-3">
          <Field label="Full name"><input value={fName} onChange={(e) => setFName(e.target.value)} className={inputCls} /></Field>
          <Field label="Email"><input type="email" value={fEmail} onChange={(e) => setFEmail(e.target.value)} className={inputCls} /></Field>
          <Field label="Company (optional)"><input value={fCompany} onChange={(e) => setFCompany(e.target.value)} className={inputCls} /></Field>
          <Field label="Program">
            <select value={fProgram} onChange={(e) => setFProgram(e.target.value)} className={inputCls}>
              <option value="">Select…</option>
              {programs.filter((p) => p.STATUS === 'active').map((p) => <option key={p.ID} value={p.ID}>{p.NAME}</option>)}
            </select>
          </Field>
          <Field label="Partner type">
            <select value={fPartnerType} onChange={(e) => setFParterType(e.target.value)} className={inputCls}>
              <option value="">Select…</option>
              {partnerTypes.filter((t) => t.ACTIVE === 1).map((t) => <option key={t.ID} value={t.ID}>{t.NAME}</option>)}
            </select>
          </Field>
          <div className="flex justify-end gap-2 mt-1">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button onClick={addReferrer} disabled={!fName.trim() || !fEmail.trim() || !fProgram || !fPartnerType}>Create</Button>
          </div>
        </div>
      </Modal>

      {/* Block / unblock */}
      <Modal open={blockTarget !== null} onClose={() => setBlockTarget(null)} title={blockTarget?.STATUS === 'blocked' ? 'Unblock referrer' : `Block — ${blockTarget?.FULL_NAME ?? ''}`}>
        {blockTarget?.STATUS !== 'blocked' && (
          <div className="flex flex-col gap-3">
            <Field label="Reason (required)">
              <input value={blockReason} onChange={(e) => setBlockReason(e.target.value)} className={inputCls} placeholder="e.g. fraud suspected, spamming…" />
            </Field>
            <Field label="Block until (optional)">
              <input type="datetime-local" value={blockExpiry} onChange={(e) => setBlockExpiry(e.target.value)} className={inputCls} />
            </Field>
          </div>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <Button variant="secondary" onClick={() => setBlockTarget(null)}>Cancel</Button>
          <Button variant="danger" disabled={blockTarget?.STATUS !== 'blocked' && !blockReason.trim()} onClick={doBlock}>
            {blockTarget?.STATUS === 'blocked' ? 'Unblock' : 'Block'}
          </Button>
        </div>
      </Modal>

      {/* Referral code pop-up: existing code/URL + QR, send by email, regenerate */}
      <Modal open={shareTarget !== null} onClose={() => setShareTarget(null)} title={`Referral code — ${shareTarget?.FULL_NAME ?? ''}`} wide>
        <div className="flex flex-col gap-4">
          {(shareTarget?.links?.length ?? 0) === 0 ? (
            <p className="text-sm text-gray-500">No referral links yet for this referrer.</p>
          ) : (
            shareTarget?.links?.map((l) => (
              <div key={l.id} className="border border-gray-200 rounded-xl p-4 flex flex-col sm:flex-row items-center gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={shareQr[l.id] ?? ''}
                  alt={`QR — ${l.programName}`}
                  className="w-24 h-24 rounded-lg border border-gray-100 bg-white shrink-0"
                />
                <div className="min-w-0 flex-1 text-center sm:text-left">
                  <div className="flex items-center justify-center sm:justify-between gap-2 flex-wrap">
                    <span className="text-xs font-bold text-gray-900 uppercase tracking-wider">{l.programName}</span>
                    <span className="font-mono text-sm font-bold text-brand-700 tracking-widest">{l.code}</span>
                  </div>
                  <p className="text-xs text-gray-500 font-mono break-all mt-1">{canonicalUrl(l.url)}</p>
                  <div className="mt-2 flex justify-center sm:justify-start gap-1.5 flex-wrap">
                    <Button small variant="secondary" onClick={() => copyLink(canonicalUrl(l.url), l.id)}>
                      {copiedLink === l.id ? 'Copied!' : 'Copy link'}
                    </Button>
                    <Button small variant="secondary" disabled={busyLink === l.id} onClick={() => void sendInvite(l)} title="Email the link + QR to the referrer">
                      <MailIcon className="w-3 h-3 text-gray-400" /> {busyLink === l.id ? 'Sending…' : 'Send by email'}
                    </Button>
                    <Button small variant="secondary" disabled={busyLink === l.id} onClick={() => void regenerateLink(l)} title="Generate a new code (only if no referrals yet)">
                      <RefreshCwIcon className="w-3 h-3 text-gray-400" /> {busyLink === l.id ? 'Working…' : 'Regenerate'}
                    </Button>
                  </div>
                  {linkMsg[l.id] && (
                    <p className={`mt-2 text-[11px] font-medium ${linkMsg[l.id].startsWith('Email sent') || linkMsg[l.id].startsWith('Regenerated') ? 'text-green-600' : 'text-red-600'}`}>
                      {linkMsg[l.id]}
                    </p>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}