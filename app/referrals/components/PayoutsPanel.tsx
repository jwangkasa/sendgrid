'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiSend, PayoutBatch } from './api';
import { Button, StatusBadge, inputCls } from './ui';
import { DownloadIcon, RefreshCwIcon } from 'lucide-react';

interface PayoutsResponse { batches: PayoutBatch[] }

export function PayoutsPanel({ token }: { token: string }) {
  const [batches, setBatches] = useState<PayoutBatch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [exporting, setExporting] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const data = await apiGet<PayoutsResponse>('/api/referrals/payouts', token);
      setBatches(data.batches);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load payouts');
    } finally {
      setBusy(false);
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  const createBatch = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiSend('/api/referrals/payouts', token, 'POST', { note: note || undefined });
      setNote('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const transition = async (id: string, action: 'approve' | 'pay') => {
    setBusy(true);
    setError(null);
    try {
      await apiSend(`/api/referrals/payouts/${id}`, token, 'PATCH', { action });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async (batchId?: string) => {
    setExporting(true);
    setError(null);
    try {
      const url = `/api/referrals/payouts/export${batchId ? `?batchId=${batchId}` : ''}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `payouts${batchId ? '-' + batchId.slice(0, 8) : ''}.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

      <div className="flex items-center gap-2 flex-wrap">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Batch note (optional)"
          className={inputCls + ' !w-64'}
        />
        <Button onClick={createBatch} disabled={busy}>+ Create payout batch</Button>
        <Button variant="secondary" onClick={() => exportCsv()} disabled={exporting}>
          <DownloadIcon className="w-3.5 h-3.5" /> Export all
        </Button>
        <Button variant="ghost" small onClick={() => void load()}><RefreshCwIcon className="w-3.5 h-3.5" /></Button>
      </div>
      <p className="text-[11px] text-gray-400">Batches are built from approved commissions (cash only — credits are tracked separately).</p>

      <div className="flex flex-col gap-3">
        {busy && batches.length === 0 ? (
          <div className="panel p-8 text-center text-gray-400 text-sm">Loading…</div>
        ) : batches.length === 0 ? (
          <div className="panel p-8 text-center text-gray-400 text-sm">No payout batches yet. Convert + approve commissions first.</div>
        ) : (
          batches.map((b) => (
            <div key={b.id} className={`panel p-4 ${expanded === b.id ? 'border-brand-300' : ''}`}>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs text-gray-400">{b.id.slice(0, 8)}</span>
                  <StatusBadge status={b.status} />
                  <span className="text-sm font-bold text-gray-900">{b.currency} {Number(b.total).toFixed(2)}</span>
                  <span className="text-xs text-gray-400">{b.lines.length} lines</span>
                  <span className="text-xs text-gray-400">{new Date(b.createdAt).toLocaleString()}</span>
                </div>
                <div className="flex gap-1.5">
                  {b.status === 'draft' && <Button small onClick={() => transition(b.id, 'approve')}>Approve</Button>}
                  {b.status === 'approved' && <Button small onClick={() => transition(b.id, 'pay')}>Mark paid</Button>}
                  <Button small variant="secondary" onClick={() => exportCsv(b.id)} disabled={exporting}><DownloadIcon className="w-3 h-3" /></Button>
                  <Button small variant="ghost" onClick={() => setExpanded(expanded === b.id ? null : b.id)}>{expanded === b.id ? 'Hide' : 'Lines'}</Button>
                </div>
              </div>
              {b.note && <p className="text-xs text-gray-500 mt-1">{b.note}</p>}
              {expanded === b.id && (
                <div className="mt-3 border-t border-gray-100 pt-2">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-gray-400 text-[10px] uppercase tracking-wider">
                        <th className="py-1">Ledger</th><th className="py-1">Referrer</th><th className="py-1">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {b.lines.map((l) => (
                        <tr key={l.ledgerId}>
                          <td className="py-1 font-mono text-gray-500">{l.ledgerId.slice(0, 8)}</td>
                          <td className="py-1 text-gray-700">{l.referrerId.slice(0, 8)}</td>
                          <td className="py-1 font-semibold text-gray-900">{l.currency} {Number(l.amount).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}