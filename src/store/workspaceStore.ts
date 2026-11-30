import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DocumentFile } from '../types/workspace';
import { starterFiles } from '../lib/files/workspace';
import { normalizeProjectPath, planFileMerge, PROJECT_FILES_PREFIX, stripRelativePrefix, type MergeResult, type ProjectSettings } from '../lib/project/format';
import { createSafeStorage, PERSIST_KEY } from '../lib/persistence/storage';
import {
  WORKSPACE_SCHEMA_VERSION,
  normalizeWorkspace,
  type PersistedWorkspace,
} from '../lib/persistence/migrateWorkspace';

export type EditorMode = 'edit' | 'preview' | 'split';

export type Theme = 'dark' | 'light' | 'auto';

export type FileMutationResult = { ok: true } | { ok: false; error: string };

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
  addFile: (name: string) => FileMutationResult;
  renameFile: (oldPath: string, newName: string) => FileMutationResult;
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

function resolveFilePath(name: string, directory = 'docs'): string | null {
  const cleaned = stripRelativePrefix(name.trim());
  if (cleaned.startsWith('/') || /^[a-zA-Z]:/.test(cleaned)) return null;
  return normalizeProjectPath(
    cleaned.startsWith(PROJECT_FILES_PREFIX) ? cleaned : `${directory}/${cleaned}`
  );
}

const invalidFileName: FileMutationResult = {
  ok: false,
  error: 'Enter a relative path under docs/ ending in .md, .markdown or .txt, without empty, "." or ".." segments.',
};

export const useWorkspaceStore = create<WorkspaceState>()(
  persist<WorkspaceState, [], [], PersistedWorkspace>(
    (set, get) => ({
      ...initialState,

      setSelectedPath: (path) => set({ selectedPath: path }),

      setProjectName: (name) => set({ projectName: name.trim() || 'Untitled project' }),

      addFile: (name) => {
        const newPath = resolveFilePath(name);
        if (!newPath) return invalidFileName;
        if (get().files.some(f => f.path === newPath)) {
          return { ok: false, error: `A file already exists at "${newPath}". Choose a different name.` };
        }
        const newFile: DocumentFile = {
          path: newPath,
          name: newPath.slice(newPath.lastIndexOf('/') + 1),
          content: '',
        };
        set(state => ({
          files: [...state.files, newFile],
          selectedPath: newPath,
        }));
        return { ok: true };
      },

      renameFile: (oldPath, newName) => {
        const files = get().files;
        if (!files.some(f => f.path === oldPath)) {
          return { ok: false, error: 'This file no longer exists. Close this dialog and select another file.' };
        }
        const newPath = resolveFilePath(newName, oldPath.slice(0, oldPath.lastIndexOf('/')));
        if (!newPath) return invalidFileName;
        if (newPath === oldPath) return { ok: true };
        if (files.some(f => f.path === newPath)) {
          return { ok: false, error: `A file already exists at "${newPath}". Choose a different name.` };
        }
        set(state => ({
          files: state.files.map(f =>
            f.path === oldPath
              ? { ...f, path: newPath, name: newPath.slice(newPath.lastIndexOf('/') + 1) }
              : f
          ),
          selectedPath: state.selectedPath === oldPath ? newPath : state.selectedPath,
          compositionPaths: state.compositionPaths.map(path => path === oldPath ? newPath : path),
        }));
        return { ok: true };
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
            compositionPaths: state.compositionPaths.filter(p => p !== path),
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
