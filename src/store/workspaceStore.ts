import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DocumentFile } from '../types/workspace';
import { starterFiles } from '../lib/files/workspace';
import { isMarkdownPath, normalizeProjectPath, planFileMerge, PROJECT_FILES_PREFIX, stripRelativePrefix, type MergeResult, type ProjectSettings } from '../lib/project/format';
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
  fileIds: Record<string, number>;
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
  dirtyPaths: string[];
  pendingDeletions: string[];
  savedAtByPath: Record<string, number>;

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
  markSaved: (path?: string | null) => void;
  acknowledgeSaved: (files: DocumentFile[]) => void;
  reset: () => void;
}

let nextFileId = 0;

function createFileIds(files: DocumentFile[]): Record<string, number> {
  return Object.fromEntries(files.map(file => [file.path, ++nextFileId]));
}

const initialState = {
  workspaceRevision: 0,
  fileIds: createFileIds(starterFiles),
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
  dirtyPaths: [] as string[],
  pendingDeletions: [] as string[],
  savedAtByPath: {} as Record<string, number>,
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
          fileIds: { ...state.fileIds, [newPath]: ++nextFileId },
          dirtyPaths: [...state.dirtyPaths, newPath],
          isDirty: true,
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
        set(state => {
          const { [oldPath]: id, ...fileIds } = state.fileIds;
          const { [oldPath]: savedAt, ...savedAtByPath } = state.savedAtByPath;
          return {
            files: state.files.map(f =>
              f.path === oldPath
                ? { ...f, path: newPath, name: newPath.slice(newPath.lastIndexOf('/') + 1) }
                : f
            ),
            fileIds: { ...fileIds, [newPath]: id ?? ++nextFileId },
            savedAtByPath: savedAt ? { ...savedAtByPath, [newPath]: savedAt } : savedAtByPath,
            selectedPath: state.selectedPath === oldPath ? newPath : state.selectedPath,
            compositionPaths: state.compositionPaths.map(path => path === oldPath ? newPath : path).filter(isMarkdownPath),
            dirtyPaths: [...state.dirtyPaths.filter(path => path !== oldPath), newPath],
            pendingDeletions: [...new Set([...state.pendingDeletions, oldPath])],
            isDirty: true,
          };
        });
        return { ok: true };
      },

      deleteFile: (path) => {
        set(state => {
          if (!state.files.some(file => file.path === path)) return state;
          const remaining = state.files.filter(f => f.path !== path);
          const fileIds = { ...state.fileIds };
          const savedAtByPath = { ...state.savedAtByPath };
          delete fileIds[path];
          delete savedAtByPath[path];
          return {
            files: remaining,
            fileIds,
            savedAtByPath,
            dirtyPaths: state.dirtyPaths.filter(p => p !== path),
            pendingDeletions: [...new Set([...state.pendingDeletions, path])],
            isDirty: true,
            selectedPath:
              state.selectedPath === path
                ? remaining[0]?.path ?? null
                : state.selectedPath,
            compositionPaths: state.compositionPaths.filter(p => p !== path),
          };
        });
      },

      updateFileContent: (path, content) => {
        set(state => {
          if (!state.files.some(file => file.path === path && file.content !== content)) return state;
          return {
            files: state.files.map(f => f.path === path ? { ...f, content } : f),
            dirtyPaths: [...new Set([...state.dirtyPaths, path])],
            isDirty: true,
          };
        });
      },

      setEditorMode: (mode) => set({ editorMode: mode }),
      setTheme: (theme) => set({ theme }),
      setFontSize: (size) => set({ fontSize: size }),
      toggleLineNumbers: () => set(state => ({ showLineNumbers: !state.showLineNumbers })),
      toggleWordWrap: () => set(state => ({ wordWrap: !state.wordWrap })),
      toggleAutoSave: () => set(state => ({ autoSave: !state.autoSave })),
      setCompositionPaths: (paths) => set(state => ({
        compositionPaths: paths.filter(path => isMarkdownPath(path) && state.files.some(file => file.path === path)),
      })),
      toggleCompositionPath: (path) =>
        set(state => !isMarkdownPath(path) || !state.files.some(file => file.path === path) ? state : ({
          compositionPaths: state.compositionPaths.includes(path)
            ? state.compositionPaths.filter(p => p !== path)
            : [...state.compositionPaths, path],
        })),
      replaceWorkspace: (files, selectedPath, projectName) =>
        set(state => ({
          workspaceRevision: state.workspaceRevision + 1,
          files,
          fileIds: createFileIds(files),
          selectedPath:
            selectedPath && files.some(f => f.path === selectedPath)
              ? selectedPath
              : files[0]?.path ?? null,
          compositionPaths: files.filter(file => isMarkdownPath(file.path)).map(f => f.path),
          projectName: projectName?.trim() || state.projectName,
          isDirty: false,
          dirtyPaths: [],
          pendingDeletions: [],
          savedAtByPath: {},
        })),

      mergeWorkspace: (files) => {
        let result: MergeResult = { files: [], added: 0, renamed: [] };
        set(state => {
          result = planFileMerge(state.files, files);
          const added = result.files.slice(state.files.length);
          return {
            files: result.files,
            fileIds: { ...state.fileIds, ...createFileIds(added) },
            dirtyPaths: [...state.dirtyPaths, ...added.map(file => file.path)],
            isDirty: state.isDirty || added.length > 0,
          };
        });
        return result;
      },

      applyProjectSettings: (settings) => set(settings),

      markSaved: (path) => set(state => {
        const target = path === undefined ? state.selectedPath : path;
        const dirtyPaths = state.dirtyPaths.filter(p => p !== target);
        const now = Date.now();
        return {
          dirtyPaths,
          isDirty: dirtyPaths.length > 0 || state.pendingDeletions.length > 0,
          lastSaved: now,
          savedAtByPath: target ? { ...state.savedAtByPath, [target]: now } : state.savedAtByPath,
        };
      }),
      acknowledgeSaved: (savedFiles) => set(state => {
        const saved = new Map(savedFiles.map(file => [file.path, file.content]));
        const dirtyPaths = state.dirtyPaths.filter(path =>
          state.files.find(file => file.path === path)?.content !== saved.get(path)
        );
        const pendingDeletions = state.pendingDeletions.filter(path => saved.has(path));
        const now = Date.now();
        return {
          dirtyPaths,
          pendingDeletions,
          isDirty: dirtyPaths.length > 0 || pendingDeletions.length > 0,
          lastSaved: now,
          savedAtByPath: {
            ...state.savedAtByPath,
            ...Object.fromEntries(savedFiles
              .filter(file => state.files.some(current => current.path === file.path && current.content === file.content))
              .map(file => [file.path, now])),
          },
        };
      }),
      reset: () => set(state => ({ ...initialState, workspaceRevision: state.workspaceRevision + 1 })),
    }),
    {
      name: PERSIST_KEY,
      version: WORKSPACE_SCHEMA_VERSION,
      storage: workspaceStorage,
      partialize: ({ workspaceRevision: _workspaceRevision, fileIds: _fileIds, ...state }) => state,
      // Both paths end in normalizeWorkspace: a payload that is well-formed version 2
      // but structurally wrong must not reach the app just because no migration ran.
      migrate: (persisted) => persisted as PersistedWorkspace,
      merge: (persisted, current) => {
        const normalized = normalizeWorkspace(persisted);
        return { ...current, ...normalized, fileIds: createFileIds(normalized.files ?? current.files) };
      },
    }
  )
);

/** Writes any pending debounced state immediately. Used by tests and page-hide handlers. */
export function flushWorkspacePersistence(): boolean {
  return workspaceStorage.flush();
}
