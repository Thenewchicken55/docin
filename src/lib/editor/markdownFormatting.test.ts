import { describe, expect, it } from 'vitest';
import { applyBlockStyle, applyTextStyle } from './markdownFormatting';

describe('applyTextStyle', () => {
  it('wraps and unwraps a selection', () => {
    const doc = 'Hello world';
    const wrapped = applyTextStyle(doc, 6, 11, 'bold');
    expect(wrapped.insert).toBe('**world**');
    const next = `${doc.slice(0, wrapped.from)}${wrapped.insert}${doc.slice(wrapped.to)}`;
    expect(next).toBe('Hello **world**');
    const unwrapped = applyTextStyle(next, 8, 13, 'bold');
    expect(unwrapped.insert).toBe('world');
  });

  it('inserts a selected placeholder when the cursor is collapsed', () => {
    const edit = applyTextStyle('Hi', 2, 2, 'italic');
    expect(edit.insert).toBe('*italic text*');
    expect(edit.selection).toEqual({ anchor: 3, head: 14 });
  });

  it('supports highlight, sub/superscript and inline code markers', () => {
    expect(applyTextStyle('key', 0, 3, 'highlight').insert).toBe('<mark>key</mark>');
    expect(applyTextStyle('2', 0, 1, 'subscript').insert).toBe('<sub>2</sub>');
    expect(applyTextStyle('2', 0, 1, 'superscript').insert).toBe('<sup>2</sup>');
    expect(applyTextStyle('key', 0, 3, 'inlineCode').insert).toBe('`key`');
  });
});

describe('applyBlockStyle', () => {
  it('applies and removes heading styles on the current line', () => {
    const doc = 'Title\nBody';
    const heading = applyBlockStyle(doc, 2, 2, 'heading2');
    expect(heading.insert).toBe('## Title');
    const withHeading = `## Title${doc.slice(heading.to)}`;
    const plain = applyBlockStyle(withHeading, 3, 3, 'heading2');
    expect(plain.insert).toBe('Title');
  });

  it('toggles quote and list prefixes across selected lines', () => {
    const doc = 'One\nTwo';
    const quoted = applyBlockStyle(doc, 0, doc.length, 'quote');
    expect(quoted.insert).toBe('> One\n> Two');
    expect(applyBlockStyle(quoted.insert, 0, quoted.insert.length, 'quote').insert).toBe('One\nTwo');

    const bullets = applyBlockStyle(doc, 0, doc.length, 'bulletList');
    expect(bullets.insert).toBe('- One\n- Two');
    expect(applyBlockStyle(bullets.insert, 0, bullets.insert.length, 'checklist').insert).toBe('- [ ] One\n- [ ] Two');

    const numbered = applyBlockStyle(doc, 0, doc.length, 'numberedList');
    expect(numbered.insert).toBe('1. One\n2. Two');
    expect(applyBlockStyle(numbered.insert, 0, numbered.insert.length, 'numberedList').insert).toBe('One\nTwo');
  });

  it('clears mixed prefixes back to paragraph text', () => {
    const doc = '## Heading\n> quote\n- item\n1. numbered';
    const paragraph = applyBlockStyle(doc, 0, doc.length, 'paragraph');
    expect(paragraph.insert).toBe('Heading\nquote\nitem\nnumbered');
  });

  it('wraps and unwraps a code block, and places the cursor inside an empty block', () => {
    const wrapped = applyBlockStyle('const x = 1;', 0, 12, 'codeBlock');
    expect(wrapped.insert).toBe('```\nconst x = 1;\n```');
    expect(applyBlockStyle(wrapped.insert, 0, wrapped.insert.length, 'codeBlock').insert).toBe('const x = 1;');

    const empty = applyBlockStyle('', 0, 0, 'codeBlock');
    expect(empty.insert).toBe('```\n\n```');
    expect(empty.selection).toEqual({ anchor: 4, head: 4 });
  });
});
