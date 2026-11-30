import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DocumentFile } from '../types/workspace';
import { starterFiles } from '../lib/files/workspace';
import { planFileMerge, type MergeResult, type ProjectSettings } from '../lib/project/format';
import { createSafeStorage, PERSIST_KEY } from '../lib/persistence/storage';
import {
  WORKSPACE_SCHEMA_VERSION,
  normalizeWorkspace,
  type PersistedWorkspace,
} from '../lib/persistence/migrateWorkspace';

export type EditorMode = 'edit' | 'preview' | 'split';

export type Theme = 'dark' | 'light' | 'auto';

export interface WorkspaceState {
  workspaceRevision: number;
  files: DocumentFile[];
  selectedPath: string | null;
  projectName: string;
  compositionPaths: string[];
  editorMode: EditorMode;
  theme: Theme;
  fontSize: number;
  showLineNumbers: boolean;
  wordWrap: boolean;
  autoSave: boolean;
  lastSaved: number | null;
  isDirty: boolean;

  setSelectedPath: (path: string | null) => void;
  setProjectName: (name: string) => void;
  addFile: (name: string) => void;
  renameFile: (oldPath: string, newName: string) => void;
  deleteFile: (path: string) => void;
  updateFileContent: (path: string, content: string) => void;
  setEditorMode: (mode: EditorMode) => void;
  setTheme: (theme: Theme) => void;
  setFontSize: (size: number) => void;
  toggleLineNumbers: () => void;
  toggleWordWrap: () => void;
  toggleAutoSave: () => void;
  setCompositionPaths: (paths: string[]) => void;
  toggleCompositionPath: (path: string) => void;
  replaceWorkspace: (
    files: DocumentFile[],
    selectedPath: string | null,
    projectName?: string
  ) => void;
  mergeWorkspace: (files: DocumentFile[]) => MergeResult;
  applyProjectSettings: (settings: Partial<ProjectSettings>) => void;
  markSaved: () => void;
  reset: () => void;
}

const initialState = {
  workspaceRevision: 0,
  files: starterFiles,
  selectedPath: starterFiles[0]?.path ?? null,
  projectName: 'Untitled project',
  compositionPaths: starterFiles.map(f => f.path),
  editorMode: 'split' as EditorMode,
  theme: 'dark' as Theme,
  fontSize: 14,
  showLineNumbers: true,
  wordWrap: true,
  autoSave: true,
  lastSaved: null,
  isDirty: false,
};

const workspaceStorage = createSafeStorage<PersistedWorkspace>({});

export const useWorkspaceStore = create<WorkspaceState>()(
  persist<WorkspaceState, [], [], PersistedWorkspace>(
    (set) => ({
      ...initialState,

      setSelectedPath: (path) => set({ selectedPath: path }),

      setProjectName: (name) => set({ projectName: name.trim() || 'Untitled project' }),

      addFile: (name) => {
        const newPath = `docs/${name}`;
        const newFile: DocumentFile = { path: newPath, name, content: '' };
        set(state => ({
          files: [...state.files, newFile],
          selectedPath: newPath,
        }));
      },

      renameFile: (oldPath, newName) => {
        const newPath = `docs/${newName}`;
        set(state => ({
          files: state.files.map(f =>
            f.path === oldPath ? { ...f, path: newPath, name: newName } : f
          ),
          selectedPath: state.selectedPath === oldPath ? newPath : state.selectedPath,
        }));
      },

      deleteFile: (path) => {
        set(state => {
          const remaining = state.files.filter(f => f.path !== path);
          return {
            files: remaining,
            selectedPath:
              state.selectedPath === path
                ? remaining[0]?.path ?? null
                : state.selectedPath,
          };
        });
      },

      updateFileContent: (path, content) => {
        set(state => ({
          files: state.files.map(f =>
            f.path === path ? { ...f, content } : f
          ),
          isDirty: true,
        }));
      },

      setEditorMode: (mode) => set({ editorMode: mode }),
      setTheme: (theme) => set({ theme }),
      setFontSize: (size) => set({ fontSize: size }),
      toggleLineNumbers: () => set(state => ({ showLineNumbers: !state.showLineNumbers })),
      toggleWordWrap: () => set(state => ({ wordWrap: !state.wordWrap })),
      toggleAutoSave: () => set(state => ({ autoSave: !state.autoSave })),
      setCompositionPaths: (paths) => set({ compositionPaths: paths }),
      toggleCompositionPath: (path) =>
        set(state => ({
          compositionPaths: state.compositionPaths.includes(path)
            ? state.compositionPaths.filter(p => p !== path)
            : [...state.compositionPaths, path],
        })),
      replaceWorkspace: (files, selectedPath, projectName) =>
        set(state => ({
          workspaceRevision: state.workspaceRevision + 1,
          files,
          selectedPath:
            selectedPath && files.some(f => f.path === selectedPath)
              ? selectedPath
              : files[0]?.path ?? null,
          compositionPaths: files.map(f => f.path),
          projectName: projectName?.trim() || state.projectName,
          isDirty: false,
        })),

      mergeWorkspace: (files) => {
        let result: MergeResult = { files: [], added: 0, renamed: [] };
        set(state => {
          result = planFileMerge(state.files, files);
          return { files: result.files };
        });
        return result;
      },

      applyProjectSettings: (settings) => set(settings),

      markSaved: () => set({ isDirty: false, lastSaved: Date.now() }),
      reset: () => set(state => ({ ...initialState, workspaceRevision: state.workspaceRevision + 1 })),
    }),
    {
      name: PERSIST_KEY,
      version: WORKSPACE_SCHEMA_VERSION,
      storage: workspaceStorage,
      partialize: ({ workspaceRevision: _workspaceRevision, ...state }) => state,
      // Both paths end in normalizeWorkspace: a payload that is well-formed version 2
      // but structurally wrong must not reach the app just because no migration ran.
      migrate: (persisted) => persisted as PersistedWorkspace,
      merge: (persisted, current) => ({ ...current, ...normalizeWorkspace(persisted) }),
    }
  )
);

/** Writes any pending debounced state immediately. Used by tests and page-hide handlers. */
export function flushWorkspacePersistence(): boolean {
  return workspaceStorage.flush();
}
