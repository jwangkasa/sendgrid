'use client';

import { useState, useCallback, useMemo } from 'react';
import useSWR from 'swr';
import {
  ScanSearchIcon, AlertTriangleIcon, CheckCircleIcon,
  TableIcon, RowsIcon, ChevronDownIcon, ChevronRightIcon,
  ArrowUpDownIcon, ClockIcon, TrendingUpIcon, TrendingDownIcon,
} from 'lucide-react';

// ─── Types ────────────────────────────────────────────────────────────────────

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

interface SnapshotRun {
  runId:      string;
  startedAt:  string;
  tableCount: number;
  totalRows:  number;
}

interface SnapshotResponse {
  db:          string;
  runId:       string | null;
  profiles:    TableProfile[];
  profiledAt:  string | null;
  runs:        SnapshotRun[];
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

function fmt(n: number): string { return n.toLocaleString(); }

function pctBar(pct: number, color: string) {
  return (
    <div className="w-full bg-gray-100 rounded-full h-1.5 mt-0.5">
      <div className={`h-1.5 rounded-full ${color}`} style={{ width: `${Math.min(pct, 100)}%` }} />
    </div>
  );
}

function Delta({ curr, prev, unit = '' }: { curr: number; prev: number | undefined; unit?: string }) {
  if (prev === undefined || curr === prev) return null;
  const diff = curr - prev;
  const up   = diff > 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs ml-1 ${up ? 'text-green-600' : 'text-red-500'}`}>
      {up ? <TrendingUpIcon size={10} /> : <TrendingDownIcon size={10} />}
      {up ? '+' : ''}{fmt(diff)}{unit}
    </span>
  );
}

// ─── Run selector ─────────────────────────────────────────────────────────────

function RunSelector({
  runs, activeRunId, onChange,
}: {
  runs: SnapshotRun[];
  activeRunId: string | null;
  onChange: (runId: string | null) => void;
}) {
  if (runs.length === 0) return null;
  return (
    <div className="flex items-center gap-2">
      <ClockIcon size={13} className="text-gray-400 shrink-0" />
      <select
        value={activeRunId ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white max-w-xs"
      >
        {runs.map((r, i) => (
          <option key={r.runId} value={r.runId}>
            {i === 0 ? '● ' : '○ '}
            {new Date(r.startedAt).toLocaleString()} — {fmt(r.totalRows)} rows
            {i === 0 ? ' (latest)' : ''}
          </option>
        ))}
      </select>
      <span className="text-xs text-gray-400">{runs.length} run{runs.length !== 1 ? 's' : ''}</span>
    </div>
  );
}

// ─── Summary KPI cards ────────────────────────────────────────────────────────

function SummaryBar({
  profiles, prevProfiles,
}: {
  profiles: TableProfile[];
  prevProfiles?: TableProfile[];
}) {
  const totalRows   = profiles.reduce((s, p) => s + p.rowCount, 0);
  const totalCols   = profiles.reduce((s, p) => s + p.colCount, 0);
  const badTables   = profiles.filter((p) => healthScore(p) === 'bad').length;
  const warnTables  = profiles.filter((p) => healthScore(p) === 'warn').length;
  const goodTables  = profiles.filter((p) => healthScore(p) === 'good').length;
  const emptyTables = profiles.filter((p) => p.rowCount === 0).length;
  const dupePkTbls  = profiles.filter((p) => p.dupePkCount > 0).length;

  const prev = prevProfiles ? {
    totalRows:   prevProfiles.reduce((s, p) => s + p.rowCount, 0),
    totalCols:   prevProfiles.reduce((s, p) => s + p.colCount, 0),
    badTables:   prevProfiles.filter((p) => healthScore(p) === 'bad').length,
    goodTables:  prevProfiles.filter((p) => healthScore(p) === 'good').length,
    emptyTables: prevProfiles.filter((p) => p.rowCount === 0).length,
    dupePkTbls:  prevProfiles.filter((p) => p.dupePkCount > 0).length,
  } : undefined;

  const cards = [
    { label: 'Tables',        value: fmt(profiles.length), icon: <TableIcon size={16} />,        color: 'text-brand-600',  delta: undefined },
    { label: 'Total Rows',    value: fmt(totalRows),        icon: <RowsIcon size={16} />,         color: 'text-brand-600',  delta: prev ? { curr: totalRows,   prev: prev.totalRows }   : undefined },
    { label: 'Total Columns', value: fmt(totalCols),        icon: <ArrowUpDownIcon size={16} />,  color: 'text-brand-600',  delta: prev ? { curr: totalCols,   prev: prev.totalCols }   : undefined },
    { label: 'Healthy',       value: fmt(goodTables),       icon: <CheckCircleIcon size={16} />,  color: 'text-green-600',  delta: prev ? { curr: goodTables,  prev: prev.goodTables }  : undefined },
    { label: 'Warnings',      value: fmt(warnTables),       icon: <AlertTriangleIcon size={16} />, color: 'text-amber-500', delta: undefined },
    { label: 'Issues',        value: fmt(badTables),        icon: <AlertTriangleIcon size={16} />, color: 'text-red-500',   delta: prev ? { curr: badTables,   prev: prev.badTables }   : undefined },
    { label: 'Empty Tables',  value: fmt(emptyTables),      icon: <TableIcon size={16} />,        color: emptyTables > 0 ? 'text-amber-500' : 'text-gray-400', delta: prev ? { curr: emptyTables, prev: prev.emptyTables } : undefined },
    { label: 'Dupe PKs',      value: fmt(dupePkTbls),       icon: <AlertTriangleIcon size={16} />, color: dupePkTbls > 0 ? 'text-red-500' : 'text-gray-400',   delta: prev ? { curr: dupePkTbls,  prev: prev.dupePkTbls }  : undefined },
  ];

  return (
    <div className="grid grid-cols-4 xl:grid-cols-8 gap-3 mb-5">
      {cards.map((c) => (
        <div key={c.label} className="bg-white border border-gray-200 rounded-lg p-3">
          <div className={`flex items-center gap-1.5 ${c.color} mb-1`}>
            {c.icon}
            <span className="text-xs text-gray-500">{c.label}</span>
          </div>
          <div className="flex items-baseline">
            <span className="text-xl font-bold text-gray-800">{c.value}</span>
            {c.delta && <Delta curr={c.delta.curr} prev={c.delta.prev} />}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Anomaly summary list ─────────────────────────────────────────────────────

function AnomalyList({
  profiles, prevProfiles,
}: {
  profiles: TableProfile[];
  prevProfiles?: TableProfile[];
}) {
  const prevMap = useMemo(() => {
    const m: Record<string, TableProfile> = {};
    for (const p of prevProfiles ?? []) m[p.tableName] = p;
    return m;
  }, [prevProfiles]);

  const flagged = profiles
    .filter((p) => p.anomalies.length > 0)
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
          const prev  = prevMap[p.tableName];
          const prevAnomalies = new Set(prev?.anomalies ?? []);
          const newAnomalies  = p.anomalies.filter((a) => !prevAnomalies.has(a));
          const fixedAnomalies = [...prevAnomalies].filter((a) => !p.anomalies.includes(a));
          return (
            <div key={p.tableName} className="flex items-start gap-3 px-4 py-2.5">
              <span className={`mt-0.5 shrink-0 ${score === 'bad' ? 'text-red-500' : 'text-amber-400'}`}>
                <AlertTriangleIcon size={14} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-gray-800">{p.tableName}</span>
                  <span className="text-xs text-gray-400">{fmt(p.rowCount)} rows</span>
                  {prev && <Delta curr={p.rowCount} prev={prev.rowCount} />}
                </div>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {p.anomalies.map((a) => (
                    <span key={a} className={`px-1.5 py-0.5 rounded text-xs ${
                      newAnomalies.includes(a)
                        ? 'bg-red-200 text-red-800 ring-1 ring-red-400'
                        : a.includes('duplicate') || a.includes('all null') || a.includes('no primary')
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-700'
                    }`}>
                      {newAnomalies.includes(a) ? '🆕 ' : ''}{a}
                    </span>
                  ))}
                  {fixedAnomalies.map((a) => (
                    <span key={a} className="px-1.5 py-0.5 rounded text-xs bg-green-100 text-green-700 line-through">
                      ✓ {a}
                    </span>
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

// ─── Domain rollup ────────────────────────────────────────────────────────────

function DomainRollup({
  profiles, prevProfiles,
}: {
  profiles: TableProfile[];
  prevProfiles?: TableProfile[];
}) {
  const prevMap: Record<string, number> = {};
  for (const p of prevProfiles ?? []) prevMap[p.tableName] = p.rowCount;

  const byDomain: Record<string, TableProfile[]> = {};
  for (const p of profiles) (byDomain[p.domain] ??= []).push(p);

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
              <th className="text-right px-3 py-2 font-semibold text-gray-600">Δ Rows</th>
              <th className="text-right px-3 py-2 font-semibold text-gray-600">Empty</th>
              <th className="text-right px-3 py-2 font-semibold text-gray-600">Issues</th>
              <th className="px-3 py-2 font-semibold text-gray-600">Health</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {Object.entries(byDomain)
              .sort(([, a], [, b]) => b.reduce((s, p) => s + p.rowCount, 0) - a.reduce((s, p) => s + p.rowCount, 0))
              .map(([domain, dProfiles]) => {
                const totalRows  = dProfiles.reduce((s, p) => s + p.rowCount, 0);
                const prevTotal  = prevProfiles
                  ? dProfiles.reduce((s, p) => s + (prevMap[p.tableName] ?? p.rowCount), 0)
                  : undefined;
                const emptyCount = dProfiles.filter((p) => p.rowCount === 0).length;
                const issueCount = dProfiles.filter((p) => p.anomalies.length > 0).length;
                const goodCount  = dProfiles.length - issueCount;
                const healthPct  = Math.round((goodCount / dProfiles.length) * 100);
                const rowDelta   = prevTotal !== undefined ? totalRows - prevTotal : 0;
                return (
                  <tr key={domain} className="hover:bg-gray-50">
                    <td className="px-3 py-2 font-medium text-gray-700 capitalize">{domain.replace('_', ' ')}</td>
                    <td className="px-3 py-2 text-right text-gray-600">{dProfiles.length}</td>
                    <td className="px-3 py-2 text-right text-gray-600">{fmt(totalRows)}</td>
                    <td className={`px-3 py-2 text-right text-xs ${rowDelta > 0 ? 'text-green-600' : rowDelta < 0 ? 'text-red-500' : 'text-gray-300'}`}>
                      {prevProfiles ? (rowDelta === 0 ? '—' : (rowDelta > 0 ? '+' : '') + fmt(rowDelta)) : '—'}
                    </td>
                    <td className={`px-3 py-2 text-right ${emptyCount > 0 ? 'text-amber-600' : 'text-gray-400'}`}>{emptyCount || '—'}</td>
                    <td className={`px-3 py-2 text-right ${issueCount > 0 ? 'text-red-500' : 'text-gray-400'}`}>{issueCount || '—'}</td>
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

// ─── Full table list ──────────────────────────────────────────────────────────

function TableProfileRow({ p, prev, expanded, onToggle }: {
  p: TableProfile;
  prev?: TableProfile;
  expanded: boolean;
  onToggle: () => void;
}) {
  const score = healthScore(p);
  const avgNullPct = p.columns.length > 0
    ? Math.round(p.columns.reduce((s, c) => s + c.nullPct, 0) / p.columns.length * 10) / 10
    : 0;

  return (
    <>
      <tr className={`hover:bg-gray-50 cursor-pointer ${expanded ? 'bg-brand-50' : ''}`} onClick={onToggle}>
        <td className="px-3 py-2">
          {expanded ? <ChevronDownIcon size={12} className="text-gray-400" /> : <ChevronRightIcon size={12} className="text-gray-400" />}
        </td>
        <td className="px-3 py-2 font-mono font-medium text-gray-800 text-xs">
          <span className={`inline-block w-1.5 h-1.5 rounded-full mr-2 ${score === 'good' ? 'bg-green-500' : score === 'warn' ? 'bg-amber-400' : 'bg-red-500'}`} />
          {p.tableName}
        </td>
        <td className="px-3 py-2 text-right text-xs text-gray-600">
          {fmt(p.rowCount)}
          {prev && <Delta curr={p.rowCount} prev={prev.rowCount} />}
        </td>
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
                  {p.columns.map((col) => {
                    const prevCol = prev?.columns.find((c) => c.name === col.name);
                    return (
                      <tr key={col.name} className="hover:bg-white">
                        <td className="py-1 font-mono text-gray-800">
                          {col.key === 'PRI' && <span className="mr-1 text-yellow-500">🔑</span>}
                          {col.name}
                        </td>
                        <td className="py-1 font-mono text-purple-700">{col.type}</td>
                        <td className={`py-1 text-right ${col.nullPct >= 80 ? 'text-red-500 font-medium' : col.nullPct > 0 ? 'text-amber-600' : 'text-gray-400'}`}>
                          {col.nullPct > 0 ? `${col.nullPct}%` : '—'}
                          {prevCol && <Delta curr={col.nullPct} prev={prevCol.nullPct} unit="%" />}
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function TableList({
  profiles, prevMap,
}: {
  profiles: TableProfile[];
  prevMap: Record<string, TableProfile>;
}) {
  const [expandedTable, setExpandedTable] = useState<string | null>(null);
  const [sortKey, setSortKey]             = useState<'rowCount' | 'anomalies' | 'nullPct'>('rowCount');
  const [filterAnomaly, setFilterAnomaly] = useState(false);

  const sorted = useMemo(() => {
    const list = filterAnomaly ? profiles.filter((p) => p.anomalies.length > 0) : [...profiles];
    if (sortKey === 'rowCount')  list.sort((a, b) => b.rowCount - a.rowCount);
    if (sortKey === 'anomalies') list.sort((a, b) => b.anomalies.length - a.anomalies.length);
    if (sortKey === 'nullPct')   list.sort((a, b) => {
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
            <input type="checkbox" checked={filterAnomaly} onChange={(e) => setFilterAnomaly(e.target.checked)} className="rounded" />
            Anomalies only
          </label>
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value as typeof sortKey)} className="text-xs border border-gray-200 rounded px-2 py-1 bg-white">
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
                prev={prevMap[p.tableName]}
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
  const [profiling,    setProfiling]    = useState(false);
  const [profileMsg,   setProfileMsg]   = useState<string | null>(null);
  const [activeRunId,  setActiveRunId]  = useState<string | null>(null);  // null = latest

  const db = process.env.NEXT_PUBLIC_PMA_DEFAULT_DB ?? 'heapi';

  // Always fetch latest (for runs list + cache)
  const latestUrl = idToken ? `/api/hatchdb/snapshot?db=${db}` : null;
  const { data: latestData, mutate } = useSWR<SnapshotResponse>(
    latestUrl ? [latestUrl, idToken!] : null,
    ([url, tok]: [string, string]) => fetcher(url, tok)
  );

  // Fetch specific historical run when selected
  const histUrl = activeRunId && idToken
    ? `/api/hatchdb/snapshot?db=${db}&runId=${activeRunId}`
    : null;
  const { data: histData } = useSWR<SnapshotResponse>(
    histUrl ? [histUrl, idToken!] : null,
    ([url, tok]: [string, string]) => fetcher(url, tok)
  );

  // The profiles we display
  const displayData   = activeRunId ? histData : latestData;
  const runs          = latestData?.runs ?? [];
  const profiles      = displayData?.profiles ?? [];

  // Find the previous run to compute deltas
  const prevRunId = useMemo(() => {
    if (!displayData?.runId || runs.length < 2) return null;
    const idx = runs.findIndex((r) => r.runId === displayData.runId);
    return idx >= 0 && idx < runs.length - 1 ? runs[idx + 1].runId : null;
  }, [runs, displayData?.runId]);

  const prevUrl = prevRunId && idToken ? `/api/hatchdb/snapshot?db=${db}&runId=${prevRunId}` : null;
  const { data: prevData } = useSWR<SnapshotResponse>(
    prevUrl ? [prevUrl, idToken!] : null,
    ([url, tok]: [string, string]) => fetcher(url, tok)
  );

  const prevProfiles = prevData?.profiles;
  const prevMap      = useMemo(() => {
    const m: Record<string, TableProfile> = {};
    for (const p of prevProfiles ?? []) m[p.tableName] = p;
    return m;
  }, [prevProfiles]);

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
      const result = await res.json() as { tableCount?: number; runId?: string; error?: string };
      if (result.error) throw new Error(result.error);
      setProfileMsg(`Profiled ${result.tableCount ?? 0} tables · run ${result.runId?.slice(0, 8)}…`);
      setActiveRunId(null); // switch to latest
      await mutate();
    } catch (err) {
      setProfileMsg((err as Error).message);
    } finally {
      setProfiling(false);
    }
  }, [idToken, db, mutate]);

  const isLatest   = !activeRunId || activeRunId === runs[0]?.runId;
  const displayRun = runs.find((r) => r.runId === (activeRunId ?? runs[0]?.runId));

  return (
    <div className="p-5 overflow-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-800">Data Snapshot</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            {displayRun
              ? `Run ${displayRun.runId.slice(0, 8)}… · ${new Date(displayRun.startedAt).toLocaleString()} · ${fmt(displayRun.totalRows)} rows`
              : 'No snapshot yet — click Run Profile to generate one.'}
            {prevRunId && <span className="ml-1 text-gray-300">· comparing to previous run</span>}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {runs.length > 0 && (
            <RunSelector
              runs={runs}
              activeRunId={activeRunId ?? runs[0]?.runId ?? null}
              onChange={(id) => setActiveRunId(id === runs[0]?.runId ? null : id)}
            />
          )}
          <button
            onClick={handleProfile}
            disabled={profiling}
            className="flex items-center gap-2 px-3 py-2 text-sm bg-brand-600 text-white rounded-lg hover:bg-brand-700 disabled:opacity-50"
          >
            <ScanSearchIcon size={14} className={profiling ? 'animate-pulse' : ''} />
            {profiling ? 'Profiling…' : 'Run Profile'}
          </button>
        </div>
      </div>

      {!isLatest && (
        <div className="text-xs bg-amber-50 text-amber-700 border border-amber-200 rounded-lg px-4 py-2 mb-4">
          Viewing historical run from {displayRun ? new Date(displayRun.startedAt).toLocaleString() : ''}. Deltas shown against the immediately preceding run.
        </div>
      )}

      {profileMsg && (
        <div className={`text-xs px-4 py-2 rounded-lg mb-4 ${
          profileMsg.startsWith('Profiled') ? 'bg-green-50 text-green-700'
            : profileMsg.startsWith('Profiling') ? 'bg-blue-50 text-blue-700'
            : 'bg-red-50 text-red-700'
        }`}>
          {profileMsg}
        </div>
      )}

      {profiles.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400">
          <ScanSearchIcon size={40} className="mb-3 text-gray-300" />
          <p className="text-sm">Run a profile to see your data snapshot</p>
          <p className="text-xs mt-1">Every run is kept as an audit record — compare any two runs side-by-side</p>
        </div>
      ) : (
        <>
          <SummaryBar profiles={profiles} prevProfiles={prevProfiles} />
          <AnomalyList profiles={profiles} prevProfiles={prevProfiles} />
          <DomainRollup profiles={profiles} prevProfiles={prevProfiles} />
          <TableList profiles={profiles} prevMap={prevMap} />
        </>
      )}
    </div>
  );
}
