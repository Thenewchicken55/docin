import { isMarkdownPath, normalizeProjectPath } from '../project/format';
import type { IndexedDocument } from './documentIndex';

export type WorkspaceLink =
  | { kind: 'external' }
  | { kind: 'broken'; message: string }
  | { kind: 'document'; path: string; fragment: string | null; line: number };

export function resolveWorkspaceLink(href: string, from: string, documents: IndexedDocument[]): WorkspaceLink {
  if (!href || /^[a-z][a-z\d+.-]*:|^\/\//i.test(href)) return { kind: 'external' };
  let path: string;
  let fragment: string | null;
  try {
    const url = new URL(href, `https://docin.invalid/${from}`);
    path = decodeURIComponent(url.pathname.slice(1));
    fragment = href.includes('#') ? decodeURIComponent(url.hash.slice(1)) : null;
  } catch {
    return { kind: 'broken', message: `Malformed document link: ${href}` };
  }
  if (!isMarkdownPath(path)) return { kind: 'external' };
  if (path.includes('\\') || normalizeProjectPath(path) !== path) {
    return { kind: 'broken', message: `The link is outside the project docs folder: ${href}` };
  }
  const document = documents.find(document => document.path === path);
  if (!document) return { kind: 'broken', message: `Document not found: ${path}` };
  const heading = fragment === null ? null : document.headings.find(heading => heading.slug === fragment);
  if (fragment !== null && !heading) return { kind: 'broken', message: `Heading "#${fragment}" not found in ${path}` };
  return { kind: 'document', path, fragment, line: heading?.line ?? 1 };
}

export function relativeHeadingHref(from: string, target: string, slug: string): string {
  const anchor = `#${encodeURIComponent(slug)}`;
  if (from === target) return anchor;
  const source = from.split('/').slice(0, -1);
  const destination = target.split('/');
  while (source.length && source[0] === destination[0]) { source.shift(); destination.shift(); }
  const encode = (part: string) => encodeURIComponent(part).replace(/[()]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${'../'.repeat(source.length)}${destination.map(encode).join('/')}${anchor}`;
}
