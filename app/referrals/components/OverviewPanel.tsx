'use client';

import { useEffect, useState } from 'react';
import { apiGet } from './api';
import { OverviewFlowPanel } from './OverviewFlowPanel';

interface StatsResponse {
  stats: Record<string, number | string>;
}

export function OverviewPanel({ token, onGo }: { token: string; onGo: (tab: string) => void }) {
  const [stats, setStats] = useState<Record<string, number | string> | null>(null);
  const [byStatus, setByStatus] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    apiGet<StatsResponse>('/api/referrals/stats', token)
      .then((d) => {
        setStats(d.stats);
        try {
          setByStatus(JSON.parse(String(d.stats.byStatus)));
        } catch { setByStatus({}); }
      })
      .catch((e) => setError(e.message));
  }, [token]);

  const cards = stats
    ? [
        { label: 'Total Submissions', value: Number(stats.total), tab: 'referrals' },
        { label: 'Acceptance Rate', value: `${stats.acceptRate}%`, tab: 'referrals' },
        { label: 'Duplicate Rate', value: `${stats.duplicateRate}%`, tab: 'referrals' },
        { label: 'Conversion Rate', value: `${stats.conversionRate}%`, tab: 'referrals' },
        { label: 'Pending Payouts', value: `${Number(stats.pendingPayout).toLocaleString(undefined, { minimumFractionDigits: 2 })}`, sub: 'SGD (pending + approved)', tab: 'payouts' },
        { label: 'Referrers', value: Number(stats.referrerCount), tab: 'referrers' },
      ]
    : [];

  return (
    <div className="flex flex-col gap-4">
      {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {cards.map((c) => (
          <button
            key={c.label}
            onClick={() => onGo(c.tab)}
            className="panel p-4 text-left hover:border-brand-300 transition-colors flex flex-col gap-1"
          >
            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-widest">{c.label}</p>
            <p className="text-2xl font-bold text-gray-900 tabular-nums">{c.value}</p>
            {c.sub && <p className="text-[11px] text-gray-400">{c.sub}</p>}
          </button>
        ))}
      </div>

      <div className="panel p-5">
        <h3 className="text-xs font-bold text-gray-900 uppercase tracking-widest mb-3">Submissions by status</h3>
        {Object.keys(byStatus).length === 0 ? (
          <p className="text-sm text-gray-400">No referrals yet. Create a program, onboard a referrer, then share a link.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {Object.entries(byStatus).map(([status, count]) => (
              <span key={status} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-gray-200 bg-gray-50">
                <span className={`capitalize text-xs font-semibold text-gray-600`}>{status.replace(/_/g, ' ')}</span>
                <span className="text-sm font-bold text-gray-900">{count}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      <OverviewFlowPanel token={token} />
    </div>
  );
}