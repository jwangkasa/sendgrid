/**
 * Tests for lib/referralOverview.ts — token rendering + template/flow sanitize.
 * Pure module (no DB), so no mocks needed.
 */
import { describe, it, expect } from 'vitest';
import {
  renderTemplate, escapeHtml, previewTemplate, sanitizeTemplates, sanitizeFlow,
  DEFAULT_TEMPLATES, DEFAULT_FLOW,
} from '@/lib/referralOverview';

describe('renderTemplate', () => {
  it('replaces known tokens with HTML-escaped values', () => {
    expect(renderTemplate('Hi {{name}}', { name: '<b>Joni</b>' })).toBe('Hi &lt;b&gt;Joni&lt;/b&gt;');
  });

  it('leaves unknown tokens intact', () => {
    expect(renderTemplate('Hi {{name}} {{code}}', { name: 'A' })).toBe('Hi A {{code}}');
  });

  it('handles surrounding spaces in the token', () => {
    expect(renderTemplate('{{ name }}', { name: 'X' })).toBe('X');
  });

  it('escapes quotes so attribute injection is blocked', () => {
    const out = renderTemplate('<a href="{{url}}">x</a>', { url: '"><script>' });
    expect(out).not.toContain('<script>');
    expect(out).toContain('&quot;');
  });
});

describe('escapeHtml', () => {
  it('escapes the five special chars', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});

describe('previewTemplate', () => {
  it('fills invite with sample tokens and no leftover placeholders', () => {
    const { subject, body } = previewTemplate(DEFAULT_TEMPLATES.invite, 'invite');
    expect(subject).toContain('Nest Program');
    expect(body).toContain('8XN8A6Y8');
    expect(body).not.toContain('{{');
  });
});

describe('sanitizeTemplates', () => {
  it('strips script tags from an email body', () => {
    const out = sanitizeTemplates({ invite: { subject: 's', body: '<p>hi</p><script>alert(1)</script>' } });
    expect(out.invite.body).toContain('<p>hi</p>');
    expect(out.invite.body.toLowerCase()).not.toContain('script');
  });

  it('falls back to defaults for non-object input', () => {
    const out = sanitizeTemplates(null);
    expect(out.payout.subject).toBe(DEFAULT_TEMPLATES.payout.subject);
  });
});

describe('sanitizeFlow', () => {
  it('keeps allowed nodes and drops invalid ones', () => {
    const out = sanitizeFlow({ title: 'T', intro: 'I', nodes: [{ id: 'share', label: 'L', description: 'D', color: '#fff' }, { label: 'no id' }] });
    expect(out.nodes).toHaveLength(1);
    expect(out.nodes[0].id).toBe('share');
  });

  it('falls back to the default flow when empty', () => {
    const out = sanitizeFlow({ nodes: [] });
    expect(out.nodes).toHaveLength(DEFAULT_FLOW.nodes.length);
  });

  it('rejects an invalid colour and non-allowlisted emailKey', () => {
    const out = sanitizeFlow({ nodes: [{ id: 'a', label: 'x', description: 'y', color: 'javascript:1', emailKey: 'admin' }] });
    expect(out.nodes[0].color).toBeUndefined();
    expect(out.nodes[0].emailKey).toBeNull();
  });
});