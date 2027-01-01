'use client';

import { useState, useCallback } from 'react';
import useSWR from 'swr';
import { RefreshCwIcon, TableIcon, ChevronRightIcon, ChevronDownIcon, DatabaseIcon, ArchiveIcon, HistoryIcon } from 'lucide-react';
import PreviewModal from './PreviewModal';

interface ColDef { name: string; type: string; nullable: string; key: string }
interface TableMeta {
  tableName: string;
  domain:    string;
  rowCount:  number | null;
  syncedAt:  string | null;
  columns:   ColDef[];
}
interface DomainGroup { id: string; label: string; emoji: string; tables: TableMeta[] }
interface SchemaResponse {
  db:            string;
  domains:       DomainGroup[];
  uncategorized: TableMeta[];
  lastSyncedAt:  string | null;
}
interface BackupRun {
  backupId: string;
  backupAt: string | null;
  rowCount: number;
}
interface BackupsResponse {
  db:   string;
  runs: BackupRun[];
}
interface SyncProgress {
  phase: string;
  table: string;
  done:  number;
  total: number;
  rowsBackedUp?: number;
}

const fetcher = (url: string, token: string) =>
  fetch(url, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());

async function readSseStream(
  res: Response,
  onProgress: (p: SyncProgress) => void,
): Promise<{ done: Record<string, unknown>; error?: string }> {
  const reader  = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  const parseLines = (chunk: string): { done: Record<string, unknown> } | { error: string } | null => {
    const lines = chunk.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      try {
        const evt = JSON.parse(line.slice(6)) as Record<string, unknown>;
        if (evt.type === 'progress') {
          onProgress({
            phase:        String(evt.phase ?? ''),
            table:        String(evt.table ?? ''),
            done:         Number(evt.done  ?? 0),
            total:        Number(evt.total ?? 0),
            rowsBackedUp: evt.rowsBackedUp !== undefined ? Number(evt.rowsBackedUp) : undefined,
          });
        } else if (evt.type === 'done') {
          return { done: evt };
        } else if (evt.type === 'error') {
          return { error: String(evt.message ?? 'Unknown error') };
        }
      } catch {
        // malformed line — skip
      }
    }
    return null;
  };

  while (true) {
    const { done, value } = await reader.read();
    // Flush remaining buffer on stream close before checking for done event
    const flushed = done ? parseLines(buf + '\n') : parseLines(decoder.decode(value, { stream: true }));
    if (flushed) {
      if ('error' in flushed) return { done: {}, error: flushed.error };
      return flushed;
    }
    if (done) break;
  }
  return { done: {}, error: 'Stream ended without a done event' };
}

export default function SchemaExplorer({ idToken }: { idToken: string | null }) {
  const [selectedTable,     setSelectedTable]     = useState<TableMeta | null>(null);
  const [openDomains,       setOpenDomains]       = useState<Set<string>>(new Set(['vendors', 'events']));
  const [syncing,           setSyncing]           = useState(false);
  const [backingUp,         setBackingUp]         = useState(false);
  const [syncMsg,           setSyncMsg]           = useState<string | null>(null);
  const [progress,          setProgress]          = useState<SyncProgress | null>(null);
  const [previewTable,      setPreviewTable]      = useState<TableMeta | null>(null);
  const [showBackupHistory, setShowBackupHistory] = useState(false);

  const db = process.env.NEXT_PUBLIC_PMA_DEFAULT_DB ?? 'heapi';

  const { data: schema, mutate: refreshSchema } = useSWR<SchemaResponse>(
    idToken ? [`/api/hatchdb/schema?db=${db}`, idToken] : null,
    ([url, tok]: [string, string]) => fetcher(url, tok)
  );

  const { data: backups, mutate: refreshBackups } = useSWR<BackupsResponse>(
    idToken && showBackupHistory ? [`/api/hatchdb/backups?db=${db}&limit=20`, idToken] : null,
    ([url, tok]: [string, string]) => fetcher(url, tok)
  );

  const handleSyncSchema = useCallback(async () => {
    if (!idToken) return;
    setSyncing(true);
    setSyncMsg(null);
    setProgress(null);
    try {
      const res = await fetch('/api/hatchdb/sync', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body:    JSON.stringify({ db }),
      });
      const { done, error } = await readSseStream(res, setProgress);
      if (error) throw new Error(error);
      setSyncMsg(`Synced ${Number(done.tableCount ?? 0)} tables`);
      await refreshSchema();
    } catch (err) {
      setSyncMsg((err as Error).message);
    } finally {
      setSyncing(false);
      setProgress(null);
    }
  }, [idToken, db, refreshSchema]);

  const handleBackupData = useCallback(async () => {
    if (!idToken) return;
    setBackingUp(true);
    setSyncMsg(null);
    setProgress(null);
    try {
      const res = await fetch('/api/hatchdb/sync', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body:    JSON.stringify({ db, backup: true }),
      });
      const { done, error } = await readSseStream(res, setProgress);
      if (error) throw new Error(error);
      const id = done.backupId ? String(done.backupId).slice(0, 8) + '…' : '';
      setSyncMsg(
        `Backed up ${Number(done.tableCount ?? 0)} tables · ${Number(done.rowsBackedUp ?? 0).toLocaleString()} rows · ID: ${id}`
      );
      await refreshSchema();
      await refreshBackups();
    } catch (err) {
      setSyncMsg((err as Error).message);
    } finally {
      setBackingUp(false);
      setProgress(null);
    }
  }, [idToken, db, refreshSchema, refreshBackups]);

  const toggleDomain = (id: string) => {
    setOpenDomains((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allDomains = schema
    ? [...schema.domains, ...(schema.uncategorized.length > 0
        ? [{ id: 'other', label: 'Other', emoji: '📦', tables: schema.uncategorized }]
        : [])]
    : [];

  const isBusy = syncing || backingUp;
  const pct    = progress ? Math.round((progress.done / Math.max(progress.total, 1)) * 100) : 0;

  return (
    <div className="flex gap-0 h-full min-h-[600px]">
      {/* ── Left sidebar: domain / table tree ── */}
      <div className="w-72 shrink-0 border-r border-gray-200 bg-white flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
            <DatabaseIcon size={15} />
            <span className="font-mono text-xs text-brand-600 bg-brand-50 px-2 py-0.5 rounded">{db}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleSyncSchema}
              disabled={isBusy}
              title="Sync schema from MySQL"
              className="flex items-center gap-1 px-2 py-1 text-xs bg-white border border-gray-300 text-gray-700 rounded hover:bg-gray-50 disabled:opacity-50"
            >
              <RefreshCwIcon size={11} className={syncing ? 'animate-spin' : ''} />
              Schema
            </button>
            <button
              onClick={handleBackupData}
              disabled={isBusy}
              title="Backup all data to HANA"
              className="flex items-center gap-1 px-2 py-1 text-xs bg-brand-600 text-white rounded hover:bg-brand-700 disabled:opacity-50"
            >
              <ArchiveIcon size={11} className={backingUp ? 'animate-pulse' : ''} />
              Backup
            </button>
          </div>
        </div>

        {/* Progress bar */}
        {progress && (
          <div className="px-4 py-2 bg-blue-50 border-b border-blue-100">
            <div className="flex items-center justify-between text-xs text-blue-700 mb-1">
              <span className="font-mono truncate max-w-[140px]" title={progress.table}>{progress.table}</span>
              <span className="shrink-0 ml-2 tabular-nums">
                {progress.done}/{progress.total}
                {progress.rowsBackedUp !== undefined && (
                  <span className="text-blue-500 ml-1">· {progress.rowsBackedUp.toLocaleString()} rows</span>
                )}
              </span>
            </div>
            <div className="h-1.5 bg-blue-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 rounded-full transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {!progress && syncMsg && (
          <div className={`text-xs px-4 py-1.5 leading-relaxed ${
            syncMsg.startsWith('Backed up') || syncMsg.startsWith('Synced')
              ? 'bg-green-50 text-green-700'
              : 'bg-red-50 text-red-700'
          }`}>
            {syncMsg}
          </div>
        )}

        {schema?.lastSyncedAt && (
          <div className="text-xs text-gray-400 px-4 py-1">
            Last synced: {new Date(schema.lastSyncedAt).toLocaleString()}
          </div>
        )}

        {/* Domain tree */}
        <div className="flex-1 overflow-y-auto py-1">
          {allDomains.map((domain) => (
            <div key={domain.id}>
              <button
                onClick={() => toggleDomain(domain.id)}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50 uppercase tracking-wide"
              >
                {openDomains.has(domain.id)
                  ? <ChevronDownIcon size={12} />
                  : <ChevronRightIcon size={12} />}
                <span>{domain.emoji} {domain.label}</span>
                <span className="ml-auto text-gray-400 font-normal">{domain.tables.length}</span>
              </button>

              {openDomains.has(domain.id) && domain.tables.map((t) => (
                <button
                  key={t.tableName}
                  onClick={() => { setSelectedTable(t); }}
                  className={`w-full flex items-center gap-2 pl-7 pr-3 py-1 text-xs text-left hover:bg-gray-100 ${
                    selectedTable?.tableName === t.tableName
                      ? 'bg-brand-50 text-brand-700 font-medium'
                      : 'text-gray-700'
                  }`}
                >
                  <TableIcon size={11} className="text-gray-400 shrink-0" />
                  <span className="truncate font-mono">{t.tableName}</span>
                  {t.rowCount != null && (
                    <span className="ml-auto text-gray-400 shrink-0">{t.rowCount.toLocaleString()}</span>
                  )}
                </button>
              ))}
            </div>
          ))}

          {!schema && (
            <div className="text-center text-gray-400 text-xs py-8">
              Loading schema…
            </div>
          )}
        </div>

        {/* Backup History toggle */}
        <div className="border-t border-gray-200">
          <button
            onClick={() => setShowBackupHistory((v) => !v)}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 uppercase tracking-wide"
          >
            {showBackupHistory ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
            <HistoryIcon size={12} />
            Backup History
          </button>

          {showBackupHistory && (
            <div className="pb-2 max-h-48 overflow-y-auto">
              {!backups ? (
                <div className="text-center text-gray-400 text-xs py-3">Loading…</div>
              ) : backups.runs.length === 0 ? (
                <div className="text-center text-gray-400 text-xs py-3">No backups yet</div>
              ) : (
                backups.runs.map((run) => (
                  <div key={run.backupId} className="px-4 py-1.5 hover:bg-gray-50">
                    <div className="text-xs font-mono text-gray-700 truncate">
                      {run.backupId.slice(0, 8)}…
                    </div>
                    <div className="text-xs text-gray-400 flex items-center justify-between mt-0.5">
                      <span>{run.backupAt ? new Date(run.backupAt).toLocaleString() : '—'}</span>
                      <span>{run.rowCount.toLocaleString()} rows</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Right panel: table detail ── */}
      <div className="flex-1 flex flex-col bg-gray-50 overflow-auto">
        {selectedTable ? (
          <div className="p-5">
            {/* Table header */}
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold font-mono text-gray-800">{selectedTable.tableName}</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  {selectedTable.columns.length} columns
                  {selectedTable.rowCount != null && ` · ~${selectedTable.rowCount.toLocaleString()} rows`}
                </p>
              </div>
              <button
                onClick={() => setPreviewTable(selectedTable)}
                className="text-xs px-3 py-1.5 bg-brand-600 text-white rounded-lg hover:bg-brand-700"
              >
                Preview Data
              </button>
            </div>

            {/* Column definitions */}
            <div className="rounded-lg border border-gray-200 overflow-hidden bg-white mb-5">
              <table className="w-full text-xs">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold text-gray-600">#</th>
                    <th className="text-left px-3 py-2 font-semibold text-gray-600">Column</th>
                    <th className="text-left px-3 py-2 font-semibold text-gray-600">Type</th>
                    <th className="text-left px-3 py-2 font-semibold text-gray-600">Nullable</th>
                    <th className="text-left px-3 py-2 font-semibold text-gray-600">Key</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {selectedTable.columns.map((col, i) => (
                    <tr key={col.name} className="hover:bg-gray-50">
                      <td className="px-3 py-1.5 text-gray-400">{i + 1}</td>
                      <td className="px-3 py-1.5 font-mono font-medium text-gray-800">
                        {col.key === 'PRI' && <span className="text-yellow-500 mr-1" title="Primary key">🔑</span>}
                        {col.name}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-purple-700">{col.type}</td>
                      <td className="px-3 py-1.5 text-gray-500">{col.nullable}</td>
                      <td className="px-3 py-1.5">
                        {col.key === 'PRI' && <span className="px-1.5 py-0.5 bg-yellow-100 text-yellow-700 rounded text-xs">PK</span>}
                        {col.key === 'MUL' && <span className="px-1.5 py-0.5 bg-blue-100 text-blue-700 rounded text-xs">FK</span>}
                        {col.key === 'UNI' && <span className="px-1.5 py-0.5 bg-green-100 text-green-700 rounded text-xs">UNI</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-gray-400">
            <TableIcon size={36} className="mb-3 text-gray-300" />
            <p className="text-sm">Select a table to view its schema</p>
            <p className="text-xs mt-1">Use Sync to fetch the latest schema from MySQL</p>
          </div>
        )}
      </div>

      {/* ── Preview modal ── */}
      {previewTable && idToken && (
        <PreviewModal
          db={db}
          table={previewTable.tableName}
          rowCount={previewTable.rowCount}
          idToken={idToken}
          onClose={() => setPreviewTable(null)}
        />
      )}
    </div>
  );
}
