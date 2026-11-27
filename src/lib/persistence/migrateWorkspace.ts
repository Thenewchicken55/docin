import type { DocumentFile } from '../../types/workspace';

/**
 * Bump when the persisted shape changes. Version 2 is the first explicit one:
 * unversioned payloads (version 0) are normalized on read.
 */
export const WORKSPACE_SCHEMA_VERSION = 2;

export const MIN_FONT_SIZE = 10;
export const MAX_FONT_SIZE = 32;

export type EditorMode = 'edit' | 'preview' | 'split';
export type Theme = 'dark' | 'light' | 'auto';

export type PersistedWorkspace = {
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
};

const THEMES: readonly Theme[] = ['dark', 'light', 'auto'];
const EDITOR_MODES: readonly EditorMode[] = ['edit', 'preview', 'split'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

function isEditorMode(value: unknown): value is EditorMode {
  return typeof value === 'string' && (EDITOR_MODES as readonly string[]).includes(value);
}

function normalizeFiles(value: unknown): DocumentFile[] | undefined {
  if (!Array.isArray(value)) return undefined;

  const seen = new Set<string>();
  const files: DocumentFile[] = [];

  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.path !== 'string') continue;
    const path = entry.path.trim();
    if (!path || seen.has(path)) continue;
    const rawName = typeof entry.name === 'string' ? entry.name.trim() : '';
    files.push({
      path,
      name: rawName || path.split('/').pop() || path,
      content: typeof entry.content === 'string' ? entry.content : '',
    });
    seen.add(path);
  }

  return files;
}

/**
 * Turns anything found in storage into a valid, bounded slice of workspace state.
 * Unknown or malformed fields are dropped so the store's defaults apply.
 */
export function normalizeWorkspace(value: unknown): Partial<PersistedWorkspace> {
  if (!isRecord(value)) return {};

  const result: Partial<PersistedWorkspace> = {};
  const files = normalizeFiles(value.files);

  if (files) {
    result.files = files;
    const selected = typeof value.selectedPath === 'string' ? value.selectedPath : null;
    result.selectedPath =
      selected && files.some((file) => file.path === selected)
        ? selected
        : files[0]?.path ?? null;

    result.compositionPaths = Array.isArray(value.compositionPaths)
      ? value.compositionPaths.filter(
          (path): path is string =>
            typeof path === 'string' && files.some((file) => file.path === path)
        )
      : files.map((file) => file.path);
  }

  if (typeof value.projectName === 'string' && value.projectName.trim()) {
    result.projectName = value.projectName.trim();
  }

  if (isTheme(value.theme)) result.theme = value.theme;
  if (isEditorMode(value.editorMode)) result.editorMode = value.editorMode;

  if (typeof value.fontSize === 'number' && Number.isFinite(value.fontSize)) {
    result.fontSize = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(value.fontSize)));
  }

  if (typeof value.showLineNumbers === 'boolean') result.showLineNumbers = value.showLineNumbers;
  if (typeof value.wordWrap === 'boolean') result.wordWrap = value.wordWrap;
  if (typeof value.autoSave === 'boolean') result.autoSave = value.autoSave;

  if (value.lastSaved === null) {
    result.lastSaved = null;
  } else if (typeof value.lastSaved === 'number' && Number.isFinite(value.lastSaved)) {
    result.lastSaved = value.lastSaved;
  }

  // A freshly loaded workspace has nothing pending: whatever is in storage *is* the saved state.
  result.isDirty = false;

  return result;
}
