import type { BlockStyle, TextStyle } from '../editor/markdownFormatting';

const INLINE_STYLE_CONFIG: Record<TextStyle, { tag: string; placeholder: string }> = {
  bold: { tag: 'STRONG', placeholder: 'bold text' },
  italic: { tag: 'EM', placeholder: 'italic text' },
  strikethrough: { tag: 'DEL', placeholder: 'struck text' },
  highlight: { tag: 'MARK', placeholder: 'highlighted text' },
  subscript: { tag: 'SUB', placeholder: 'subscript' },
  superscript: { tag: 'SUP', placeholder: 'superscript' },
  inlineCode: { tag: 'CODE', placeholder: 'code' },
};

const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const SIMPLE_BLOCK_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'DIV', 'SECTION', 'ARTICLE']);
const BLOCK_QUERY = 'p,h1,h2,h3,h4,h5,h6,li,pre,td,th,figcaption,blockquote';
const INLINE_TAGS = new Set(['A', 'STRONG', 'B', 'EM', 'I', 'DEL', 'S', 'STRIKE', 'CODE', 'IMG', 'SPAN', 'MARK', 'SUB', 'SUP', 'BR']);
const BLOCK_DESCENDANT_QUERY = 'p,h1,h2,h3,h4,h5,h6,ul,ol,li,pre,blockquote,table,figure,hr,div,section,article';
const SPLITTABLE_BLOCK_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DIV', 'SECTION', 'ARTICLE']);

function asElement(node: Node | null): Element | null {
  if (!node) return null;
  return node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
}

function isElement(node: Node): node is Element {
  return node.nodeType === Node.ELEMENT_NODE;
}

function isCheckbox(node: Node): node is HTMLInputElement {
  return isElement(node)
    && node.tagName === 'INPUT'
    && (node as HTMLInputElement).type === 'checkbox';
}

function closestWithin<T extends Element = HTMLElement>(
  element: Element | null,
  root: HTMLElement,
  predicate: (candidate: Element) => boolean,
): T | null {
  let current: Element | null = element;
  while (current && current !== root) {
    if (predicate(current)) return current as T;
    current = current.parentElement;
  }
  return null;
}

function isInsideExcludedBlock(root: HTMLElement, node: Node): boolean {
  const element = asElement(node);
  return Boolean(closestWithin(element, root, candidate =>
    candidate.tagName === 'PRE'
    || candidate.classList.contains('md-mermaid')
    || candidate.classList.contains('md-figure'),
  ));
}

function rangeAtEnd(root: HTMLElement, fallback?: Element | null): Range {
  const range = document.createRange();
  const target = fallback && root.contains(fallback) ? fallback : root;
  range.selectNodeContents(target);
  range.collapse(false);
  return range;
}

function validateRange(root: HTMLElement, range: Range, fallback?: Element | null): Range {
  if (root.contains(range.startContainer) && root.contains(range.endContainer)) return range;
  return rangeAtEnd(root, fallback);
}

function createRangeFromNodes(first: Range, last: Range): Range {
  const range = document.createRange();
  range.setStart(first.startContainer, first.startOffset);
  range.setEnd(last.endContainer, last.endOffset);
  return range;
}

function findBlock(root: HTMLElement, node: Node): HTMLElement | null {
  const element = asElement(node);
  if (!element || element === root) return null;
  const listItem = closestWithin(element, root, candidate => candidate.tagName === 'LI');
  if (listItem) return listItem;
  return closestWithin(element, root, candidate =>
    SIMPLE_BLOCK_TAGS.has(candidate.tagName)
    && !candidate.classList.contains('md-figure')
    && !candidate.closest('.md-figure, .md-mermaid'),
  );
}

function moveChildren(from: Node, to: Node): void {
  while (from.firstChild) to.appendChild(from.firstChild);
}

function unwrapElement(element: Element): Range {
  const parent = element.parentElement;
  if (!parent) {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range;
  }
  const first = element.firstChild;
  const last = element.lastChild;
  while (element.firstChild) parent.insertBefore(element.firstChild, element);
  element.remove();
  const range = document.createRange();
  if (first && last) {
    range.setStartBefore(first);
    range.setEndAfter(last);
  } else {
    range.collapse(false);
  }
  return range;
}

function commonStyleAncestor(range: Range, tag: string, root: HTMLElement): Element | null {
  const endElement = asElement(range.endContainer);
  let current = asElement(range.startContainer);
  while (current && current !== root) {
    if (current.tagName === tag && endElement && current.contains(endElement)) return current;
    current = current.parentElement;
  }
  return null;
}

function applyInlineToSingleRange(root: HTMLElement, range: Range, style: TextStyle): Range {
  const { tag, placeholder } = INLINE_STYLE_CONFIG[style];
  if (isInsideExcludedBlock(root, range.startContainer)) return range.cloneRange();

  if (range.collapsed) {
    const element = document.createElement(tag);
    const text = document.createTextNode(placeholder);
    element.appendChild(text);
    range.insertNode(element);
    const next = document.createRange();
    next.setStart(text, 0);
    next.setEnd(text, placeholder.length);
    return next;
  }

  const existing = commonStyleAncestor(range, tag, root);
  if (existing) return validateRange(root, unwrapElement(existing), existing.parentElement);

  const fragment = range.extractContents();
  const wrapper = document.createElement(tag);
  if (style === 'inlineCode') wrapper.textContent = fragment.textContent ?? '';
  else wrapper.appendChild(fragment);
  range.insertNode(wrapper);
  const next = document.createRange();
  next.selectNodeContents(wrapper);
  return next;
}

function leafBlocksForRange(root: HTMLElement, range: Range): HTMLElement[] {
  const leaves = Array.from(root.querySelectorAll<HTMLElement>(BLOCK_QUERY)).filter(element => {
    if (element.closest('.md-mermaid, .md-figure')) return false;
    return !element.querySelector(BLOCK_QUERY);
  });
  return leaves.filter(element => {
    if (!range.intersectsNode(element)) return false;
    const clipped = clippedBlockRange(element, range);
    return !clipped.collapsed;
  });
}

function clippedBlockRange(block: HTMLElement, range: Range): Range {
  const clipped = document.createRange();
  clipped.selectNodeContents(block);
  if (block.contains(range.startContainer)) clipped.setStart(range.startContainer, range.startOffset);
  if (block.contains(range.endContainer)) clipped.setEnd(range.endContainer, range.endOffset);
  return clipped;
}

export function applyPreviewTextStyle(root: HTMLElement, range: Range, style: TextStyle): Range {
  if (range.collapsed) return validateRange(root, applyInlineToSingleRange(root, range, style));
  if (isInsideExcludedBlock(root, range.startContainer)) return range.cloneRange();

  const blocks = leafBlocksForRange(root, range);
  if (!blocks.length) return validateRange(root, applyInlineToSingleRange(root, range, style));

  let firstRange: Range | null = null;
  let lastRange: Range | null = null;
  for (const block of blocks) {
    const clipped = clippedBlockRange(block, range);
    if (clipped.collapsed) continue;
    const next = applyInlineToSingleRange(root, clipped, style);
    if (!firstRange) firstRange = next;
    lastRange = next;
  }
  if (!firstRange || !lastRange) return range.cloneRange();
  return validateRange(root, createRangeFromNodes(firstRange, lastRange), blocks[0]);
}

function targetTagForStyle(style: 'paragraph' | 'heading1' | 'heading2' | 'heading3'): string {
  if (style === 'heading1') return 'H1';
  if (style === 'heading2') return 'H2';
  if (style === 'heading3') return 'H3';
  return 'P';
}

function directCheckbox(item: Element): HTMLInputElement | null {
  return Array.from(item.children).find(child => isCheckbox(child)) as HTMLInputElement | undefined ?? null;
}

function createCheckbox(checked: boolean): HTMLInputElement {
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.disabled = false;
  checkbox.checked = checked;
  if (checked) checkbox.setAttribute('checked', '');
  return checkbox;
}

function replaceTagKeepingChildren(block: HTMLElement, tag: string): HTMLElement {
  const replacement = document.createElement(tag);
  moveChildren(block, replacement);
  block.replaceWith(replacement);
  return replacement;
}

function detachListItem(listItem: HTMLElement, replacement: HTMLElement): HTMLElement {
  const list = listItem.parentElement;
  if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) {
    moveChildren(listItem, replacement);
    listItem.replaceWith(replacement);
    return replacement;
  }

  const parent = list.parentElement;
  if (!parent) {
    moveChildren(listItem, replacement);
    listItem.replaceWith(replacement);
    return replacement;
  }

  const items = Array.from(list.children).filter(child => child.tagName === 'LI');
  const index = items.indexOf(listItem);
  const cloneList = () => {
    const clone = list.cloneNode(false) as HTMLElement;
    clone.removeAttribute('id');
    return clone;
  };
  const before = index > 0 ? cloneList() : null;
  const after = index < items.length - 1 ? cloneList() : null;

  if (before) {
    for (let itemIndex = 0; itemIndex < index; itemIndex++) before.appendChild(items[itemIndex]);
    parent.insertBefore(before, list);
  }
  for (const child of Array.from(listItem.childNodes)) {
    if (isCheckbox(child)) continue;
    replacement.appendChild(child);
  }
  parent.insertBefore(replacement, list);
  if (after) {
    for (let itemIndex = index + 1; itemIndex < items.length; itemIndex++) after.appendChild(items[itemIndex]);
    parent.insertBefore(after, list);
  }
  list.remove();
  return replacement;
}

function textContentFromBlock(block: HTMLElement): string {
  if (block.tagName === 'PRE') {
    const code = block.querySelector('code');
    return (code ?? block).textContent ?? '';
  }
  return block.textContent ?? '';
}

function convertList(list: HTMLElement, style: 'bulletList' | 'numberedList' | 'checklist'): HTMLElement {
  const ordered = style === 'numberedList';
  const task = style === 'checklist';
  const newList = document.createElement(ordered ? 'OL' : 'UL');
  if (task) newList.className = 'contains-task-list';

  for (const child of Array.from(list.children)) {
    if (child.tagName !== 'LI') {
      newList.appendChild(child);
      continue;
    }
    const oldCheckbox = directCheckbox(child);
    const checked = oldCheckbox ? oldCheckbox.checked || oldCheckbox.hasAttribute('checked') : false;
    const newItem = document.createElement('li');
    if (task) {
      newItem.className = 'task-list-item';
      newItem.appendChild(createCheckbox(checked));
    }
    for (const itemChild of Array.from(child.childNodes)) {
      if (itemChild === oldCheckbox) continue;
      newItem.appendChild(itemChild);
    }
    newList.appendChild(newItem);
  }
  list.replaceWith(newList);
  return newList;
}

function createListFromBlock(block: HTMLElement, style: 'bulletList' | 'numberedList' | 'checklist'): HTMLElement {
  const ordered = style === 'numberedList';
  const task = style === 'checklist';
  const list = document.createElement(ordered ? 'OL' : 'UL');
  const item = document.createElement('li');
  if (task) {
    list.className = 'contains-task-list';
    item.className = 'task-list-item';
    item.appendChild(createCheckbox(false));
  }
  moveChildren(block, item);
  list.appendChild(item);
  block.replaceWith(list);
  return list;
}

function findContainingList(root: HTMLElement, node: Node): HTMLElement | null {
  const element = asElement(node);
  return closestWithin(element, root, candidate => candidate.tagName === 'UL' || candidate.tagName === 'OL');
}

export function applyPreviewBlockStyle(root: HTMLElement, range: Range, style: BlockStyle): Range {
  const block = findBlock(root, range.startContainer);
  if (!block) return validateRange(root, range);

  if (style === 'paragraph' || style === 'heading1' || style === 'heading2' || style === 'heading3') {
    const targetTag = targetTagForStyle(style);
    if (block.tagName === 'LI') {
      const replacement = document.createElement(targetTag);
      detachListItem(block, replacement);
      return validateRange(root, range, replacement);
    }
    if (block.tagName === 'PRE') {
      const replacement = document.createElement(targetTag);
      replacement.textContent = textContentFromBlock(block);
      block.replaceWith(replacement);
      return rangeAtEnd(root, replacement);
    }
    if (block.tagName === 'P' || HEADING_TAGS.has(block.tagName) || block.tagName === 'DIV' || block.tagName === 'SECTION' || block.tagName === 'ARTICLE') {
      if (style === 'paragraph' && block.tagName === 'P') return validateRange(root, range, block);
      const desired = style !== 'paragraph' && block.tagName.toLowerCase() === targetTag.toLowerCase() ? 'P' : targetTag;
      const replacement = replaceTagKeepingChildren(block, desired);
      return validateRange(root, range, replacement);
    }
    return validateRange(root, range, block);
  }

  if (style === 'quote') {
    const quote = closestWithin(asElement(range.startContainer), root, candidate => candidate.tagName === 'BLOCKQUOTE');
    if (quote) {
      for (const label of Array.from(quote.querySelectorAll('.md-callout-label'))) label.remove();
      const first = quote.firstChild;
      const last = quote.lastChild;
      const parent = quote.parentElement;
      if (parent && first && last) {
        while (quote.firstChild) parent.insertBefore(quote.firstChild, quote);
        quote.remove();
        const next = document.createRange();
        next.setStartBefore(first);
        next.setEndAfter(last);
        return validateRange(root, next, parent);
      }
      return validateRange(root, unwrapElement(quote), parent);
    }
    let target = block;
    if (block.tagName === 'LI') {
      const list = block.parentElement;
      if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return validateRange(root, range, block);
      target = list;
    }
    if (!['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'UL', 'OL', 'DIV', 'SECTION', 'ARTICLE'].includes(target.tagName)) {
      return validateRange(root, range, block);
    }
    const quoteElement = document.createElement('blockquote');
    target.replaceWith(quoteElement);
    quoteElement.appendChild(target);
    return validateRange(root, range, target);
  }

  if (style === 'codeBlock') {
    if (block.tagName === 'PRE') {
      const replacement = document.createElement('p');
      replacement.textContent = textContentFromBlock(block);
      block.replaceWith(replacement);
      return rangeAtEnd(root, replacement);
    }
    if (block.tagName === 'P' || HEADING_TAGS.has(block.tagName) || block.tagName === 'DIV' || block.tagName === 'SECTION' || block.tagName === 'ARTICLE' || block.tagName === 'LI') {
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      const source = textContentFromBlock(block);
      code.textContent = source;
      pre.appendChild(code);
      if (block.tagName === 'LI') detachListItem(block, pre);
      else block.replaceWith(pre);
      return rangeAtEnd(root, pre);
    }
    return validateRange(root, range, block);
  }

  if (style === 'bulletList' || style === 'numberedList' || style === 'checklist') {
    if (block.tagName === 'LI') {
      const list = block.parentElement;
      if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return validateRange(root, range, block);
      const currentTask = block.classList.contains('task-list-item') || directCheckbox(block) !== null;
      const currentOrdered = list.tagName === 'OL';
      const wantsTask = style === 'checklist';
      const wantsOrdered = style === 'numberedList';
      if ((wantsTask && currentTask) || (!wantsTask && !currentTask && wantsOrdered === currentOrdered)) {
        const replacement = document.createElement('p');
        detachListItem(block, replacement);
        return validateRange(root, range, replacement);
      }
      const newList = convertList(list, style);
      return validateRange(root, range, newList.querySelector('li') ?? newList);
    }
    if (block.tagName === 'P' || HEADING_TAGS.has(block.tagName) || block.tagName === 'DIV' || block.tagName === 'SECTION' || block.tagName === 'ARTICLE') {
      const list = createListFromBlock(block, style);
      return validateRange(root, range, list.querySelector('li') ?? list);
    }
    return validateRange(root, range, block);
  }

  return validateRange(root, range, block);
}

function hasBlockDescendant(element: Element): boolean {
  return element.querySelector(BLOCK_DESCENDANT_QUERY) !== null;
}

function blockNodeMix(nodes: Node[]): boolean {
  return nodes.some(node => isElement(node) && !INLINE_TAGS.has(node.tagName));
}

export function insertPreviewHtml(root: HTMLElement, range: Range, html: string): Range {
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('input[type="checkbox"]').forEach(input => {
    input.removeAttribute('disabled');
    (input as HTMLInputElement).disabled = false;
  });
  const rawNodes = Array.from(template.content.childNodes).filter(node => !(node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()));
  if (!rawNodes.length) return validateRange(root, range);

  const singleParagraph = rawNodes.length === 1
    && isElement(rawNodes[0])
    && rawNodes[0].tagName === 'P'
    && !hasBlockDescendant(rawNodes[0]);
  const inline = singleParagraph || !blockNodeMix(rawNodes);

  if (inline) {
    const inlineNodes = singleParagraph
      ? Array.from((rawNodes[0] as Element).childNodes)
      : rawNodes;
    if (!inlineNodes.length) return validateRange(root, range);
    const fragment = document.createDocumentFragment();
    for (const node of inlineNodes) fragment.appendChild(node);
    range.deleteContents();
    range.insertNode(fragment);
    const next = document.createRange();
    const last = inlineNodes[inlineNodes.length - 1];
    if (last && last.parentNode) {
      next.setStartAfter(last);
      next.collapse(true);
    } else {
      next.collapse(true);
    }
    return validateRange(root, next);
  }

  range.deleteContents();
  const blockNodes = rawNodes;
  const currentBlock = findBlock(root, range.startContainer);
  let insertedAnchor: Node | null;

  if (currentBlock) {
    let insertionHost: HTMLElement = currentBlock;
    let insertAfterHost = false;
    if (currentBlock.tagName === 'LI') {
      const list = findContainingList(root, currentBlock);
      if (list && list.parentElement) {
        insertionHost = list;
        insertAfterHost = true;
      }
    }
    const canSplit = !insertAfterHost && SPLITTABLE_BLOCK_TAGS.has(currentBlock.tagName);
    let afterBlock: HTMLElement | null = null;
    if (canSplit && currentBlock.contains(range.startContainer)) {
      const tail = document.createRange();
      tail.setStart(range.startContainer, range.startOffset);
      tail.setEnd(currentBlock, currentBlock.childNodes.length);
      const remainder = tail.extractContents();
      if (remainder.textContent?.trim() || remainder.querySelector('img')) {
        afterBlock = currentBlock.cloneNode(false) as HTMLElement;
        afterBlock.appendChild(remainder);
      }
    }
    const parent = insertionHost.parentNode;
    if (!parent) return validateRange(root, range, insertionHost);
    const reference = insertionHost.nextSibling;
    const inserted = blockNodes;
    for (const node of inserted) parent.insertBefore(node, reference);
    let anchor: Node | null = inserted[inserted.length - 1] ?? null;
    if (afterBlock) {
      parent.insertBefore(afterBlock, reference);
      anchor = afterBlock;
    }
    const hostIsEmpty = !insertAfterHost
      && (insertionHost.textContent ?? '').trim() === ''
      && !insertionHost.querySelector('img,br,hr,table,ul,ol,pre,figure,blockquote');
    if (hostIsEmpty && !afterBlock) insertionHost.remove();
    insertedAnchor = anchor;
  } else {
    const fragment = document.createDocumentFragment();
    for (const node of blockNodes) fragment.appendChild(node);
    range.insertNode(fragment);
    insertedAnchor = blockNodes[blockNodes.length - 1] ?? null;
  }

  if (insertedAnchor && insertedAnchor.parentNode) {
    const next = document.createRange();
    next.setStartAfter(insertedAnchor);
    next.collapse(true);
    return validateRange(root, next);
  }
  return rangeAtEnd(root);
}

