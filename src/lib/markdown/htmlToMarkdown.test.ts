import { describe, expect, it } from 'vitest';
import { htmlToMarkdown } from './htmlToMarkdown';

function convert(html: string, headingPrefix = 'user-content-test-'): string {
  const root = document.createElement('div');
  root.setAttribute('data-heading-prefix', headingPrefix);
  root.innerHTML = html;
  return htmlToMarkdown(root);
}

describe('htmlToMarkdown', () => {
  it('serializes headings, paragraphs and inline formatting', () => {
    const html = [
      '<h1 id="user-content-test-title">Title</h1>',
      '<p>Hello <strong>bold</strong>, <em>italic</em>, <del>gone</del>, <code>code</code>, <mark>hi</mark>, H<sub>2</sub>O and x<sup>2</sup>.</p>',
    ].join('');
    expect(convert(html)).toBe(
      '# Title\n\nHello **bold**, *italic*, ~~gone~~, `code`, <mark>hi</mark>, H<sub>2</sub>O and x<sup>2</sup>.',
    );
  });

  it('serializes links, strips preview heading prefixes and keeps images relative', () => {
    const html = [
      '<p><a href="#user-content-test-intro">Intro</a> and <a href="https://example.com">Site</a></p>',
      '<p><img src="data:image/png;base64,AAA" data-markdown-src="images/pic.png" alt="Diagram"></p>',
      '<p><span class="md-image-missing" data-src="images/missing.png" data-alt="Gone">Image not found</span></p>',
    ].join('');
    expect(convert(html)).toBe(
      '[Intro](#intro) and [Site](https://example.com)\n\n![Diagram](images/pic.png)\n\n![Gone](images/missing.png)',
    );
  });

  it('serializes callouts without their visible label', () => {
    const html = '<blockquote class="md-blockquote md-callout md-callout-important" data-callout-type="IMPORTANT"><span class="md-callout-label">IMPORTANT</span><p>Body with <strong>bold</strong>.</p></blockquote>';
    expect(convert(html)).toBe('> [!IMPORTANT]\n> Body with **bold**.');
  });

  it('serializes tight lists, nested lists and task items', () => {
    const html = [
      '<ul><li>One</li><li>Two<ul><li>Nested</li></ul></li></ul>',
      '<ol><li>First</li><li>Second</li></ol>',
      '<ul><li class="task-list-item"><input type="checkbox" checked disabled>Done</li><li class="task-list-item"><input type="checkbox" disabled>Todo</li></ul>',
    ].join('');
    expect(convert(html)).toBe('- One\n- Two\n  - Nested\n\n1. First\n2. Second\n\n- [x] Done\n- [ ] Todo');
  });

  it('serializes GFM tables', () => {
    const html = '<div class="md-table-wrapper"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table></div>';
    expect(convert(html)).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');
  });

  it('serializes highlighted code blocks and Mermaid diagrams', () => {
    const html = [
      '<pre class="md-code-block-wrapper"><code class="language-js"><span class="hljs-keyword">const</span> x = 1;\n</code></pre>',
      '<figure class="md-mermaid"><div class="md-mermaid-svg"></div><details class="md-mermaid-source"><summary>View Mermaid source</summary><pre><code>graph TD\nA --&gt; B</code></pre></details></figure>',
    ].join('');
    expect(convert(html)).toBe('```js\nconst x = 1;\n```\n\n```mermaid\ngraph TD\nA --> B\n```');
  });

  it('serializes Markdig figure blocks and legacy italic captions', () => {
    const html = [
      '<figure class="md-figure"><img src="data:image/png;base64,AAA" data-markdown-src="images/pic.png" alt="Diagram"><figcaption class="md-figure-caption" id="figure-1">Figure 1: <em>System</em> overview</figcaption></figure>',
      '<p><em class="md-figure-caption" id="figure-2">Figure 2: Legacy caption</em></p>',
    ].join('');
    expect(convert(html)).toBe(
      '^^^\n![Diagram](images/pic.png)\n^^^ Figure 1: *System* overview\n\n*Figure 2: Legacy caption*',
    );
  });

  it('escapes literal Markdown characters and line starts in plain text', () => {
    const html = '<p>Keep *stars* and # heading literal.</p><p># not a heading</p>';
    expect(convert(html)).toBe('Keep \\*stars\\* and # heading literal.\n\n\\# not a heading');
  });
});
