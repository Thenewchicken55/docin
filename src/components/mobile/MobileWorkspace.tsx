import { Eye, FileText } from 'lucide-react';
import type { DocumentFile } from '../../types/workspace';
import { MarkdownPreview } from '../../lib/markdown/renderer';

type MobileWorkspaceProps = {
  files: DocumentFile[];
  selectedPath: string | null;
  selectedFile: DocumentFile | null;
  onSelect: (path: string) => void;
};

export function MobileWorkspace({ files, selectedPath, selectedFile, onSelect }: MobileWorkspaceProps) {
  return (
    <div className="mobile-workspace">
      <div className="mobile-notice">
        <Eye size={15} className="mobile-notice-icon" />
        <span>Preview only on this screen size — open Docin on a desktop or laptop to edit documents.</span>
      </div>

      {files.length > 0 && (
        <div className="mobile-file-tabs" role="tablist" aria-label="Files">
          {files.map((file) => (
            <button
              key={file.path}
              role="tab"
              aria-selected={file.path === selectedPath}
              className={file.path === selectedPath ? 'mobile-file-tab active' : 'mobile-file-tab'}
              onClick={() => onSelect(file.path)}
            >
              <FileText size={13} />
              <span>{file.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="mobile-preview-pane">
        {selectedFile ? (
          <MarkdownPreview content={selectedFile.content} className="preview-content" />
        ) : (
          <div className="editor-empty-state">
            <div className="editor-empty-icon">📝</div>
            <h2>No file selected</h2>
            <p>Select a file above to preview it.</p>
          </div>
        )}
      </div>
    </div>
  );
}
