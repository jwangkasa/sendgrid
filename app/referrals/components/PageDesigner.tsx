'use client';

import { useState, useCallback } from 'react';
import { apiSend } from './api';
import { Button, Field, inputCls } from './ui';
import type { PageDesign, DesignBlock, ButtonLinkType } from '@/lib/referralDesign';
import { newBlockId, serializeDesign, formSchemaFromDesign } from '@/lib/referralDesign';
import {
  TypeIcon, ImageIcon, MousePointerClickIcon, MinusIcon, SquareDashedIcon,
  MoveUpIcon, MoveDownIcon, Trash2Icon, SaveIcon, BoldIcon, ItalicIcon,
  UnderlineIcon, ListIcon, Link2Icon, AlignLeftIcon, AlignCenterIcon,
  AlignRightIcon, Heading2Icon, Eraser, Maximize2Icon, Minimize2Icon, CopyIcon, GlobeIcon, TextCursorInputIcon, Wand2Icon,
} from 'lucide-react';

interface PageDesignerProps {
  token: string;
  programId: string;
  programSlug: string;
  appBase?: string | null;
  branding?: { imageUrl?: string | null; heroTitle?: string | null; tagline?: string | null };
  initial: PageDesign | null;
  onSaved?: () => void;
}

type BlockPatch = Partial<DesignBlock>;

// ─── WYSIWYG toolbar actions (execCommand is the pragmatic v1 RTE) ────────────

function exec(cmd: string, value?: string) {
  document.execCommand(cmd, false, value);
}

// ─── Palette ─────────────────────────────────────────────────────────────────

const PALETTE: { type: DesignBlock['type']; label: string; icon: React.ReactNode }[] = [
  { type: 'text',    label: 'Text',      icon: <TypeIcon className="w-3.5 h-3.5" /> },
  { type: 'image',   label: 'Image',     icon: <ImageIcon className="w-3.5 h-3.5" /> },
  { type: 'button',  label: 'Button',    icon: <MousePointerClickIcon className="w-3.5 h-3.5" /> },
  { type: 'divider', label: 'Divider',   icon: <MinusIcon className="w-3.5 h-3.5" /> },
  { type: 'spacer',  label: 'Spacer',    icon: <SquareDashedIcon className="w-3.5 h-3.5" /> },
  { type: 'form',    label: 'Sign-up form', icon: <Eraser className="w-3.5 h-3.5" /> },
  { type: 'field',   label: 'Form Field', icon: <TextCursorInputIcon className="w-3.5 h-3.5" /> },
];

export function PageDesigner({ token, programId, programSlug, appBase, branding, initial, onSaved }: PageDesignerProps) {
  const [design, setDesign] = useState<PageDesign>(() => initial && initial.blocks?.length ? initial : { blocks: [] });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Server-provided base wins (runtime-current); build-inlined env is the fallback
  const appBaseUrl = appBase ?? process.env.NEXT_PUBLIC_APP_URL ?? '';
  // Local dev shows localhost — the "Live at" hint is only meaningful on a real domain.
  const isLocalBase = /^(http:\/\/localhost|http:\/\/127\.0\.0\.1)/.test(appBaseUrl);
  const livePattern = appBaseUrl && programSlug ? `${appBaseUrl}/refer/${programSlug}/` : appBaseUrl;

  const selected = design.blocks.find((b) => b.id === selectedId) ?? null;

  const patchBlock = useCallback((id: string, patch: BlockPatch) => {
    setDesign((d) => ({ blocks: d.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));
  }, []);

  const addBlock = useCallback((type: DesignBlock['type']) => {
    const id = newBlockId();
    const block: DesignBlock = { id, type };
    switch (type) {
      case 'text': block.content = '<h2>Tell visitors why they should sign up</h2><p>Add a compelling pitch here, then drop in a button to the registration form.</p>'; break;
      case 'image': block.url = ''; block.alt = ''; break;
      case 'button': block.label = 'Join now'; block.linkType = 'form'; block.bgColor = '#0284c7'; block.textColor = '#ffffff'; block.borderRadius = 10; block.align = 'center'; break;
      case 'divider': block.color = '#e5e7eb'; block.thickness = 1; break;
      case 'spacer': block.height = 32; break;
      case 'form': break;
      case 'field': block.label = 'New field'; block.fieldType = 'text'; block.required = false; break;
    }
    setDesign((d) => ({ blocks: [...d.blocks, block] }));
    setSelectedId(id);
  }, []);

  const removeBlock = useCallback((id: string) => {
    setDesign((d) => ({ blocks: d.blocks.filter((b) => b.id !== id) }));
    setSelectedId((cur) => (cur === id ? null : cur));
  }, []);

  const moveBlock = useCallback((id: string, dir: -1 | 1) => {
    setDesign((d) => {
      const idx = d.blocks.findIndex((b) => b.id === id);
      const to = idx + dir;
      if (idx < 0 || to < 0 || to >= d.blocks.length) return d;
      const blocks = [...d.blocks];
      const [b] = blocks.splice(idx, 1);
      blocks.splice(to, 0, b);
      return { blocks };
    });
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await apiSend(`/api/referrals/programs/${programId}`, token, 'PATCH', {
        pageDesign: serializeDesign(design),
        formSchema: formSchemaFromDesign(design),
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
      onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const copyLiveUrl = () => {
    navigator.clipboard.writeText(`${livePattern}YOUR-CODE`).then(() => {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1500);
    }).catch(() => {});
  };

  /** One-click starter: bring the program's current hero (logo/title/tagline)
   *  into the canvas as editable blocks so the live page matches the design. */
  const loadBranding = () => {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const blocks: DesignBlock[] = [];
    const logoUrl = branding?.imageUrl || 'https://hatchevent.com/wp-content/uploads/2026/03/ChatGPT-Image-Mar-31-2026-10_50_02-AM.png';
    blocks.push({ id: newBlockId(), type: 'image', url: logoUrl, alt: '' });
    if (branding?.heroTitle) blocks.push({ id: newBlockId(), type: 'text', content: `<h2>${esc(branding.heroTitle)}</h2>` });
    if (branding?.tagline) blocks.push({ id: newBlockId(), type: 'text', content: `<p>${esc(branding.tagline)}</p>` });
    setDesign((d) => ({ blocks: [...d.blocks, ...blocks] }));
    setSelectedId(null);
  };

  // ── Block renderer ─────────────────────────────────────────────────────────

  const formInputCls = 'w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm text-gray-400 placeholder-gray-300';

  const renderField = (fb: DesignBlock) => {
    const req = fb.required ? <span className="text-red-500 ml-0.5">*</span> : null;
    if (fb.fieldType === 'select') {
      return (
        <div key={fb.id} className="flex flex-col gap-1">
          <label className="text-xs font-semibold text-gray-600">{fb.label}{req}</label>
          <select disabled tabIndex={-1} className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm text-gray-400">
            {(fb.options ?? []).map((o, i) => <option key={i}>{o}</option>)}
          </select>
        </div>
      );
    }
    const type = fb.fieldType === 'email' ? 'email' : fb.fieldType === 'tel' ? 'tel' : 'text';
    return (
      <div key={fb.id} className="flex flex-col gap-1">
        <label className="text-xs font-semibold text-gray-600">{fb.label}{req}</label>
        <input type={type} disabled readOnly tabIndex={-1} placeholder={fb.label} className={formInputCls} />
      </div>
    );
  };

  const renderBlockContent = (b: DesignBlock) => {
    switch (b.type) {
      case 'text':
        return b.content ? (
          // Content is sanitized server-side (lib/referralDesign.ts) at save time.
          <div className="prose-sm" dangerouslySetInnerHTML={{ __html: b.content }} />
        ) : <p className="text-sm text-gray-400 italic">Empty text block</p>;
      case 'image':
        return b.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={b.url} alt={b.alt ?? ''} className="w-full rounded-lg object-contain" />
        ) : <p className="text-sm text-gray-400 italic text-center py-6">Image — set the URL in properties</p>;
      case 'button':
        return (
          <div className={`flex justify-${b.align ?? 'left'}`}>
            <a
              href={b.linkType === 'url' && b.href ? b.href : '#'}
              target={b.linkType === 'url' && b.href ? '_blank' : undefined}
              rel="noreferrer"
              onClick={(e) => { if (b.linkType === 'form') e.preventDefault(); }}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold shadow-sm"
              style={{ background: b.bgColor ?? '#0284c7', color: b.textColor ?? '#ffffff', borderRadius: b.borderRadius ?? 10 }}
            >
              {b.label ?? 'Join now'}
            </a>
          </div>
        );
      case 'divider':
        return <hr style={{ borderTop: `${b.thickness ?? 1}px solid ${b.color ?? '#e5e7eb'}`, borderBottom: 'none', margin: 0 }} />;
      case 'spacer':
        return <div style={{ height: b.height ?? 32 }} />;
      case 'form':
        return (
          <div className="border border-gray-200 rounded-xl p-4 bg-white shadow-sm">
            <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-2">Sign-up form — live preview</p>
            <div className="flex flex-col gap-2.5">
              <div className="flex items-end gap-2">
                <div className="flex-1 flex flex-col gap-1">
                  <label className="text-xs font-semibold text-gray-600">Your details (Google or manual)</label>
                  <input disabled tabIndex={-1} placeholder="you@example.com" className={formInputCls} />
                </div>
                <button disabled className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-xs text-gray-500 border-b h-10">Google</button>
              </div>
              {[['Full name', 'Your name'], ['Organisation / company', 'Company name'], ['Phone (optional)', '+65…']].map(([label, ph]) => (
                <div key={label} className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-gray-600">{label}</label>
                  <input disabled tabIndex={-1} placeholder={ph} className={formInputCls} />
                </div>
              ))}
              {design.blocks.filter((x) => x.type === 'field').map((fb) => renderField(fb))}
              <label className="flex items-start gap-2 text-xs text-gray-600">
                <input type="checkbox" disabled className="mt-0.5 accent-brand-600" />
                <span>I confirm I wish to sign up, and I consent to HatchEvent contacting me about this referral.</span>
              </label>
              <button disabled className="px-4 py-2.5 rounded-lg bg-brand-600/70 text-white text-sm font-medium cursor-default">Submit sign-up</button>
            </div>
          </div>
        );
      case 'field':
        return renderField(b);
    }
  };

  return (
    <div className={fullscreen ? 'fixed inset-0 z-50 bg-gray-100 overflow-y-auto p-4 flex flex-col gap-3' : 'flex flex-col gap-3'}>
      {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

      {/* Live URL — only shown when the deployment has a real public domain */}
      {appBaseUrl && programSlug && !isLocalBase && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-green-50 border border-green-200 text-xs text-green-800 flex-wrap">
          <GlobeIcon className="w-3.5 h-3.5 shrink-0" />
          <span className="font-medium">Live at:</span>
          <span className="font-mono">{livePattern}YOUR-CODE</span>
          <span className="text-green-700">— append a referrer&apos;s unique code from Referrers → New code, e.g. <span className="font-mono">{appBaseUrl}/r/8XN8A6Y8</span></span>
          <Button small variant="secondary" onClick={copyLiveUrl}>
            <CopyIcon className="w-3 h-3" /> {copiedUrl ? 'Copied!' : 'Copy URL'}
          </Button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 flex-wrap">
          {PALETTE.map((p) => (
            <Button key={p.type} small variant="secondary" onClick={() => addBlock(p.type)}>
              {p.icon} {p.label}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Button small variant="secondary" onClick={loadBranding} title="Add the current logo, title and tagline as editable blocks">
            <Wand2Icon className="w-3.5 h-3.5" /> Load branding
          </Button>
          <Button small variant="secondary" onClick={() => setMobile((m) => !m)}>
            {mobile ? <AlignLeftIcon className="w-3 h-3" /> : <AlignRightIcon className="w-3 h-3" />}
            {mobile ? 'Mobile' : 'Desktop'}
          </Button>
          <Button small variant="secondary" onClick={() => setFullscreen((f) => !f)} title="Fullscreen">
            {fullscreen ? <Minimize2Icon className="w-3.5 h-3.5" /> : <Maximize2Icon className="w-3.5 h-3.5" />}
            {fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          </Button>
          <Button small onClick={save} disabled={saving} title="Save design — publishes the page to the live referral URLs">
            <SaveIcon className="w-3.5 h-3.5" /> {saving ? 'Saving…' : savedFlash ? 'Saved ✓' : 'Save design'}
          </Button>
        </div>
      </div>

      <div className="grid lg:grid-cols-[1fr_280px] gap-4 items-start">
        {/* Canvas */}
        <div className="bg-gray-100 rounded-xl p-4 flex justify-center min-h-[320px]">
          <div className={`bg-white rounded-lg shadow-sm border border-gray-200 transition-all ${mobile ? 'w-[320px]' : 'w-full max-w-xl'}`}>
            {design.blocks.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm text-gray-400">Design your landing page — add text, images, a button to the registration form, and more. Click <strong>Save design</strong> to publish it to the live referral URLs.</p>
                <button onClick={loadBranding} className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-gray-900 text-white hover:bg-gray-700 transition-colors">
                  <Wand2Icon className="w-3.5 h-3.5" /> Load current branding
                </button>
              </div>
            ) : (
              design.blocks.map((b, i) => (
                <div
                  key={b.id}
                  onClick={() => setSelectedId(b.id)}
                  className={`relative px-4 py-2 border border-transparent transition-colors cursor-pointer group ${
                    selectedId === b.id ? 'border-brand-400 ring-1 ring-brand-200 rounded' : 'hover:border-gray-200'
                  }`}
                >
                  {renderBlockContent(b)}

                  {selectedId === b.id && (
                    <div className="absolute -top-3 right-2 flex items-center gap-0.5 bg-white border border-gray-200 rounded-md shadow-sm px-1 py-0.5">
                      <button title="Move up" onClick={(e) => { e.stopPropagation(); moveBlock(b.id, -1); if (i === 0) return; }} disabled={i === 0} className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"><MoveUpIcon className="w-3 h-3" /></button>
                      <button title="Move down" onClick={(e) => { e.stopPropagation(); moveBlock(b.id, 1); }} disabled={i === design.blocks.length - 1} className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"><MoveDownIcon className="w-3 h-3" /></button>
                      <button title="Delete" onClick={(e) => { e.stopPropagation(); removeBlock(b.id); }} className="p-1 text-gray-400 hover:text-red-600"><Trash2Icon className="w-3 h-3" /></button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Properties */}
        <div className="panel p-4 flex flex-col gap-3">
          <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-widest">Properties</p>
          {!selected ? (
            <p className="text-xs text-gray-400">Select a block on the canvas to edit it. Blocks stack top-to-bottom; the Sign-up form block embeds the actual registration form.</p>
          ) : selected.type === 'text' ? (
            <>
              <div className="flex items-center gap-1 flex-wrap">
                {[
                  { icon: <BoldIcon className="w-3.5 h-3.5" />, cmd: 'bold', title: 'Bold' },
                  { icon: <ItalicIcon className="w-3.5 h-3.5" />, cmd: 'italic', title: 'Italic' },
                  { icon: <UnderlineIcon className="w-3.5 h-3.5" />, cmd: 'underline', title: 'Underline' },
                  { icon: <ListIcon className="w-3.5 h-3.5" />, cmd: 'insertUnorderedList', title: 'Bullet list' },
                  { icon: <Heading2Icon className="w-3.5 h-3.5" />, cmd: 'formatBlock', value: 'H2', title: 'Heading' },
                  { icon: <AlignLeftIcon className="w-3.5 h-3.5" />, cmd: 'justifyLeft', title: 'Align left' },
                  { icon: <AlignCenterIcon className="w-3.5 h-3.5" />, cmd: 'justifyCenter', title: 'Align center' },
                  { icon: <AlignRightIcon className="w-3.5 h-3.5" />, cmd: 'justifyRight', title: 'Align right' },
                ].map((b, i) => (
                  <button
                    key={i}
                    title={b.title}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => exec(b.cmd, b.value)}
                    className="p-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 hover:text-brand-600"
                  >
                    {b.icon}
                  </button>
                ))}
                <button
                  title="Add link"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { const url = window.prompt('Link URL (https://…, mailto:, tel:…)'); if (url) exec('createLink', url); }}
                  className="p-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 hover:text-brand-600"
                >
                  <Link2Icon className="w-3.5 h-3.5" />
                </button>
              </div>
              <div
                ref={(el) => { if (el && el.innerHTML !== (selected.content ?? '')) { el.innerHTML = selected.content ?? ''; } }}
                contentEditable
                suppressContentEditableWarning
                onInput={(e) => patchBlock(selected.id, { content: (e.target as HTMLDivElement).innerHTML })}
                className="min-h-[160px] border border-gray-200 rounded-lg p-3 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-brand-500 overflow-y-auto"
                style={{ maxHeight: 260 }}
              />
            </>
          ) : selected.type === 'image' ? (
            <>
              <Field label="Image URL"><input value={selected.url ?? ''} onChange={(e) => patchBlock(selected.id, { url: e.target.value })} className={inputCls} placeholder="https://…" /></Field>
              <Field label="Alt text"><input value={selected.alt ?? ''} onChange={(e) => patchBlock(selected.id, { alt: e.target.value })} className={inputCls} /></Field>
            </>
          ) : selected.type === 'button' ? (
            <>
              <Field label="Label"><input value={selected.label ?? ''} onChange={(e) => patchBlock(selected.id, { label: e.target.value })} className={inputCls} /></Field>
              <Field label="Does it lead to…">
                <select value={selected.linkType ?? 'form'} onChange={(e) => patchBlock(selected.id, { linkType: e.target.value as ButtonLinkType })} className={inputCls}>
                  <option value="form">The registration form on this page</option>
                  <option value="url">An external URL</option>
                </select>
              </Field>
              {selected.linkType === 'url' && (
                <Field label="External URL"><input value={selected.href ?? ''} onChange={(e) => patchBlock(selected.id, { href: e.target.value })} className={inputCls} placeholder="https://…" /></Field>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Field label="Background"><input type="color" value={selected.bgColor ?? '#0284c7'} onChange={(e) => patchBlock(selected.id, { bgColor: e.target.value })} className="w-full h-9 rounded-lg border border-gray-300 bg-white" /></Field>
                <Field label="Text"><input type="color" value={selected.textColor ?? '#ffffff'} onChange={(e) => patchBlock(selected.id, { textColor: e.target.value })} className="w-full h-9 rounded-lg border border-gray-300 bg-white" /></Field>
              </div>
              <Field label={`Corner radius — ${selected.borderRadius ?? 10}px`}>
                <input type="range" min={0} max={40} value={selected.borderRadius ?? 10} onChange={(e) => patchBlock(selected.id, { borderRadius: Number(e.target.value) })} className="w-full accent-brand-600" />
              </Field>
              <Field label="Alignment">
                <div className="flex gap-1">
                  {(['left', 'center', 'right'] as const).map((a) => (
                    <button key={a} onClick={() => patchBlock(selected.id, { align: a })} className={`p-1.5 rounded border ${selected.align === a ? 'border-brand-400 text-brand-600' : 'border-gray-200 text-gray-500'}`}>
                      {a === 'left' ? <AlignLeftIcon className="w-3.5 h-3.5" /> : a === 'center' ? <AlignCenterIcon className="w-3.5 h-3.5" /> : <AlignRightIcon className="w-3.5 h-3.5" />}
                    </button>
                  ))}
                </div>
              </Field>
            </>
          ) : selected.type === 'divider' ? (
            <>
              <Field label="Color"><input type="color" value={selected.color ?? '#e5e7eb'} onChange={(e) => patchBlock(selected.id, { color: e.target.value })} className="w-full h-9 rounded-lg border border-gray-300 bg-white" /></Field>
              <Field label={`Thickness — ${selected.thickness ?? 1}px`}>
                <input type="range" min={1} max={12} value={selected.thickness ?? 1} onChange={(e) => patchBlock(selected.id, { thickness: Number(e.target.value) })} className="w-full accent-brand-600" />
              </Field>
            </>
          ) : selected.type === 'spacer' ? (
            <Field label={`Height — ${selected.height ?? 32}px`}>
              <input type="range" min={8} max={240} value={selected.height ?? 32} onChange={(e) => patchBlock(selected.id, { height: Number(e.target.value) })} className="w-full accent-brand-600" />
            </Field>
          ) : selected.type === 'field' ? (
            <>
              <Field label="Label"><input value={selected.label ?? ''} onChange={(e) => patchBlock(selected.id, { label: e.target.value })} className={inputCls} placeholder="e.g. Company size" /></Field>
              <Field label="Type">
                <select value={selected.fieldType ?? 'text'} onChange={(e) => patchBlock(selected.id, { fieldType: e.target.value as DesignBlock['fieldType'] })} className={inputCls}>
                  <option value="text">Text</option>
                  <option value="email">Email</option>
                  <option value="tel">Phone</option>
                  <option value="select">Dropdown</option>
                </select>
              </Field>
              {selected.fieldType === 'select' && (
                <Field label="Options (comma separated)">
                  <input value={(selected.options ?? []).join(', ')} onChange={(e) => patchBlock(selected.id, { options: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} className={inputCls} placeholder="Option 1, Option 2" />
                </Field>
              )}
              <label className="flex items-center gap-2 text-xs font-medium text-gray-600 cursor-pointer">
                <input type="checkbox" checked={!!selected.required} onChange={(e) => patchBlock(selected.id, { required: e.target.checked })} className="accent-brand-600" /> Required
              </label>
              <p className="text-[11px] text-gray-400">This field appears on the live registration form after the built-in name/email/company/phone fields.</p>
            </>
          ) : (
            <p className="text-xs text-gray-400">The registration form appears here automatically — no configuration needed.</p>
          )}
        </div>
      </div>
    </div>
  );
}