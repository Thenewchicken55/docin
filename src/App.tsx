import { lazy, Suspense, useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { Group as ResizablePanelGroup, Panel as ResizablePanel, Separator as ResizableHandle } from 'react-resizable-panels';
import { MenuBar } from './components/MenuBar';
import { SidebarTabs } from './components/sidebar/SidebarTabs';
import { LintPanel } from './components/linting/LintPanel';
import { StatusBar } from './components/StatusBar';
import { PersistenceNotice } from './components/PersistenceNotice';
import { UpdateNotice } from './components/UpdateNotice';
import { FileNameForm } from './components/FileNameForm';
import { HelpDialog, type HelpSection } from './components/HelpDialog';
import { GitDialog } from './components/modal/GitDialog';
import * as Dialog from '@radix-ui/react-dialog';
import { Monitor, PanelLeft, X } from 'lucide-react';
import { flushWorkspacePersistence, useWorkspaceStore } from './store/workspaceStore';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useUnsupportedViewport } from './hooks/useUnsupportedViewport';
import { useResolvedTheme } from './hooks/useResolvedTheme';
import type { LintError } from './lib/linting/referenceParser';
import type { DocumentFile } from './types/workspace';
import { cancelWorkspaceOverwrite, isDesktop, openDesktopWorkspace, resetWorkspaceDestination, saveWorkspace, useWorkspaceIO } from './lib/files/desktopWorkspace';
import { resetGitState } from './lib/git/desktopGit';
import { isMarkdownPath } from './lib/project/format';
import { documentsReferencingImage } from './lib/images/references';
import { useWorkspaceIndex } from './hooks/useWorkspaceIndex';
import { useEditorCommands } from './lib/editor/commands';
import { resolveWorkspaceLink } from './lib/markdown/workspaceLinks';

const MarkdownEditor = lazy(() => import('./components/editor/MarkdownEditor').then(module => ({ default: module.MarkdownEditor })));
const CommandPalette = lazy(() => import('./components/CommandPalette').then(module => ({ default: module.CommandPalette })));
const CompositionModal = lazy(() => import('./components/modal/CompositionModal').then(module => ({ default: module.CompositionModal })));
const ProjectModal = lazy(() => import('./components/modal/ProjectModal').then(module => ({ default: module.ProjectModal })));

function restoreWorkspaceFocus(event: Event, trigger: HTMLElement | null) {
  event.preventDefault();
  if (document.querySelector('[role="dialog"]')) return;
  if (trigger?.isConnected) trigger.focus();
  else document.querySelector<HTMLElement>('.cm-content')?.focus();
}

function Workspace() {
  const index = useWorkspaceIndex();
  const [navigationError, setNavigationError] = useState<string | null>(null);
  const pendingNavigation = useRef<{ path: string; line: number; slug: string | null; revision: number; reveal: boolean } | null>(null);
  const applyNavigation = useCallback(() => {
    const pending = pendingNavigation.current;
    const runtime = useEditorCommands.getState();
    const state = useWorkspaceStore.getState();
    if (!pending || !runtime.commands || runtime.path !== pending.path || runtime.revision !== pending.revision) return;
    pendingNavigation.current = null;
    if (state.workspaceRevision !== pending.revision || state.selectedPath !== pending.path) return;
    runtime.commands.navigate(pending.line, pending.reveal);
    requestAnimationFrame(() => {
      const current = useWorkspaceStore.getState();
      if (current.workspaceRevision !== pending.revision || current.selectedPath !== pending.path) return;
      const preview = document.querySelector<HTMLElement>('.editor-preview-panel .md-preview');
      if (pending.slug === null) preview?.scrollTo?.({ top: 0 });
      else {
        const target = Array.from(preview?.querySelectorAll('h1,h2,h3,h4,h5,h6') ?? [])
          .find(heading => heading.id === `${preview?.dataset.headingPrefix}${pending.slug}`);
        target?.scrollIntoView?.({ block: 'center' });
      }
    });
  }, []);
  useEffect(() => useEditorCommands.subscribe(applyNavigation), [applyNavigation]);
  const navigateHeading = useCallback((path: string, line: number, slug: string | null, reveal = true) => {
    const state = useWorkspaceStore.getState();
    if (!state.files.some(file => file.path === path)) {
      setNavigationError(`Document not found: ${path}`);
      return;
    }
    setNavigationError(null);
    pendingNavigation.current = { path, line, slug, revision: state.workspaceRevision, reveal };
    state.setSelectedPath(path);
    applyNavigation();
  }, [applyNavigation]);
  const navigateLink = useCallback((href: string) => {
    const path = useWorkspaceStore.getState().selectedPath;
    if (!path) return false;
    const target = resolveWorkspaceLink(href, path, index.documents);
    if (target.kind === 'external') return false;
    if (index.loading || index.error) setNavigationError(index.error ?? 'Wait for workspace heading indexing to finish, then try the link again.');
    else if (target.kind === 'broken') setNavigationError(target.message);
    else navigateHeading(target.path, target.line, target.fragment, false);
    return true;
  }, [index.documents, index.loading, index.error, navigateHeading]);
  const files = useWorkspaceStore((s) => s.files);
  const workspaceRevision = useWorkspaceStore((s) => s.workspaceRevision);
  const selectedPath = useWorkspaceStore((s) => s.selectedPath);
  const compositionPaths = useWorkspaceStore((s) => s.compositionPaths);
  const addFile = useWorkspaceStore((s) => s.addFile);
  const renameFile = useWorkspaceStore((s) => s.renameFile);
  const deleteFile = useWorkspaceStore((s) => s.deleteFile);
  const setSelectedPath = useWorkspaceStore((s) => s.setSelectedPath);
  const toggleCompositionPath = useWorkspaceStore((s) => s.toggleCompositionPath);

  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const composeTriggerRef = useRef<HTMLElement | null>(null);
  const handleOpenCompose = useCallback(() => {
    if (isComposeOpen) return;
    composeTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const state = useWorkspaceStore.getState();
    state.setCompositionPaths(state.files.filter(file => isMarkdownPath(file.path)).map(file => file.path));
    setIsComposeOpen(true);
  }, [isComposeOpen]);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [helpSection, setHelpSection] = useState<HelpSection | null>(null);
  const [projectMode, setProjectMode] = useState<'export' | 'import' | null>(null);
  const [gitOpen, setGitOpen] = useState(false);
  const ioSession = useWorkspaceIO(s => s.session);
  const ioBusy = useWorkspaceIO(s => s.busy);
  const ioError = useWorkspaceIO(s => s.error);
  const browserFolder = useWorkspaceIO(s => s.browserFolder);
  const overwriteFolder = useWorkspaceIO(s => s.overwriteFolder);
  const ioNotice = useWorkspaceIO(s => s.notice);
  useEffect(() => {
    resetGitState();
  }, [ioSession?.token]);
  const [pendingAction, setPendingAction] = useState<{ run: () => void; cancel?: () => void } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ file: DocumentFile; revision: number } | null>(null);
  const deleteTriggerRef = useRef<HTMLElement | null>(null);
  const deleteTarget = pendingDelete?.revision === workspaceRevision && files.includes(pendingDelete.file)
    ? pendingDelete.file
    : null;
  const deleteReferences = deleteTarget?.image
    ? documentsReferencingImage(files, deleteTarget.path)
    : [];

  const requestDeleteFile = useCallback((path: string) => {
    const state = useWorkspaceStore.getState();
    const file = state.files.find(f => f.path === path);
    deleteTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPendingDelete(file ? { file, revision: state.workspaceRevision } : null);
  }, []);

  const selectedFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0] ?? null,
    [files, selectedPath]
  );

  const [lintErrors, setLintErrors] = useState<LintError[]>([]);

  useEffect(() => {
    let disposed = false;
    const timer = setTimeout(() => {
      if (selectedFile && isMarkdownPath(selectedFile.path)) {
        void Promise.all([
          import('./lib/linting/referenceParser'),
          import('./lib/linting/grammarCheck'),
        ]).then(([{ lintReferences }, { checkGrammar }]) => {
          if (!disposed && !index.loading) {
            setLintErrors([
              ...lintReferences(selectedFile.content, { path: selectedFile.path, documents: index.documents }),
              ...checkGrammar(selectedFile.content),
            ]);
          }
        }).catch(error => {
          if (!disposed) setLintErrors([{ type: 'index_error', reference: '', line: 1, message: `Reference checking could not load: ${String(error)}` }]);
        });
      } else setLintErrors([]);
    }, 800);
    return () => { disposed = true; clearTimeout(timer); };
  }, [selectedFile, selectedFile?.content, index.documents, index.loading]);

  const [newFileOpen, setNewFileOpen] = useState(false);
  const newFileTriggerRef = useRef<HTMLElement | null>(null);

  const handleNewFile = useCallback(() => {
    if (newFileOpen) return;
    newFileTriggerRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    setNewFileOpen(true);
  }, [newFileOpen]);

  const handleSave = useCallback(() => {
    void saveWorkspace();
  }, []);

  const handleOpenFolder = useCallback(() => {
    if (useWorkspaceIO.getState().busy) return;
    const state = useWorkspaceStore.getState();
    const run = () => { void openDesktopWorkspace(); };
    if (state.isDirty || (!useWorkspaceIO.getState().session && state.files.length > 0)) {
      setPendingAction({ run });
    } else {
      run();
    }
  }, []);

  const beforeImportReplacement = useCallback(() => new Promise<boolean>(resolve => {
    if (useWorkspaceIO.getState().busy) {
      useWorkspaceIO.setState({ error: 'Wait for the current save to finish before replacing the workspace.' });
      resolve(false);
      return;
    }
    const proceed = () => {
      resetWorkspaceDestination();
      resolve(true);
    };
    if (useWorkspaceStore.getState().isDirty) {
      setPendingAction({ run: proceed, cancel: () => resolve(false) });
    } else {
      proceed();
    }
  }), []);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (useWorkspaceStore.getState().isDirty && (isDesktop() || !flushWorkspacePersistence())) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);

  useEffect(() => {
    if (!isDesktop()) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const currentWindow = getCurrentWindow();
      const unlisten = await currentWindow.onCloseRequested(event => {
        if (!useWorkspaceStore.getState().isDirty && !useWorkspaceIO.getState().busy) return;
        event.preventDefault();
        setPendingAction({
          run: () => {
            void currentWindow.destroy().catch(error => {
              useWorkspaceIO.setState({ error: `Could not close the window: ${String(error)}` });
            });
          },
        });
      });
      if (disposed) unlisten();
      else stop = unlisten;
    }).catch(error => {
      useWorkspaceIO.setState({ error: `The native close guard could not be installed: ${String(error)}` });
    });
    return () => { disposed = true; stop?.(); };
  }, []);

  const autoSave = useWorkspaceStore((s) => s.autoSave);
  const isDirty = useWorkspaceStore((s) => s.isDirty);
  useEffect(() => {
    if (!autoSave || !isDirty || ioBusy || ioError) return;
    const timer = setTimeout(() => {
      void saveWorkspace({ automatic: true });
    }, 2000);
    return () => clearTimeout(timer);
  }, [autoSave, isDirty, files, ioBusy, ioError, ioSession]);

  useKeyboardShortcuts({
    onNewFile: handleNewFile,
    onSave: handleSave,
    onOpenCommandPalette: () => setIsPaletteOpen(v => !v),
    onToggleSidebar: () => setSidebarVisible((v) => !v),
    onOpenHelp: () => setHelpSection('shortcuts'),
  });

  const lintCount = selectedFile && isMarkdownPath(selectedFile.path) ? lintErrors.length : 0;
  const continueAfterSave = (saved: boolean) => {
    if (!saved) return;
    if (useWorkspaceStore.getState().isDirty) {
      useWorkspaceIO.setState({ error: 'More edits arrived while saving. Save again before continuing.' });
      return;
    }
    const action = pendingAction;
    setPendingAction(null);
    action?.run();
  };

  return (
    <>
      <div className="app-shell-ide">
        <MenuBar
          onNewFile={handleNewFile}
          onSave={handleSave}
          onOpenFolder={isDesktop() ? handleOpenFolder : undefined}
          sidebarVisible={sidebarVisible}
          onToggleSidebar={() => setSidebarVisible((v) => !v)}
          onOpenCompose={handleOpenCompose}
          onOpenCommandPalette={() => setIsPaletteOpen(true)}
          onImportProject={() => setProjectMode('import')}
          onExportProject={() => setProjectMode('export')}
          onDeleteFile={requestDeleteFile}
          onOpenHelp={setHelpSection}
          onOpenGit={isDesktop() ? () => setGitOpen(true) : undefined}
        />
        <PersistenceNotice />
        <UpdateNotice />
        {navigationError && <div className="persistence-notice" role="alert">
          <span>{navigationError}</span><button onClick={() => setNavigationError(null)}>Dismiss</button>
        </div>}
        {(ioError || ioBusy || ioNotice || browserFolder || isDesktop()) && (
          <div className="persistence-notice" role={ioError ? 'alert' : 'status'}>
            <span>{ioError ?? (ioBusy ? 'Saving or opening workspace...' : ioNotice ?? (ioSession || browserFolder ? `Folder: ${ioSession?.name ?? browserFolder}` : 'Recovery copy only. Open a workspace folder or Save to create one.'))}</span>
            {ioError && <button onClick={() => useWorkspaceIO.setState({ error: null })}>Dismiss</button>}
          </div>
        )}
        <div className="app-main">
          <ResizablePanelGroup orientation="horizontal" className="app-workspace">
            {sidebarVisible && (
              <>
                <ResizablePanel id="sidebar" defaultSize="220px" minSize="180px" maxSize="360px" groupResizeBehavior="preserve-pixel-size">
                  <SidebarTabs
                    files={files}
                    selectedPath={selectedPath}
                    onSelect={setSelectedPath}
                    onAddFile={addFile}
                    onRenameFile={renameFile}
                    onDeleteFile={requestDeleteFile}
                    onComposeClick={handleOpenCompose}
                    index={index} onNavigate={navigateHeading}
                  />
                </ResizablePanel>
                <ResizableHandle className="resize-handle" />
              </>
            )}
            <ResizablePanel id="editor" minSize="40%">
              <main className="editor-pane">
                {!sidebarVisible && (
                  <div className="editor-pane-toolbar">
                    <button
                      type="button"
                      className="sidebar-reveal-button"
                      onClick={() => setSidebarVisible(true)}
                      title="Show sidebar (Ctrl+B)"
                      aria-label="Show sidebar"
                    >
                      <PanelLeft size={16} />
                    </button>
                  </div>
                )}
                <Suspense fallback={<p role="status">Loading editor...</p>}>
                  <MarkdownEditor file={selectedFile} index={index} onNavigate={navigateLink} />
                </Suspense>
              </main>
            </ResizablePanel>
            {lintCount > 0 && (
              <>
                <ResizableHandle className="resize-handle" />
                <ResizablePanel id="lint" defaultSize="260px" minSize="160px" maxSize="420px" groupResizeBehavior="preserve-pixel-size">
                  <LintPanel
                    errors={lintErrors}
                    onJumpToLine={line => useEditorCommands.getState().commands?.navigate(line)}
                  />
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
        </div>
        <StatusBar />
        {isPaletteOpen && <Suspense fallback={<p role="status">Loading commands...</p>}><CommandPalette
          open={isPaletteOpen}
          onOpenChange={setIsPaletteOpen}
          onToggleSidebar={() => setSidebarVisible((v) => !v)}
          onImportProject={() => setProjectMode('import')}
          onExportProject={() => setProjectMode('export')}
          onDeleteFile={requestDeleteFile}
          onNewFile={handleNewFile}
          onSave={handleSave}
          onOpenCompose={handleOpenCompose}
          onOpenHelp={setHelpSection}
        /></Suspense>}
        <HelpDialog section={helpSection} onClose={() => setHelpSection(null)} />
        {isDesktop() && <GitDialog open={gitOpen} onOpenChange={setGitOpen} />}
        {isComposeOpen && <Suspense fallback={<p role="status">Loading composer...</p>}><CompositionModal
          isOpen={isComposeOpen}
          onClose={() => setIsComposeOpen(false)}
          files={files}
          selectedPaths={compositionPaths}
          onTogglePath={toggleCompositionPath}
          onSelectPaths={paths => useWorkspaceStore.getState().setCompositionPaths(paths)}
          onCloseAutoFocus={event => restoreWorkspaceFocus(event, composeTriggerRef.current)}
        /></Suspense>}
        {projectMode && (
          <Suspense fallback={<p role="status">Loading project tools...</p>}><ProjectModal
            key={projectMode}
            mode={projectMode}
            onClose={() => setProjectMode(null)}
            onBeforeReplace={beforeImportReplacement}
          /></Suspense>
        )}
        <Dialog.Root open={newFileOpen} onOpenChange={setNewFileOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="dialog-backdrop" />
            <Dialog.Content
              className="dialog-content"
              onCloseAutoFocus={(event) => restoreWorkspaceFocus(event, newFileTriggerRef.current)}
            >
              <Dialog.Title>New File</Dialog.Title>
              <FileNameForm
                submitLabel="Create"
                onSubmit={addFile}
                onSuccess={() => setNewFileOpen(false)}
              />
              <Dialog.Close asChild>
                <button className="dialog-close-x" aria-label="Close">
                  <X size={16} />
                </button>
              </Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        <Dialog.Root
          open={pendingAction !== null}
          onOpenChange={open => {
            if (!open && !ioBusy) { pendingAction?.cancel?.(); setPendingAction(null); }
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="dialog-backdrop" />
            <Dialog.Content className="dialog-content">
              <Dialog.Title>Keep your workspace changes?</Dialog.Title>
              <Dialog.Description className="dialog-description">
                Save all project files to a folder before continuing, discard these changes, or cancel.
                A ZIP download keeps this dialog open until you explicitly discard or save to a folder.
              </Dialog.Description>
              {ioError && <p className="project-error" role="alert">{ioError}</p>}
              <div className="dialog-actions">
                <Dialog.Close asChild><button className="secondary-button" autoFocus disabled={ioBusy}>Cancel</button></Dialog.Close>
                <button className="secondary-button" disabled={ioBusy} onClick={() => {
                  const action = pendingAction;
                  setPendingAction(null);
                  action?.run();
                }}>Discard changes</button>
                <button className="primary-button" disabled={ioBusy} onClick={() => {
                  void saveWorkspace().then(continueAfterSave);
                }}>Save and continue</button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        <Dialog.Root open={Boolean(overwriteFolder)} onOpenChange={open => { if (!open && !ioBusy) cancelWorkspaceOverwrite(); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="dialog-backdrop" />
            <Dialog.Content className="dialog-content">
              <Dialog.Title>Save over the existing project?</Dialog.Title>
              <Dialog.Description className="dialog-description">
                The folder {overwriteFolder} contains a Docin project. Saving replaces matching project files
                with this workspace. Unrelated files are preserved. External changes stop the save.
              </Dialog.Description>
              <div className="dialog-actions">
                <Dialog.Close asChild><button className="secondary-button" autoFocus disabled={ioBusy}>Cancel</button></Dialog.Close>
                <button className="primary-button" disabled={ioBusy} onClick={() => {
                  void saveWorkspace({ confirmOverwrite: true }).then(continueAfterSave);
                }}>Save to this folder</button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        <Dialog.Root open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open) setPendingDelete(null); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="dialog-backdrop" />
            <Dialog.Content
              className="dialog-content"
              onCloseAutoFocus={(event) => restoreWorkspaceFocus(event, deleteTriggerRef.current)}
            >
              <Dialog.Title>Delete File</Dialog.Title>
              <Dialog.Description className="dialog-description">
                Are you sure you want to delete <strong>{deleteTarget?.path}</strong>? This cannot be undone.
                {deleteReferences.length > 0 && (
                  <>
                    {' '}It is referenced by {deleteReferences.length} document{deleteReferences.length === 1 ? '' : 's'}:{' '}
                    {deleteReferences.slice(0, 5).join(', ')}
                    {deleteReferences.length > 5 ? ` and ${deleteReferences.length - 5} more` : ''}.
                    Those images will show as missing in preview.
                  </>
                )}
              </Dialog.Description>
              <div className="dialog-actions">
                <Dialog.Close asChild>
                  <button className="secondary-button" autoFocus>Cancel</button>
                </Dialog.Close>
                <button
                  className="primary-button"
                  style={{ background: 'var(--error)', borderColor: 'var(--error)' }}
                  onClick={() => {
                    if (deleteTarget) deleteFile(deleteTarget.path);
                    setPendingDelete(null);
                  }}
                >
                  Delete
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
