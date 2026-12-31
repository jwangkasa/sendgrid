'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import useSWR from 'swr';
import { PlayIcon, BrainCircuitIcon, ChevronRightIcon, ChevronDownIcon, LockIcon, UnlockIcon, XIcon } from 'lucide-react';

const fetcher = (token: string | null) => (url: string) =>
  fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    .then(r => { if (!r.ok) throw new Error(r.statusText); return r.json(); });

interface SchemaColumn { COLUMN_NAME: string; DATA_TYPE_NAME: string; IS_NULLABLE: string; POSITION: number }
interface SchemaTable  { TABLE_NAME: string; RECORD_COUNT: number; columns: SchemaColumn[] }
interface SchemaResponse { schema: string; tables: SchemaTable[]; tableCount: number }

const SUGGESTED_PROMPTS = [
  'Show all contacts added in the last 7 days',
  'Count contacts by contact type',
  'List campaigns sent this month with status',
  'Find contacts without a company name',
  'Show top 10 most recent campaign batches',
];

function SchemaPanel({ data, onTableClick }: { data: SchemaResponse | undefined; onTableClick: (name: string) => void }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (name: string) => setExpanded(prev => {
    const next = new Set(prev);
    next.has(name) ? next.delete(name) : next.add(name);
    return next;
  });

  if (!data) return <div className="p-3 text-xs text-gray-400">Loading schema…</div>;

  return (
    <div className="overflow-y-auto h-full">
      <div className="p-3 border-b border-gray-200">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">{data.schema}</span>
        <span className="ml-2 text-[10px] text-gray-400">({data.tableCount} tables)</span>
      </div>
      {data.tables.map(t => (
        <div key={t.TABLE_NAME} className="border-b border-gray-100 last:border-0">
          <button
            onClick={() => { toggle(t.TABLE_NAME); onTableClick(t.TABLE_NAME); }}
            className="w-full flex items-center gap-2 px-3 py-2 hover:bg-gray-50 text-left text-xs"
          >
            {expanded.has(t.TABLE_NAME)
              ? <ChevronDownIcon className="w-3 h-3 text-gray-400 flex-shrink-0" />
              : <ChevronRightIcon className="w-3 h-3 text-gray-400 flex-shrink-0" />}
            <span className="font-mono font-medium text-gray-800 flex-1 truncate">{t.TABLE_NAME}</span>
            <span className="text-[10px] text-gray-400">{t.RECORD_COUNT?.toLocaleString() ?? '—'}</span>
          </button>
          {expanded.has(t.TABLE_NAME) && (
            <div className="pl-7 pr-3 pb-2 space-y-0.5">
              {t.columns.map(c => (
                <div key={c.COLUMN_NAME} className="flex items-center gap-2 text-[10px]">
                  <span className="font-mono text-gray-700 flex-1 truncate">{c.COLUMN_NAME}</span>
                  <span className="text-gray-400">{c.DATA_TYPE_NAME}</span>
                  {c.IS_NULLABLE === 'FALSE' && <span className="text-red-400 text-[9px]">NN</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function PasswordModal({ onConfirm, onCancel }: { onConfirm: (pwd: string) => void; onCancel: () => void }) {
  const [pwd, setPwd] = useState('');
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gray-900 text-sm">Enable Write Mode</h2>
          <button onClick={onCancel}><XIcon className="w-4 h-4 text-gray-400" /></button>
        </div>
        <p className="text-xs text-gray-500">Write mode allows INSERT, UPDATE, ALTER, and similar statements. Enter the admin password to continue.</p>
        <input
          type="password"
          value={pwd}
          onChange={e => setPwd(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && pwd) onConfirm(pwd); }}
          autoFocus
          placeholder="Admin password"
          className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-300"
        />
        <div className="flex gap-3 justify-end">
          <button onClick={onCancel} className="text-xs text-gray-500 hover:text-gray-700 px-3 py-1.5">Cancel</button>
          <button
            disabled={!pwd}
            onClick={() => onConfirm(pwd)}
            className="px-4 py-1.5 text-xs bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-semibold disabled:opacity-40"
          >
            Unlock
          </button>
        </div>
      </div>
    </div>
  );
}

export function SqlConsole({ idToken }: { idToken: string | null }) {
  const [sql, setSql]               = useState('SELECT TOP 20 * FROM "HATCH"."CRM_CONTACTS" ORDER BY "CREATED_AT" DESC');
  const [aiPrompt, setAiPrompt]     = useState('');
  const [aiLoading, setAiLoading]   = useState(false);
  const [running, setRunning]       = useState(false);
  const [results, setResults]       = useState<{ rows: Record<string, unknown>[]; rowCount: number; elapsed: number } | null>(null);
  const [runError, setRunError]     = useState<string | null>(null);
  const [writeMode, setWriteMode]   = useState(false);
  const [adminPwd, setAdminPwd]     = useState<string | null>(null);
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [history, setHistory]       = useState<string[]>([]);
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { data: schemaData } = useSWR<SchemaResponse>(
    idToken ? '/api/settings/sql/schema' : null,
    fetcher(idToken)
  );

  function handleTableClick(name: string) {
    setSelectedTable(name);
    setSql(`SELECT TOP 20 * FROM "HATCH"."${name}"`);
  }

  async function generateSql() {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    try {
      const context = schemaData?.tables.map(t => ({
        TABLE_NAME: t.TABLE_NAME,
        columns: t.columns.map(c => ({ COLUMN_NAME: c.COLUMN_NAME, DATA_TYPE_NAME: c.DATA_TYPE_NAME })),
      })) ?? [];

      const res = await fetch('/api/settings/sql/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
        body: JSON.stringify({ prompt: aiPrompt, context }),
      });
      const data = await res.json() as { sql?: string; message?: string };
      if (data.sql) setSql(data.sql);
      else setRunError(data.message ?? 'AI generation failed');
    } finally {
      setAiLoading(false);
    }
  }

  async function runQuery() {
    setRunning(true);
    setRunError(null);
    setResults(null);

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    };
    if (writeMode && adminPwd) headers['X-Admin-Password'] = adminPwd;

    try {
      const res = await fetch('/api/settings/sql', {
        method: 'POST',
        headers,
        body: JSON.stringify({ sql, writeMode }),
      });
      const data = await res.json() as { rows?: Record<string, unknown>[]; rowCount?: number; elapsed?: number; message?: string };
      if (!res.ok) {
        setRunError(data.message ?? 'Query failed');
      } else {
        setResults({ rows: data.rows!, rowCount: data.rowCount!, elapsed: data.elapsed! });
        setHistory(prev => [sql, ...prev.slice(0, 9)]);
      }
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setRunning(false);
    }
  }

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      runQuery();
    }
  }, [sql, writeMode, adminPwd]);

  function handleWriteModeToggle() {
    if (writeMode) {
      setWriteMode(false);
      setAdminPwd(null);
    } else {
      setShowPwdModal(true);
    }
  }

  const resultColumns = results?.rows.length ? Object.keys(results.rows[0]) : [];

  return (
    <div className="flex gap-4 h-[700px]">
      {showPwdModal && (
        <PasswordModal
          onConfirm={pwd => { setAdminPwd(pwd); setWriteMode(true); setShowPwdModal(false); }}
          onCancel={() => setShowPwdModal(false)}
        />
      )}

      {/* Left: schema browser */}
      <div className="w-56 flex-shrink-0 border border-gray-200 rounded-xl overflow-hidden flex flex-col">
        <SchemaPanel data={schemaData} onTableClick={handleTableClick} />
      </div>

      {/* Right: editor + results */}
      <div className="flex-1 flex flex-col gap-3 min-w-0">

        {/* AI prompt */}
        <div className="flex gap-2">
          <div className="flex-1 relative">
            <BrainCircuitIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
            <input
              value={aiPrompt}
              onChange={e => setAiPrompt(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') generateSql(); }}
              placeholder="Describe what you want to query in plain English…"
              className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-300"
            />
          </div>
          <button
            onClick={generateSql}
            disabled={aiLoading || !aiPrompt.trim()}
            className="flex items-center gap-1.5 px-4 py-2 text-sm bg-gray-900 hover:bg-gray-800 text-white rounded-lg font-semibold disabled:opacity-40 transition-colors"
          >
            {aiLoading ? 'Generating…' : 'Generate SQL'}
          </button>
        </div>

        {/* Suggested prompts */}
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_PROMPTS.map(p => (
            <button
              key={p}
              onClick={() => { setAiPrompt(p); }}
              className="text-[10px] px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-full text-gray-600 transition-colors"
            >
              {p}
            </button>
          ))}
        </div>

        {/* Editor */}
        <div className="flex-1 border border-gray-200 rounded-xl overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-4 py-2 bg-gray-50 border-b border-gray-200">
            <div className="flex items-center gap-3">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">SQL Editor</span>
              {history.length > 0 && (
                <select
                  onChange={e => { if (e.target.value) setSql(e.target.value); e.target.value = ''; }}
                  defaultValue=""
                  className="text-[10px] border border-gray-200 rounded px-2 py-0.5 text-gray-500"
                >
                  <option value="">History…</option>
                  {history.map((h, i) => (
                    <option key={i} value={h}>{h.slice(0, 60)}{h.length > 60 ? '…' : ''}</option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={handleWriteModeToggle}
                className={`flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-1 rounded-full transition-colors ${
                  writeMode ? 'bg-amber-100 text-amber-700 hover:bg-amber-200' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                }`}
              >
                {writeMode ? <UnlockIcon className="w-3 h-3" /> : <LockIcon className="w-3 h-3" />}
                {writeMode ? 'Write Mode ON' : 'Read Only'}
              </button>
              <button
                onClick={runQuery}
                disabled={running || !sql.trim()}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-semibold disabled:opacity-40 transition-colors"
              >
                <PlayIcon className="w-3 h-3" />
                {running ? 'Running…' : 'Run'}
                <span className="text-[9px] opacity-60 ml-0.5">⌘↵</span>
              </button>
            </div>
          </div>
          <textarea
            ref={textareaRef}
            value={sql}
            onChange={e => setSql(e.target.value)}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            className="flex-1 w-full px-4 py-3 font-mono text-sm text-gray-800 resize-none focus:outline-none bg-white"
            placeholder="SELECT * FROM &quot;HATCH&quot;.&quot;CRM_CONTACTS&quot;"
          />
        </div>

        {/* Results */}
        {runError && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">{runError}</div>
        )}
        {results && !runError && (
          <div className="border border-gray-200 rounded-xl overflow-hidden flex-shrink-0 max-h-[280px]">
            <div className="flex items-center justify-between px-4 py-2 bg-gray-50 border-b border-gray-200">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                {results.rowCount} row{results.rowCount !== 1 ? 's' : ''} · {results.elapsed}ms
              </span>
            </div>
            {results.rows.length > 0 ? (
              <div className="overflow-auto max-h-[220px]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-gray-50 border-b border-gray-200">
                    <tr>
                      {resultColumns.map(col => (
                        <th key={col} className="py-2 px-3 font-semibold text-[10px] uppercase tracking-wide text-gray-500 whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {results.rows.map((row, i) => (
                      <tr key={i} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                        {resultColumns.map(col => (
                          <td key={col} className="py-1.5 px-3 font-mono text-gray-700 whitespace-nowrap max-w-[200px] truncate">
                            {row[col] === null ? <span className="text-gray-300">NULL</span> : String(row[col])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-gray-400 italic">Query completed with no rows returned.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
