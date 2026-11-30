import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { flushWorkspacePersistence, useWorkspaceStore } from '../../store/workspaceStore';
import { parseProject, serializeProject, type ProjectFileEntry } from '../project/format';

type NativeWorkspace = {
  token: string;
  name: string;
  entries: ProjectFileEntry[];
};

type WorkspaceIO = {
  session: { token: string; name: string } | null;
  busy: boolean;
  error: string | null;
};

export const useWorkspaceIO = create<WorkspaceIO>(() => ({ session: null, busy: false, error: null }));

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

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function applyNativeWorkspace(workspace: NativeWorkspace) {
  const entries = workspace.entries.some(entry => entry.path === 'project.json')
    ? workspace.entries
    : [...workspace.entries, { path: 'project.json', text: JSON.stringify({ app: 'docin', schemaVersion: 1, name: workspace.name }) }];
  const imported = parseProject(entries, { includeUnlisted: true, allowEmpty: true });
  const state = useWorkspaceStore.getState();
  state.replaceWorkspace(imported.files, imported.selectedPath, imported.name);
  state.applyProjectSettings(imported.settings);
  useWorkspaceIO.setState({
    session: { token: workspace.token, name: workspace.name },
    error: imported.warnings.length ? imported.warnings.join(' ') : null,
  });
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

export function saveWorkspace(): Promise<boolean> {
  if (pendingSave) return pendingSave;
  if (useWorkspaceIO.getState().busy) return Promise.resolve(false);
  const operation = async () => {
    const before = useWorkspaceStore.getState();
    const session = useWorkspaceIO.getState().session;
    useWorkspaceIO.setState({ busy: true, error: null });
    try {
      if (isDesktop()) {
        const entries = projectEntries();
        if (session) {
          await invoke('save_workspace', { token: session.token, entries });
        } else {
          const workspace = await invoke<NativeWorkspace | null>('create_workspace_folder', { entries });
          if (!workspace) return false;
          useWorkspaceIO.setState({ session: { token: workspace.token, name: workspace.name } });
        }
        if (useWorkspaceStore.getState().workspaceRevision !== before.workspaceRevision) {
          useWorkspaceIO.setState({ session: null });
          throw new Error('The previous workspace snapshot was saved. The current workspace has not been marked saved.');
        }
        useWorkspaceStore.getState().acknowledgeSaved(before.files);
      } else {
        if (!flushWorkspacePersistence()) {
          throw new Error('Browser storage is unavailable or full. Export a project ZIP before closing.');
        }
        before.acknowledgeSaved(before.files);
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

export async function readNativeProjectFolder(): Promise<ProjectFileEntry[] | null> {
  return invoke<ProjectFileEntry[] | null>('import_project_folder');
}
