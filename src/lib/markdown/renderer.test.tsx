import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MarkdownPreview } from './renderer';

describe('MarkdownPreview reference targets', () => {
  it('renders canonical duplicate and Unicode anchors without exposing clobbering IDs', () => {
    render(<MarkdownPreview content={'# **Über** 世界\n\n# Same\n\n# Same\n\n# location\n\n[Jump](#same-1)'} />);
    expect(screen.getAllByRole('heading').map(heading => heading.id)).toEqual([
      'user-content-über-世界', 'user-content-same', 'user-content-same-1', 'user-content-location',
    ]);
    expect(screen.getByRole('link', { name: 'Jump' })).toHaveAttribute('href', '#user-content-same-1');
  });
  it('updates heading anchors when the displayed heading is edited', () => {
    const { rerender } = render(<MarkdownPreview content="# Before" />);
    expect(screen.getByRole('heading', { name: 'Before' })).toHaveAttribute('id', 'user-content-before');
    rerender(<MarkdownPreview content="# After" />);
    expect(screen.getByRole('heading', { name: 'After' })).toHaveAttribute('id', 'user-content-after');
  });

  it('provides figure anchors and keeps fragment links in the current document', () => {
    render(<MarkdownPreview content={'*Figure 3: Application*\n\n[Jump](#figure-3)\n\n[External](https://example.com)'} />);
    expect(screen.getByText('Figure 3: Application')).toHaveAttribute('id', 'figure-3');
    expect(screen.getByRole('link', { name: 'Jump' })).not.toHaveAttribute('target');
    expect(screen.getByRole('link', { name: 'External' })).toHaveAttribute('rel', 'noopener noreferrer');
  });
});

describe('MarkdownPreview fenced code', () => {
  it('renders highlighted language fences in valid pre/code elements', async () => {
    const { container } = render(<MarkdownPreview content={'```javascript\nconst answer = 42;\n```'} />);
    const block = await screen.findByText('const', { selector: 'span.hljs-keyword' });
    const pre = container.querySelector('pre');

    expect(pre).toHaveClass('md-code-block-wrapper');
    expect(pre?.querySelector('code')).toContainElement(block);
    expect(container.querySelector('pre > div')).not.toBeInTheDocument();
  });

  it.each([
    ['unlabeled', '```\n  keep whitespace\n```', '  keep whitespace'],
    ['text', '```text\n<html>& text\n```', '<html>& text'],
    ['unknown language', '```unknown-language\nplain source\n```', 'plain source'],
    ['tilde fence', '~~~shell\nprintf "hi"\n~~~', 'printf "hi"'],
  ])('keeps %s fences readable and preserves their source', async (_label, markdown, expected) => {
    const { container } = render(<MarkdownPreview content={markdown} />);
    const code = container.querySelector('pre > code');

    expect(code).toBeInTheDocument();
    expect(code?.textContent).toContain(expected);
    expect(container.querySelector('pre > div')).not.toBeInTheDocument();
  });

  it('does not highlight code text before sanitizing untrusted HTML', async () => {
    const { container } = render(<MarkdownPreview content={'```javascript\nconst value = "<img src=x onerror=alert(1)>";\n```'} />);

    await screen.findByText('const', { selector: 'span.hljs-keyword' });
    expect(container.querySelector('img')).not.toBeInTheDocument();
    expect(container.querySelector('span.hljs-string')).toBeInTheDocument();
  });
});

describe('MarkdownPreview typed callouts', () => {
  it.each(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION', 'ERROR'])('renders the %s label and formatted body', type => {
    const { container } = render(
      <MarkdownPreview content={`> [!${type}]\n> Body with **emphasis** and a second line.\n>\n> - One\n> - Two`} />,
    );
    const callout = container.querySelector(`blockquote.md-callout-${type.toLowerCase()}`);

    expect(callout).toBeInTheDocument();
    expect(callout).toHaveAttribute('data-callout-type', type);
    expect(screen.getByText(type)).toBeInTheDocument();
    expect(callout?.querySelector('strong')).toHaveTextContent('emphasis');
    expect(callout?.querySelectorAll('li')).toHaveLength(2);
    expect(callout).not.toHaveAttribute('role', 'alert');
  });

  it('updates callout type and body when the Markdown changes', () => {
    const { container, rerender } = render(<MarkdownPreview content={'> [!NOTE]\n> Original'} />);
    expect(container.querySelector('.md-callout-note')).toBeInTheDocument();
    rerender(<MarkdownPreview content={'> [!WARNING]\n> Updated'} />);

    expect(container.querySelector('.md-callout-note')).not.toBeInTheDocument();
    expect(container.querySelector('.md-callout-warning')).toBeInTheDocument();
    expect(screen.getByText('Updated')).toBeInTheDocument();
  });

  it('leaves escaped, unknown, non-initial, nested, and code markers unchanged', () => {
    const markdown = [
      '> \\[!NOTE]\n> Escaped',
      '',
      '> [!CUSTOM]\n> Unknown',
      '',
      '> Existing text\n> [!TIP]',
      '',
      '> - List item\n>   [!ERROR]',
      '',
      '```markdown',
      '> [!WARNING]',
      '```',
    ].join('\n');
    const { container } = render(<MarkdownPreview content={markdown} />);

    expect(container.querySelector('.md-callout')).not.toBeInTheDocument();
    expect(screen.getByText(/^\[!NOTE\]\s*Escaped$/)).toBeInTheDocument();
    expect(screen.getByText(/^\[!CUSTOM\]\s*Unknown$/)).toBeInTheDocument();
    expect(container.querySelector('code')).toHaveTextContent('> [!WARNING]');
  });

  it('renders an empty callout without an empty paragraph', () => {
    const { container } = render(<MarkdownPreview content="> [!ERROR]" />);
    const callout = container.querySelector('blockquote.md-callout-error');

    expect(callout).toBeInTheDocument();
    expect(screen.getByText('ERROR')).toBeInTheDocument();
    expect(callout?.querySelector('p')).not.toBeInTheDocument();
  });
});
