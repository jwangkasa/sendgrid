'use client';

import { useState, useEffect, useCallback } from 'react';
import { Plus, Trash2, Play, Link2, Key, ChevronDown, ChevronRight, Loader2, CheckCircle2, AlertCircle, X, Sparkles } from 'lucide-react';
import type { EtlPipeline, EtlMapping, FkEdge } from '@/lib/types';

type CrmCol = 'EMAIL' | 'FIRST_NAME' | 'LAST_NAME' | 'COMPANY' | 'PHONE';
const CRM_COLS: CrmCol[] = ['EMAIL', 'FIRST_NAME', 'LAST_NAME', 'COMPANY', 'PHONE'];
const CRM_COL_LABELS: Record<CrmCol, string> = {
  EMAIL: 'Email', FIRST_NAME: 'First Name', LAST_NAME: 'Last Name', COMPANY: 'Company', PHONE: 'Phone',
};

interface RelationsData {
  edges: FkEdge[];
  columnsByTable: Record<string, string[]>;
}

interface RunResult { inserted: number; upserted: number; total: number }

interface Props { idToken: string | null }

// ─── Empty pipeline factory ───────────────────────────────────────────────────

function emptyDraft(): Omit<EtlPipeline, 'ID' | 'CREATED_AT' | 'UPDATED_AT' | 'LAST_RUN_AT' | 'LAST_ROW_COUNT'> {
  return { NAME: '', TARGET_TYPE: 'Vendor', ROOT_TABLE: '', JOINS_JSON: [], MAPPING_JSON: [] };
}

// ─── Group tables by FK cluster for the root-table picker ────────────────────

interface TableGroup { label: string; tables: string[] }

function buildTableGroups(columnsByTable: Record<string, string[]>, edges: FkEdge[]): TableGroup[] {
  const all = Object.keys(columnsByTable).sort();
  if (edges.length === 0) return [{ label: 'All tables', tables: all }];

  // Union-find to cluster connected tables
  const parent: Record<string, string> = {};
  const find = (x: string): string => {
    if (!parent[x]) parent[x] = x;
    if (parent[x] !== x) parent[x] = find(parent[x]!);
    return parent[x]!;
  };
  const union = (a: string, b: string) => { parent[find(a)] = find(b); };

  for (const e of edges) {
    if (columnsByTable[e.fromTable] && columnsByTable[e.toTable]) {
      union(e.fromTable, e.toTable);
    }
  }

  const clusters: Record<string, string[]> = {};
  for (const t of all) {
    const root = find(t);
    if (!clusters[root]) clusters[root] = [];
    clusters[root].push(t);
  }

  const groups: TableGroup[] = [];
  const standalone: string[] = [];

  for (const [, tables] of Object.entries(clusters).sort((a, b) => b[1].length - a[1].length)) {
    if (tables.length === 1) {
      standalone.push(tables[0]!);
    } else {
      // Label by the shortest table name in the cluster as a proxy for the "root" entity
      const label = [...tables].sort((a, b) => a.length - b.length)[0]!;
      groups.push({ label, tables });
    }
  }
  if (standalone.length > 0) groups.push({ label: 'standalone', tables: standalone.sort() });

  return groups;
}

// ─── Helper: get tables that have a FK relationship to/from a given table ────

function getRelatedTables(table: string, edges: FkEdge[]): Array<{ table: string; fkCol: string; pkTable: string; pkCol: string }> {
  const related: Array<{ table: string; fkCol: string; pkTable: string; pkCol: string }> = [];
  for (const e of edges) {
    if (e.toTable === table) related.push({ table: e.fromTable, fkCol: e.fromCol, pkTable: table, pkCol: e.toCol });
    if (e.fromTable === table) related.push({ table: e.toTable, fkCol: e.fromCol, pkTable: e.fromTable, pkCol: e.toCol });
  }
  const seen = new Set<string>();
  return related.filter((r) => { if (seen.has(r.table)) return false; seen.add(r.table); return true; });
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function TableCard({
  tableName, columns, joinInfo, isRoot, onRemove,
}: {
  tableName: string; columns: string[]; joinInfo?: { fkCol: string; pkTable: string; pkCol: string };
  isRoot: boolean; onRemove?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className={`border rounded-lg overflow-hidden ${isRoot ? 'border-brand-500 bg-brand-50' : 'border-gray-200 bg-white'}`}>
      <div className="flex items-center gap-2 px-3 py-2">
        <button onClick={() => setExpanded((p) => !p)} className="flex items-center gap-1 flex-1 text-left">
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span className="font-mono text-sm font-semibold text-gray-800">{tableName}</span>
          {isRoot && <span className="ml-1 text-xs bg-brand-500 text-white px-1.5 py-0.5 rounded">root</span>}
        </button>
        {!isRoot && onRemove && (
          <button onClick={onRemove} className="text-gray-400 hover:text-red-500 transition-colors"><X size={14} /></button>
        )}
      </div>
      {joinInfo && (
        <div className="px-3 pb-1 flex items-center gap-1 text-xs text-gray-500">
          <Link2 size={11} className="text-brand-400" />
          <span className="font-mono">{joinInfo.fkCol} → {joinInfo.pkTable}.{joinInfo.pkCol}</span>
        </div>
      )}
      {expanded && (
        <div className="border-t border-gray-100 px-3 py-2 max-h-48 overflow-y-auto">
          {columns.length === 0
            ? <p className="text-xs text-gray-400 italic">No columns cached</p>
            : columns.map((col) => (
              <div key={col} className="flex items-center gap-1.5 py-0.5">
                {col.toLowerCase() === 'id' || col.toLowerCase().endsWith('_id')
                  ? <Key size={11} className="text-yellow-500 shrink-0" />
                  : <span className="w-3 shrink-0" />}
                <span className="font-mono text-xs text-gray-700">{col}</span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

function MappingRow({
  mapping, allColumns, onChange, onRemove,
}: {
  mapping: EtlMapping; allColumns: string[];
  onChange: (m: EtlMapping) => void; onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-2 py-1.5 border-b border-gray-100 last:border-0">
      <select
        value={mapping.srcExpr}
        onChange={(e) => onChange({ ...mapping, srcExpr: e.target.value })}
        className="flex-1 font-mono text-xs border border-gray-200 rounded px-2 py-1 bg-white"
      >
        <option value="">— source column —</option>
        {allColumns.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <span className="text-gray-400 text-xs">→</span>
      <select
        value={mapping.crmCol}
        onChange={(e) => onChange({ ...mapping, crmCol: e.target.value as CrmCol })}
        className="w-32 text-xs border border-gray-200 rounded px-2 py-1 bg-white"
      >
        {CRM_COLS.map((c) => <option key={c} value={c}>{CRM_COL_LABELS[c]}</option>)}
      </select>
      <button onClick={onRemove} className="text-gray-300 hover:text-red-500 transition-colors"><X size={13} /></button>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function EtlBuilder({ idToken }: Props) {
  const [pipelines,      setPipelines]      = useState<EtlPipeline[]>([]);
  const [relations,      setRelations]      = useState<RelationsData | null>(null);
  const [relLoading,     setRelLoading]     = useState(false);
  const [relError,       setRelError]       = useState<string | null>(null);
  const [selected,       setSelected]       = useState<EtlPipeline | null>(null);
  const [draft,          setDraft]          = useState(emptyDraft());
  const [isNew,          setIsNew]          = useState(false);
  const [saving,         setSaving]         = useState(false);
  const [running,        setRunning]        = useState(false);
  const [runResult,      setRunResult]      = useState<RunResult | null>(null);
  const [runError,       setRunError]       = useState<string | null>(null);
  const [showJoinPicker, setShowJoinPicker] = useState(false);
  const [aiLoading,      setAiLoading]      = useState(false);
  const [aiError,        setAiError]        = useState<string | null>(null);
  const authHeader: Record<string, string> = idToken ? { Authorization: `Bearer ${idToken}` } : {};

  const fetchPipelines = useCallback(async () => {
    if (!idToken) return;
    const res = await fetch('/api/crm/etl', { headers: authHeader });
    if (res.ok) {
      const data = await res.json() as { pipelines: EtlPipeline[] };
      setPipelines(data.pipelines);
    }
  }, [idToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchRelations = useCallback(async () => {
    if (!idToken || relations) return;
    setRelLoading(true);
    setRelError(null);
    try {
      const res = await fetch('/api/hatchdb/relations', { headers: authHeader });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json() as RelationsData;
      setRelations(data);
    } catch (err) {
      setRelError(err instanceof Error ? err.message : String(err));
    } finally {
      setRelLoading(false);
    }
  }, [idToken, relations]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { fetchPipelines(); fetchRelations(); }, [fetchPipelines, fetchRelations]);

  // All columns across root + joined tables (for mapping picker)
  const allColumns: string[] = (() => {
    if (!draft.ROOT_TABLE || !relations) return [];
    const tableNames = [draft.ROOT_TABLE, ...draft.JOINS_JSON.map((j) => j.table)];
    const cols: string[] = [];
    for (const t of tableNames) {
      for (const c of (relations.columnsByTable[t] ?? [])) cols.push(`${t}.${c}`);
    }
    return cols;
  })();

  const tableGroups: TableGroup[] = relations
    ? buildTableGroups(relations.columnsByTable, relations.edges)
    : [];

  function selectPipeline(p: EtlPipeline) {
    setSelected(p);
    setIsNew(false);
    setDraft({ NAME: p.NAME, TARGET_TYPE: p.TARGET_TYPE, ROOT_TABLE: p.ROOT_TABLE, JOINS_JSON: p.JOINS_JSON, MAPPING_JSON: p.MAPPING_JSON });
    setRunResult(null);
    setRunError(null);
    setAiError(null);
  }

  function newPipeline() {
    setSelected(null);
    setIsNew(true);
    setDraft(emptyDraft());
    setRunResult(null);
    setRunError(null);
    setAiError(null);
  }

  async function savePipeline() {
    if (!draft.NAME || !draft.ROOT_TABLE) return;
    setSaving(true);
    try {
      const payload = { ...draft, id: selected?.ID };
      const res = await fetch('/api/crm/etl', {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(await res.text());
      await fetchPipelines();
      setIsNew(false);
    } finally {
      setSaving(false);
    }
  }

  async function deletePipeline(p: EtlPipeline) {
    if (!confirm(`Delete pipeline "${p.NAME}"?`)) return;
    await fetch(`/api/crm/etl?id=${p.ID}`, { method: 'DELETE', headers: authHeader });
    if (selected?.ID === p.ID) { setSelected(null); setIsNew(false); }
    await fetchPipelines();
  }

  async function runPipeline() {
    if (!selected) return;
    setRunning(true);
    setRunResult(null);
    setRunError(null);
    try {
      const res = await fetch(`/api/crm/etl/${selected.ID}/run`, { method: 'POST', headers: authHeader });
      const data = await res.json() as RunResult & { message?: string };
      if (!res.ok) throw new Error(data.message ?? 'Unknown error');
      setRunResult(data);
      await fetchPipelines();
    } catch (err) {
      setRunError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  async function autoMapWithAi() {
    if (!draft.ROOT_TABLE || !relations) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const tableNames = [draft.ROOT_TABLE, ...draft.JOINS_JSON.map((j) => j.table)];
      const tables = tableNames.map((t) => ({
        tableName: t,
        columns:   relations.columnsByTable[t] ?? [],
      }));
      const res = await fetch('/api/hatchdb/etl-ai', {
        method:  'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body:    JSON.stringify({ targetType: draft.TARGET_TYPE, tables }),
      });
      const data = await res.json() as { mappings?: EtlMapping[]; message?: string };
      if (!res.ok || !data.mappings) throw new Error(data.message ?? 'AI mapping failed');
      setDraft((d) => ({ ...d, MAPPING_JSON: data.mappings! }));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiLoading(false);
    }
  }

  function addJoin(relatedTable: string, fkCol: string, pkTable: string, pkCol: string) {
    const alias = `j${draft.JOINS_JSON.length}`;
    setDraft((d) => ({ ...d, JOINS_JSON: [...d.JOINS_JSON, { table: relatedTable, alias, fkCol, pkTable, pkCol }] }));
    setShowJoinPicker(false);
  }

  function removeJoin(idx: number) {
    setDraft((d) => ({ ...d, JOINS_JSON: d.JOINS_JSON.filter((_, i) => i !== idx) }));
  }

  function addMapping() {
    setDraft((d) => ({ ...d, MAPPING_JSON: [...d.MAPPING_JSON, { srcExpr: '', crmCol: 'EMAIL' }] }));
  }

  function updateMapping(idx: number, m: EtlMapping) {
    setDraft((d) => ({ ...d, MAPPING_JSON: d.MAPPING_JSON.map((x, i) => i === idx ? m : x) }));
  }

  function removeMapping(idx: number) {
    setDraft((d) => ({ ...d, MAPPING_JSON: d.MAPPING_JSON.filter((_, i) => i !== idx) }));
  }

  const relatedAvailable = (() => {
    if (!draft.ROOT_TABLE || !relations) return [];
    const inJoin = new Set([draft.ROOT_TABLE, ...draft.JOINS_JSON.map((j) => j.table)]);
    const seen = new Set<string>();
    const candidates: Array<{ table: string; fkCol: string; pkTable: string; pkCol: string }> = [];
    for (const anchorTable of inJoin) {
      for (const r of getRelatedTables(anchorTable, relations.edges)) {
        if (!inJoin.has(r.table) && !seen.has(r.table)) {
          seen.add(r.table);
          candidates.push(r);
        }
      }
    }
    return candidates;
  })();

  const hasUnsaved = isNew || (selected && (
    draft.NAME !== selected.NAME ||
    draft.TARGET_TYPE !== selected.TARGET_TYPE ||
    draft.ROOT_TABLE !== selected.ROOT_TABLE ||
    JSON.stringify(draft.JOINS_JSON) !== JSON.stringify(selected.JOINS_JSON) ||
    JSON.stringify(draft.MAPPING_JSON) !== JSON.stringify(selected.MAPPING_JSON)
  ));

  const canAutoMap = !!draft.ROOT_TABLE && !aiLoading;

  return (
    <div className="flex h-full overflow-hidden">
      {/* ── Left: Saved Pipelines ─────────────────────────────────── */}
      <div className="w-56 shrink-0 border-r border-gray-200 flex flex-col bg-gray-50">
        <div className="p-3 border-b border-gray-200 flex items-center justify-between">
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Pipelines</span>
          <button onClick={newPipeline} className="flex items-center gap-1 text-xs text-brand-600 hover:text-brand-700 font-medium">
            <Plus size={13} /> New
          </button>
        </div>
        <div className="flex-1 overflow-y-auto py-1">
          {pipelines.length === 0 && !isNew && (
            <p className="text-xs text-gray-400 italic px-3 pt-3">No pipelines yet. Click + New to start.</p>
          )}
          {isNew && (
            <div className="mx-2 my-1 px-3 py-2 rounded-md bg-brand-50 border border-brand-300 text-sm font-medium text-brand-700">
              New Pipeline
            </div>
          )}
          {pipelines.map((p) => (
            <div
              key={p.ID}
              onClick={() => selectPipeline(p)}
              className={`mx-2 my-0.5 px-3 py-2 rounded-md cursor-pointer flex items-start justify-between group transition-colors ${
                selected?.ID === p.ID && !isNew ? 'bg-brand-100 border border-brand-300' : 'hover:bg-gray-100'
              }`}
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-800 truncate">{p.NAME}</p>
                <p className="text-xs text-gray-500 truncate">{p.TARGET_TYPE}</p>
                {p.LAST_RUN_AT && <p className="text-xs text-gray-400">{p.LAST_ROW_COUNT} rows</p>}
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); deletePipeline(p); }}
                className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500 transition-all ml-1 mt-0.5 shrink-0"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* ── Centre: Join Designer ──────────────────────────────────── */}
      {(isNew || selected) ? (
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden border-r border-gray-200">
          {/* Pipeline header */}
          <div className="p-4 border-b border-gray-200 bg-white">
            <div className="flex items-center gap-3 flex-wrap">
              <input
                className="flex-1 min-w-0 border border-gray-200 rounded-md px-3 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-400"
                placeholder="Pipeline name…"
                value={draft.NAME}
                onChange={(e) => setDraft((d) => ({ ...d, NAME: e.target.value }))}
              />
              <select
                value={draft.TARGET_TYPE}
                onChange={(e) => setDraft((d) => ({ ...d, TARGET_TYPE: e.target.value as EtlPipeline['TARGET_TYPE'] }))}
                className="border border-gray-200 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
              >
                <option value="Vendor">Vendor</option>
                <option value="Event Organizer">Event Organizer</option>
              </select>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {relLoading && (
              <div className="flex items-center gap-2 text-sm text-gray-500">
                <Loader2 size={14} className="animate-spin" /> Loading FK relationships…
              </div>
            )}
            {relError && (
              <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-3">{relError}</div>
            )}

            {/* Root table picker — grouped by FK cluster */}
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Root Table</label>
              <select
                value={draft.ROOT_TABLE}
                onChange={(e) => setDraft((d) => ({ ...d, ROOT_TABLE: e.target.value, JOINS_JSON: [] }))}
                className="w-full border border-gray-200 rounded-md px-3 py-1.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-brand-400"
              >
                <option value="">— choose root table —</option>
                {tableGroups.length > 0
                  ? tableGroups.map((g) => (
                    <optgroup key={g.label} label={g.label === 'standalone' ? 'Standalone tables' : `${g.label} group (${g.tables.length})`}>
                      {g.tables.map((t) => <option key={t} value={t}>{t}</option>)}
                    </optgroup>
                  ))
                  : Object.keys(relations?.columnsByTable ?? {}).sort().map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
              </select>
            </div>

            {/* Table cards */}
            {draft.ROOT_TABLE && (
              <div className="space-y-2">
                <TableCard tableName={draft.ROOT_TABLE} columns={relations?.columnsByTable[draft.ROOT_TABLE] ?? []} isRoot />
                {draft.JOINS_JSON.map((j, i) => (
                  <div key={j.table} className="pl-6 relative">
                    <div className="absolute left-3 top-0 bottom-0 w-px bg-gray-200" />
                    <div className="absolute left-3 top-5 w-3 h-px bg-gray-200" />
                    <TableCard
                      tableName={j.table}
                      columns={relations?.columnsByTable[j.table] ?? []}
                      joinInfo={{ fkCol: j.fkCol, pkTable: j.pkTable, pkCol: j.pkCol }}
                      isRoot={false}
                      onRemove={() => removeJoin(i)}
                    />
                  </div>
                ))}

                {/* Add related table */}
                <div className="pl-6">
                  {showJoinPicker ? (
                    <div className="border border-gray-200 rounded-lg bg-white shadow-sm">
                      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100">
                        <span className="text-xs font-semibold text-gray-600">Add related table</span>
                        <button onClick={() => setShowJoinPicker(false)}><X size={13} className="text-gray-400" /></button>
                      </div>
                      {relatedAvailable.length === 0
                        ? <p className="text-xs text-gray-400 italic px-3 py-2">No more FK-related tables found</p>
                        : relatedAvailable.map((r) => (
                          <button
                            key={r.table}
                            onClick={() => addJoin(r.table, r.fkCol, r.pkTable, r.pkCol)}
                            className="w-full text-left px-3 py-2 hover:bg-gray-50 transition-colors"
                          >
                            <p className="font-mono text-sm font-medium text-gray-800">{r.table}</p>
                            <p className="text-xs text-gray-500 flex items-center gap-1">
                              <Link2 size={10} /> {r.fkCol} → {r.pkTable}.{r.pkCol}
                            </p>
                          </button>
                        ))}
                    </div>
                  ) : (
                    <button
                      onClick={() => setShowJoinPicker(true)}
                      className="flex items-center gap-1.5 text-xs text-brand-600 hover:text-brand-700 font-medium border border-dashed border-brand-300 rounded-md px-3 py-1.5 hover:bg-brand-50 transition-colors"
                    >
                      <Plus size={13} /> Add related table
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-gray-400 text-sm border-r border-gray-200">
          Select a pipeline or create a new one
        </div>
      )}

      {/* ── Right: Column Mapping + Run ───────────────────────────── */}
      {(isNew || selected) && (
        <div className="w-80 shrink-0 flex flex-col bg-white">
          <div className="p-4 border-b border-gray-200">
            <div className="flex items-center justify-between mb-0.5">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Column Mapping</h3>
              <button
                onClick={autoMapWithAi}
                disabled={!canAutoMap}
                title="Let AI suggest column mappings from your selected tables"
                className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-100 disabled:opacity-40 transition-colors"
              >
                {aiLoading
                  ? <><Loader2 size={11} className="animate-spin" /> Mapping…</>
                  : <><Sparkles size={11} /> Auto-map</>}
              </button>
            </div>
            <p className="text-xs text-gray-400">Map MySQL columns → CRM fields</p>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {aiError && (
              <div className="mb-3 text-xs text-red-600 bg-red-50 border border-red-200 rounded p-2">{aiError}</div>
            )}

            {draft.MAPPING_JSON.length === 0 && (
              <p className="text-xs text-gray-400 italic mb-3">
                {draft.ROOT_TABLE ? 'No mappings yet — try ✨ Auto-map or add one below.' : 'No mappings yet. Add one below.'}
              </p>
            )}
            {draft.MAPPING_JSON.map((m, i) => (
              <MappingRow
                key={i}
                mapping={m}
                allColumns={allColumns}
                onChange={(updated) => updateMapping(i, updated)}
                onRemove={() => removeMapping(i)}
              />
            ))}
            <button
              onClick={addMapping}
              className="mt-3 flex items-center gap-1.5 text-xs text-brand-600 hover:text-brand-700 font-medium border border-dashed border-brand-300 rounded-md px-3 py-1.5 w-full justify-center hover:bg-brand-50 transition-colors"
            >
              <Plus size={13} /> Add mapping
            </button>

            <div className="mt-4 p-3 bg-blue-50 border border-blue-100 rounded-lg text-xs text-blue-700 leading-relaxed">
              <p className="font-semibold mb-1">Sync safety</p>
              <p>Re-syncing never overwrites <span className="font-mono">PHONE</span> or <span className="font-mono">COMMENTS</span> — marketer enrichments are preserved.</p>
            </div>
          </div>

          <div className="p-4 border-t border-gray-200 space-y-3">
            {runResult && (
              <div className="flex items-start gap-2 text-sm bg-green-50 border border-green-200 rounded-lg p-3">
                <CheckCircle2 size={16} className="text-green-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-green-700">Sync complete</p>
                  <p className="text-green-600 text-xs">{runResult.inserted} new · {runResult.upserted} updated · {runResult.total} total</p>
                </div>
              </div>
            )}
            {runError && (
              <div className="flex items-start gap-2 text-sm bg-red-50 border border-red-200 rounded-lg p-3">
                <AlertCircle size={16} className="text-red-500 shrink-0 mt-0.5" />
                <p className="text-red-700 text-xs break-all">{runError}</p>
              </div>
            )}

            {hasUnsaved && (
              <button
                onClick={savePipeline}
                disabled={saving || !draft.NAME || !draft.ROOT_TABLE}
                className="w-full py-2 text-sm font-medium rounded-lg border border-brand-300 text-brand-700 hover:bg-brand-50 disabled:opacity-50 transition-colors"
              >
                {saving ? 'Saving…' : 'Save Pipeline'}
              </button>
            )}

            {selected && !isNew && (
              <button
                onClick={runPipeline}
                disabled={running || draft.MAPPING_JSON.length === 0}
                className="w-full py-2 text-sm font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
              >
                {running
                  ? <><Loader2 size={15} className="animate-spin" /> Running sync…</>
                  : <><Play size={15} /> Run Sync to CRM</>}
              </button>
            )}
            {isNew && <p className="text-xs text-gray-400 text-center">Save pipeline first to run sync</p>}
          </div>
        </div>
      )}
    </div>
  );
}
