/**
 * Converts the rendered preview DOM back into Markdown for editable preview.
 * Supports the elements produced by MarkdownPreview: headings, paragraphs,
 * emphasis, links, images, figures, callouts, lists, tables, code blocks and
 * Mermaid diagrams.
 */

type SerializeContext = {
  headingPrefix: string;
};

function escapeInlineText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/([*_`[\]<>])/g, '\\$1');
}

function protectLineStarts(text: string): string {
  return text
    .split('\n')
    .map(line => line.replace(/^(\s*)(#{1,6}\s|[-+]\s|\d+[.)]\s|-{3,}\s*$)/, (_match, ws: string, marker: string) => `${ws}\\${marker}`))
    .join('\n');
}

function serializeText(node: Node): string {
  return protectLineStarts(escapeInlineText(node.textContent ?? ''));
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

function elementClassList(element: Element): DOMTokenList {
  return element.classList;
}

function serializeChildrenInline(nodes: ArrayLike<Node>, context: SerializeContext, skip?: (element: Element) => boolean): string {
  let result = '';
  for (const node of Array.from(nodes)) {
    if (node.nodeType === 3) {
      result += serializeText(node);
      continue;
    }
    if (!isElement(node)) continue;
    if (skip?.(node)) continue;
    result += serializeInlineElement(node, context);
  }
  return result;
}

function wrapImage(alt: string, src: string): string {
  const destination = /[\s()<>]/.test(src) ? `<${src}>` : src;
  return `![${alt}](${destination})`;
}

function serializeInlineElement(element: Element, context: SerializeContext): string {
  const tag = element.tagName.toUpperCase();
  const classes = elementClassList(element);
  switch (tag) {
    case 'STRONG':
    case 'B': {
      const inner = serializeChildrenInline(element.childNodes, context);
      return inner ? `**${inner}**` : '';
    }
    case 'EM':
    case 'I': {
      const inner = serializeChildrenInline(element.childNodes, context);
      return inner ? `*${inner}*` : '';
    }
    case 'DEL':
    case 'S':
    case 'STRIKE': {
      const inner = serializeChildrenInline(element.childNodes, context);
      return inner ? `~~${inner}~~` : '';
    }
    case 'CODE': {
      const text = element.textContent ?? '';
      if (!text) return '';
      const ticks = text.includes('`') ? '``' : '`';
      return `${ticks}${text}${ticks}`;
    }
    case 'A': {
      const href = element.getAttribute('href');
      const inner = serializeChildrenInline(element.childNodes, context);
      if (!href) return inner;
      let destination = href;
      if (context.headingPrefix && destination.startsWith(`#${context.headingPrefix}`)) {
        destination = `#${destination.slice(1 + context.headingPrefix.length)}`;
      }
      if (/[\s()<>]/.test(destination)) destination = `<${destination}>`;
      return `[${inner}](${destination})`;
    }
    case 'IMG': {
      const src = element.getAttribute('data-markdown-src') ?? element.getAttribute('src') ?? '';
      const alt = element.getAttribute('alt') ?? '';
      return src ? wrapImage(alt, src) : '';
    }
    case 'SPAN': {
      if (classes.contains('md-image-missing')) {
        const src = element.getAttribute('data-src') ?? element.getAttribute('title') ?? '';
        const alt = element.getAttribute('data-alt') ?? 'Image';
        return src ? wrapImage(alt, src) : (element.textContent ?? '');
      }
      return serializeChildrenInline(element.childNodes, context);
    }
    case 'MARK':
      return `<mark>${serializeChildrenInline(element.childNodes, context)}</mark>`;
    case 'SUB':
      return `<sub>${serializeChildrenInline(element.childNodes, context)}</sub>`;
    case 'SUP':
      return `<sup>${serializeChildrenInline(element.childNodes, context)}</sup>`;
    case 'BR':
      return '\n';
    case 'INPUT':
      return '';
    case 'PRE':
      return serializeCodeBlock(element);
    default:
      return serializeChildrenInline(element.childNodes, context);
  }
}

function serializeCodeBlock(pre: Element): string {
  const code = pre.querySelector('code');
  const className = code?.getAttribute('class') ?? '';
  const language = /language-([\w-]+)/.exec(className)?.[1] ?? '';
  const source = (code ?? pre).textContent ?? '';
  const fence = source.includes('```') ? '````' : '```';
  return `${fence}${language}\n${source.replace(/\n$/, '')}\n${fence}`;
}

function serializeBlockquote(element: Element, context: SerializeContext): string {
  const type = element.getAttribute('data-callout-type')
    ?? element.classList.toString().match(/md-callout-([a-z]+)/)?.[1]?.toUpperCase();
  const body = serializeBlocks(Array.from(element.childNodes).filter(node => {
    if (!isElement(node)) return true;
    return !node.classList.contains('md-callout-label');
  }), context);
  const lines = body ? body.split('\n') : [];
  const quoted = lines.map(line => (line ? `> ${line}` : '>')).join('\n');
  if (type) return quoted ? `> [!${type}]\n${quoted}` : `> [!${type}]`;
  return quoted || '>';
}

function serializeList(list: Element, ordered: boolean, context: SerializeContext): string {
  const items = Array.from(list.children).filter(child => child.tagName === 'LI');
  return items.map((item, index) => {
    const checkbox = item.querySelector<HTMLInputElement>('input[type="checkbox"]');
    const isTask = item.classList.contains('task-list-item') || checkbox !== null;
    const checked = checkbox ? checkbox.checked || checkbox.hasAttribute('checked') : false;
    const parts: string[] = [];
    const nested: string[] = [];
    let inlineBuffer: Node[] = [];
    const flushInline = () => {
      if (!inlineBuffer.length) return;
      const inline = serializeChildrenInline(inlineBuffer, context);
      if (inline.trim()) parts.push(inline.trim());
      inlineBuffer = [];
    };
    for (const child of Array.from(item.childNodes)) {
      if (isElement(child)) {
        const tag = child.tagName.toUpperCase();
        if (tag === 'INPUT' && child.getAttribute('type') === 'checkbox') continue;
        if (tag === 'UL' || tag === 'OL') {
          flushInline();
          nested.push(serializeList(child, tag === 'OL', context));
          continue;
        }
        if (['P', 'DIV', 'PRE', 'BLOCKQUOTE', 'TABLE', 'FIGURE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR'].includes(tag)) {
          flushInline();
          const block = serializeBlockElement(child, context);
          if (block) parts.push(block);
          continue;
        }
      }
      inlineBuffer.push(child);
    }
    flushInline();
    const marker = ordered ? `${index + 1}. ` : '- ';
    const firstPrefix = isTask ? `${ordered ? `${index + 1}. ` : '- '}[${checked ? 'x' : ' '}] ` : marker;
    const body = [...parts, ...nested].join('\n');
    return body
      .split('\n')
      .map((line, lineIndex) => {
        if (lineIndex === 0) return `${firstPrefix}${line}`;
        return line ? `${' '.repeat(firstPrefix.length)}${line}` : '';
      })
      .join('\n');
  }).join('\n');
}

function serializeTable(table: Element, context: SerializeContext): string {
  const rows = Array.from(table.querySelectorAll('tr')).map(row =>
    Array.from(row.children)
      .filter(cell => cell.tagName === 'TH' || cell.tagName === 'TD')
      .map(cell => serializeChildrenInline(cell.childNodes, context).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim()),
  ).filter(row => row.length > 0);
  if (!rows.length) return '';
  const columns = Math.max(...rows.map(row => row.length));
  const normalize = (row: string[]) => Array.from({ length: columns }, (_value, index) => row[index] ?? '');
  const [header, ...body] = rows.map(normalize);
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...body.map(row => `| ${row.join(' | ')} |`),
  ];
  return lines.join('\n');
}

function serializeFigure(element: Element, context: SerializeContext): string {
  if (element.classList.contains('md-mermaid')) {
    const source = element.querySelector('.md-mermaid-source pre code')?.textContent
      ?? element.querySelector('pre code')?.textContent
      ?? '';
    const fence = source.includes('```') ? '````' : '```';
    return `${fence}mermaid\n${source.replace(/\n$/, '')}\n${fence}`;
  }
  if (element.classList.contains('md-figure')) {
    const caption = element.querySelector('figcaption');
    const captionText = caption ? serializeChildrenInline(caption.childNodes, context) : '';
    const content = serializeBlocks(
      Array.from(element.childNodes).filter(node => !(isElement(node) && node.tagName === 'FIGCAPTION')),
      context,
    );
    return `^^^\n${content}\n^^^${captionText ? ` ${captionText}` : ''}`;
  }
  return serializeBlocks(Array.from(element.childNodes), context);
}

function serializeBlockElement(element: Element, context: SerializeContext): string {
  const tag = element.tagName.toUpperCase();
  const classes = elementClassList(element);
  if (classes.contains('md-mermaid') || classes.contains('md-figure')) return serializeFigure(element, context);
  if (tag === 'FIGURE') return serializeFigure(element, context);
  if (tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'H4' || tag === 'H5' || tag === 'H6') {
    const level = Number(tag.slice(1));
    return `${'#'.repeat(level)} ${serializeChildrenInline(element.childNodes, context).trim()}`;
  }
  if (tag === 'P') return serializeChildrenInline(element.childNodes, context).trim();
  if (tag === 'BLOCKQUOTE') return serializeBlockquote(element, context);
  if (tag === 'UL') return serializeList(element, false, context);
  if (tag === 'OL') return serializeList(element, true, context);
  if (tag === 'PRE') return serializeCodeBlock(element);
  if (tag === 'TABLE') return serializeTable(element, context);
  if (tag === 'HR') return '---';
  if (tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE' || tag === 'DETAILS') {
    return serializeBlocks(Array.from(element.childNodes), context);
  }
  if (tag === 'BR') return '';
  return serializeInlineElement(element, context);
}

function serializeBlocks(nodes: ArrayLike<Node>, context: SerializeContext): string {
  const blocks: string[] = [];
  let inlineBuffer: Node[] = [];
  const flush = () => {
    if (!inlineBuffer.length) return;
    const text = serializeChildrenInline(inlineBuffer, context).trim();
    if (text) blocks.push(text);
    inlineBuffer = [];
  };
  const inlineTags = new Set(['A', 'STRONG', 'B', 'EM', 'I', 'DEL', 'S', 'STRIKE', 'CODE', 'IMG', 'SPAN', 'MARK', 'SUB', 'SUP', 'BR', 'INPUT']);
  for (const node of Array.from(nodes)) {
    if (node.nodeType === 3) {
      inlineBuffer.push(node);
      continue;
    }
    if (!isElement(node)) continue;
    const tag = node.tagName.toUpperCase();
    if (node.classList.contains('md-callout-label')) continue;
    if (inlineTags.has(tag)) {
      inlineBuffer.push(node);
      continue;
    }
    flush();
    const block = serializeBlockElement(node, context);
    if (block.trim()) blocks.push(block.trim());
  }
  flush();
  return blocks.join('\n\n');
}

export function htmlToMarkdown(root: HTMLElement): string {
  const context: SerializeContext = {
    headingPrefix: root.getAttribute('data-heading-prefix') ?? '',
  };
  return serializeBlocks(root.childNodes, context)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
