import { useRef, useState, type ChangeEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  ProjectImportError,
  parseProject,
  serializeProject,
  type ProjectFileEntry,
  type ProjectImport,
  type ProjectSettings,
} from '../../lib/project/format';
import {
  canWriteToFolder,
  downloadProjectZip,
  readProjectFolder,
  readProjectDirectory,
  readProjectZip,
  writeProjectToFolder,
} from '../../lib/project/webTransfer';
import { applyNativeWorkspace, isDesktop, nativeEntriesToProject, readNativeProjectFolder, type NativeWorkspace } from '../../lib/files/desktopWorkspace';

type ProjectModalProps = {
  mode: 'export' | 'import';
  onClose: () => void;
  onBeforeReplace?: () => Promise<boolean>;
};

export function ProjectModal({ mode, onClose, onBeforeReplace }: ProjectModalProps) {
  const files = useWorkspaceStore((s) => s.files);
  const selectedPath = useWorkspaceStore((s) => s.selectedPath);
  const projectName = useWorkspaceStore((s) => s.projectName);
  const theme = useWorkspaceStore((s) => s.theme);
  const editorMode = useWorkspaceStore((s) => s.editorMode);
  const fontSize = useWorkspaceStore((s) => s.fontSize);
  const showLineNumbers = useWorkspaceStore((s) => s.showLineNumbers);
  const wordWrap = useWorkspaceStore((s) => s.wordWrap);
  const autoSave = useWorkspaceStore((s) => s.autoSave);
  const setProjectName = useWorkspaceStore((s) => s.setProjectName);
  const replaceWorkspace = useWorkspaceStore((s) => s.replaceWorkspace);
  const mergeWorkspace = useWorkspaceStore((s) => s.mergeWorkspace);
  const applyProjectSettings = useWorkspaceStore((s) => s.applyProjectSettings);

  const [exportName, setExportName] = useState(projectName);
  const [preview, setPreview] = useState<ProjectImport | null>(null);
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nativeWorkspace, setNativeWorkspace] = useState<NativeWorkspace | null>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const folderSupported = isDesktop() || canWriteToFolder() || 'webkitdirectory' in document.createElement('input');

  const settings: ProjectSettings = {
    theme,
    editorMode,
    fontSize,
    showLineNumbers,
    wordWrap,
    autoSave,
  };

  const buildEntries = (name: string): ProjectFileEntry[] =>
    serializeProject({ name, files, selectedPath, settings });

  const handleDownload = () => {
    setError(null);
    try {
      const name = exportName.trim() || 'Untitled project';
      downloadProjectZip(name, buildEntries(name));
      setProjectName(name);
      onClose();
    } catch {
      setError('The project could not be packed into a .zip file.');
    }
  };

  const handleWriteFolder = async () => {
    setBusy(true);
    setError(null);
    try {
      const name = exportName.trim() || 'Untitled project';
      const result = await writeProjectToFolder(buildEntries(name));
      if (result === 'unsupported') {
        setError('This browser cannot write to a folder. Download the .zip instead.');
        return;
      }
      if (result === 'written') {
        setProjectName(name);
        onClose();
      }
    } catch {
      setError('The project could not be written to the selected folder.');
    } finally {
      setBusy(false);
    }
  };

  const acceptEntries = async (entries: Promise<ProjectFileEntry[] | null>) => {
    setBusy(true);
    setError(null);
    try {
      const selectedEntries = await entries;
      if (selectedEntries === null) return;
      setPreview(parseProject(selectedEntries));
    } catch (err) {
      setPreview(null);
      setError(
        err instanceof ProjectImportError || err instanceof Error
          ? err.message
          : 'The project could not be read.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleZipChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void acceptEntries(readProjectZip(file));
  };

  const handleFolderChange = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (chosen.length > 0) void acceptEntries(readProjectFolder(chosen));
  };

  const handleImport = async () => {
    if (!preview) return;
    if (nativeWorkspace) {
      if (onBeforeReplace && !await onBeforeReplace()) return;
      applyNativeWorkspace(nativeWorkspace);
    } else {
      if (importMode === 'replace') {
        if (onBeforeReplace && !await onBeforeReplace()) return;
        replaceWorkspace(preview.files, preview.selectedPath, preview.name);
      } else {
        mergeWorkspace(preview.files);
      }
      applyProjectSettings(preview.settings);
    }
    onClose();
  };

  const fileCount = files.length;
  const isExport = mode === 'export';

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-backdrop" />
        <Dialog.Content className="dialog-content project-dialog">
          <Dialog.Title>{isExport ? 'Export Project' : 'Import Project'}</Dialog.Title>
          <Dialog.Description className="project-description">
            {isExport
              ? `Writes project.json and ${fileCount} document${fileCount === 1 ? '' : 's'} (Markdown or plain text) into a folder or a .zip download.`
              : 'Reads a folder or .zip that contains project.json and a docs/ folder.'}
          </Dialog.Description>

          {isExport ? (
            <>
              <div className="project-section">
                <label className="project-label" htmlFor="project-name">
                  Project name
                </label>
                <input
                  id="project-name"
                  type="text"
                  className="dialog-input"
                  value={exportName}
                  onChange={(event) => setExportName(event.target.value)}
                />
              </div>
              <ul className="project-file-list">
                {files.slice(0, 6).map((file) => (
                  <li key={file.path}>{file.path}</li>
                ))}
                {fileCount > 6 && <li>and {fileCount - 6} more</li>}
              </ul>
            </>
          ) : (
            <>
              <div className="project-actions">
                <button
                  className="secondary-button"
                  onClick={async () => {
                    if (isDesktop()) {
                      const workspace = await readNativeProjectFolder();
                      if (workspace) {
                        const entries = nativeEntriesToProject(workspace.entries);
                        setNativeWorkspace({ token: workspace.token, name: workspace.name, entries: workspace.entries });
                        void acceptEntries(Promise.resolve(entries));
                      }
                    } else if (canWriteToFolder()) {
                      void acceptEntries(readProjectDirectory());
                    } else {
                      folderInputRef.current?.click();
                    }
                  }}
                  disabled={busy || !folderSupported}
                >
                  Choose folder...
                </button>
                <button
                  className="secondary-button"
                  onClick={() => zipInputRef.current?.click()}
                  disabled={busy}
                >
                  Choose .zip...
                </button>
                <input
                  ref={zipInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  aria-label="Project ZIP"
                  className="visually-hidden"
                  onChange={handleZipChange}
                />
                <input
                  ref={input => {
                    folderInputRef.current = input;
                    input?.setAttribute('webkitdirectory', '');
                    input?.setAttribute('directory', '');
                  }}
                  type="file"
                  aria-label="Project folder"
                  multiple
                  className="visually-hidden"
                  onChange={handleFolderChange}
                />
              </div>
              {!folderSupported && <p className="project-description">Folder import is unavailable in this browser. Choose a project ZIP instead.</p>}
              <p className="project-description">Your browser may call folder selection &quot;upload&quot;. Import is processed locally; no files are sent to a server.</p>

              {preview && (
                <>
                  <p className="project-status">
                    {preview.name} — {preview.files.length} file
                    {preview.files.length === 1 ? '' : 's'}
                  </p>
                  {preview.warnings.length > 0 && (
                    <ul className="project-warnings">
                      {preview.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  )}
                  <fieldset className="project-choice">
                    <legend>Import mode</legend>
                    <label>
                      <input
                        type="radio"
                        checked={importMode === 'replace'}
                        onChange={() => setImportMode('replace')}
                      />
                      Replace current workspace
                    </label>
                    <label>
                      <input
                        type="radio"
                        checked={importMode === 'merge'}
                        onChange={() => setImportMode('merge')}
                      />
                      Merge into current workspace
                    </label>
                  </fieldset>
                </>
              )}
            </>
          )}

          {error && (
            <p className="project-error" role="alert">
              {error}
            </p>
          )}

          <div className="dialog-actions">
            <Dialog.Close asChild>
              <button className="secondary-button">Cancel</button>
            </Dialog.Close>
            {isExport ? (
              <>
                {canWriteToFolder() && (
                  <button className="secondary-button" onClick={handleWriteFolder} disabled={busy}>
                    Write to folder...
                  </button>
                )}
                <button className="primary-button" onClick={handleDownload} disabled={busy}>
                  Download .zip
                </button>
              </>
            ) : (
              <button className="primary-button" onClick={handleImport} disabled={!preview || busy}>
                Import
              </button>
            )}
          </div>

          <Dialog.Close asChild>
            <button className="dialog-close-x" aria-label="Close">
              <X size={16} />
            </button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
