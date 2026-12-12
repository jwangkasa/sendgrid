'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiSend } from './api';
import { Button, Field, inputCls } from './ui';
import {
  PencilIcon, XIcon, SaveIcon, MoveUpIcon, MoveDownIcon, MailIcon, EyeIcon, EyeOffIcon, RotateCcwIcon,
} from 'lucide-react';
import type { FlowConfig, FlowNode, TemplateMap, EmailKey } from '@/lib/referralOverview';
import { DEFAULT_FLOW as DF, DEFAULT_TEMPLATES as DT, TEMPLATE_TOKENS as TT, previewTemplate as PT, LAYOUT_WRAPPER as LW } from '@/lib/referralOverview';

interface OverviewResponse {
  flow: FlowConfig;
  templates: TemplateMap;
  tokens: Record<EmailKey, { key: string; sample: string }[]>;
}

const EMAIL_TABS: { key: EmailKey; label: string; desc: string }[] = [
  { key: 'invite', label: 'Welcome / invite', desc: 'Sent when a referrer is created (code + link + QR).' },
  { key: 'receipt', label: 'Sign-up receipt', desc: 'Sent to the referred contact after they submit.' },
  { key: 'status', label: 'Status change', desc: 'Sent to the referrer on each lifecycle move.' },
  { key: 'payout', label: 'Payout paid', desc: 'Sent when the referrer is paid.' },
];

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export function OverviewFlowPanel({ token }: { token: string }) {
  const [flow, setFlow] = useState<FlowConfig>(DF);
  const [templates, setTemplates] = useState<TemplateMap>(DT);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [activeEmail, setActiveEmail] = useState<EmailKey>('invite');
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    apiGet<OverviewResponse>('/api/referrals/overview', token)
      .then((d) => {
        setFlow(d.flow);
        setTemplates(d.templates);
        setLoaded(true);
      })
      .catch((e) => { setError(e instanceof Error ? e.message : 'Failed to load'); setLoaded(true); });
  }, [token]);

  const updateNode = useCallback((id: string, patch: Partial<FlowNode>) => {
    setFlow((f) => ({ ...f, nodes: f.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }));
  }, []);

  const moveNode = useCallback((id: string, dir: -1 | 1) => {
    setFlow((f) => {
      const idx = f.nodes.findIndex((n) => n.id === id);
      const to = idx + dir;
      if (idx < 0 || to < 0 || to >= f.nodes.length) return f;
      const nodes = [...f.nodes];
      const [n] = nodes.splice(idx, 1);
      nodes.splice(to, 0, n);
      return { ...f, nodes };
    });
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await apiSend('/api/referrals/overview', token, 'PATCH', {
        flow: JSON.stringify(flow),
        templates: JSON.stringify(templates),
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    // reload from server
    setEditing(false);
    setError(null);
    apiGet<OverviewResponse>('/api/referrals/overview', token)
      .then((d) => { setFlow(d.flow); setTemplates(d.templates); })
      .catch(() => {});
  };

  const resetDefaults = () => { setFlow(clone(DF)); setTemplates(clone(DT)); };

  if (!loaded) return <div className="panel p-6 text-sm text-gray-400">Loading overview…</div>;

  const visible = flow.nodes.filter((n) => !n.hidden);

  return (
    <div className="panel p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-xs font-bold text-gray-900 uppercase tracking-widest">{flow.title}</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-2xl">{flow.intro}</p>
        </div>
        <div className="flex gap-2 shrink-0">
          {!editing ? (
            <Button small variant="secondary" onClick={() => setEditing(true)}><PencilIcon className="w-3.5 h-3.5" /> Edit</Button>
          ) : (
            <>
              <Button small variant="ghost" onClick={resetDefaults} title="Restore the built-in defaults"><RotateCcwIcon className="w-3.5 h-3.5" /> Reset</Button>
              <Button small variant="secondary" onClick={cancel}><XIcon className="w-3.5 h-3.5" /> Cancel</Button>
              <Button small onClick={save} disabled={saving}><SaveIcon className="w-3.5 h-3.5" /> {saving ? 'Saving…' : savedFlash ? 'Saved ✓' : 'Save'}</Button>
            </>
          )}
        </div>
      </div>

      {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

      {/* ── Read view: guided flow ── */}
      {!editing ? (
        <div className="flex flex-wrap items-stretch gap-2">
          {visible.map((n, i) => (
            <div key={n.id} className="flex items-stretch gap-2">
              <div className="w-56 max-w-[70vw] rounded-xl border border-gray-200 bg-gray-50 p-3 flex flex-col gap-1" style={{ borderLeft: `4px solid ${n.color ?? '#9ca3af'}` }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold text-gray-400">{String(i + 1).padStart(2, '0')}</span>
                  {n.emailKey && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-violet-50 border border-violet-200 text-[10px] font-semibold text-violet-700">
                      <MailIcon className="w-2.5 h-2.5" /> {n.emailKey}
                    </span>
                  )}
                </div>
                <p className="text-xs font-bold text-gray-900 leading-tight">{n.label}</p>
                <p className="text-[11px] text-gray-500 leading-snug">{n.description}</p>
              </div>
              {i < visible.length - 1 && <div className="self-center text-gray-300 text-sm">→</div>}
            </div>
          ))}
        </div>
      ) : (
        /* ── Edit view ── */
        <div className="flex flex-col gap-5">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Title"><input value={flow.title} onChange={(e) => setFlow({ ...flow, title: e.target.value })} className={inputCls} /></Field>
            <Field label="Intro"><input value={flow.intro} onChange={(e) => setFlow({ ...flow, intro: e.target.value })} className={inputCls} /></Field>
          </div>

          <div>
            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-widest mb-2">Flow stages</p>
            <div className="flex flex-col gap-2">
              {flow.nodes.map((n, i) => (
                <div key={n.id} className={`border rounded-xl p-3 grid grid-cols-12 gap-2 items-start transition-colors ${n.hidden ? 'bg-amber-50/60 border-amber-200 opacity-80' : 'bg-white'}`}>
                  <div className="col-span-12 sm:col-span-3 flex flex-col gap-1">
                    {n.hidden && (
                      <span className="inline-flex w-fit items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-[10px] font-bold text-amber-700 uppercase tracking-wide">
                        <EyeOffIcon className="w-2.5 h-2.5" /> Hidden
                      </span>
                    )}
                    <input value={n.label} onChange={(e) => updateNode(n.id, { label: e.target.value })} className={inputCls} placeholder="Label" />
                  </div>
                  <div className="col-span-12 sm:col-span-5">
                    <input value={n.description} onChange={(e) => updateNode(n.id, { description: e.target.value })} className={inputCls} placeholder="Description" />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <select value={n.emailKey ?? ''} onChange={(e) => updateNode(n.id, { emailKey: (e.target.value || null) as FlowNode['emailKey'] })} className={inputCls}>
                      <option value="">No email</option>
                      <option value="invite">Invite</option>
                      <option value="receipt">Receipt</option>
                      <option value="status">Status</option>
                      <option value="payout">Payout</option>
                    </select>
                  </div>
                  <div className="col-span-2 sm:col-span-1 flex items-center justify-center">
                    <input type="color" value={n.color ?? '#0284c7'} onChange={(e) => updateNode(n.id, { color: e.target.value })} className="w-8 h-8 rounded border border-gray-300 bg-white cursor-pointer" title="Colour" />
                  </div>
                  <div className="col-span-6 sm:col-span-1 flex items-center justify-end gap-0.5">
                    <button title="Move up" onClick={() => moveNode(n.id, -1)} disabled={i === 0} className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"><MoveUpIcon className="w-3.5 h-3.5" /></button>
                    <button title="Move down" onClick={() => moveNode(n.id, 1)} disabled={i === flow.nodes.length - 1} className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"><MoveDownIcon className="w-3.5 h-3.5" /></button>
                    <button
                      title={n.hidden ? 'Show this stage in the diagram' : 'Hide this stage from the diagram'}
                      onClick={() => updateNode(n.id, { hidden: !n.hidden })}
                      className={`p-1 rounded ${n.hidden ? 'text-amber-600 hover:text-amber-700' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                      {n.hidden ? <EyeOffIcon className="w-3.5 h-3.5" /> : <EyeIcon className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Email template editor */}
          <div>
            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-widest mb-2">Email templates — edits drive the real sends</p>
            <div className="flex gap-1 mb-3 flex-wrap">
              {EMAIL_TABS.map((t) => (
                <Button key={t.key} small variant={activeEmail === t.key ? 'primary' : 'secondary'} onClick={() => setActiveEmail(t.key)} title={t.desc}>{t.label}</Button>
              ))}
            </div>
            <EmailEditor
              emailKey={activeEmail}
              template={templates[activeEmail]}
              onChange={(t) => setTemplates((prev) => ({ ...prev, [activeEmail]: t }))}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function EmailEditor({ emailKey, template, onChange }: { emailKey: EmailKey; template: { subject: string; body: string }; onChange: (t: { subject: string; body: string }) => void }) {
  const tokens = TT[emailKey];
  const insert = (key: string) => onChange({ ...template, body: `${template.body}{{${key}}}` });
  const preview = PT(template, emailKey);

  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <div className="flex flex-col gap-3">
        <Field label="Subject">
          <input value={template.subject} onChange={(e) => onChange({ ...template, subject: e.target.value })} className={inputCls} />
        </Field>
        <div className="flex flex-wrap gap-1">
          {tokens.map((tk) => (
            <button key={tk.key} onClick={() => insert(tk.key)} className="px-2 py-0.5 rounded-md bg-gray-100 border border-gray-200 text-[11px] font-mono text-gray-600 hover:bg-gray-200" title={`Insert {{${tk.key}}}`}>{`{{${tk.key}}}`}</button>
          ))}
        </div>
        <Field label="Body (HTML)">
          <textarea value={template.body} onChange={(e) => onChange({ ...template, body: e.target.value })} rows={10} className={inputCls + ' font-mono text-[11px]'} />
        </Field>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-widest">Preview</p>
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-2 text-xs text-gray-500">Subject: <span className="font-semibold text-gray-800">{preview.subject}</span></div>
        <div className="rounded-lg border border-gray-200 bg-white p-4 min-h-[220px] text-sm text-gray-700 overflow-auto" dangerouslySetInnerHTML={{ __html: LW(preview.body) }} />
      </div>
    </div>
  );
}