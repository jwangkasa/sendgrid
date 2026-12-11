'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiSend, ReferralAdminRow } from './api';
import { Button, Field, Modal, StatusBadge, inputCls } from './ui';
import { SearchIcon, RefreshCwIcon } from 'lucide-react';

const PAGE_SIZE = 25;

interface ListResponse {
  referrals: ReferralAdminRow[];
  total: number;
  page: number;
  pageCount: number;
}

export function ReferralsPanel({ token, reviewOnly }: { token: string; reviewOnly?: boolean }) {
  const [rows, setRows] = useState<ReferralAdminRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [status, setStatus] = useState(reviewOnly ? 'under_review' : '');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adjust, setAdjust] = useState<ReferralAdminRow | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustCurrency, setAdjustCurrency] = useState('SGD');
  const [adjustNote, setAdjustNote] = useState('');
  const [rejectTarget, setRejectTarget] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    const p = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (status) p.set('status', status);
    if (search.trim()) p.set('search', search.trim());
    try {
      const data = await apiGet<ListResponse>(`/api/referrals?${p.toString()}`, token);
      setRows(data.referrals);
      setTotal(data.total);
      setPageCount(data.pageCount);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load referrals');
    } finally {
      setBusy(false);
    }
  }, [token, page, status, search]);

  useEffect(() => { void load(); }, [load]);

  const act = async (id: string, action: string, body: Record<string, unknown> = {}) => {
    setBusy(true);
    setError(null);
    try {
      await apiSend(`/api/referrals/${id}`, token, 'PATCH', { action, ...body });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const saveAdjust = async () => {
    if (!adjust) return;
    const amount = parseFloat(adjustAmount);
    if (Number.isNaN(amount) || amount < 0) return;
    await act(adjust.ID, 'adjust_reward', { rewardAmount: amount, currency: adjustCurrency, note: adjustNote || undefined });
    setAdjust(null);
  };

  const showActions = (r: ReferralAdminRow) => {
    switch (r.STATUS) {
      case 'submitted':
      case 'under_review':
        return (
          <div className="flex gap-1.5 flex-wrap">
            <Button small onClick={() => act(r.ID, 'accept')}>Accept</Button>
            <Button small variant="danger" onClick={() => { setRejectTarget(r.ID); setRejectReason(''); }}>Reject</Button>
          </div>
        );
      case 'accepted':
        return (
          <div className="flex gap-1.5 flex-wrap">
            <Button small onClick={() => act(r.ID, 'convert')}>Convert</Button>
            <Button small variant="secondary" onClick={() => act(r.ID, 'extend')}>Extend</Button>
            <Button small variant="secondary" onClick={() => { setAdjust(r); setAdjustAmount(String(r.REWARD_AMOUNT ?? '')); setAdjustCurrency(r.CURRENCY ?? 'SGD'); setAdjustNote(''); }}>Adjust $</Button>
            <Button small variant="ghost" onClick={() => act(r.ID, 'dispute')}>Dispute</Button>
            <Button small variant="danger" onClick={() => { setRejectTarget(r.ID); setRejectReason(''); }}>Reject</Button>
          </div>
        );
      case 'converted':
        return (
          <div className="flex gap-1.5">
            <Button small onClick={() => act(r.ID, 'approve_commission')}>Approve commission</Button>
            <Button small variant="ghost" onClick={() => act(r.ID, 'dispute')}>Dispute</Button>
          </div>
        );
      case 'commission_pending':
        return <Button small onClick={() => act(r.ID, 'mark_paid')}>Mark paid</Button>;
      case 'disputed':
        return (
          <div className="flex gap-1.5">
            <Button small onClick={() => act(r.ID, 'resolve_dispute')}>Resolve → accepted</Button>
            <Button small variant="danger" onClick={() => { setRejectTarget(r.ID); setRejectReason(''); }}>Reject</Button>
          </div>
        );
      default:
        return null;
    }
  };

  const rejectModalOpen = rejectTarget !== null;

  return (
    <div className="flex flex-col gap-3">
      {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

      <div className="flex items-center gap-2 flex-wrap">
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={inputCls + ' !w-auto'}>
          <option value="">All statuses</option>
          <option value="submitted">Submitted</option>
          <option value="under_review">Under review</option>
          <option value="accepted">Accepted</option>
          <option value="converted">Converted</option>
          <option value="commission_pending">Commission pending</option>
          <option value="paid">Paid</option>
          <option value="rejected">Rejected</option>
          <option value="duplicate">Duplicate</option>
          <option value="disputed">Disputed</option>
          <option value="expired">Expired</option>
        </select>
        <div className="relative flex-1 min-w-[220px]">
          <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setPage(1)}
            placeholder="Search name, company, email…"
            className={inputCls + ' pl-9'}
          />
        </div>
        <Button variant="secondary" small onClick={() => setPage(1)}><RefreshCwIcon className="w-3.5 h-3.5" /></Button>
      </div>

      <div className="panel overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase tracking-wider text-[10px]">
              <th className="px-3 py-2.5 font-semibold">Referred</th>
              <th className="px-3 py-2.5 font-semibold">Program / Referrer</th>
              <th className="px-3 py-2.5 font-semibold">Target</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5 font-semibold">Reward</th>
              <th className="px-3 py-2.5 font-semibold">Created</th>
              <th className="px-3 py-2.5 font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {busy && rows.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-gray-400">Loading…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-gray-400">No referrals found.</td></tr>
            ) : (
              rows.map((r) => (
                <tr key={r.ID} className="border-b border-gray-100 hover:bg-gray-50/60">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-gray-900">{r.FULL_NAME}</div>
                    {r.COMPANY && <div className="text-gray-500">{r.COMPANY}</div>}
                    {r.DUPLICATE_OF && <div className="text-orange-600 text-[10px]">dup of {r.DUPLICATE_OF.slice(0, 8)}</div>}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="text-gray-700">{r.PROGRAM_NAME}</div>
                    <div className="text-gray-400">{r.REFERRER_NAME || '—'}</div>
                  </td>
                  <td className="px-3 py-2.5 text-gray-600">{r.TARGET_TYPE ?? '—'}</td>
                  <td className="px-3 py-2.5"><StatusBadge status={r.STATUS} /></td>
                  <td className="px-3 py-2.5 text-gray-700">
                    {r.REWARD_AMOUNT != null ? `${r.CURRENCY} ${Number(r.REWARD_AMOUNT).toFixed(2)} (${r.REWARD_TYPE ?? 'cash'})` : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-gray-500">{new Date(r.CREATED_AT).toLocaleDateString()}</td>
                  <td className="px-3 py-2.5">{showActions(r)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>{total} referral{total === 1 ? '' : 's'} · page {page} of {pageCount}</span>
        <div className="flex gap-2">
          <Button variant="secondary" small disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
          <Button variant="secondary" small disabled={page >= pageCount} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      </div>

      {/* Adjust reward */}
      <Modal open={adjust !== null} onClose={() => setAdjust(null)} title={`Adjust reward — ${adjust?.FULL_NAME ?? ''}`}>
        <div className="flex flex-col gap-3">
          <Field label="Reward amount">
            <input type="number" step="0.01" min="0" value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Currency">
            <select value={adjustCurrency} onChange={(e) => setAdjustCurrency(e.target.value)} className={inputCls}>
              <option value="SGD">SGD</option>
              <option value="USD">USD</option>
              <option value="MYR">MYR</option>
            </select>
          </Field>
          <Field label="Note (optional)">
            <input value={adjustNote} onChange={(e) => setAdjustNote(e.target.value)} className={inputCls} placeholder="Reason for override…" />
          </Field>
          <div className="flex justify-end gap-2 mt-1">
            <Button variant="secondary" onClick={() => setAdjust(null)}>Cancel</Button>
            <Button onClick={saveAdjust} disabled={Number.isNaN(parseFloat(adjustAmount)) || parseFloat(adjustAmount) < 0}>Save</Button>
          </div>
        </div>
      </Modal>

      {/* Reject with reason */}
      <Modal open={rejectModalOpen} onClose={() => setRejectTarget(null)} title="Reject referral">
        <div className="flex flex-col gap-3">
          <Field label="Reason">
            <select
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className={inputCls}
            >
              <option value="">Select a reason…</option>
              <option value="INVALID_DATA">Invalid data</option>
              <option value="NO_CONSENT">No consent</option>
              <option value="FRAUD_SUSPECTED">Fraud suspected</option>
              <option value="OUT_OF_PROGRAM_SCOPE">Out of program scope</option>
              <option value="OTHER">Other</option>
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={!rejectReason || rejectTarget === null}
              onClick={() => {
                if (rejectTarget) {
                  void act(rejectTarget, 'reject', { reason: rejectReason });
                  setRejectTarget(null);
                }
              }}
            >
              Reject
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}