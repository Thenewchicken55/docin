import { describe, expect, it } from 'vitest';
import type { DocumentFile } from '../../types/workspace';
import { buildProjectComposition } from './composition';

const file = (path: string, content: string): DocumentFile => ({ path, name: path.split('/').pop()!, content });

describe('project composition', () => {
  it('preserves every Markdown body in display order, skips empty bodies and excludes text files', () => {
    expect(buildProjectComposition([
      file('docs/a.md', '# First\n\nDistinct A'),
      file('docs/empty.md', ''),
      file('docs/raw.txt', 'Do not compose me'),
      file('docs/nested/b.markdown', '# Second\r\n\r\nDistinct B\r\n'),
      file('docs/c.MD', '# Third\n\nDistinct C'),
    ])).toEqual({ content: '# First\n\nDistinct A\n\n# Second\r\n\r\nDistinct B\r\n\n\n# Third\n\nDistinct C', warnings: [] });
  });

  it('rebases nested, self, bare-file and definition links against global duplicate slugs without reformatting source', () => {
    const first = '# Same\n\n[Next](<nested/two.md#same> "keep title")\n\n[Again][two]\n\n[two]: nested/two.md#same-1 \'definition title\'\n\n[Start](nested/two.md)\n';
    const second = '# Same\n\n[Self](#same-1)\n\n# Same\n\n[Back](../one.md#same)';
    expect(buildProjectComposition([file('docs/one.md', first), file('docs/nested/two.md', second)])).toEqual({
      content: '# Same\n\n[Next](<#same-1> "keep title")\n\n[Again][docin-reference-1]\n\n[docin-reference-1]: #same-2 \'definition title\'\n\n[Start](#same-1)\n\n\n# Same\n\n[Self](#same-2)\n\n# Same\n\n[Back](#same)',
      warnings: [],
    });
  });

  it('handles encoded Unicode paths, escaped parentheses, formatted labels and empty labels', () => {
    const source = '# Intro\n\n[**Go**](nested/na%C3%AFve%20\\(copy\\).md#%E4%BD%A0%E5%A5%BD)\n\n[](nested/na%C3%AFve%20%28copy%29.md#%E4%BD%A0%E5%A5%BD)';
    expect(buildProjectComposition([
      file('docs/intro.md', source), file('docs/nested/naïve (copy).md', '# 你好'),
    ])).toEqual({ content: '# Intro\n\n[**Go**](#%E4%BD%A0%E5%A5%BD)\n\n[](#%E4%BD%A0%E5%A5%BD)\n\n# 你好', warnings: [] });
  });

  it('preserves excluded, external, missing-heading, and code-example links with explicit actionable warnings', () => {
    const source = '# Intro\n\n[Excluded](other.md#same)\n\n[Missing](#gone)\n\n[External](https://example.com)\n\n`[Inline](other.md)`\n\n```\n[Fenced](other.md)\n```';
    const result = buildProjectComposition([file('docs/intro.md', source)]);
    expect(result.content).toBe(source);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings.join('\n')).toContain('excluded documents are not embedded');
    expect(result.warnings.join('\n')).toContain('Heading "#gone" not found');
  });

  it('does not invent anchors for empty files or headings swallowed by an unclosed fence', () => {
    const result = buildProjectComposition([
      file('docs/start.md', '# Intro\n\n[Empty](empty.md)\n\n[Later](later.md#same)\n\n```'),
      file('docs/empty.md', ''), file('docs/later.md', '# Same'),
    ]);
    expect(result.content).toContain('[Later](later.md#same)');
    expect(result.content).toContain('[Empty](empty.md)');
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings.every(warning => warning.includes('no composed heading target'))).toBe(true);
  });

  it('scopes reference definitions so duplicate labels and previously unresolved text cannot cross-bind between files', () => {
    const result = buildProjectComposition([
      file('docs/a.md', '# Same\n\n[Link][shared]\n\n[shared]: b.md#same\n\n[Unknown]'),
      file('docs/b.md', '# Same\n\n[shared][]\n\n![shared]\n\n[shared]: a.md#same\n\n[Unknown]: https://example.com'),
    ]);
    expect(result.warnings).toEqual([]);
    expect(result.content).toContain('[Link][docin-reference-1]');
    expect(result.content).toContain('[docin-reference-1]: #same-1');
    expect(result.content).toContain('[shared][docin-reference-2]');
    expect(result.content).toContain('![shared][docin-reference-2]');
    expect(result.content).toContain('[docin-reference-2]: #same');
    expect(result.content).toContain('[docin-reference-3]: https://example.com');
    expect(result.content).toContain('\n\n[Unknown]\n\n');
  });
});
