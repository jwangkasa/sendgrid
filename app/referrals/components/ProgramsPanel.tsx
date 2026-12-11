'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiSend, ProgramAdmin, RuleAdmin, TypeRow } from './api';
import { Button, Field, Modal, StatusBadge, inputCls } from './ui';
import { SaveIcon } from 'lucide-react';
import { PageDesigner } from './PageDesigner';
import type { PageDesign } from '@/lib/referralDesign';

interface ProgramsResponse { programs: ProgramAdmin[] }
interface TypesResponse { partnerTypes: TypeRow[]; targetTypes: TypeRow[]; rewardTypes: TypeRow[] }
interface ProgramDetail { program: ProgramAdmin; rules: RuleAdmin[]; appBase?: string | null }

interface FormFieldDraft {
  key: string;
  label: string;
  type: 'text' | 'email' | 'tel' | 'select';
  required: boolean;
  options?: string[];
}

type RuleKey = string; // `${partnerTypeId}:${targetTypeId}`

interface RuleDraft {
  allowed: boolean;
  rewardTypeId: string | null;
  rewardAmount: string;
  currency: string;
  restrictionNote: string;
  active: boolean;
}

const emptyDraft = (): RuleDraft => ({ allowed: false, rewardTypeId: null, rewardAmount: '20', currency: 'SGD', restrictionNote: '', active: true });

function parseFormSchema(raw: string | null | undefined): FormFieldDraft[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object')
      .map((f) => ({
        key: typeof f.key === 'string' ? f.key : `field_${Math.random().toString(36).slice(2, 8)}`,
        label: typeof f.label === 'string' ? f.label : '',
        type: f.type === 'email' || f.type === 'tel' || f.type === 'select' ? f.type : 'text',
        required: !!f.required,
        options: Array.isArray(f.options) ? f.options.filter((o): o is string => typeof o === 'string') : undefined,
      }));
  } catch {
    return [];
  }
}

export function ProgramsPanel({ token }: { token: string }) {
  const [programs, setPrograms] = useState<ProgramAdmin[]>([]);
  const [partnerTypes, setPartnerTypes] = useState<TypeRow[]>([]);
  const [targetTypes, setTargetTypes] = useState<TypeRow[]>([]);
  const [rewardTypes, setRewardTypes] = useState<TypeRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'settings' | 'matrix' | 'design' | 'form'>('matrix');
  const [design, setDesign] = useState<PageDesign | null>(null);
  const [appBase, setAppBase] = useState<string | null>(null);
  const [formFields, setFormFields] = useState<FormFieldDraft[]>([]);

  // create form
  const [cName, setCName] = useState('');
  const [cSlug, setCSlug] = useState('');
  const [cProtection, setCProtection] = useState('90');
  const [cAttribution, setCAttribution] = useState('30');
  const [cExtension, setCExtension] = useState('90');
  const [cExpiry, setCExpiry] = useState('');
  const [cHero, setCHero] = useState('');
  const [cTagline, setCTagline] = useState('');
  const [cColor, setCColor] = useState('#f59e0b');
  const [cTerms, setCTerms] = useState('');

  // settings form
  const [sForm, setSForm] = useState<Record<string, string>>({});

  // matrix state
  const [drafts, setDrafts] = useState<Record<RuleKey, RuleDraft>>({});
  const [dirty, setDirty] = useState(0);

  const load = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const [p, t] = await Promise.all([
        apiGet<ProgramsResponse>('/api/referrals/programs', token),
        apiGet<TypesResponse>('/api/referrals/types', token),
      ]);
      setPrograms(p.programs);
      setPartnerTypes(t.partnerTypes.filter((x) => x.ACTIVE === 1));
      setTargetTypes(t.targetTypes.filter((x) => x.ACTIVE === 1));
      setRewardTypes(t.rewardTypes.filter((x) => x.ACTIVE === 1));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setBusy(false);
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  const openDetail = async (id: string) => {
    setSelectedId(id);
    setSubTab('matrix');
    setBusy(true);
    setError(null);
    try {
      const detail = await apiGet<ProgramDetail>(`/api/referrals/programs/${id}`, token);
      const prog = detail.program;
      setDesign(prog.pageDesign ?? null);
      setAppBase(detail.appBase ?? null);
      setFormFields(parseFormSchema(prog.FORM_SCHEMA));
      setSForm({
        name: prog.NAME, status: prog.STATUS, protection: String(prog.PROTECTION_DAYS),
        attribution: String(prog.ATTRIBUTION_DAYS), extension: String(prog.EXTENSION_DAYS),
        expiresAt: prog.EXPIRES_AT ? prog.EXPIRES_AT.slice(0, 16) : '',
        hero: prog.HERO_TITLE ?? '', tagline: prog.TAGLINE ?? '',
        imageUrl: prog.IMAGE_URL ?? '', color: prog.ACCENT_COLOR ?? '#f59e0b',
        terms: prog.TERMS_TEXT ?? '',
      });
      // seed drafts for every (partner type x target type) pair
      const next: Record<RuleKey, RuleDraft> = {};
      for (const pt of partnerTypes) {
        for (const tt of targetTypes) {
          const key = `${pt.ID}:${tt.ID}`;
          const rule = detail.rules.find((r) => r.PARTNER_TYPE_ID === pt.ID && r.TARGET_TYPE_ID === tt.ID);
          next[key] = rule
            ? {
                allowed: rule.ALLOWED === 'Y' && rule.ACTIVE === 1,
                rewardTypeId: rule.REWARD_TYPE_ID,
                rewardAmount: rule.REWARD_AMOUNT != null ? String(rule.REWARD_AMOUNT) : '20',
                currency: rule.CURRENCY,
                restrictionNote: rule.RESTRICTION_NOTE ?? '',
                active: rule.ACTIVE === 1,
              }
            : emptyDraft();
        }
      }
      setDrafts(next);
      setDirty(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load program');
    } finally {
      setBusy(false);
    }
  };

  const setDraft = (key: RuleKey, patch: Partial<RuleDraft>) => {
    setDrafts((d) => ({ ...d, [key]: { ...d[key], ...patch } }));
    setDirty((n) => n + 1);
  };

  const saveMatrix = async () => {
    setBusy(true);
    setError(null);
    let ok = true;
    for (const [key, d] of Object.entries(drafts)) {
      if (selectedId == null) continue;
      if (d.allowed && !d.rewardTypeId) { setError('Every allowed cell needs a reward type'); ok = false; break; }
      const [partnerTypeId, targetTypeId] = key.split(':');
      const res = await apiSend<{ ok: boolean }>('/api/referrals/rules', token, 'POST', {
        programId: selectedId, partnerTypeId, targetTypeId,
        allowed: d.allowed,
        rewardTypeId: d.allowed ? d.rewardTypeId : null,
        rewardAmount: d.allowed ? parseFloat(d.rewardAmount) || 0 : null,
        currency: d.currency,
        restrictionNote: d.allowed ? (d.restrictionNote || null) : null,
        active: d.allowed ? d.active : false,
      }).catch((e) => { setError(e.message); return null; });
      if (!res) { ok = false; break; }
    }
    setBusy(false);
    if (ok) {
      setDirty(0);
      if (selectedId) await openDetail(selectedId);
    }
  };

  const saveSettings = async () => {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      await apiSend(`/api/referrals/programs/${selectedId}`, token, 'PATCH', {
        name: sForm.name, status: sForm.status,
        protectionDays: parseInt(sForm.protection, 10) || 90,
        attributionDays: parseInt(sForm.attribution, 10) || 30,
        extensionDays: parseInt(sForm.extension, 10) || 90,
        expiresAt: sForm.expiresAt ? new Date(sForm.expiresAt).toISOString() : null,
        heroTitle: sForm.hero || null, tagline: sForm.tagline || null,
        imageUrl: sForm.imageUrl || null, accentColor: sForm.color || null,
        termsText: sForm.terms || null,
      });
      await load();
      await openDetail(selectedId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const saveFormFields = async () => {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      const clean = formFields
        .filter((f) => f.label.trim())
        .map((f) => ({
          key: f.key || `field_${Math.random().toString(36).slice(2, 8)}`,
          label: f.label.trim(),
          type: f.type,
          required: f.required,
          ...(f.type === 'select' ? { options: (f.options ?? []).filter(Boolean) } : {}),
        }));
      await apiSend(`/api/referrals/programs/${selectedId}`, token, 'PATCH', { formSchema: clean });
      await load();
      await openDetail(selectedId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const patchFormField = (index: number, patch: Partial<FormFieldDraft>) => {
    setFormFields((list) => list.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  };

  const createProgram = async () => {
    if (!cName.trim() || !cSlug.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiSend('/api/referrals/programs', token, 'POST', {
        name: cName.trim(), slug: cSlug.trim(), protectionDays: parseInt(cProtection, 10) || 90,
        attributionDays: parseInt(cAttribution, 10) || 30, extensionDays: parseInt(cExtension, 10) || 90,
        expiresAt: cExpiry || null, heroTitle: cHero || undefined, tagline: cTagline || undefined,
        accentColor: cColor, termsText: cTerms || undefined,
      });
      setCreateOpen(false);
      setCName(''); setCSlug(''); setCHero(''); setCTagline(''); setCTerms('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const endProgram = async (id: string, name: string) => {
    if (!window.confirm(`End program "${name}"? New signups will be blocked; history is kept.`)) return;
    setBusy(true);
    setError(null);
    try {
      await apiSend(`/api/referrals/programs/${id}`, token, 'DELETE', {});
      if (selectedId === id) setSelectedId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const key = (ptId: string, ttId: string): RuleKey => `${ptId}:${ttId}`;

  return (
    <div className="flex flex-col gap-3">
      {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

      <div className="flex justify-end">
        <Button onClick={() => setCreateOpen(true)}>+ New program</Button>
      </div>

      <div className="grid md:grid-cols-[280px_1fr] gap-4 items-start">
        {/* Program list */}
        <div className="flex flex-col gap-2">
          {busy && programs.length === 0 ? (
            <div className="panel p-6 text-center text-gray-400 text-sm">Loading…</div>
          ) : programs.length === 0 ? (
            <div className="panel p-6 text-center text-gray-400 text-sm">No programs yet.</div>
          ) : (
            programs.map((p) => (
              <button
                key={p.ID}
                onClick={() => void openDetail(p.ID)}
                className={`panel p-3 text-left hover:border-brand-300 transition-colors ${selectedId === p.ID ? 'border-brand-400 ring-1 ring-brand-200' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-900">{p.NAME}</span>
                  <StatusBadge status={p.STATUS} />
                </div>
                <div className="text-[11px] text-gray-500 mt-1">
                  slug: {p.SLUG} · {p.RULE_COUNT ?? 0} rules · {p.REFERRAL_COUNT ?? 0} referrals
                </div>
                {p.EXPIRES_AT && <div className="text-[10px] text-amber-600 mt-0.5">expires {new Date(p.EXPIRES_AT).toLocaleDateString()}</div>}
              </button>
            ))
          )}
        </div>

        {/* Detail / editor */}
        {selectedId === null ? (
          <div className="panel p-10 text-center text-sm text-gray-400">Select a program to edit its settings and reward matrix.</div>
        ) : (
          <div className="panel p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div className="flex gap-1">
                <Button small variant={subTab === 'matrix' ? 'primary' : 'secondary'} onClick={() => setSubTab('matrix')}>Reward matrix</Button>
                <Button small variant={subTab === 'settings' ? 'primary' : 'secondary'} onClick={() => setSubTab('settings')}>Settings</Button>
                <Button small variant={subTab === 'form' ? 'primary' : 'secondary'} onClick={() => setSubTab('form')}>Form fields</Button>
                <Button small variant={subTab === 'design' ? 'primary' : 'secondary'} onClick={() => setSubTab('design')}>Landing page</Button>
              </div>
              <Button small variant="danger" onClick={() => selectedId && endProgram(selectedId, sForm.name || 'this program')}>End program</Button>
            </div>

            {subTab === 'design' && (
              <PageDesigner
                key={selectedId}
                token={token}
                programId={selectedId}
                programSlug={programs.find((p) => p.ID === selectedId)?.SLUG ?? ''}
                appBase={appBase}
                initial={design}
                onSaved={() => void load()}
              />
            )}

            {subTab === 'form' && (
              <div className="flex flex-col gap-3">
                <p className="text-[11px] text-gray-500">
                  Full name, email, organisation, phone and the consent checkbox are always shown. Add extra fields below — they appear on the public registration form right after the built-in ones.
                </p>
                <div className="flex flex-col gap-2">
                  {formFields.length === 0 && (
                    <div className="panel px-4 py-6 text-center text-sm text-gray-400">No custom fields yet.</div>
                  )}
                  {formFields.map((f, i) => (
                    <div key={f.key} className="border border-gray-200 rounded-xl p-3 grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-4">
                        <input value={f.label} onChange={(e) => patchFormField(i, { label: e.target.value })} placeholder="Field label" className={inputCls} />
                      </div>
                      <div className="col-span-2">
                        <select value={f.type} onChange={(e) => patchFormField(i, { type: e.target.value as FormFieldDraft['type'] })} className={inputCls}>
                          <option value="text">Text</option>
                          <option value="email">Email</option>
                          <option value="tel">Phone</option>
                          <option value="select">Dropdown</option>
                        </select>
                      </div>
                      {f.type === 'select' ? (
                        <div className="col-span-4">
                          <input
                            value={(f.options ?? []).join(', ')}
                            onChange={(e) => patchFormField(i, { options: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                            placeholder="Options, comma separated"
                            className={inputCls}
                          />
                        </div>
                      ) : (
                        <div className="col-span-4" />
                      )}
                      <label className="col-span-1 flex items-center justify-center gap-1 text-[11px] font-medium text-gray-500 cursor-pointer">
                        <input type="checkbox" checked={f.required} onChange={(e) => patchFormField(i, { required: e.target.checked })} className="accent-brand-600" /> Req
                      </label>
                      <div className="col-span-1 flex justify-end">
                        <Button small variant="ghost" onClick={() => setFormFields((l) => l.filter((_, x) => x !== i))}>Remove</Button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between">
                  <Button small variant="secondary" onClick={() => setFormFields((l) => [...l, { key: `field_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, label: '', type: 'text', required: false }])}>
                    + Add field
                  </Button>
                  <Button small onClick={saveFormFields} disabled={busy}><SaveIcon className="w-3.5 h-3.5" /> Save form</Button>
                </div>
              </div>
            )}

            {subTab === 'settings' ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Program name">
                  <input value={sForm.name ?? ''} onChange={(e) => setSForm({ ...sForm, name: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Status">
                  <select value={sForm.status ?? 'active'} onChange={(e) => setSForm({ ...sForm, status: e.target.value })} className={inputCls}>
                    <option value="active">Active</option><option value="paused">Paused</option><option value="ended">Ended</option>
                  </select>
                </Field>
                <Field label="Protection (days)">
                  <input type="number" value={sForm.protection ?? ''} onChange={(e) => setSForm({ ...sForm, protection: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Attribution (days)">
                  <input type="number" value={sForm.attribution ?? ''} onChange={(e) => setSForm({ ...sForm, attribution: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Extension (days)">
                  <input type="number" value={sForm.extension ?? ''} onChange={(e) => setSForm({ ...sForm, extension: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Program expiry">
                  <input type="datetime-local" value={sForm.expiresAt ?? ''} onChange={(e) => setSForm({ ...sForm, expiresAt: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Hero title">
                  <input value={sForm.hero ?? ''} onChange={(e) => setSForm({ ...sForm, hero: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Tagline">
                  <input value={sForm.tagline ?? ''} onChange={(e) => setSForm({ ...sForm, tagline: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Image URL">
                  <input value={sForm.imageUrl ?? ''} onChange={(e) => setSForm({ ...sForm, imageUrl: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Accent color">
                  <input type="color" value={sForm.color ?? '#f59e0b'} onChange={(e) => setSForm({ ...sForm, color: e.target.value })} className="w-full h-10 rounded-lg border border-gray-300 bg-white" />
                </Field>
                <div className="col-span-2">
                  <Field label="Terms text (shown at referrer onboarding)">
                    <textarea rows={3} value={sForm.terms ?? ''} onChange={(e) => setSForm({ ...sForm, terms: e.target.value })} className={inputCls} />
                  </Field>
                </div>
                <div className="col-span-2 flex justify-end">
                  <Button onClick={saveSettings} disabled={busy}><SaveIcon className="w-3.5 h-3.5" /> Save settings</Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-[11px] text-gray-500">
                  Rows = partner types · Columns = who they can refer · Tick a cell to allow, set the reward and note.
                  Cells that are unticked are &ldquo;not offered&rdquo; for that partner type.
                </p>
                <div className="overflow-x-auto border border-gray-200 rounded-lg">
                  <table className="w-full text-left text-xs min-w-[640px]">
                    <thead>
                      <tr className="bg-gray-50 text-gray-500 uppercase tracking-wider text-[10px]">
                        <th className="px-3 py-2 font-semibold border-b border-gray-200">Partner type</th>
                        {targetTypes.map((tt) => (
                          <th key={tt.ID} className="px-3 py-2 font-semibold border-b border-gray-200 text-center">{tt.NAME}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {partnerTypes.map((pt) => (
                        <tr key={pt.ID} className="border-b border-gray-100 align-top">
                          <td className="px-3 py-2.5 font-semibold text-gray-800">{pt.NAME}</td>
                          {targetTypes.map((tt) => {
                            const k = key(pt.ID, tt.ID);
                            const d = drafts[k] ?? emptyDraft();
                            return (
                              <td key={tt.ID} className={`px-3 py-2.5 ${d.allowed ? 'bg-green-50/40' : ''}`}>
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input type="checkbox" checked={d.allowed} onChange={(e) => setDraft(k, { allowed: e.target.checked })} className="accent-brand-600" />
                                  <span className="text-[10px] uppercase font-semibold text-gray-500">{d.allowed ? 'Allowed' : 'Not offered'}</span>
                                </label>
                                {d.allowed && (
                                  <div className="flex flex-col gap-1 mt-1.5">
                                    <select value={d.rewardTypeId ?? ''} onChange={(e) => setDraft(k, { rewardTypeId: e.target.value || null })} className="text-[11px] px-1.5 py-1 rounded border border-gray-300">
                                      <option value="">Reward…</option>
                                      {rewardTypes.map((rt) => <option key={rt.ID} value={rt.ID}>{rt.NAME}</option>)}
                                    </select>
                                    <div className="flex gap-1">
                                      <input type="number" min="0" step="0.01" value={d.rewardAmount} onChange={(e) => setDraft(k, { rewardAmount: e.target.value })} className="text-[11px] px-1.5 py-1 rounded border border-gray-300 w-16" />
                                      <input value={d.currency} onChange={(e) => setDraft(k, { currency: e.target.value.toUpperCase() })} className="text-[11px] px-1.5 py-1 rounded border border-gray-300 w-14" />
                                    </div>
                                    <input
                                      value={d.restrictionNote}
                                      onChange={(e) => setDraft(k, { restrictionNote: e.target.value })}
                                      placeholder="Restriction note (optional)"
                                      className="text-[11px] px-1.5 py-1 rounded border border-gray-300"
                                    />
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-gray-400">{dirty > 0 ? `${dirty > 0 ? 'Unsaved changes' : ''}` : 'All changes saved'}</span>
                  <Button onClick={saveMatrix} disabled={busy}><SaveIcon className="w-3.5 h-3.5" /> Save</Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create program */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New program" wide>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Program name"><input value={cName} onChange={(e) => setCName(e.target.value)} className={inputCls} placeholder="e.g. Egg Program" /></Field>
          <Field label="Slug (URL)"><input value={cSlug} onChange={(e) => setCSlug(e.target.value)} className={inputCls} placeholder="egg" /></Field>
          <Field label="Protection days"><input type="number" value={cProtection} onChange={(e) => setCProtection(e.target.value)} className={inputCls} /></Field>
          <Field label="Attribution days"><input type="number" value={cAttribution} onChange={(e) => setCAttribution(e.target.value)} className={inputCls} /></Field>
          <Field label="Extension days"><input type="number" value={cExtension} onChange={(e) => setCExtension(e.target.value)} className={inputCls} /></Field>
          <Field label="Expires at (optional)"><input type="datetime-local" value={cExpiry} onChange={(e) => setCExpiry(e.target.value)} className={inputCls} /></Field>
          <Field label="Hero title"><input value={cHero} onChange={(e) => setCHero(e.target.value)} className={inputCls} /></Field>
          <Field label="Accent color"><input type="color" value={cColor} onChange={(e) => setCColor(e.target.value)} className="w-full h-10 rounded-lg border border-gray-300 bg-white" /></Field>
          <div className="col-span-2">
            <Field label="Tagline"><input value={cTagline} onChange={(e) => setCTagline(e.target.value)} className={inputCls} /></Field>
          </div>
          <div className="col-span-2">
            <Field label="Terms text"><textarea rows={2} value={cTerms} onChange={(e) => setCTerms(e.target.value)} className={inputCls} /></Field>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
          <Button onClick={createProgram} disabled={busy || !cName.trim() || !cSlug.trim()}>Create</Button>
        </div>
      </Modal>
    </div>
  );
}