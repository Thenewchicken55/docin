import type { Definition, ImageReference, Link, LinkReference } from 'mdast';
import { visit } from 'unist-util-visit';
import type { DocumentFile } from '../../types/workspace';
import { isMarkdownPath } from '../project/format';
import { parseHeadings, parseMarkdown } from '../markdown/headingParser';
import { resolveWorkspaceLink } from '../markdown/workspaceLinks';
import { resolveProjectImagePath } from '../images/assets';

export type CompositionSelection = {
  selectedPaths: string[];
};

export function buildCompositionContent(parts: string[]): string {
  return parts.filter(Boolean).join('\n\n');
}

function destinationRange(source: string, node: Link | Definition): { from: number; to: number } {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) throw new Error('A document link is missing its source position.');
  let cursor: number;
  if (node.type === 'link') {
    cursor = node.children[node.children.length - 1]?.position?.end.offset ?? start + 1;
    if (source.slice(cursor, cursor + 2) !== '](') throw new Error('Cannot locate a document link destination.');
    cursor += 2;
  } else {
    const label = /^[ \t]*\[(?:\\.|[^\]\\])+\]:/.exec(source.slice(start, end));
    if (!label) throw new Error('Cannot locate a reference-link destination.');
    cursor = start + label[0].length;
  }
  while (/\s/.test(source[cursor] ?? '') && cursor < end) cursor++;
  const angle = source[cursor] === '<';
  const from = angle ? ++cursor : cursor;
  let depth = 0;
  for (; cursor < end; cursor++) {
    const character = source[cursor];
    if (character === '\\') { cursor++; continue; }
    if (angle) {
      if (character === '>') return { from, to: cursor };
    } else {
      if (/\s/.test(character) || (character === ')' && depth === 0)) return { from, to: cursor };
      if (character === '(') depth++;
      else if (character === ')') depth--;
    }
  }
  if (!angle) return { from, to: cursor };
  throw new Error('Cannot locate the end of a document link destination.');
}

function identifierEdit(source: string, node: Definition | LinkReference | ImageReference, identifier: string) {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) throw new Error('A reference link is missing its source position.');
  if (node.type === 'definition') {
    const label = /^[ \t]*\[(?:\\.|[^\]\\])+\]:/.exec(source.slice(start, end));
    if (!label) throw new Error('Cannot locate a reference label.');
    return { from: start + label[0].indexOf('[') + 1, to: start + label[0].length - 2, text: identifier };
  }
  if (node.referenceType === 'shortcut') return { from: end, to: end, text: `[${identifier}]` };
  for (let cursor = end - 2; cursor >= start; cursor--) {
    if (source[cursor] !== '[') continue;
    let escapes = 0;
    for (let previous = cursor - 1; previous >= start && source[previous] === '\\'; previous--) escapes++;
    if (escapes % 2 === 0) return { from: cursor + 1, to: end - 1, text: identifier };
  }
  throw new Error('Cannot locate a reference-link label.');
}

export function buildProjectComposition(
  files: readonly DocumentFile[],
  workspaceFiles: readonly DocumentFile[] = files,
): { content: string; warnings: string[] } {
  let offset = 0;
  const documents = files.filter(file => isMarkdownPath(file.path)).map(file => {
    const tree = parseMarkdown(file.content);
    const document = { ...file, tree, offset, identity: file.path, headings: parseHeadings(file.content, tree) };
    if (file.content) offset += file.content.length + 2;
    return document;
  });
  const source = buildCompositionContent(documents.map(file => file.content));
  const combinedHeadings = new Map(parseHeadings(source).map(heading => [heading.offset, heading.slug]));
  const targets = new Map(documents.map(document => [document.path, new Map(document.headings.flatMap(heading => {
    const slug = combinedHeadings.get(document.offset + heading.offset);
    return slug === undefined ? [] : [[heading.slug, slug] as const];
  }))]));
  const warnings = new Set<string>();
  const edits: { from: number; to: number; text: string }[] = [];
  const imagePaths = new Set(workspaceFiles.filter(file => file.image).map(file => file.path));
  let localImages = 0;
  const identifiers = new Map<string, Map<string, string>>();
  if (documents.length > 1) {
    const reserved = new Set<string>();
    for (const document of documents) visit(document.tree, 'definition', node => { reserved.add(node.identifier.toLowerCase()); });
    let counter = 0;
    for (const document of documents) {
      const scoped = new Map<string, string>();
      visit(document.tree, 'definition', node => {
        if (scoped.has(node.identifier)) return;
        let identifier: string;
        do { identifier = `docin-reference-${++counter}`; } while (reserved.has(identifier));
        reserved.add(identifier);
        scoped.set(node.identifier, identifier);
      });
      identifiers.set(document.path, scoped);
    }
  }
  for (const document of documents) {
    visit(document.tree, node => {
      if (node.type === 'image' && resolveProjectImagePath(node.url, document.path, imagePaths)) {
        localImages += 1;
        return;
      }
      if (node.type === 'definition' || node.type === 'linkReference' || node.type === 'imageReference') {
        const identifier = identifiers.get(document.path)?.get(node.identifier);
        if (identifier) {
          const edit = identifierEdit(document.content, node, identifier);
          edits.push({ ...edit, from: document.offset + edit.from, to: document.offset + edit.to });
        }
      }
      if (node.type !== 'link' && node.type !== 'definition') return;
      if (/^#figure-\d+$/.test(node.url)) {
        if (documents.length > 1) warnings.add('Figure references remain document-local; composition does not renumber figures.');
        return;
      }
      const target = resolveWorkspaceLink(node.url, document.path, documents);
      if (target.kind === 'external') return;
      if (target.kind === 'broken') {
        warnings.add(`${document.path}: ${target.message}. The link is unchanged; excluded documents are not embedded.`);
        return;
      }
      const destination = documents.find(file => file.path === target.path)!;
      const localSlug = target.fragment ?? destination.headings[0]?.slug;
      const composedSlug = localSlug === undefined ? undefined : targets.get(target.path)?.get(localSlug);
      if (composedSlug === undefined) {
        warnings.add(`${document.path}: no composed heading target for ${node.url}; the link is unchanged.`);
        return;
      }
      const range = destinationRange(document.content, node);
      edits.push({ from: document.offset + range.from, to: document.offset + range.to, text: `#${encodeURIComponent(composedSlug)}` });
    });
  }
  let previous = 0;
  const parts: string[] = [];
  for (const edit of edits.sort((a, b) => a.from - b.from)) {
    parts.push(source.slice(previous, edit.from), edit.text);
    previous = edit.to;
  }
  parts.push(source.slice(previous));
  if (localImages > 0) {
    warnings.add(`${localImages} project image${localImages === 1 ? ' uses' : 's use'} a relative path. The downloaded .md only contains Markdown text, so these images are not bundled and will only display where those files also exist.`);
  }
  return { content: parts.join(''), warnings: [...warnings] };
}
