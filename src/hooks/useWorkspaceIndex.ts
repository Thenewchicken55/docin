import { useEffect, useRef, useState } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { DocumentIndexCache, WorkspaceIndex } from '../lib/markdown/documentIndex';

export function useWorkspaceIndex(): WorkspaceIndex {
  const files = useWorkspaceStore(state => state.files);
  const identities = useWorkspaceStore(state => state.fileIds);
  const revision = useWorkspaceStore(state => state.workspaceRevision);
  const cache = useRef<DocumentIndexCache | null>(null);
  const [snapshot, setSnapshot] = useState({
    files, revision: -1, documents: [] as WorkspaceIndex['documents'], error: null as string | null,
  });
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void import('../lib/markdown/documentIndex').then(async ({ DocumentIndexCache }) => {
        if (controller.signal.aborted) return;
        cache.current ??= new DocumentIndexCache();
        const documents = await cache.current.update(files, identities, revision, controller.signal);
        if (!controller.signal.aborted) setSnapshot({ files, revision, documents, error: null });
      }).catch(error => {
        if (!controller.signal.aborted) setSnapshot({
          files, revision, documents: [], error: `Could not index Markdown headings: ${String(error)}`,
        });
      });
    }, 250);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [files, identities, revision]);
  return {
    documents: snapshot.revision === revision ? snapshot.documents : [],
    loading: snapshot.files !== files || snapshot.revision !== revision,
    error: snapshot.revision === revision ? snapshot.error : null,
  };
}
