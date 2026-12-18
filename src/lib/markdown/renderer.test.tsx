import { describe, expect, it, vi } from 'vitest';
import { createRef, useState, type RefObject } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MarkdownPreview, type MarkdownPreviewHandle } from './renderer';

function ControlledEditablePreview({
  initial,
  onChange,
  previewRef,
}: {
  initial: string;
  onChange: (content: string) => void;
  previewRef: RefObject<MarkdownPreviewHandle>;
}) {
  const [content, setContent] = useState(initial);
  return (
    <MarkdownPreview
      ref={previewRef}
      content={content}
      editable
      onChange={next => {
        onChange(next);
        setContent(next);
      }}
    />
  );
}

function selectPreviewText(root: HTMLElement, text: string): Range {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const offset = node.textContent?.indexOf(text) ?? -1;
    if (offset !== -1) {
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + text.length);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      return range;
    }
    node = walker.nextNode();
  }
  throw new Error(`No text node contains "${text}".`);
}

describe('MarkdownPreview reference targets', () => {
  it('renders canonical duplicate and Unicode anchors without exposing clobbering IDs', () => {
    render(<MarkdownPreview content={'# **Über** 世界\n\n# Same\n\n# Same\n\n# location\n\n[Jump](#same-1)'} />);
    const headings = screen.getAllByRole('heading');
    const prefix = headings[0].closest('[data-heading-prefix]')!.getAttribute('data-heading-prefix')!;
    expect(prefix).toMatch(/^user-content-/);
    expect(headings.map(heading => heading.id.slice(prefix.length))).toEqual([
      'über-世界', 'same', 'same-1', 'location',
    ]);
    expect(screen.getByRole('link', { name: 'Jump' })).toHaveAttribute('href', `#${headings[2].id}`);
  });
  it('updates heading anchors when the displayed heading is edited', () => {
    const { rerender } = render(<MarkdownPreview content="# Before" />);
    const before = screen.getByRole('heading', { name: 'Before' });
    const prefix = before.closest('[data-heading-prefix]')!.getAttribute('data-heading-prefix')!;
    expect(before).toHaveAttribute('id', `${prefix}before`);
    rerender(<MarkdownPreview content="# After" />);
    expect(screen.getByRole('heading', { name: 'After' })).toHaveAttribute('id', `${prefix}after`);
  });

  it('provides figure anchors and keeps fragment links in the current document', () => {
    render(<MarkdownPreview content={'*Figure 3: Application*\n\n[Jump](#figure-3)\n\n[External](https://example.com)'} />);
    expect(screen.getByText('Figure 3: Application')).toHaveAttribute('id', 'figure-3');
    expect(screen.getByRole('link', { name: 'Jump' })).not.toHaveAttribute('target');
    expect(screen.getByRole('link', { name: 'External' })).toHaveAttribute('rel', 'noopener noreferrer');
  });
});

describe('MarkdownPreview figure captions', () => {
  it('renders Markdig figure blocks with a caption and figure anchor', () => {
    const { container } = render(
      <MarkdownPreview content={'^^^\n![Diagram](images/pic.png)\n^^^ Figure 1: *System* **overview**\n\n[Jump](#figure-1)'} />,
    );
    const figure = container.querySelector('figure.md-figure');
    const caption = figure?.querySelector('figcaption.md-figure-caption');
    expect(figure).toBeInTheDocument();
    expect(figure?.querySelector('img')).toHaveAttribute('alt', 'Diagram');
    expect(caption).toHaveTextContent('Figure 1: System overview');
    expect(caption).toHaveAttribute('id', 'figure-1');
    expect(caption?.querySelector('em')).toHaveTextContent('System');
    expect(screen.getByRole('link', { name: 'Jump' })).toHaveAttribute('href', '#figure-1');
  });

  it('marks legacy italic figure captions for figure styling and anchors', () => {
    const { container } = render(<MarkdownPreview content={'![Shot](shot.png)\n\n*Figure 2: Legacy caption*'} />);
    const caption = screen.getByText('Figure 2: Legacy caption');
    expect(caption.tagName).toBe('EM');
    expect(caption).toHaveClass('md-figure-caption');
    expect(caption).toHaveAttribute('id', 'figure-2');
    expect(container.querySelector('img')).toHaveAttribute('alt', 'Shot');
  });

  it('leaves unclosed figure markers as plain text', () => {
    const { container } = render(<MarkdownPreview content={'^^^\nNot a closed figure'} />);
    expect(container.querySelector('figure')).not.toBeInTheDocument();
    expect(screen.getByText(/Not a closed figure/)).toBeInTheDocument();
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

  it.each([
    ['[!IMPORTANT] Save this key in a secrets manager.', 'important'],
    ['[! Note] The key is bound to the account that created it.', 'note'],
    ['[! IMPORTANT]\nThis is a callout block with **emphasis**.', 'important'],
  ])('renders plain-text callouts with priority formatting: %s', (markdown, type) => {
    const { container } = render(<MarkdownPreview content={`Intro paragraph.\n\n${markdown}\n\n- Later item`} />);
    const callout = container.querySelector(`blockquote.md-callout-${type}`);

    expect(callout).toBeInTheDocument();
    expect(callout).toHaveAttribute('data-callout-type', type.toUpperCase());
    expect(screen.getByText(type.toUpperCase())).toBeInTheDocument();
    expect(callout).not.toHaveTextContent('[');
    expect(callout).not.toHaveTextContent('!');
  });

  it.each(['[!Note]\n> Body', '[!Important]\n> Body'])('matches blockquote callout types case-insensitively: %s', markdown => {
    const { container } = render(<MarkdownPreview content={`Intro line.\n\n> ${markdown}\n\nFollowing line.`} />);
    const callout = container.querySelector('blockquote.md-callout');
    expect(callout).toBeInTheDocument();
    expect(callout).toHaveTextContent(/BODY/i);
    expect(callout).not.toHaveTextContent('!');
  });

  it('keeps escaped and unknown plain-text markers unchanged', () => {
    const { container } = render(<MarkdownPreview content={'\\[!NOTE] Escaped\n\n[!CUSTOM] Unknown'} />);

    expect(container.querySelector('.md-callout')).not.toBeInTheDocument();
    expect(screen.getByText(/^\[!NOTE\] Escaped$/)).toBeInTheDocument();
    expect(screen.getByText(/^\[!CUSTOM\] Unknown$/)).toBeInTheDocument();
  });
});

describe('MarkdownPreview editable preview', () => {
  it('keeps the preview read-only unless editable is enabled', () => {
    const { container } = render(<MarkdownPreview content="# Read only" />);
    const preview = container.querySelector('.md-preview');
    expect(preview).not.toHaveAttribute('contenteditable');
    expect(preview).not.toHaveAttribute('data-editable');
  });

  it('serializes direct preview edits back to Markdown on blur', () => {
    const onChange = vi.fn();
    const { container } = render(
      <MarkdownPreview content={'# Title\n\nBody with **bold**.'} editable onChange={onChange} />,
    );
    const preview = container.querySelector<HTMLDivElement>('.md-preview')!;
    expect(preview).toHaveAttribute('contenteditable', 'true');
    expect(preview).toHaveAttribute('data-editable', 'true');

    const heading = preview.querySelector('h1')!;
    heading.textContent = 'Changed title';
    fireEvent.input(preview);
    fireEvent.blur(preview);

    expect(onChange).toHaveBeenCalledWith('# Changed title\n\nBody with **bold**.');
  });

  it('debounces input events and resyncs when external content changes', () => {
    vi.useFakeTimers();
    try {
      const onChange = vi.fn();
      const { container, rerender } = render(
        <MarkdownPreview content={'# Title'} editable onChange={onChange} />,
      );
      const preview = container.querySelector<HTMLDivElement>('.md-preview')!;
      preview.querySelector('h1')!.textContent = 'Edited';
      fireEvent.input(preview);
      expect(onChange).not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(250); });
      expect(onChange).toHaveBeenCalledWith('# Edited');

      rerender(<MarkdownPreview content={'# External change'} editable onChange={onChange} />);
      expect(screen.getByRole('heading', { name: 'External change' })).toBeInTheDocument();
      expect(container.querySelector<HTMLDivElement>('.md-preview')!.querySelector('h1')).toHaveTextContent('External change');
    } finally {
      vi.useRealTimers();
    }
  });

  it('resyncs to the latest content when edit mode turns off', () => {
    const onChange = vi.fn();
    const { container, rerender } = render(
      <MarkdownPreview content={'# Title\n\nBody'} editable onChange={onChange} />,
    );
    const preview = container.querySelector<HTMLDivElement>('.md-preview')!;
    preview.querySelector('h1')!.textContent = 'Edited';
    fireEvent.blur(preview);
    expect(onChange).toHaveBeenCalledWith('# Edited\n\nBody');

    rerender(<MarkdownPreview content={'# Edited\n\nBody'} editable={false} onChange={onChange} />);
    const synced = container.querySelector<HTMLDivElement>('.md-preview')!;
    expect(synced).not.toHaveAttribute('contenteditable');
    expect(synced.querySelector('h1')).toHaveTextContent('Edited');
  });

  it('applies formatting and inserts Markdown through the preview handle', () => {
    const onChange = vi.fn();
    const previewRef = createRef<MarkdownPreviewHandle>();
    const { container } = render(
      <ControlledEditablePreview initial="Hello world" onChange={onChange} previewRef={previewRef} />,
    );
    const preview = container.querySelector<HTMLDivElement>('.md-preview')!;
    selectPreviewText(preview, 'world');

    act(() => { previewRef.current?.applyTextStyle('bold'); });
    expect(preview.querySelector('strong')).toHaveTextContent('world');
    expect(onChange).toHaveBeenLastCalledWith('Hello **world**');

    const range = document.createRange();
    range.setStartAfter(preview.querySelector('strong')!);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    act(() => { previewRef.current?.insertMarkdown('[Link text](https://example.com)'); });
    expect(preview.querySelector('a')).toHaveAttribute('href', 'https://example.com');
    expect(onChange).toHaveBeenLastCalledWith('Hello **world**[Link text](https://example.com)');
  });

  it('applies block styles through the preview handle', () => {
    const onChange = vi.fn();
    const previewRef = createRef<MarkdownPreviewHandle>();
    const { container } = render(
      <ControlledEditablePreview initial="Title" onChange={onChange} previewRef={previewRef} />,
    );
    const preview = container.querySelector<HTMLDivElement>('.md-preview')!;
    selectPreviewText(preview, 'Title');

    act(() => { previewRef.current?.applyBlockStyle('heading2'); });
    expect(preview.querySelector('h2')).toHaveTextContent('Title');
    expect(onChange).toHaveBeenLastCalledWith('## Title');
  });

  it('inserts a rendered table snippet at the preview caret', () => {
    const onChange = vi.fn();
    const previewRef = createRef<MarkdownPreviewHandle>();
    const { container } = render(
      <ControlledEditablePreview initial="Before after" onChange={onChange} previewRef={previewRef} />,
    );
    const preview = container.querySelector<HTMLDivElement>('.md-preview')!;
    const node = preview.querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStart(node, 'Before '.length);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    act(() => {
      previewRef.current?.insertMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |');
    });
    expect(preview.querySelector('table')).not.toBeNull();
    expect(preview.querySelector('.md-table-wrapper')).not.toBeNull();
    expect(onChange).toHaveBeenLastCalledWith('Before\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nafter');
  });

  it('inserts a checklist snippet with clickable checkboxes', () => {
    const onChange = vi.fn();
    const previewRef = createRef<MarkdownPreviewHandle>();
    const { container } = render(
      <ControlledEditablePreview initial="Tasks" onChange={onChange} previewRef={previewRef} />,
    );
    const preview = container.querySelector<HTMLDivElement>('.md-preview')!;
    const text = preview.querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStartAfter(text);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    act(() => { previewRef.current?.insertMarkdown('- [ ] Task 1\n- [ ] Task 2'); });
    const checkboxes = preview.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes[0].disabled).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith('Tasks\n\n- [ ] Task 1\n- [ ] Task 2');
  });

  it('undoes and redoes preview formatting edits through the handle', () => {
    const onChange = vi.fn();
    const previewRef = createRef<MarkdownPreviewHandle>();
    const { container } = render(
      <ControlledEditablePreview initial="Hello world" onChange={onChange} previewRef={previewRef} />,
    );
    const preview = container.querySelector<HTMLDivElement>('.md-preview')!;
    selectPreviewText(preview, 'world');

    act(() => { previewRef.current?.applyTextStyle('bold'); });
    expect(previewRef.current?.canUndo()).toBe(true);
    expect(previewRef.current?.canRedo()).toBe(false);

    act(() => { expect(previewRef.current?.undo()).toBe(true); });
    const undone = container.querySelector<HTMLDivElement>('.md-preview')!;
    expect(undone.querySelector('strong')).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith('Hello world');
    expect(previewRef.current?.canUndo()).toBe(false);
    expect(previewRef.current?.canRedo()).toBe(true);

    act(() => { expect(previewRef.current?.redo()).toBe(true); });
    const redone = container.querySelector<HTMLDivElement>('.md-preview')!;
    expect(redone.querySelector('strong')).toHaveTextContent('world');
    expect(onChange).toHaveBeenLastCalledWith('Hello **world**');
    expect(previewRef.current?.canUndo()).toBe(true);
    expect(previewRef.current?.canRedo()).toBe(false);
  });
});
