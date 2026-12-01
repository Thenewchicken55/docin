import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MarkdownPreview } from './renderer';

describe('MarkdownPreview reference targets', () => {
  it('updates heading anchors when the displayed heading is edited', () => {
    const { rerender } = render(<MarkdownPreview content="# Before" />);
    expect(screen.getByRole('heading', { name: 'Before' })).toHaveAttribute('id', 'before');
    rerender(<MarkdownPreview content="# After" />);
    expect(screen.getByRole('heading', { name: 'After' })).toHaveAttribute('id', 'after');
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
