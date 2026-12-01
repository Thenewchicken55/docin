import type { WorkspaceIndex } from '../../lib/markdown/documentIndex';

type OutlinePanelProps = {
  index: WorkspaceIndex;
  selectedPath: string | null;
  onNavigate: (path: string, line: number, slug: string) => void;
};

export function OutlinePanel({ index, selectedPath, onNavigate }: OutlinePanelProps) {
  return (
    <section className="outline-card">
      <h3>Workspace outline</h3>
      {index.loading && <p role="status">Indexing Markdown headings...</p>}
      {index.error && <p role="alert">{index.error}</p>}
      {!index.loading && !index.error && !index.documents.some(document => document.headings.length) && <p>No Markdown headings in this workspace.</p>}
      {index.documents.map(document => (
        <section key={document.path} aria-label={document.path}>
          <h4 aria-current={document.path === selectedPath ? 'page' : undefined}>{document.path}</h4>
          {document.headings.length ? <ul>
            {document.headings.map(heading => (
              <li key={heading.ordinal} className={`level-${heading.level}`}>
                <button className="outline-link" disabled={index.loading} onClick={() => onNavigate(document.path, heading.line, heading.slug)}>
                  {heading.text || '(Untitled heading)'}
                </button>
              </li>
            ))}
          </ul> : <p>No headings</p>}
        </section>
      ))}
    </section>
  );
}
