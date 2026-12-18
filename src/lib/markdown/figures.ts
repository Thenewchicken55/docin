import type { Root } from 'mdast';
import type { Plugin } from 'unified';

type MarkdownNode = {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  data?: Record<string, unknown>;
  position?: unknown;
};

const openingPattern = /^\^{3,}[ \t]*(.*?)[ \t]*(?:\r?\n|$)/;
const closingPattern = /(?:^|\r?\n)\^{3,}([^\r\n]*)/;

function textNode(value: string): MarkdownNode {
  return { type: 'text', value };
}

/**
 * Converts Markdig figure blocks into semantic figures:
 *
 * ^^^
 * ![alt](src)
 * ^^^ Figure 1: caption
 */
function transformParagraph(node: MarkdownNode): MarkdownNode | null {
  if (node.type !== 'paragraph' || !node.children?.length) return null;
  const first = node.children[0];
  if (first.type !== 'text' || typeof first.value !== 'string') return null;
  const opening = openingPattern.exec(first.value);
  if (!opening) return null;
  const openingCaption = opening[1].trim();
  const originalChildren = node.children.map(child => ({ ...child }));
  const children = originalChildren;
  const openingRemainder = first.value.slice(opening[0].length);
  if (openingRemainder) children[0] = textNode(openingRemainder);
  else children.shift();

  let closingChild = -1;
  let closingMatch: RegExpExecArray | null = null;
  for (let index = 0; index < children.length; index++) {
    const child = children[index];
    if (child.type !== 'text' || typeof child.value !== 'string') continue;
    const match = closingPattern.exec(child.value);
    if (match) {
      closingChild = index;
      closingMatch = match;
      break;
    }
  }
  if (closingChild === -1 || !closingMatch) return null;

  const closingText = children[closingChild] as MarkdownNode;
  const before = closingText.value!.slice(0, closingMatch.index).replace(/\r?\n$/, '');
  const content: MarkdownNode[] = children
    .slice(0, closingChild)
    .filter(child => !(child.type === 'text' && !child.value));
  if (before) content.push(textNode(before));

  const afterClosing = children.slice(closingChild + 1);
  const rawCaption = closingMatch[1];
  let captionText = rawCaption.trimStart();
  if (afterClosing.length && captionText) captionText = captionText.replace(/[ \t]+$/, ' ') || ' ';
  else captionText = captionText.trim();
  if (!captionText.trim() && !afterClosing.length) captionText = openingCaption;
  const captionChildren: MarkdownNode[] = [];
  if (captionText) captionChildren.push(textNode(captionText));
  for (const child of afterClosing) {
    if (child.type === 'text' && typeof child.value === 'string') {
      const [firstLine, ...rest] = child.value.split(/\r?\n/);
      if (firstLine) captionChildren.push(textNode(firstLine));
      if (rest.length) break;
      continue;
    }
    captionChildren.push(child);
  }

  const figureChildren: MarkdownNode[] = content;
  if (captionChildren.length) {
    figureChildren.push({
      type: 'paragraph',
      children: captionChildren,
      data: {
        hName: 'figcaption',
        hProperties: { className: 'md-figure-caption' },
      },
    });
  }
  return {
    type: 'paragraph',
    children: figureChildren,
    data: {
      hName: 'figure',
      hProperties: { className: 'md-figure' },
    },
    position: node.position,
  };
}

function visit(node: MarkdownNode): void {
  if (node.children) {
    for (let index = 0; index < node.children.length; index++) {
      const child = node.children[index];
      if (child.type === 'paragraph' && node.type === 'root') {
        const figure = transformParagraph(child);
        if (figure) {
          node.children[index] = figure;
          continue;
        }
      }
      visit(child);
    }
  }
}

export const remarkFigures: Plugin<[], Root> = () => tree => {
  visit(tree as MarkdownNode);
};
