import { describe, expect, it } from 'vitest';
import { parseHeadings } from './headingParser';
import { relativeHeadingHref, resolveWorkspaceLink } from './workspaceLinks';
import { lintReferences } from '../linting/referenceParser';

const source = 'docs/a/intro.md';
const target = 'docs/nested/Über (draft).md';
const documents = [
  { path: source, identity: 1, headings: parseHeadings('# Source') },
  { path: target, identity: 2, headings: parseHeadings('# 世界\n# 世界') },
];

describe('workspace heading links', () => {
  it('round-trips nested encoded file paths and Unicode duplicate anchors', () => {
    const href = relativeHeadingHref(source, target, '世界-1');
    expect(href).toBe('../nested/%C3%9Cber%20%28draft%29.md#%E4%B8%96%E7%95%8C-1');
    expect(resolveWorkspaceLink(href, source, documents)).toEqual({
      kind: 'document', path: target, fragment: '世界-1', line: 2,
    });
    expect(resolveWorkspaceLink('#source', source, documents)).toMatchObject({ kind: 'document', path: source, line: 1 });
    expect(resolveWorkspaceLink('/docs/a/intro.md', target, documents)).toMatchObject({ kind: 'document', path: source, line: 1 });
  });

  it('distinguishes external links, missing files/headings, malformed escapes, and project escapes', () => {
    for (const href of ['https://example.com/guide.md', 'mailto:author@example.com', '//example.com/a.md', 'image.png']) {
      expect(resolveWorkspaceLink(href, source, documents)).toEqual({ kind: 'external' });
    }
    for (const href of ['missing.md#target', '#missing', '../x.md#%E0%A4%A', '../../../outside.md']) {
      expect(resolveWorkspaceLink(href, source, documents).kind).toBe('broken');
    }
  });

  it('lints real cross-file links and definition references without flagging repeated valid links', () => {
    const href = relativeHeadingHref(source, target, '世界-1');
    const content = `# Source\n\n[One](${href}) [Again](${href})\n\n[Defined][target]\n\n[target]: ${href}\n\n[Broken](missing.md#gone)`;
    const errors = lintReferences(content, { path: source, documents });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ type: 'broken_reference', reference: 'missing.md#gone', line: 9 });
    expect(lintReferences(`[Target](${href})`, { path: source, documents: documents.slice(0, 1) })).toHaveLength(1);
  });
});
