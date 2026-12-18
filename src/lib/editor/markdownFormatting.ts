export type TextStyle =
  | 'bold'
  | 'italic'
  | 'strikethrough'
  | 'highlight'
  | 'subscript'
  | 'superscript'
  | 'inlineCode';

export type BlockStyle =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'quote'
  | 'codeBlock'
  | 'bulletList'
  | 'numberedList'
  | 'checklist';

export type MarkdownEdit = {
  from: number;
  to: number;
  insert: string;
  selection: { anchor: number; head: number };
};

const textMarkers: Record<TextStyle, { before: string; after: string; placeholder: string }> = {
  bold: { before: '**', after: '**', placeholder: 'bold text' },
  italic: { before: '*', after: '*', placeholder: 'italic text' },
  strikethrough: { before: '~~', after: '~~', placeholder: 'struck text' },
  highlight: { before: '<mark>', after: '</mark>', placeholder: 'highlighted text' },
  subscript: { before: '<sub>', after: '</sub>', placeholder: 'subscript' },
  superscript: { before: '<sup>', after: '</sup>', placeholder: 'superscript' },
  inlineCode: { before: '`', after: '`', placeholder: 'code' },
};

export function applyTextStyle(doc: string, anchor: number, head: number, style: TextStyle): MarkdownEdit {
  const { before, after, placeholder } = textMarkers[style];
  const from = Math.min(anchor, head);
  const to = Math.max(anchor, head);
  const selected = doc.slice(from, to);

  const unwrap = (outerFrom: number, outerTo: number, inner: string) => ({
    from: outerFrom,
    to: outerTo,
    insert: inner,
    selection: { anchor: outerFrom, head: outerFrom + inner.length },
  });

  if (selected) {
    if (doc.slice(from - before.length, from) === before && doc.slice(to, to + after.length) === after) {
      return unwrap(from - before.length, to + after.length, selected);
    }
    if (selected.startsWith(before) && selected.endsWith(after) && selected.length >= before.length + after.length) {
      const inner = selected.slice(before.length, selected.length - after.length);
      return unwrap(from, to, inner);
    }
    return {
      from,
      to,
      insert: `${before}${selected}${after}`,
      selection: { anchor: from + before.length, head: from + before.length + selected.length },
    };
  }

  const insert = `${before}${placeholder}${after}`;
  return {
    from,
    to,
    insert,
    selection: { anchor: from + before.length, head: from + before.length + placeholder.length },
  };
}

const prefixPatterns = {
  heading: /^#{1,6}\s+/,
  quote: /^>\s?/,
  bullet: /^[-*+]\s+/,
  checklist: /^[-*+]\s+\[[ xX]\]\s+/,
  numbered: /^\d+[.)]\s+/,
};

function stripBlockPrefix(line: string): string {
  let current = line;
  for (const pattern of [prefixPatterns.heading, prefixPatterns.quote, prefixPatterns.checklist, prefixPatterns.bullet, prefixPatterns.numbered]) {
    current = current.replace(pattern, '');
  }
  return current;
}

export function applyBlockStyle(doc: string, anchor: number, head: number, style: BlockStyle): MarkdownEdit {
  const from = doc.lastIndexOf('\n', Math.min(anchor, head) - 1) + 1;
  const nextBreak = doc.indexOf('\n', Math.max(anchor, head));
  const to = nextBreak === -1 ? doc.length : nextBreak;
  const block = doc.slice(from, to);
  const lines = block.split('\n');
  const nonEmpty = lines.filter(line => line.trim().length > 0);

  if (style === 'codeBlock') {
    const trimmed = block.trim();
    if (trimmed.startsWith('```') && trimmed.endsWith('```') && trimmed.length >= 6) {
      const inner = lines.slice(1, -1).join('\n');
      return {
        from,
        to,
        insert: inner,
        selection: { anchor: from, head: from + inner.length },
      };
    }
    if (!trimmed) {
      const insert = '```\n\n```';
      const cursor = from + 4;
      return { from, to, insert, selection: { anchor: cursor, head: cursor } };
    }
    const insert = `\`\`\`\n${block}\n\`\`\``;
    return { from, to, insert, selection: { anchor: from, head: from + insert.length } };
  }

  const headingLevel = style === 'heading1' ? 1 : style === 'heading2' ? 2 : style === 'heading3' ? 3 : 0;
  let result: string[];
  if (style === 'paragraph') {
    result = lines.map(line => stripBlockPrefix(line));
  } else if (headingLevel > 0) {
    const marker = `${'#'.repeat(headingLevel)} `;
    const hasAll = nonEmpty.length > 0 && nonEmpty.every(line => line.startsWith(marker));
    result = lines.map(line => line.trim() ? (hasAll ? line.slice(marker.length) : `${marker}${stripBlockPrefix(line)}`) : line);
  } else if (style === 'quote') {
    const hasAll = nonEmpty.length > 0 && nonEmpty.every(line => line.startsWith('>'));
    result = lines.map(line => {
      if (!line.trim()) return line;
      if (hasAll) return line.replace(/^>\s?/, '');
      return `> ${line}`;
    });
  } else if (style === 'bulletList') {
    const hasAll = nonEmpty.length > 0 && nonEmpty.every(line => prefixPatterns.bullet.test(line) && !prefixPatterns.checklist.test(line));
    result = lines.map(line => {
      if (!line.trim()) return line;
      const body = stripBlockPrefix(line);
      return hasAll ? body : `- ${body}`;
    });
  } else if (style === 'checklist') {
    const hasAll = nonEmpty.length > 0 && nonEmpty.every(line => prefixPatterns.checklist.test(line));
    result = lines.map(line => {
      if (!line.trim()) return line;
      const body = stripBlockPrefix(line);
      return hasAll ? body : `- [ ] ${body}`;
    });
  } else {
    const hasAll = nonEmpty.length > 0 && nonEmpty.every(line => prefixPatterns.numbered.test(line));
    let counter = 1;
    result = lines.map(line => {
      if (!line.trim()) return line;
      const body = stripBlockPrefix(line);
      return hasAll ? body : `${counter++}. ${body}`;
    });
  }

  const insert = result.join('\n');
  return {
    from,
    to,
    insert,
    selection: { anchor: from, head: from + insert.length },
  };
}
