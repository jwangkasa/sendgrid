'use client';

import { useState, useCallback, useMemo } from 'react';
import useSWR from 'swr';
import {
  ScanSearchIcon, AlertTriangleIcon, CheckCircleIcon,
  TableIcon, RowsIcon, ChevronDownIcon, ChevronRightIcon,
  ArrowUpDownIcon,
} from 'lucide-react';

// ─── Types (mirror server types) ─────────────────────────────────────────────

interface ColProfile {
  name:          string;
  type:          string;
  key:           string;
  nullCount:     number;
  nullPct:       number;
  distinctCount: number | null;
  minVal:        string | null;
  maxVal:        string | null;
  anomalies:     string[];
}

interface TableProfile {
  tableName:    string;
  domain:       string;
  rowCount:     number;
  colCount:     number;
  dupePkCount:  number;
  staleCount:   number;
  emptyStrCols: string[];
  columns:      ColProfile[];
  anomalies:    string[];
  profiledAt:   string;
}

interface SnapshotResponse {
  db:          string;
  profiles:    TableProfile[];
  profiledAt:  string | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const fetcher = (url: string, token: string) =>
  fetch(url, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());

function healthScore(p: TableProfile): 'good' | 'warn' | 'bad' {
  if (p.anomalies.length === 0) return 'good';
  const serious = p.anomalies.some((a) =>
    a.includes('duplicate PK') || a.includes('no primary key') || a.includes('all null')
  );
  return serious ? 'bad' : 'warn';
}

function fmt(n: number): string {
  return n.toLocaleString();
}

function pctBar(pct: number, color: string) {
  return (
    <div className="w-full bg-gray-100 rounded-full h-1.5 mt-0.5">
      <div
        className={`h-1.5 rounded-full ${color}`}
        style={{ width: `${Math.min(pct, 100)}%` }}
      />
    </div>
  );
}

// ─── Summary KPI cards ────────────────────────────────────────────────────────

function SummaryBar({ profiles }: { profiles: TableProfile[] }) {
  const totalRows    = profiles.reduce((s, p) => s + p.rowCount, 0);
  const totalCols    = profiles.reduce((s, p) => s + p.colCount, 0);
  const badTables    = profiles.filter((p) => healthScore(p) === 'bad').length;
  const warnTables   = profiles.filter((p) => healthScore(p) === 'warn').length;
  const goodTables   = profiles.filter((p) => healthScore(p) === 'good').length;
  const emptyTables  = profiles.filter((p) => p.rowCount === 0).length;
  const dupePkTbls   = profiles.filter((p) => p.dupePkCount > 0).length;

  const cards = [
    { label: 'Tables',        value: fmt(profiles.length), icon: <TableIcon size={16} />,   color: 'text-brand-600' },
    { label: 'Total Rows',    value: fmt(totalRows),        icon: <RowsIcon size={16} />,    color: 'text-brand-600' },
    { label: 'Total Columns', value: fmt(totalCols),        icon: <ArrowUpDownIcon size={16} />, color: 'text-brand-600' },
    { label: 'Healthy',       value: fmt(goodTables),       icon: <CheckCircleIcon size={16} />, color: 'text-green-600' },
    { label: 'Warnings',      value: fmt(warnTables),       icon: <AlertTriangleIcon size={16} />, color: 'text-amber-500' },
    { label: 'Issues',        value: fmt(badTables),        icon: <AlertTriangleIcon size={16} />, color: 'text-red-500' },
    { label: 'Empty Tables',  value: fmt(emptyTables),      icon: <TableIcon size={16} />,   color: emptyTables > 0 ? 'text-amber-500' : 'text-gray-400' },
    { label: 'Dupe PKs',      value: fmt(dupePkTbls),       icon: <AlertTriangleIcon size={16} />, color: dupePkTbls > 0 ? 'text-red-500' : 'text-gray-400' },
  ];

  return (
    <div className="grid grid-cols-4 xl:grid-cols-8 gap-3 mb-5">
      {cards.map((c) => (
        <div key={c.label} className="bg-white border border-gray-200 rounded-lg p-3">
          <div className={`flex items-center gap-1.5 ${c.color} mb-1`}>
            {c.icon}
            <span className="text-xs text-gray-500">{c.label}</span>
          </div>
          <div className="text-xl font-bold text-gray-800">{c.value}</div>
        </div>
      ))}
    </div>
  );
}

// ─── Anomaly summary list ─────────────────────────────────────────────────────

function AnomalyList({ profiles }: { profiles: TableProfile[] }) {
  const flagged = profiles.filter((p) => p.anomalies.length > 0)
    .sort((a, b) => (healthScore(b) === 'bad' ? 1 : -1) - (healthScore(a) === 'bad' ? 1 : -1));

  if (flagged.length === 0) {
    return (
      <div className="flex items-center gap-2 text-sm text-green-600 bg-green-50 rounded-lg px-4 py-3 mb-5">
        <CheckCircleIcon size={16} />
        No anomalies detected across all tables.
      </div>
    );
  }

  return (
    <div className="mb-5">
      <h3 className="text-sm font-semibold text-gray-700 mb-2">
        Data Anomalies <span className="ml-1 text-xs font-normal text-gray-400">({flagged.length} tables)</span>
      </h3>
      <div className="bg-white border border-gray-200 rounded-lg divide-y divide-gray-100 overflow-hidden">
        {flagged.map((p) => {
          const score = healthScore(p);
          return (
            <div key={p.tableName} className="flex items-start gap-3 px-4 py-2.5">
              <span className={`mt-0.5 shrink-0 ${score === 'bad' ? 'text-red-500' : 'text-amber-400'}`}>
                <AlertTriangleIcon size={14} />
              </span>
              <div className="flex-1 min-w-0">
                <span className="font-mono text-xs font-semibold text-gray-800">{p.tableName}</span>
                <span className="ml-2 text-xs text-gray-400">{fmt(p.rowCount)} rows</span>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {p.anomalies.map((a) => (
                    <span key={a} className={`px-1.5 py-0.5 rounded text-xs ${
                      a.includes('duplicate') || a.includes('all null') || a.includes('no primary')
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-700'
                    }`}>{a}</span>
                  ))}
                </div>
              </div>
              <span className="text-xs text-gray-400 shrink-0">{p.colCount} cols</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Per-domain completeness heat strip ───────────────────────────────────────

function DomainRollup({ profiles }: { profiles: TableProfile[] }) {
  const byDomain: Record<string, TableProfile[]> = {};
  for (const p of profiles) {
    (byDomain[p.domain] ??= []).push(p);
  }

  return (
    <div className="mb-5">
      <h3 className="text-sm font-semibold text-gray-700 mb-2">Domain Overview</h3>
      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="text-left px-3 py-2 font-semibold text-gray-600">Domain</th>
              <th className="text-right px-3 py-2 font-semibold text-gray-600">Tables</th>
              <th className="text-right px-3 py-2 font-semibold text-gray-600">Total Rows</th>
              <th className="text-right px-3 py-2 font-semibold text-gray-600">Empty</th>
              <th className="text-right px-3 py-2 font-semibold text-gray-600">Issues</th>
              <th className="px-3 py-2 font-semibold text-gray-600">Health</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {Object.entries(byDomain)
              .sort(([, a], [, b]) => b.reduce((s, p) => s + p.rowCount, 0) - a.reduce((s, p) => s + p.rowCount, 0))
              .map(([domain, dProfiles]) => {
                const totalRows = dProfiles.reduce((s, p) => s + p.rowCount, 0);
                const emptyCount = dProfiles.filter((p) => p.rowCount === 0).length;
                const issueCount = dProfiles.filter((p) => p.anomalies.length > 0).length;
                const goodCount  = dProfiles.length - issueCount;
                const healthPct  = Math.round((goodCount / dProfiles.length) * 100);
                return (
                  <tr key={domain} className="hover:bg-gray-50">
                    <td className="px-3 py-2 font-medium text-gray-700 capitalize">{domain.replace('_', ' ')}</td>
                    <td className="px-3 py-2 text-right text-gray-600">{dProfiles.length}</td>
                    <td className="px-3 py-2 text-right text-gray-600">{fmt(totalRows)}</td>
                    <td className={`px-3 py-2 text-right ${emptyCount > 0 ? 'text-amber-600' : 'text-gray-400'}`}>
                      {emptyCount || '—'}
                    </td>
                    <td className={`px-3 py-2 text-right ${issueCount > 0 ? 'text-red-500' : 'text-gray-400'}`}>
                      {issueCount || '—'}
                    </td>
                    <td className="px-3 py-2 w-32">
                      <div className="flex items-center gap-2">
                        <div className="flex-1">{pctBar(healthPct, healthPct === 100 ? 'bg-green-500' : healthPct >= 70 ? 'bg-amber-400' : 'bg-red-400')}</div>
                        <span className="text-gray-500 w-8 text-right">{healthPct}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Full table list with column null heatmap ─────────────────────────────────

function TableProfileRow({ p, expanded, onToggle }: {
  p: TableProfile;
  expanded: boolean;
  onToggle: () => void;
}) {
  const score = healthScore(p);
  const avgNullPct = p.columns.length > 0
    ? Math.round(p.columns.reduce((s, c) => s + c.nullPct, 0) / p.columns.length * 10) / 10
    : 0;

  return (
    <>
      <tr
        className={`hover:bg-gray-50 cursor-pointer ${expanded ? 'bg-brand-50' : ''}`}
        onClick={onToggle}
      >
        <td className="px-3 py-2">
          {expanded ? <ChevronDownIcon size={12} className="text-gray-400" /> : <ChevronRightIcon size={12} className="text-gray-400" />}
        </td>
        <td className="px-3 py-2 font-mono font-medium text-gray-800 text-xs">
          <span className={`inline-block w-1.5 h-1.5 rounded-full mr-2 ${
            score === 'good' ? 'bg-green-500' : score === 'warn' ? 'bg-amber-400' : 'bg-red-500'
          }`} />
          {p.tableName}
        </td>
        <td className="px-3 py-2 text-right text-xs text-gray-600">{fmt(p.rowCount)}</td>
        <td className="px-3 py-2 text-right text-xs text-gray-600">{p.colCount}</td>
        <td className="px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5">
            <div className="w-20">{pctBar(avgNullPct, avgNullPct > 30 ? 'bg-amber-400' : 'bg-brand-500')}</div>
            <span className="text-gray-500">{avgNullPct}%</span>
          </div>
        </td>
        <td className="px-3 py-2 text-xs">
          {p.anomalies.length === 0
            ? <span className="text-green-600 text-xs">✓</span>
            : <div className="flex flex-wrap gap-1">
                {p.anomalies.slice(0, 2).map((a) => (
                  <span key={a} className="px-1.5 py-0.5 bg-red-50 text-red-600 rounded text-xs">{a}</span>
                ))}
                {p.anomalies.length > 2 && <span className="text-gray-400 text-xs">+{p.anomalies.length - 2}</span>}
              </div>
          }
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={6} className="px-0 py-0 bg-gray-50 border-b border-gray-200">
            <div className="px-6 py-3">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-gray-500 border-b border-gray-200">
                    <th className="text-left pb-1.5 font-semibold">Column</th>
                    <th className="text-left pb-1.5 font-semibold">Type</th>
                    <th className="text-right pb-1.5 font-semibold">Null %</th>
                    <th className="pb-1.5 w-24">Null bar</th>
                    <th className="text-left pb-1.5 font-semibold">Min</th>
                    <th className="text-left pb-1.5 font-semibold">Max</th>
                    <th className="text-left pb-1.5 font-semibold">Flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {p.columns.map((col) => (
                    <tr key={col.name} className="hover:bg-white">
                      <td className="py-1 font-mono text-gray-800">
                        {col.key === 'PRI' && <span className="mr-1 text-yellow-500">🔑</span>}
                        {col.name}
                      </td>
                      <td className="py-1 font-mono text-purple-700">{col.type}</td>
                      <td className={`py-1 text-right ${col.nullPct >= 80 ? 'text-red-500 font-medium' : col.nullPct > 0 ? 'text-amber-600' : 'text-gray-400'}`}>
                        {col.nullPct > 0 ? `${col.nullPct}%` : '—'}
                      </td>
                      <td className="py-1 pr-3">
                        {pctBar(col.nullPct, col.nullPct >= 80 ? 'bg-red-400' : col.nullPct > 0 ? 'bg-amber-300' : 'bg-transparent')}
                      </td>
                      <td className="py-1 text-gray-500 font-mono max-w-[120px] truncate">{col.minVal ?? '—'}</td>
                      <td className="py-1 text-gray-500 font-mono max-w-[120px] truncate">{col.maxVal ?? '—'}</td>
                      <td className="py-1">
                        {col.anomalies.map((a) => (
                          <span key={a} className="mr-1 px-1 py-0.5 bg-amber-100 text-amber-700 rounded text-xs">{a}</span>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function TableList({ profiles }: { profiles: TableProfile[] }) {
  const [expandedTable, setExpandedTable] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<'rowCount' | 'anomalies' | 'nullPct'>('rowCount');
  const [filterAnomaly, setFilterAnomaly] = useState(false);

  const sorted = useMemo(() => {
    const list = filterAnomaly ? profiles.filter((p) => p.anomalies.length > 0) : [...profiles];
    if (sortKey === 'rowCount')   list.sort((a, b) => b.rowCount - a.rowCount);
    if (sortKey === 'anomalies')  list.sort((a, b) => b.anomalies.length - a.anomalies.length);
    if (sortKey === 'nullPct')    list.sort((a, b) => {
      const avgA = a.columns.length > 0 ? a.columns.reduce((s, c) => s + c.nullPct, 0) / a.columns.length : 0;
      const avgB = b.columns.length > 0 ? b.columns.reduce((s, c) => s + c.nullPct, 0) / b.columns.length : 0;
      return avgB - avgA;
    });
    return list;
  }, [profiles, sortKey, filterAnomaly]);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-semibold text-gray-700">All Tables</h3>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
            <input
              type="checkbox"
              checked={filterAnomaly}
              onChange={(e) => setFilterAnomaly(e.target.checked)}
              className="rounded"
            />
            Anomalies only
          </label>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as typeof sortKey)}
            className="text-xs border border-gray-200 rounded px-2 py-1 bg-white"
          >
            <option value="rowCount">Sort: Row Count</option>
            <option value="anomalies">Sort: Anomalies</option>
            <option value="nullPct">Sort: Null %</option>
          </select>
        </div>
      </div>
      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="w-6 px-3 py-2" />
              <th className="text-left px-3 py-2 font-semibold text-gray-600">Table</th>
              <th className="text-right px-3 py-2 font-semibold text-gray-600">Rows</th>
              <th className="text-right px-3 py-2 font-semibold text-gray-600">Cols</th>
              <th className="px-3 py-2 font-semibold text-gray-600">Avg Null %</th>
              <th className="px-3 py-2 font-semibold text-gray-600">Anomalies</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {sorted.map((p) => (
              <TableProfileRow
                key={p.tableName}
                p={p}
                expanded={expandedTable === p.tableName}
                onToggle={() => setExpandedTable(expandedTable === p.tableName ? null : p.tableName)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function SnapshotDashboard({ idToken }: { idToken: string | null }) {
  const [profiling,   setProfiling]   = useState(false);
  const [profileMsg,  setProfileMsg]  = useState<string | null>(null);

  const db = process.env.NEXT_PUBLIC_PMA_DEFAULT_DB ?? 'heapi';

  const { data, mutate } = useSWR<SnapshotResponse>(
    idToken ? [`/api/hatchdb/snapshot?db=${db}`, idToken] : null,
    ([url, tok]: [string, string]) => fetcher(url, tok)
  );

  const handleProfile = useCallback(async () => {
    if (!idToken) return;
    setProfiling(true);
    setProfileMsg('Profiling all tables — this may take a few minutes…');
    try {
      const res = await fetch('/api/hatchdb/snapshot', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body:    JSON.stringify({ db }),
      });
      const result = await res.json() as { tableCount?: number; error?: string };
      if (result.error) throw new Error(result.error);
      setProfileMsg(`Profiled ${result.tableCount ?? 0} tables successfully.`);
      await mutate();
    } catch (err) {
      setProfileMsg((err as Error).message);
    } finally {
      setProfiling(false);
    }
  }, [idToken, db, mutate]);

  const profiles = data?.profiles ?? [];

  return (
    <div className="p-5 overflow-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-base font-semibold text-gray-800">Data Snapshot</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            {data?.profiledAt
              ? `Last profiled: ${new Date(data.profiledAt).toLocaleString()}`
              : 'No snapshot yet — click Run Profile to generate one.'}
          </p>
        </div>
        <button
          onClick={handleProfile}
          disabled={profiling}
          className="flex items-center gap-2 px-3 py-2 text-sm bg-brand-600 text-white rounded-lg hover:bg-brand-700 disabled:opacity-50"
        >
          <ScanSearchIcon size={14} className={profiling ? 'animate-pulse' : ''} />
          {profiling ? 'Profiling…' : 'Run Profile'}
        </button>
      </div>

      {profileMsg && (
        <div className={`text-xs px-4 py-2 rounded-lg mb-4 ${
          profileMsg.startsWith('Profiled')
            ? 'bg-green-50 text-green-700'
            : profileMsg.startsWith('Profiling')
              ? 'bg-blue-50 text-blue-700'
              : 'bg-red-50 text-red-700'
        }`}>
          {profileMsg}
        </div>
      )}

      {profiles.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400">
          <ScanSearchIcon size={40} className="mb-3 text-gray-300" />
          <p className="text-sm">Run a profile to see your data snapshot</p>
          <p className="text-xs mt-1">Checks row counts, null rates, duplicate PKs, stale records, and more</p>
        </div>
      ) : (
        <>
          <SummaryBar profiles={profiles} />
          <AnomalyList profiles={profiles} />
          <DomainRollup profiles={profiles} />
          <TableList profiles={profiles} />
        </>
      )}
    </div>
  );
}
