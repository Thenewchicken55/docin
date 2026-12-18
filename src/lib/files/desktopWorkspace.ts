import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { flushWorkspacePersistence, useWorkspaceStore } from '../../store/workspaceStore';
import { base64ToBytes, bytesToBase64 } from '../images/assets';
import { parseProject, serializeProject, type ProjectFileEntry } from '../project/format';
import { cancelBrowserOverwrite, clearBrowserWorkspace, saveBrowserWorkspace } from './browserWorkspace';

/** Wire shape for Tauri IPC: binary payloads travel as base64 strings. */
export type NativeFileEntry = {
  path: string;
  text?: string;
  data?: string;
};

export type NativeWorkspace = {
  token: string;
  name: string;
  entries: NativeFileEntry[];
};

function toNativeEntries(entries: ProjectFileEntry[]): NativeFileEntry[] {
  return entries.map(entry =>
    entry.data !== undefined
      ? { path: entry.path, data: bytesToBase64(entry.data) }
      : { path: entry.path, text: entry.text ?? '' }
  );
}

type WorkspaceIO = {
  session: { token: string; name: string } | null;
  busy: boolean;
  error: string | null;
  browserFolder: string | null;
  overwriteFolder: string | null;
  notice: string | null;
};

export const useWorkspaceIO = create<WorkspaceIO>(() => ({
  session: null, busy: false, error: null, browserFolder: null, overwriteFolder: null, notice: null,
}));

export function resetWorkspaceDestination() {
  clearBrowserWorkspace();
  useWorkspaceIO.setState({ session: null, browserFolder: null, overwriteFolder: null, notice: null, error: null });
}

export function cancelWorkspaceOverwrite() {
  cancelBrowserOverwrite();
  useWorkspaceIO.setState({ overwriteFolder: null });
}

export function isDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function projectEntries(): ProjectFileEntry[] {
  const state = useWorkspaceStore.getState();
  return serializeProject({
    name: state.projectName,
    files: state.files,
    selectedPath: state.selectedPath,
    settings: state,
  });
}

/** Entries converted for Tauri IPC, where binary payloads are base64 strings. */
export function nativeProjectEntries(): NativeFileEntry[] {
  return toNativeEntries(projectEntries());
}

export function nativeEntriesToProject(entries: NativeFileEntry[]): ProjectFileEntry[] {
  return entries.map(entry =>
    entry.data !== undefined
      ? { path: entry.path, data: base64ToBytes(entry.data) }
      : { path: entry.path, text: entry.text ?? '' }
  );
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function nativeProjectImport(workspace: NativeWorkspace) {
  const native = workspace.entries;
  const entries = native.some(entry => entry.path === 'project.json')
    ? native
    : [...native, { path: 'project.json', text: JSON.stringify({ app: 'docin', schemaVersion: 1, name: workspace.name }) }];
  return parseProject(nativeEntriesToProject(entries), { includeUnlisted: true, allowEmpty: true });
}

export function applyNativeWorkspace(workspace: NativeWorkspace) {
  const imported = nativeProjectImport(workspace);
  const state = useWorkspaceStore.getState();
  resetWorkspaceDestination();
  state.replaceWorkspace(imported.files, imported.selectedPath, imported.name);
  state.applyProjectSettings(imported.settings);
  useWorkspaceIO.setState({
    session: { token: workspace.token, name: workspace.name },
    error: imported.warnings.length ? imported.warnings.join(' ') : null,
  });
}

function reconcileNativeWorkspace(workspace: NativeWorkspace) {
  const imported = nativeProjectImport(workspace);
  useWorkspaceStore.getState().reconcileExternalWorkspace(imported.files);
}

function isExternalChangeError(error: unknown): boolean {
  return message(error).startsWith('External change detected:');
}

export async function openDesktopWorkspace(): Promise<boolean> {
  if (useWorkspaceIO.getState().busy) return false;
  useWorkspaceIO.setState({ busy: true, error: null });
  const before = useWorkspaceStore.getState();
  try {
    const workspace = await invoke<NativeWorkspace | null>('open_workspace_folder');
    if (!workspace) return false;
    const current = useWorkspaceStore.getState();
    if (current.files !== before.files || current.workspaceRevision !== before.workspaceRevision) {
      useWorkspaceIO.setState({ session: null });
      throw new Error('The workspace changed while the folder picker was open. Your edits were kept; save them before opening another folder.');
    }
    applyNativeWorkspace(workspace);
    return true;
  } catch (error) {
    useWorkspaceIO.setState({ error: `Could not open the workspace: ${message(error)}` });
    return false;
  } finally {
    useWorkspaceIO.setState({ busy: false });
  }
}

let pendingSave: Promise<boolean> | null = null;

export function saveWorkspace(options: { automatic?: boolean; confirmOverwrite?: boolean } = {}): Promise<boolean> {
  if (pendingSave) return pendingSave;
  if (useWorkspaceIO.getState().busy) return Promise.resolve(false);
  if (options.automatic && !useWorkspaceIO.getState().session && !useWorkspaceIO.getState().browserFolder) {
    if (!flushWorkspacePersistence()) {
      useWorkspaceIO.setState({ error: 'Browser recovery storage is unavailable or full. Save or export a project ZIP before closing.' });
    }
    return Promise.resolve(false);
  }
  const operation = async () => {
    const before = useWorkspaceStore.getState();
    const session = useWorkspaceIO.getState().session;
    useWorkspaceIO.setState({ busy: true, error: null, notice: null, overwriteFolder: null });
    try {
      if (isDesktop()) {
        const entries = nativeProjectEntries();
        let savedFiles = before.files;
        if (session) {
          try {
            await invoke('save_workspace', { token: session.token, entries });
          } catch (error) {
            if (!isExternalChangeError(error)) throw error;
            const refreshed = await invoke<NativeWorkspace>('reload_workspace', { token: session.token });
            if (useWorkspaceStore.getState().workspaceRevision !== before.workspaceRevision) {
              throw new Error('The workspace changed while external changes were loading. Your edits were kept; save again.', { cause: error });
            }
            reconcileNativeWorkspace(refreshed);
            savedFiles = useWorkspaceStore.getState().files;
            await invoke('save_workspace', { token: session.token, entries: nativeProjectEntries() });
          }
        } else {
          const workspace = await invoke<NativeWorkspace | null>('create_workspace_folder', { entries });
          if (!workspace) return false;
          useWorkspaceIO.setState({ session: { token: workspace.token, name: workspace.name } });
        }
        if (useWorkspaceStore.getState().workspaceRevision !== before.workspaceRevision) {
          useWorkspaceIO.setState({ session: null });
          throw new Error('The previous workspace snapshot was saved. The current workspace has not been marked saved.');
        }
        useWorkspaceStore.getState().acknowledgeSaved(savedFiles);
      } else {
        if (!flushWorkspacePersistence()) {
          throw new Error('Browser storage is unavailable or full. Export a project ZIP before closing.');
        }
        const entries = projectEntries();
        const result = await saveBrowserWorkspace(entries, before.pendingDeletions, before.workspaceRevision, options);
        if (useWorkspaceStore.getState().workspaceRevision !== before.workspaceRevision) {
          resetWorkspaceDestination();
          throw new Error('The previous workspace snapshot was processed. The current workspace has not been marked saved.');
        }
        if (result.status === 'confirm') {
          useWorkspaceIO.setState({ overwriteFolder: result.name });
          return false;
        }
        if (result.status === 'unsupported') {
          const { downloadProjectZip } = await import('../project/webTransfer');
          if (useWorkspaceStore.getState().workspaceRevision !== before.workspaceRevision) {
            throw new Error('The workspace changed before its ZIP could be downloaded. Save the current project again.');
          }
          downloadProjectZip(before.projectName, entries);
          useWorkspaceIO.setState({ notice: 'ZIP download started. Check your downloads; browser recovery is retained and changes are not marked saved.' });
          return false;
        }
        if (result.status !== 'written') {
          if (result.status === 'recovery') useWorkspaceIO.setState({ browserFolder: null });
          if (!options.automatic) useWorkspaceIO.setState({ notice: 'Save cancelled. Your changes remain in browser recovery.' });
          return false;
        }
        useWorkspaceIO.setState({ browserFolder: result.name, notice: `Project saved to folder: ${result.name}` });
        useWorkspaceStore.getState().acknowledgeSaved(before.files);
        if (!flushWorkspacePersistence()) {
          throw new Error('The latest save status could not be stored. Export a project ZIP before closing.');
        }
      }
      return true;
    } catch (error) {
      useWorkspaceIO.setState({ error: `Could not save the workspace: ${message(error)}` });
      return false;
    } finally {
      useWorkspaceIO.setState({ busy: false });
    }
  };
  pendingSave = operation().finally(() => { pendingSave = null; });
  return pendingSave;
}

export async function readNativeProjectFolder(): Promise<NativeWorkspace | null> {
  return invoke<NativeWorkspace | null>('import_project_folder');
}
