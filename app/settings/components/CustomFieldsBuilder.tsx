'use client';

import { useState, useRef } from 'react';
import useSWR from 'swr';
import { LockIcon, PlusIcon, TrashIcon, ChevronDownIcon } from 'lucide-react';
import type { CrmCustomFieldDef } from '@/lib/types';

const makeFetcher = (token: string | null) => (url: string) =>
  fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    .then(r => { if (!r.ok) throw new Error(r.statusText); return r.json(); });

type FieldType = 'String' | 'Number' | 'Boolean' | 'Date' | 'Image';
type AiAccess  = 'AI Read Only' | 'AI Read/Write' | 'Hidden';
type Visibility = 'All Roles' | 'Admin Only';

const FIELD_TYPES: FieldType[] = ['String', 'Number', 'Boolean', 'Date', 'Image'];
const DDL_CONSTRAINTS = ['None', 'NOT NULL', 'UNIQUE', 'NOT NULL UNIQUE'];
const AI_ACCESS_OPTS: AiAccess[]  = ['AI Read Only', 'AI Read/Write', 'Hidden'];
const VISIBILITY_OPTS: Visibility[] = ['All Roles', 'Admin Only'];

const FIELD_TYPE_COLORS: Record<FieldType, string> = {
  String:  'bg-blue-50 text-blue-700',
  Number:  'bg-green-50 text-green-700',
  Boolean: 'bg-purple-50 text-purple-700',
  Date:    'bg-amber-50 text-amber-700',
  Image:   'bg-pink-50 text-pink-700',
};

interface NewField {
  fieldLabel:    string;
  description:   string;
  fieldType:     FieldType;
  ddlConstraint: string;
  defaultValue:  string;
  dependency:    string;
  aiAccess:      AiAccess;
  visibility:    Visibility;
}

function emptyField(): NewField {
  return {
    fieldLabel: '', description: '', fieldType: 'String',
    ddlConstraint: 'None', defaultValue: '', dependency: '',
    aiAccess: 'AI Read Only', visibility: 'All Roles',
  };
}

interface FieldsResponse {
  fields: CrmCustomFieldDef[];
  sysColumns: { COLUMN_NAME: string; DATA_TYPE_NAME: string; POSITION: number }[];
}

export function CustomFieldsBuilder({ idToken }: { idToken: string | null }) {
  const [tableName, setTableName] = useState('CRM_CONTACTS');
  const [tableInput, setTableInput] = useState('CRM_CONTACTS');
  const [newFields, setNewFields]   = useState<NewField[]>([emptyField()]);
  const [saving, setSaving]         = useState(false);
  const [saveError, setSaveError]   = useState<string | null>(null);
  const [ddlPreview, setDdlPreview] = useState<string | null>(null);
  const [showDdl, setShowDdl]       = useState(false);
  const tableInputRef = useRef<HTMLInputElement>(null);

  const fetcher = makeFetcher(idToken);
  const { data, isLoading, mutate } = useSWR<FieldsResponse>(
    tableName ? `/api/settings/custom-fields?tableName=${encodeURIComponent(tableName)}` : null,
    fetcher
  );

  function updateField(idx: number, patch: Partial<NewField>) {
    setNewFields(prev => prev.map((f, i) => i === idx ? { ...f, ...patch } : f));
  }

  function addRow() { setNewFields(prev => [...prev, emptyField()]); }

  function removeRow(idx: number) {
    setNewFields(prev => prev.length === 1 ? [emptyField()] : prev.filter((_, i) => i !== idx));
  }

  async function fetchDdlPreview() {
    const valid = newFields.filter(f => f.fieldLabel.trim());
    if (!valid.length) return;
    const res = await fetch('/api/settings/custom-fields/ddl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
      body: JSON.stringify({ tableName, fields: valid }),
    });
    const data = await res.json() as { hanaDdl: string };
    setDdlPreview(data.hanaDdl);
    setShowDdl(true);
  }

  async function handleCreate() {
    const valid = newFields.filter(f => f.fieldLabel.trim());
    if (!valid.length) return;

    setSaving(true);
    setSaveError(null);

    for (const f of valid) {
      const res = await fetch('/api/settings/custom-fields', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
        body: JSON.stringify({ tableName, ...f }),
      });
      if (!res.ok) {
        const err = await res.json() as { message: string };
        setSaveError(err.message);
        setSaving(false);
        return;
      }
    }

    setNewFields([emptyField()]);
    setDdlPreview(null);
    setShowDdl(false);
    await mutate();
    setSaving(false);
  }

  const validNewCount = newFields.filter(f => f.fieldLabel.trim()).length;

  return (
    <div className="space-y-6">

      {/* Table selector */}
      <div className="flex items-end gap-3">
        <div className="space-y-1">
          <label className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Table Name</label>
          <input
            ref={tableInputRef}
            value={tableInput}
            onChange={e => setTableInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
            onKeyDown={e => { if (e.key === 'Enter') setTableName(tableInput); }}
            className="w-64 px-3 py-2 text-sm font-mono border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-300"
            placeholder="e.g. CRM_CONTACTS"
          />
        </div>
        <button
          onClick={() => setTableName(tableInput)}
          className="px-4 py-2 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition-colors"
        >
          Load
        </button>
      </div>

      {/* Existing columns (locked) */}
      {tableName && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Existing Columns</h3>
            {isLoading && <span className="text-[10px] text-gray-400">Loading…</span>}
          </div>
          {data && (
            <div className="border border-gray-200 rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[10px] uppercase tracking-wide text-gray-500">
                    <th className="py-2 px-3 font-semibold w-6" />
                    <th className="py-2 px-3 font-semibold">Column</th>
                    <th className="py-2 px-3 font-semibold">Type</th>
                    <th className="py-2 px-3 font-semibold">AI Access</th>
                    <th className="py-2 px-3 font-semibold">Visibility</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sysColumns.map(col => {
                    const def = data.fields.find(f => f.FIELD_LABEL === col.COLUMN_NAME);
                    return (
                      <tr key={col.COLUMN_NAME} className="border-b border-gray-100 last:border-0">
                        <td className="py-2 px-3 text-gray-300"><LockIcon className="w-3 h-3" /></td>
                        <td className="py-2 px-3 font-mono font-medium text-gray-800">{col.COLUMN_NAME}</td>
                        <td className="py-2 px-3 text-gray-500">{col.DATA_TYPE_NAME}</td>
                        <td className="py-2 px-3 text-gray-400">{def?.AI_ACCESS ?? '—'}</td>
                        <td className="py-2 px-3 text-gray-400">{def?.VISIBILITY ?? '—'}</td>
                      </tr>
                    );
                  })}
                  {data.fields.filter(f => !data.sysColumns.find(c => c.COLUMN_NAME === f.FIELD_LABEL)).map(f => (
                    <tr key={f.ID} className="border-b border-gray-100 last:border-0 bg-amber-50">
                      <td className="py-2 px-3 text-amber-400"><LockIcon className="w-3 h-3" /></td>
                      <td className="py-2 px-3 font-mono font-medium text-amber-800">{f.FIELD_LABEL}</td>
                      <td className="py-2 px-3">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${FIELD_TYPE_COLORS[f.FIELD_TYPE as FieldType] ?? ''}`}>
                          {f.FIELD_TYPE}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-gray-500">{f.AI_ACCESS}</td>
                      <td className="py-2 px-3 text-gray-500">{f.VISIBILITY}</td>
                    </tr>
                  ))}
                  {data.sysColumns.length === 0 && data.fields.length === 0 && (
                    <tr><td colSpan={5} className="py-6 text-center text-gray-400 italic">No columns found for this table.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* New fields to append */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">New Fields to Append</h3>
          <button
            onClick={addRow}
            className="flex items-center gap-1.5 text-xs text-brand-600 hover:text-brand-800 font-medium"
          >
            <PlusIcon className="w-3.5 h-3.5" />
            Add Row
          </button>
        </div>

        <div className="border border-gray-200 rounded-xl overflow-hidden">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-[10px] uppercase tracking-wide text-gray-500">
                <th className="py-2 px-3 font-semibold">Field Label</th>
                <th className="py-2 px-3 font-semibold">Description / AI Hint</th>
                <th className="py-2 px-3 font-semibold">Field Type</th>
                <th className="py-2 px-3 font-semibold">DDL Constraint</th>
                <th className="py-2 px-3 font-semibold">Default</th>
                <th className="py-2 px-3 font-semibold">AI Access</th>
                <th className="py-2 px-3 font-semibold">Visibility</th>
                <th className="py-2 px-3 w-6" />
              </tr>
            </thead>
            <tbody>
              {newFields.map((f, idx) => (
                <tr key={idx} className="border-b border-gray-100 last:border-0">
                  <td className="py-1.5 px-2">
                    <input
                      value={f.fieldLabel}
                      onChange={e => updateField(idx, { fieldLabel: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })}
                      placeholder="MY_FIELD"
                      className="w-full font-mono text-xs px-2 py-1.5 border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-brand-300"
                    />
                  </td>
                  <td className="py-1.5 px-2">
                    <input
                      value={f.description}
                      onChange={e => updateField(idx, { description: e.target.value })}
                      placeholder="Hint for AI…"
                      className="w-full text-xs px-2 py-1.5 border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-brand-300"
                    />
                  </td>
                  <td className="py-1.5 px-2">
                    <select
                      value={f.fieldType}
                      onChange={e => updateField(idx, { fieldType: e.target.value as FieldType })}
                      className="w-full text-xs px-2 py-1.5 border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-brand-300"
                    >
                      {FIELD_TYPES.map(t => <option key={t}>{t}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 px-2">
                    <select
                      value={f.ddlConstraint}
                      onChange={e => updateField(idx, { ddlConstraint: e.target.value })}
                      className="w-full text-xs px-2 py-1.5 border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-brand-300"
                    >
                      {DDL_CONSTRAINTS.map(c => <option key={c}>{c}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 px-2">
                    <input
                      value={f.defaultValue}
                      onChange={e => updateField(idx, { defaultValue: e.target.value })}
                      placeholder="optional"
                      className="w-full text-xs px-2 py-1.5 border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-brand-300"
                    />
                  </td>
                  <td className="py-1.5 px-2">
                    <select
                      value={f.aiAccess}
                      onChange={e => updateField(idx, { aiAccess: e.target.value as AiAccess })}
                      className="w-full text-xs px-2 py-1.5 border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-brand-300"
                    >
                      {AI_ACCESS_OPTS.map(o => <option key={o}>{o}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 px-2">
                    <select
                      value={f.visibility}
                      onChange={e => updateField(idx, { visibility: e.target.value as Visibility })}
                      className="w-full text-xs px-2 py-1.5 border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-brand-300"
                    >
                      {VISIBILITY_OPTS.map(o => <option key={o}>{o}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 px-2">
                    <button onClick={() => removeRow(idx)} className="text-gray-300 hover:text-red-400 transition-colors">
                      <TrashIcon className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* DDL Preview */}
      {showDdl && ddlPreview && (
        <div className="rounded-xl border border-gray-200 overflow-hidden">
          <button
            onClick={() => setShowDdl(s => !s)}
            className="w-full flex items-center justify-between px-4 py-2.5 bg-gray-50 text-xs font-semibold text-gray-600 hover:bg-gray-100"
          >
            <span>DDL Preview (HANA)</span>
            <ChevronDownIcon className={`w-3.5 h-3.5 transition-transform ${showDdl ? '' : '-rotate-90'}`} />
          </button>
          {showDdl && (
            <pre className="px-4 py-3 text-xs font-mono text-gray-700 bg-white overflow-x-auto">{ddlPreview}</pre>
          )}
        </div>
      )}

      {/* Error */}
      {saveError && (
        <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">{saveError}</p>
      )}

      {/* Actions */}
      <div className="flex items-center gap-3">
        <button
          onClick={fetchDdlPreview}
          disabled={validNewCount === 0}
          className="px-4 py-2 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 font-medium transition-colors"
        >
          Preview DDL
        </button>
        <button
          onClick={handleCreate}
          disabled={saving || validNewCount === 0 || !tableName}
          className="px-5 py-2 text-sm bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-semibold disabled:opacity-40 transition-colors"
        >
          {saving ? 'Creating…' : `Create ${validNewCount > 0 ? validNewCount : ''} Field${validNewCount !== 1 ? 's' : ''}, Generate DDL & Lock`}
        </button>
      </div>
    </div>
  );
}
