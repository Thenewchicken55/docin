import { afterEach, describe, expect, it } from 'vitest';
import { htmlToMarkdown } from './htmlToMarkdown';
import { applyPreviewBlockStyle, applyPreviewTextStyle, insertPreviewHtml } from './previewEditing';

function rootWith(html: string): HTMLElement {
  const root = document.createElement('div');
  root.className = 'md-preview';
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

function textNodeFor(root: HTMLElement, text: string): Text {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.textContent?.includes(text)) return node as Text;
    node = walker.nextNode();
  }
  throw new Error(`No text node contains "${text}".`);
}

function selectText(root: HTMLElement, text: string, start = 0, end = text.length): Range {
  const node = textNodeFor(root, text);
  const offset = node.textContent!.indexOf(text);
  const range = document.createRange();
  range.setStart(node, offset + start);
  range.setEnd(node, offset + end);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  return range;
}

function caretAt(root: HTMLElement, text: string, offsetInText = text.length): Range {
  const node = textNodeFor(root, text);
  const offset = node.textContent!.indexOf(text) + offsetInText;
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  return range;
}

afterEach(() => {
  document.body.innerHTML = '';
  window.getSelection()?.removeAllRanges();
});

describe('preview text formatting', () => {
  it('wraps and unwraps the selected text', () => {
    const root = rootWith('<p>Hello world</p>');
    const range = applyPreviewTextStyle(root, selectText(root, 'world'), 'bold');
    expect(root.innerHTML).toBe('<p>Hello <strong>world</strong></p>');
    expect(htmlToMarkdown(root)).toBe('Hello **world**');

    applyPreviewTextStyle(root, range, 'bold');
    expect(root.innerHTML).toBe('<p>Hello world</p>');
    expect(htmlToMarkdown(root)).toBe('Hello world');
  });

  it('inserts a selected placeholder for a collapsed caret', () => {
    const root = rootWith('<p>Hello</p>');
    const range = applyPreviewTextStyle(root, caretAt(root, 'Hello'), 'italic');
    expect(root.innerHTML).toBe('<p>Hello<em>italic text</em></p>');
    expect(range.toString()).toBe('italic text');
    expect(htmlToMarkdown(root)).toBe('Hello*italic text*');
  });

  it('formats only the blocks that contain the selection', () => {
    const root = rootWith('<h1>Title</h1><p>Hello world</p><p>Other</p>');
    applyPreviewTextStyle(root, selectText(root, 'world'), 'bold');
    expect(root.innerHTML).toBe('<h1>Title</h1><p>Hello <strong>world</strong></p><p>Other</p>');
    expect(htmlToMarkdown(root)).toBe('# Title\n\nHello **world**\n\nOther');
  });

  it('formats selected text in multiple paragraphs', () => {
    const root = rootWith('<p>One</p><p>Two</p>');
    const range = document.createRange();
    range.setStart(textNodeFor(root, 'One'), 0);
    range.setEnd(textNodeFor(root, 'Two'), 3);
    applyPreviewTextStyle(root, range, 'italic');
    expect(htmlToMarkdown(root)).toBe('*One*\n\n*Two*');
  });

  it('supports inline code, highlight and strikethrough', () => {
    const root = rootWith('<p>Alpha Beta Gamma</p>');
    applyPreviewTextStyle(root, selectText(root, 'Alpha'), 'inlineCode');
    applyPreviewTextStyle(root, selectText(root, 'Beta'), 'highlight');
    applyPreviewTextStyle(root, selectText(root, 'Gamma'), 'strikethrough');
    expect(htmlToMarkdown(root)).toBe('`Alpha` <mark>Beta</mark> ~~Gamma~~');
  });

  it('does not wrap text inside a code block', () => {
    const root = rootWith('<pre><code>const value = 1;</code></pre>');
    const before = root.innerHTML;
    applyPreviewTextStyle(root, selectText(root, 'value'), 'bold');
    expect(root.innerHTML).toBe(before);
  });
});

describe('preview block formatting', () => {
  it('converts paragraphs to headings and back', () => {
    const root = rootWith('<p>Title</p>');
    applyPreviewBlockStyle(root, caretAt(root, 'Title'), 'heading2');
    expect(root.innerHTML).toBe('<h2>Title</h2>');
    expect(htmlToMarkdown(root)).toBe('## Title');

    applyPreviewBlockStyle(root, caretAt(root, 'Title'), 'heading2');
    expect(root.innerHTML).toBe('<p>Title</p>');
    expect(htmlToMarkdown(root)).toBe('Title');
  });

  it('wraps and unwraps quotes', () => {
    const root = rootWith('<p>Quoted text</p>');
    applyPreviewBlockStyle(root, caretAt(root, 'Quoted text'), 'quote');
    expect(root.querySelector('blockquote p')).toHaveTextContent('Quoted text');
    expect(htmlToMarkdown(root)).toBe('> Quoted text');

    applyPreviewBlockStyle(root, caretAt(root, 'Quoted text'), 'quote');
    expect(root.querySelector('blockquote')).toBeNull();
    expect(htmlToMarkdown(root)).toBe('Quoted text');
  });

  it('converts a paragraph into a code block and back', () => {
    const root = rootWith('<p>const answer = 42;</p>');
    applyPreviewBlockStyle(root, caretAt(root, 'const answer = 42;'), 'codeBlock');
    expect(root.innerHTML).toBe('<pre><code>const answer = 42;</code></pre>');
    expect(htmlToMarkdown(root)).toBe('```\nconst answer = 42;\n```');

    applyPreviewBlockStyle(root, caretAt(root, 'const answer = 42;'), 'codeBlock');
    expect(root.innerHTML).toBe('<p>const answer = 42;</p>');
    expect(htmlToMarkdown(root)).toBe('const answer = 42;');
  });

  it('creates, converts and removes lists', () => {
    const root = rootWith('<p>Item one</p>');
    applyPreviewBlockStyle(root, caretAt(root, 'Item one'), 'bulletList');
    expect(htmlToMarkdown(root)).toBe('- Item one');

    applyPreviewBlockStyle(root, caretAt(root, 'Item one'), 'numberedList');
    expect(root.innerHTML).toBe('<ol><li>Item one</li></ol>');
    expect(htmlToMarkdown(root)).toBe('1. Item one');

    applyPreviewBlockStyle(root, caretAt(root, 'Item one'), 'numberedList');
    expect(root.innerHTML).toBe('<p>Item one</p>');
    expect(htmlToMarkdown(root)).toBe('Item one');
  });

  it('creates a checklist and serializes checkbox state', () => {
    const root = rootWith('<p>Task</p>');
    applyPreviewBlockStyle(root, caretAt(root, 'Task'), 'checklist');
    const checkbox = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkbox).not.toBeNull();
    expect(checkbox.disabled).toBe(false);
    expect(htmlToMarkdown(root)).toBe('- [ ] Task');

    checkbox.checked = true;
    expect(htmlToMarkdown(root)).toBe('- [x] Task');

    applyPreviewBlockStyle(root, caretAt(root, 'Task'), 'checklist');
    expect(root.querySelector('ul')).toBeNull();
    expect(htmlToMarkdown(root)).toBe('Task');
  });

  it('keeps neighboring list items when one item is removed from a list', () => {
    const root = rootWith('<ul><li>One</li><li>Two</li><li>Three</li></ul>');
    applyPreviewBlockStyle(root, caretAt(root, 'Two'), 'bulletList');
    expect(root.children).toHaveLength(3);
    expect(htmlToMarkdown(root)).toBe('- One\n\nTwo\n\n- Three');
  });
});

describe('preview Markdown insertion', () => {
  it('inserts an inline link at the caret', () => {
    const root = rootWith('<p>Go </p>');
    const range = insertPreviewHtml(
      root,
      caretAt(root, 'Go '),
      '<p><a href="https://example.com" rel="noopener noreferrer">here</a></p>',
    );
    expect(root.innerHTML).toContain('<a href="https://example.com" rel="noopener noreferrer">here</a>');
    expect(htmlToMarkdown(root)).toBe('Go [here](https://example.com)');
    expect(range.collapsed).toBe(true);
  });

  it('splits a paragraph around an inserted table', () => {
    const root = rootWith('<p>Before after</p>');
    const insertAt = caretAt(root, 'Before after', 'Before '.length);
    insertPreviewHtml(
      root,
      insertAt,
      '<div class="md-table-wrapper"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table></div>',
    );
    expect(Array.from(root.children).map(element => element.tagName)).toEqual(['P', 'DIV', 'P']);
    expect(root.children[0].textContent).toBe('Before ');
    expect(root.children[2].textContent).toBe('after');
    const markdown = htmlToMarkdown(root);
    expect(markdown).toContain('Before');
    expect(markdown).toContain('| A | B |');
    expect(markdown).toContain('after');
  });

  it('inserts a checklist with enabled checkboxes', () => {
    const root = rootWith('<p>Tasks</p>');
    insertPreviewHtml(
      root,
      caretAt(root, 'Tasks'),
      '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" disabled=""> Task one</li></ul>',
    );
    const checkbox = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkbox).not.toBeNull();
    expect(checkbox.disabled).toBe(false);
    expect(htmlToMarkdown(root)).toContain('Tasks');
    expect(htmlToMarkdown(root)).toContain('- [ ] Task one');
  });

  it('inserts a block into an empty preview root', () => {
    const root = rootWith('');
    const range = document.createRange();
    range.setStart(root, 0);
    range.collapse(true);
    insertPreviewHtml(root, range, '<hr>');
    expect(root.innerHTML).toBe('<hr>');
    expect(htmlToMarkdown(root)).toBe('---');
  });
});
