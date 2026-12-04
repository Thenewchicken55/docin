import type { Definition, Image } from 'mdast';
import { visit } from 'unist-util-visit';
import type { DocumentFile } from '../../types/workspace';
import { isMarkdownPath } from '../project/format';
import { parseMarkdown } from '../markdown/headingParser';
import { relativeAssetHref, resolveProjectImagePath } from './assets';

export type ImageReferenceSite = {
  /** Project path of the markdown document containing the reference. */
  documentPath: string;
};

export type ImageDestinationEdit = {
  from: number;
  to: number;
  text: string;
};

/** Every project image path referenced by `file`, resolved against its location. */
export function referencedImagePaths(file: DocumentFile, imagePaths: ReadonlySet<string>): Set<string> {
  const found = new Set<string>();
  if (!isMarkdownPath(file.path)) return found;
  const tree = parseMarkdown(file.content);
  visit(tree, node => {
    if (node.type !== 'image' && node.type !== 'definition') return;
    const resolved = resolveProjectImagePath(node.url, file.path, imagePaths);
    if (resolved) found.add(resolved);
  });
  return found;
}

/** Map of project image path → documents that reference it. */
export function imageReferenceIndex(
  files: readonly DocumentFile[],
): Map<string, ImageReferenceSite[]> {
  const imagePaths = new Set(
    files.filter(file => file.image).map(file => file.path),
  );
  const index = new Map<string, ImageReferenceSite[]>();
  for (const file of files) {
    for (const imagePath of referencedImagePaths(file, imagePaths)) {
      const sites = index.get(imagePath) ?? [];
      sites.push({ documentPath: file.path });
      index.set(imagePath, sites);
    }
  }
  return index;
}

/** Documents whose markdown references the given project image path. */
export function documentsReferencingImage(
  files: readonly DocumentFile[],
  imagePath: string,
): string[] {
  const imagePaths = new Set(
    files.filter(file => file.image).map(file => file.path),
  );
  return files
    .filter(file => isMarkdownPath(file.path) && referencedImagePaths(file, imagePaths).has(imagePath))
    .map(file => file.path);
}

/**
 * Rewrites every image destination in `content` that resolves to `fromPath`
 * so it points at `toPath` (both project paths). Returns the updated content,
 * or the original when nothing matched.
 */
export function rewriteImagePath(
  content: string,
  fromPath: string,
  toPath: string,
  documentPath: string,
  imagePaths: ReadonlySet<string>,
): string {
  const tree = parseMarkdown(content);
  const edits: ImageDestinationEdit[] = [];
  visit(tree, node => {
    if (node.type !== 'image' && node.type !== 'definition') return;
    const resolved = resolveProjectImagePath(node.url, documentPath, imagePaths);
    if (resolved !== fromPath) return;
    const range = destinationRange(content, node);
    edits.push({ ...range, text: relativeAssetHref(documentPath, toPath) });
  });
  if (!edits.length) return content;
  edits.sort((a, b) => a.from - b.from);
  const parts: string[] = [];
  let previous = 0;
  for (const edit of edits) {
    parts.push(content.slice(previous, edit.from), edit.text);
    previous = edit.to;
  }
  parts.push(content.slice(previous));
  return parts.join('');
}

/** Applies `rewriteImagePath` across all markdown documents for a moved asset. */
export function rewriteImageReferences(
  files: readonly DocumentFile[],
  fromPath: string,
  toPath: string,
): Map<string, string> {
  const imagePaths = new Set(files.filter(file => file.image).map(file => file.path));
  imagePaths.add(toPath);
  const updates = new Map<string, string>();
  for (const file of files) {
    if (!isMarkdownPath(file.path)) continue;
    const next = rewriteImagePath(file.content, fromPath, toPath, file.path, imagePaths);
    if (next !== file.content) updates.set(file.path, next);
  }
  return updates;
}

/**
 * Rewrites the image destinations inside one document after the document
 * itself moved, keeping each src pointed at the same project asset.
 */
export function rewriteImagePathsForMovedDocument(
  content: string,
  oldDocumentPath: string,
  newDocumentPath: string,
  imagePaths: ReadonlySet<string>,
): string {
  const tree = parseMarkdown(content);
  const edits: ImageDestinationEdit[] = [];
  visit(tree, node => {
    if (node.type !== 'image' && node.type !== 'definition') return;
    const resolved = resolveProjectImagePath(node.url, oldDocumentPath, imagePaths);
    if (!resolved || !imagePaths.has(resolved)) return;
    const range = destinationRange(content, node);
    edits.push({ ...range, text: relativeAssetHref(newDocumentPath, resolved) });
  });
  if (!edits.length) return content;
  edits.sort((a, b) => a.from - b.from);
  const parts: string[] = [];
  let previous = 0;
  for (const edit of edits) {
    parts.push(content.slice(previous, edit.from), edit.text);
    previous = edit.to;
  }
  parts.push(content.slice(previous));
  return parts.join('');
}

/** Source range of a link/image/definition destination, mirroring composition.ts. */
function destinationRange(
  source: string,
  node: Image | Definition,
): { from: number; to: number } {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) {
    throw new Error('An image reference is missing its source position.');
  }
  let cursor: number;
  if (node.type === 'image') {
    const close = source.lastIndexOf('](', end);
    if (close === -1 || close < start) {
      throw new Error('Cannot locate an image destination.');
    }
    cursor = close + 2;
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
    if (character === '\\') {
      cursor++;
      continue;
    }
    if (angle) {
      if (character === '>') return { from, to: cursor };
    } else {
      if (/\s/.test(character) || (character === ')' && depth === 0)) return { from, to: cursor };
      if (character === '(') depth++;
      else if (character === ')') depth--;
    }
  }
  if (!angle) return { from, to: cursor };
  throw new Error('Cannot locate the end of an image destination.');
}
