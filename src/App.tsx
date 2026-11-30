import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { Group as ResizablePanelGroup, Panel as ResizablePanel, Separator as ResizableHandle } from 'react-resizable-panels';
import { MenuBar } from './components/MenuBar';
import { SidebarTabs } from './components/sidebar/SidebarTabs';
import { MarkdownEditor } from './components/editor/MarkdownEditor';
import { LintPanel } from './components/linting/LintPanel';
import { StatusBar } from './components/StatusBar';
import { CommandPalette } from './components/CommandPalette';
import { PersistenceNotice } from './components/PersistenceNotice';
import { CompositionModal } from './components/modal/CompositionModal';
import { ProjectModal } from './components/modal/ProjectModal';
import * as Dialog from '@radix-ui/react-dialog';
import { Monitor, X } from 'lucide-react';
import { useWorkspaceStore } from './store/workspaceStore';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useUnsupportedViewport } from './hooks/useUnsupportedViewport';
import { useResolvedTheme } from './hooks/useResolvedTheme';
import { lintReferences } from './lib/linting/referenceParser';

function Workspace() {
  const files = useWorkspaceStore((s) => s.files);
  const selectedPath = useWorkspaceStore((s) => s.selectedPath);
  const compositionPaths = useWorkspaceStore((s) => s.compositionPaths);
  const addFile = useWorkspaceStore((s) => s.addFile);
  const renameFile = useWorkspaceStore((s) => s.renameFile);
  const deleteFile = useWorkspaceStore((s) => s.deleteFile);
  const setSelectedPath = useWorkspaceStore((s) => s.setSelectedPath);
  const toggleCompositionPath = useWorkspaceStore((s) => s.toggleCompositionPath);

  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [projectMode, setProjectMode] = useState<'export' | 'import' | null>(null);

  const selectedFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0] ?? null,
    [files, selectedPath]
  );

  const [lintErrors, setLintErrors] = useState<ReturnType<typeof lintReferences>>([]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (selectedFile) {
        setLintErrors(lintReferences(selectedFile.content));
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [selectedFile, selectedFile?.content]);

  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const newFileNameRef = useRef('');
  const newFileTriggerRef = useRef<HTMLElement | null>(null);

  const handleNewFile = useCallback(() => {
    if (newFileOpen) return;
    newFileTriggerRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    setNewFileName('');
    newFileNameRef.current = '';
    setNewFileOpen(true);
  }, [newFileOpen]);

  const handleCreateFile = useCallback(() => {
    const name = newFileNameRef.current.trim();
    if (name) {
      addFile(name);
      setNewFileName('');
      newFileNameRef.current = '';
      setNewFileOpen(false);
    }
  }, [addFile]);

  const handleSave = useCallback(() => {
    useWorkspaceStore.getState().markSaved();
  }, []);

  // Auto-save: when enabled, debounce marking as saved
  const autoSave = useWorkspaceStore((s) => s.autoSave);
  const isDirty = useWorkspaceStore((s) => s.isDirty);
  useEffect(() => {
    if (!autoSave || !isDirty) return;
    const timer = setTimeout(() => {
      useWorkspaceStore.getState().markSaved();
    }, 2000);
    return () => clearTimeout(timer);
  }, [autoSave, isDirty, selectedFile?.content]);

  useKeyboardShortcuts({
    onNewFile: handleNewFile,
    onSave: handleSave,
    onToggleSidebar: () => setSidebarVisible((v) => !v),
  });

  const lintCount = lintErrors.length;

  return (
    <>
      <div className="app-shell-ide">
        <MenuBar
          onNewFile={handleNewFile}
          onToggleSidebar={() => setSidebarVisible((v) => !v)}
          onOpenCompose={() => setIsComposeOpen(true)}
          onOpenCommandPalette={() => setIsPaletteOpen(true)}
          onImportProject={() => setProjectMode('import')}
          onExportProject={() => setProjectMode('export')}
        />
        <PersistenceNotice />
        <div className="app-main">
          <ResizablePanelGroup orientation="horizontal" className="app-workspace">
            {sidebarVisible && (
              <>
                <ResizablePanel id="sidebar" defaultSize="220px" minSize="180px" maxSize="360px" groupResizeBehavior="preserve-pixel-size">
                  <SidebarTabs
                    files={files}
                    selectedPath={selectedPath}
                    onSelect={setSelectedPath}
                    onAddFile={(name) => addFile(name)}
                    onRenameFile={renameFile}
                    onDeleteFile={deleteFile}
                    onComposeClick={() => setIsComposeOpen(true)}
                    markdown={selectedFile?.content ?? ''}
                  />
                </ResizablePanel>
                <ResizableHandle className="resize-handle" />
              </>
            )}
            <ResizablePanel id="editor" minSize="40%">
              <main className="editor-pane">
                <MarkdownEditor file={selectedFile} />
              </main>
            </ResizablePanel>
            {lintCount > 0 && (
              <>
                <ResizableHandle className="resize-handle" />
                <ResizablePanel id="lint" defaultSize="260px" minSize="160px" maxSize="420px" groupResizeBehavior="preserve-pixel-size">
                  <LintPanel errors={lintErrors} />
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
        </div>
        <StatusBar />
        <CommandPalette
          open={isPaletteOpen}
          onOpenChange={setIsPaletteOpen}
          onToggleSidebar={() => setSidebarVisible((v) => !v)}
          onImportProject={() => setProjectMode('import')}
          onExportProject={() => setProjectMode('export')}
        />
        <CompositionModal
          isOpen={isComposeOpen}
          onClose={() => setIsComposeOpen(false)}
          files={files}
          selectedPaths={compositionPaths}
          onTogglePath={toggleCompositionPath}
        />
        {projectMode && (
          <ProjectModal
            key={projectMode}
            mode={projectMode}
            onClose={() => setProjectMode(null)}
          />
        )}
        <Dialog.Root open={newFileOpen} onOpenChange={setNewFileOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="dialog-backdrop" />
            <Dialog.Content
              className="dialog-content"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (document.querySelector('[role="dialog"]')) return;
                const trigger = newFileTriggerRef.current;
                if (trigger?.isConnected) trigger.focus();
                else document.querySelector<HTMLElement>('.cm-content')?.focus();
              }}
            >
              <Dialog.Title>New File</Dialog.Title>
              <input
                type="text"
                value={newFileName}
                onChange={(e) => { setNewFileName(e.target.value); newFileNameRef.current = e.target.value; }}
                placeholder="filename.md"
                className="dialog-input"
                autoFocus
                onKeyDown={(e) => e.key === 'Enter' && handleCreateFile()}
              />
              <div className="dialog-actions">
                <Dialog.Close asChild>
                  <button className="secondary-button">Cancel</button>
                </Dialog.Close>
                <button className="primary-button" onClick={handleCreateFile}>
                  Create
                </button>
              </div>
              <Dialog.Close asChild>
                <button className="dialog-close-x" aria-label="Close">
                  <X size={16} />
                </button>
              </Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
    </>
  );
}

function App() {
  const unsupportedViewport = useUnsupportedViewport();
  const resolvedTheme = useResolvedTheme();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
  }, [resolvedTheme]);

  if (unsupportedViewport) {
    return (
      <main className="unsupported-screen">
        <div className="unsupported-screen-content">
          <Monitor size={48} aria-hidden="true" />
          <h1>Docin needs a larger screen</h1>
          <p>Use a window at least 768 pixels wide and 600 pixels tall.</p>
          <p>Enlarge the window or use a tablet or desktop. Mobile screens are not supported.</p>
          <p>Resizing does not remove your documents.</p>
        </div>
      </main>
    );
  }

  return <Workspace />;
}

export default App;
