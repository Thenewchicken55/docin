import { describe, expect, it } from 'vitest';
import { parseHeadings } from './headingParser';

describe('parseHeadings', () => {
  it('uses Markdown structure, readable inline content, Unicode slugs, and duplicate collision rules', () => {
    const markdown = '# **Über** [世界](https://example.com) `code`\n\n~~~md\n# Not a heading\n~~~\n\nSetext title\n------------\n\n# Same\n# Same\n# Same-1\n\n    # Indented example\n\n\\# Escaped';
    const headings = parseHeadings(markdown);
    expect(headings.map(heading => heading.text)).toEqual(['Über 世界 code', 'Setext title', 'Same', 'Same', 'Same-1']);
    expect(headings.map(heading => heading.slug)).toEqual(['über-世界-code', 'setext-title', 'same', 'same-1', 'same-1-1']);
    expect(headings[1]).toMatchObject({ level: 2, line: 7, offset: markdown.indexOf('Setext title'), ordinal: 1 });
  });
  it('extracts headings with the correct levels and slugs', () => {
    const markdown = '# Intro\n\n## Details\n\n### Next Steps';

    expect(parseHeadings(markdown)).toEqual([
      { level: 1, text: 'Intro', slug: 'intro', line: 1, offset: 0, ordinal: 0 },
      { level: 2, text: 'Details', slug: 'details', line: 3, offset: 9, ordinal: 1 },
      { level: 3, text: 'Next Steps', slug: 'next-steps', line: 5, offset: 21, ordinal: 2 }
    ]);
  });

  it('ignores non-heading lines', () => {
    expect(parseHeadings('Plain text\n- list item')).toEqual([]);
  });

  it('handles headings with special characters', () => {
    const markdown = '# Hello World!\n## Section 1.2\n### API (v2)';
    const headings = parseHeadings(markdown);
    expect(headings[0].slug).toBe('hello-world');
    expect(headings[1].slug).toBe('section-12');
    expect(headings[2].slug).toBe('api-v2');
  });

  it('handles empty markdown', () => {
    expect(parseHeadings('')).toEqual([]);
  });

  it('handles markdown with only whitespace', () => {
    expect(parseHeadings('   \n  \n  ')).toEqual([]);
  });

  it('extracts all heading levels 1-6', () => {
    const markdown = '# H1\n## H2\n### H3\n#### H4\n##### H5\n###### H6';
    const headings = parseHeadings(markdown);
    expect(headings).toHaveLength(6);
    expect(headings.map(h => h.level)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('trims whitespace around heading text', () => {
    const markdown = '#   Spaced Title   ';
    const headings = parseHeadings(markdown);
    expect(headings[0].text).toBe('Spaced Title');
  });
});
