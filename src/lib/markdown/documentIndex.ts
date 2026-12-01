import type { DocumentFile } from '../../types/workspace';
import { isMarkdownPath } from '../project/format';
import { parseHeadings, type Heading } from './headingParser';

export type IndexedDocument = { path: string; identity: number | string; headings: Heading[] };
export type WorkspaceIndex = { documents: IndexedDocument[]; loading: boolean; error: string | null };

export class DocumentIndexCache {
  private revision = -1;
  private entries = new Map<number | string, { content: string; headings: Heading[] }>();

  async update(files: DocumentFile[], identities: Record<string, number>, revision: number, signal?: AbortSignal): Promise<IndexedDocument[]> {
    if (revision !== this.revision) {
      this.entries = new Map();
      this.revision = revision;
    }
    const cache = this.entries;
    const documents: IndexedDocument[] = [];
    const active = new Set<number | string>(files.filter(file => isMarkdownPath(file.path)).map(file => identities[file.path] ?? file.path));
    for (const identity of cache.keys()) if (!active.has(identity)) cache.delete(identity);
    for (const file of files) {
      if (signal?.aborted) throw new DOMException('Indexing was superseded.', 'AbortError');
      if (!isMarkdownPath(file.path)) continue;
      const identity = identities[file.path] ?? file.path;
      let entry = cache.get(identity);
      if (!entry || entry.content !== file.content) {
        entry = { content: file.content, headings: parseHeadings(file.content) };
        cache.set(identity, entry);
        documents.push({ path: file.path, identity, headings: entry.headings });
        await new Promise(resolve => setTimeout(resolve, 0));
      } else documents.push({ path: file.path, identity, headings: entry.headings });
    }
    return documents;
  }
}
