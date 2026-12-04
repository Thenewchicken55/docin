import type { DocumentFile } from '../../types/workspace';
import { isMarkdownPath, MAX_FILE_BYTES } from '../project/format';
import { IMAGE_MIME_BY_EXTENSION, imageMimeForPath, isImagePath } from '../images/assets';

/**
 * Version 3 preserves per-file dirty/save status for browser and native recovery.
 * Older payloads are normalized on read.
 */
export const WORKSPACE_SCHEMA_VERSION = 3;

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
  dirtyPaths: string[];
  pendingDeletions: string[];
  savedAtByPath: Record<string, number>;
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

function normalizeImage(value: unknown, path: string): DocumentFile['image'] | undefined {
  if (!isRecord(value)) return undefined;
  const mime = typeof value.mime === 'string' ? value.mime : imageMimeForPath(path);
  const expected = imageMimeForPath(path);
  const data = typeof value.data === 'string' ? value.data : '';
  if (!mime || mime !== expected || !Object.values(IMAGE_MIME_BY_EXTENSION).includes(mime)) return undefined;
  if (!mime || !data || data.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) return undefined;
  try {
    atob(data);
  } catch {
    return undefined;
  }
  return { mime, data };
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
    const file: DocumentFile = {
      path,
      name: rawName || path.split('/').pop() || path,
      content: typeof entry.content === 'string' ? entry.content : '',
    };
    if (isImagePath(path)) {
      const image = normalizeImage(entry.image, path);
      if (!image) continue;
      file.image = image;
      file.content = '';
    }
    files.push(file);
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
            typeof path === 'string' && isMarkdownPath(path) && files.some((file) => file.path === path)
        )
      : files.filter(file => isMarkdownPath(file.path)).map((file) => file.path);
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

  result.dirtyPaths = files && Array.isArray(value.dirtyPaths)
    ? [...new Set(value.dirtyPaths.filter(
        (path): path is string => typeof path === 'string' && files.some(file => file.path === path)
      ))]
    : [];
  result.pendingDeletions = Array.isArray(value.pendingDeletions)
    ? [...new Set(value.pendingDeletions.filter(
        (path): path is string => typeof path === 'string' && path.startsWith('docs/') && !files?.some(file => file.path === path)
      ))]
    : [];
  result.savedAtByPath = {};
  if (isRecord(value.savedAtByPath)) {
    for (const [path, time] of Object.entries(value.savedAtByPath)) {
      if (files?.some(file => file.path === path) && typeof time === 'number' && Number.isFinite(time)) {
        result.savedAtByPath[path] = time;
      }
    }
  }
  result.isDirty = result.dirtyPaths.length > 0 || result.pendingDeletions.length > 0;

  return result;
}
