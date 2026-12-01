import { Sun, Moon, Monitor } from 'lucide-react';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { Theme } from '../store/workspaceStore';
import { isMarkdownPath } from '../lib/project/format';
import { useWorkspaceIO } from '../lib/files/desktopWorkspace';

const themeOrder: Theme[] = ['dark', 'light', 'auto'];

export function StatusBar() {
  const selectedPath = useWorkspaceStore((s) => s.selectedPath);
  const editorMode = useWorkspaceStore((s) => s.editorMode);
  const dirtyPaths = useWorkspaceStore((s) => s.dirtyPaths);
  const pendingDeletions = useWorkspaceStore((s) => s.pendingDeletions);
  const savedAtByPath = useWorkspaceStore((s) => s.savedAtByPath);
  const files = useWorkspaceStore((s) => s.files);
  const theme = useWorkspaceStore((s) => s.theme);
  const setTheme = useWorkspaceStore((s) => s.setTheme);
  const selectedFile = files.find((f) => f.path === selectedPath);
  const markdownDocument = selectedFile !== undefined && isMarkdownPath(selectedFile.path);
  const isDirty = selectedPath !== null && dirtyPaths.includes(selectedPath);
  const lastSaved = selectedPath ? savedAtByPath[selectedPath] : undefined;
  const otherDirtyCount = dirtyPaths.filter(path => path !== selectedPath).length;
  const folder = useWorkspaceIO(state => state.session?.name ?? state.browserFolder);

  const wordCount = selectedFile
    ? selectedFile.content.split(/\s+/).filter(Boolean).length
    : 0;
  const charCount = selectedFile ? selectedFile.content.length : 0;

  const savedText = isDirty
    ? 'Unsaved changes'
    : !folder
      ? 'Recovery only'
      : lastSaved
      ? `Saved ${new Date(lastSaved).toLocaleTimeString()}`
      : 'Saved';

  const cycleTheme = () => {
    const idx = themeOrder.indexOf(theme);
    const next = themeOrder[(idx + 1) % themeOrder.length];
    setTheme(next);
  };

  return (
    <footer className="status-bar">
      <div className="status-left">
        <span className="status-item">
          {selectedFile?.name ?? 'No file'}
        </span>
        <span className="status-item status-separator">|</span>
        <span className="status-item">{wordCount} words</span>
        <span className="status-item status-separator">|</span>
        <span className="status-item">{charCount} chars</span>
      </div>
      <div className="status-right">
        <button className="status-theme-toggle" onClick={cycleTheme} title={`Theme: ${theme}`}>
          {theme === 'dark' ? (
            <Moon size={13} />
          ) : theme === 'auto' ? (
            <Monitor size={13} />
          ) : (
            <Sun size={13} />
          )}
          <span className="status-item">{theme}</span>
        </button>
        <span className="status-item status-separator">|</span>
        <span className="status-item">{selectedFile && !markdownDocument ? 'edit' : editorMode}</span>
        <span className="status-item status-separator">|</span>
        <span className={`status-item ${isDirty ? 'status-dirty' : 'status-saved'}`} title={folder ? `Project folder: ${folder}` : 'Browser recovery only. Save the project to a folder or download a ZIP.'}>
          {savedText}
        </span>
        {otherDirtyCount > 0 && (
          <span className="status-item status-dirty">{otherDirtyCount} other unsaved</span>
        )}
        {pendingDeletions.length > 0 && (
          <span className="status-item status-dirty">{pendingDeletions.length} pending removals</span>
        )}
        <span className="status-item status-separator">|</span>
        <span className="status-item">{selectedFile ? markdownDocument ? 'Markdown' : 'Plain text' : 'No document'}</span>
      </div>
    </footer>
  );
}
