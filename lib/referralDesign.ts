/**
 * lib/referralDesign.ts
 *
 * Landing-page designer — shared types + sanitizer for the Canva-style
 * block canvas. Blocks render above the built-in signup form on the
 * public landing page (/refer/<slug>/<code>); the design is stored as
 * JSON in REFERRAL_PROGRAMS.PAGE_DESIGN (one template per program, shown
 * under every referrer's unique code).
 *
 * Sanitizing is deliberately server-side (no DOM) via a pragmatic
 * regex allowlist: scripts/styles/iframes are stripped, only a small
 * tag set survives, attributes are rebuilt from an allowlist and
 * href/url schemes are restricted. Any admin-authored HTML rendered on
 * the public page must pass through sanitizeRichText.
 */

export type DesignBlockType = 'text' | 'image' | 'button' | 'divider' | 'spacer' | 'form' | 'field';

export type ButtonLinkType = 'form' | 'url';

export type FieldKind = 'text' | 'email' | 'tel' | 'select';

export interface DesignBlock {
  id: string;
  type: DesignBlockType;
  /** text */
  content?: string;
  /** image */
  url?: string;
  alt?: string;
  /** button */
  label?: string;
  linkType?: ButtonLinkType;
  href?: string;
  bgColor?: string;
  textColor?: string;
  borderRadius?: number;
  align?: 'left' | 'center' | 'right';
  /** divider */
  color?: string;
  thickness?: number;
  /** spacer */
  height?: number;
  /** form field */
  fieldType?: FieldKind;
  required?: boolean;
  options?: string[];
}

export interface PageDesign {
  blocks: DesignBlock[];
}

export const DEFAULT_PAGE_DESIGN: PageDesign = { blocks: [] };

const BLOCK_TYPES: DesignBlockType[] = ['text', 'image', 'button', 'divider', 'spacer', 'form', 'field'];

const FIELD_KINDS: FieldKind[] = ['text', 'email', 'tel', 'select'];

export function newBlockId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyDesign(): PageDesign {
  return { blocks: [] };
}

// ─── Rich-text sanitizer (regex allowlist, server-safe) ──────────────────────

const ALLOWED_TAGS = new Set([
  'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'UL', 'OL', 'LI', 'A', 'SPAN', 'DIV', 'H2', 'H3', 'H4',
]);

const SAFE_STYLE_PROPS = /^(color|background-color|font-size|font-weight|font-style|text-align|text-decoration|padding|margin)(\s*:.*)?$/i;
const STYLE_BLOCKLIST = /expression|url\(|@import/i;

const SAFE_HREF = /^(https?:|mailto:|tel:|\/|#)/i;
const SAFE_IMG_SRC = /^(https?:|\/|data:image\/(png|jpe?g|gif|webp);base64,)/i;

function escapeAttr(v: string): string {
  return v.replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
}

export function sanitizeRichText(html: string, maxLen = 6000): string {
  let s = String(html ?? '').slice(0, maxLen);

  // Drop dangerous elements together with their content.
  s = s.replace(/<\s*(script|style|iframe|object|embed|link|meta|form|input|textarea|select|button)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, '');
  s = s.replace(/<\s*(script|style|iframe|object|embed|link|meta|form|input|textarea|select|button)[^>]*\/?>/gi, '');

  // Strip event handlers and any javascript: usage.
  s = s.replace(/\son\w+\s*=\s*("(?:[^"]*)"|'(?:[^']*)'|[^\s>]+)/gi, '');
  s = s.replace(/javascript:/gi, '');

  // Rebuild every tag from the allowlist, dropping unlisted attributes.
  s = s.replace(/<([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g, (full, tagName: string, attrs: string) => {
    const tag = tagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag.toUpperCase())) return `&lt;${tag}&gt;`;

    let out = `<${tag}`;
    const styleMatch = /style\s*=\s*"([^"]*)"/i.exec(attrs);
    if (styleMatch) {
      const safe = styleMatch[1]
        .split(';')
        .map((p) => p.trim())
        .filter((p) => SAFE_STYLE_PROPS.test(p) && !STYLE_BLOCKLIST.test(p))
        .join('; ');
      if (safe) out += ` style="${escapeAttr(safe)}"`;
    }
    if (tag === 'a') {
      const hrefMatch = /href\s*=\s*"([^"]*)"/i.exec(attrs);
      const href = hrefMatch?.[1] ?? '';
      if (SAFE_HREF.test(href)) out += ` href="${escapeAttr(href)}"`;
    }
    return out + '>';
  });

  return s;
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

// ─── Design sanitizer (validates + normalizes the whole JSON) ───────────────

export function sanitizePageDesign(raw: unknown): PageDesign {
  const design: PageDesign = emptyDesign();
  if (!raw || typeof raw !== 'object') return design;

  const candidate = raw as { blocks?: unknown };
  if (!Array.isArray(candidate.blocks)) return design;

  for (const b of candidate.blocks) {
    if (!b || typeof b !== 'object') continue;
    const block = b as Record<string, unknown>;
    const type = block.type as DesignBlockType;
    if (!BLOCK_TYPES.includes(type)) continue;

    const out: DesignBlock = { id: typeof block.id === 'string' ? block.id.slice(0, 40) : newBlockId(), type };
    switch (type) {
      case 'text':
        out.content = sanitizeRichText(typeof block.content === 'string' ? block.content : '');
        break;
      case 'image':
        out.url = typeof block.url === 'string' && SAFE_IMG_SRC.test(block.url) ? block.url.slice(0, 2000) : '';
        out.alt = typeof block.alt === 'string' ? block.alt.slice(0, 200) : '';
        break;
      case 'button':
        out.label = typeof block.label === 'string' ? block.label.slice(0, 120) : 'Join now';
        out.linkType = block.linkType === 'url' ? 'url' : 'form';
        out.href = typeof block.href === 'string' && SAFE_HREF.test(block.href) ? block.href.slice(0, 2000) : '';
        out.bgColor = typeof block.bgColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(block.bgColor) ? block.bgColor : '#0284c7';
        out.textColor = typeof block.textColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(block.textColor) ? block.textColor : '#ffffff';
        out.borderRadius = clamp(block.borderRadius, 0, 40, 10);
        out.align = block.align === 'center' || block.align === 'right' ? block.align : 'left';
        break;
      case 'divider':
        out.color = typeof block.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(block.color) ? block.color : '#e5e7eb';
        out.thickness = clamp(block.thickness, 1, 12, 1);
        break;
      case 'spacer':
        out.height = clamp(block.height, 8, 240, 32);
        break;
      case 'form':
        break; // placeholder — real form is embedded at render time
      case 'field':
        out.label = typeof block.label === 'string' ? block.label.slice(0, 120) : 'New field';
        out.fieldType = FIELD_KINDS.includes(block.fieldType as FieldKind) ? (block.fieldType as FieldKind) : 'text';
        out.required = !!block.required;
        out.options = Array.isArray(block.options)
          ? block.options.filter((o): o is string => typeof o === 'string').map((o) => o.slice(0, 200)).slice(0, 25)
          : undefined;
        break;
    }
    design.blocks.push(out);
  }
  return design;
}

/** Form schema derived from the designer's 'field' blocks — this is what the
 *  public registration form renders (built-ins + these fields) and what the
 *  signup API stores in customData. Keys are the block ids (stable). */
export function formSchemaFromDesign(design: PageDesign): { key: string; label: string; type: FieldKind; required: boolean; options?: string[] }[] {
  return design.blocks
    .filter((b): b is DesignBlock & { type: 'field' } => b.type === 'field' && !!b.label?.trim())
    .map((b) => ({
      key: b.id,
      label: b.label!.trim(),
      type: b.fieldType ?? 'text',
      required: !!b.required,
      ...(b.fieldType === 'select' ? { options: (b.options ?? []).filter(Boolean) } : {}),
    }));
}

export function serializeDesign(design: PageDesign): string {
  return JSON.stringify(design);
}

export function parseDesign(raw: string | null | undefined): PageDesign | null {
  if (!raw) return null;
  try {
    return sanitizePageDesign(JSON.parse(raw));
  } catch {
    return null;
  }
}