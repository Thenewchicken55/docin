import type { DocumentFile } from '../../types/workspace';
import type { EditorMode, Theme } from '../../store/workspaceStore';
import { base64ToBytes, bytesToBase64, imageMimeForPath, isImagePath, normalizeAssetPath } from '../images/assets';

export const PROJECT_METADATA_FILE = 'project.json';
export const PROJECT_SCHEMA_VERSION = 1;
export const PROJECT_FILES_PREFIX = 'docs/';
export const MAX_METADATA_BYTES = 1_000_000;
export const MAX_FILE_BYTES = 5_000_000;
export const MAX_PROJECT_FILES = 500;
export const MAX_PROJECT_ASSETS = 500;
export const MAX_PROJECT_BYTES = 25_000_000;
export const MAX_PROJECT_ENTRIES = 2_000;

const MARKDOWN_EXTENSIONS = ['.md', '.markdown'];

export type ProjectSettings = {
  theme: Theme;
  editorMode: EditorMode;
  fontSize: number;
  showLineNumbers: boolean;
  wordWrap: boolean;
  autoSave: boolean;
};

/** One file of a project, addressed relative to the project root. */
export type ProjectFileEntry = {
  path: string;
  /** Text payload for documents and project.json. */
  text?: string;
  /** Binary payload for image assets. Exactly one of `text`/`data` is set. */
  data?: Uint8Array;
};

export type ProjectMetadata = {
  schemaVersion: number;
  app: 'docin';
  name: string;
  exportedAt: string;
  selectedPath: string | null;
  settings: ProjectSettings;
  files: { path: string }[];
};

export type ProjectImport = {
  name: string;
  files: DocumentFile[];
  selectedPath: string | null;
  settings: Partial<ProjectSettings>;
  warnings: string[];
};

export type MergeResult = {
  files: DocumentFile[];
  added: number;
  renamed: { from: string; to: string }[];
};

/** A fatal problem with the project being imported; the message is user-facing. */
export class ProjectImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectImportError';
  }
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function isMarkdownPath(path: string): boolean {
  const lower = path.toLowerCase();
  return MARKDOWN_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

export function isDocumentPath(path: string): boolean {
  return isMarkdownPath(path) || path.toLowerCase().endsWith('.txt');
}

/** Documents (Markdown/plain text) and image assets are the supported project files. */
export function isProjectFilePath(path: string): boolean {
  return isDocumentPath(path) || isImagePath(path);
}

/** Normalises separators and a leading `./` without touching case. */
export function stripRelativePrefix(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

/**
 * Validates a path inside a project and returns it normalised, or `null` when it
 * is absolute, escapes the project, or is not a supported document under `docs/`.
 */
export function normalizeProjectPath(rawPath: string): string | null {
  const cleaned = stripRelativePrefix(rawPath);
  if (!cleaned || cleaned.startsWith('/') || /^[a-zA-Z]:/.test(cleaned)) return null;
  const segments = cleaned.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return null;
  const path = segments.join('/');
  if (!path.startsWith(PROJECT_FILES_PREFIX)) return null;
  return isDocumentPath(path) ? path : null;
}

/** Normalises an image asset path inside a project, or `null` when invalid. */
export function normalizeProjectAssetPath(rawPath: string): string | null {
  return normalizeAssetPath(rawPath);
}

/** `project.json` at the archive root, or a document/asset path inside `docs/`. */
export function isProjectEntryPath(path: string): boolean {
  const cleaned = stripRelativePrefix(path);
  return (
    cleaned === PROJECT_METADATA_FILE ||
    normalizeProjectPath(cleaned) !== null ||
    normalizeProjectAssetPath(cleaned) !== null
  );
}

export function serializeProject(input: {
  name: string;
  files: DocumentFile[];
  selectedPath: string | null;
  settings: ProjectSettings;
}): ProjectFileEntry[] {
  const entries: ProjectFileEntry[] = [];
  const listed: { path: string }[] = [];
  const seen = new Set<string>();

  for (const file of input.files) {
    const imagePath = file.image ? normalizeProjectAssetPath(file.path) : null;
    const path =
      (file.image ? imagePath : null) ??
      normalizeProjectPath(file.path) ??
      normalizeProjectPath(`${PROJECT_FILES_PREFIX}${file.name}`);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    if (file.image && imagePath === path) {
      entries.push({ path, data: base64ToBytes(file.image.data) });
    } else {
      entries.push({ path, text: file.content });
    }
    listed.push({ path });
  }

  const selectedPath =
    input.selectedPath && seen.has(input.selectedPath) ? input.selectedPath : listed[0]?.path ?? null;

  const metadata: ProjectMetadata = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    app: 'docin',
    name: input.name.trim() || 'Untitled project',
    exportedAt: new Date().toISOString(),
    selectedPath,
    settings: {
      theme: input.settings.theme,
      editorMode: input.settings.editorMode,
      fontSize: input.settings.fontSize,
      showLineNumbers: input.settings.showLineNumbers,
      wordWrap: input.settings.wordWrap,
      autoSave: input.settings.autoSave,
    },
    files: listed,
  };

  return [
    { path: PROJECT_METADATA_FILE, text: `${JSON.stringify(metadata, null, 2)}\n` },
    ...entries,
  ];
}

export function parseProject(
  entries: ProjectFileEntry[],
  options: { includeUnlisted?: boolean; allowEmpty?: boolean } = {}
): ProjectImport {
  const warnings: string[] = [];
  const documents = new Map<string, string>();
  const assets = new Map<string, Uint8Array>();
  let metadataText: string | undefined;
  let ignored = 0;

  for (const entry of entries) {
    const cleaned = stripRelativePrefix(entry.path);
    if (cleaned === PROJECT_METADATA_FILE) {
      metadataText = entry.text ?? '';
      continue;
    }
    const path = normalizeProjectPath(cleaned) ?? normalizeProjectAssetPath(cleaned);
    if (!path) {
      ignored += 1;
      continue;
    }
    if (entry.data !== undefined) {
      if (normalizeProjectAssetPath(path) === path) assets.set(path, entry.data);
      else ignored += 1;
    } else if (normalizeProjectAssetPath(path) === path) {
      ignored += 1;
    } else {
      documents.set(path, entry.text ?? '');
    }
  }

  if (ignored > 0) {
    warnings.push(`${ignored} file(s) outside docs/ or without a supported file extension were skipped.`);
  }

  if (metadataText === undefined) {
    throw new ProjectImportError('Not a Docin project: project.json is missing from the folder.');
  }
  if (byteLength(metadataText) > MAX_METADATA_BYTES) {
    throw new ProjectImportError('project.json is larger than 1 MB, which is not a Docin project file.');
  }

  let raw: unknown;
  try {
    raw = JSON.parse(metadataText);
  } catch {
    throw new ProjectImportError('project.json is not valid JSON.');
  }
  if (!isRecord(raw)) {
    throw new ProjectImportError('project.json must contain a JSON object.');
  }

  const schemaVersion = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : PROJECT_SCHEMA_VERSION;
  if (schemaVersion > PROJECT_SCHEMA_VERSION) {
    throw new ProjectImportError(
      `This project uses schema version ${schemaVersion}, which this version of Docin cannot read. Update the app and try again.`
    );
  }
  if (schemaVersion < 1) {
    throw new ProjectImportError(`Unsupported project schema version ${schemaVersion}.`);
  }
  if (typeof raw.app === 'string' && raw.app !== 'docin') {
    throw new ProjectImportError('project.json does not belong to a Docin project.');
  }

  const listed: string[] = [];
  let invalidListed = 0;
  if (Array.isArray(raw.files)) {
    for (const item of raw.files) {
      const path =
        isRecord(item) && typeof item.path === 'string'
          ? normalizeProjectPath(item.path) ?? normalizeProjectAssetPath(item.path)
          : null;
      if (path) listed.push(path);
      else invalidListed += 1;
    }
  }
  if (invalidListed > 0) {
    warnings.push(`${invalidListed} entr(ies) in project.json pointed outside docs/ and were ignored.`);
  }

  const orderedPaths =
    listed.length > 0
      ? listed
      : [...documents.keys(), ...assets.keys()].sort((a, b) => a.localeCompare(b));
  if (options.includeUnlisted) {
    orderedPaths.push(
      ...[...documents.keys(), ...assets.keys()].filter(path => !orderedPaths.includes(path))
    );
  }

  const files: DocumentFile[] = [];
  const accepted = new Set<string>();
  let documentCount = 0;
  let assetCount = 0;
  for (const path of orderedPaths) {
    if (accepted.has(path)) continue;
    const isAsset = assets.has(path);
    const text = documents.get(path);
    const data = assets.get(path);
    if (!isAsset && text === undefined) {
      warnings.push(`${path} is listed in project.json but missing from the folder.`);
      continue;
    }
    if (isAsset && data === undefined) {
      warnings.push(`${path} is listed in project.json but missing from the folder.`);
      continue;
    }
    const size = isAsset ? data!.byteLength : byteLength(text!);
    if (size > MAX_FILE_BYTES) {
      warnings.push(`${path} is larger than 5 MB and was skipped.`);
      continue;
    }
    if (isAsset ? assetCount >= MAX_PROJECT_ASSETS : documentCount >= MAX_PROJECT_FILES) {
      warnings.push(
        isAsset
          ? `Only the first ${MAX_PROJECT_ASSETS} images were imported.`
          : `Only the first ${MAX_PROJECT_FILES} files were imported.`
      );
      break;
    }
    accepted.add(path);
    if (isAsset) {
      assetCount += 1;
      const mime = imageMimeForPath(path);
      if (mime) {
        files.push({
          path,
          name: path.slice(path.lastIndexOf('/') + 1),
          content: '',
          image: { mime, data: bytesToBase64(data!) },
        });
      }
    } else {
      documentCount += 1;
      files.push({ path, name: path.slice(path.lastIndexOf('/') + 1), content: text! });
    }
  }

  if (documentCount === 0 && !options.allowEmpty) {
    throw new ProjectImportError('The project contains no supported documents under docs/.');
  }

  const requestedSelection =
    typeof raw.selectedPath === 'string' ? normalizeProjectPath(raw.selectedPath) : null;
  const selectedPath =
    requestedSelection && accepted.has(requestedSelection) ? requestedSelection : files[0]?.path ?? null;

  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Imported project',
    files,
    selectedPath,
    settings: parseSettings(raw.settings),
    warnings,
  };
}

/** Merge imported files, renaming collisions rather than overwriting. */
export function planFileMerge(existing: DocumentFile[], incoming: DocumentFile[]): MergeResult {
  const files = [...existing];
  const taken = new Set(files.map((file) => file.path));
  const renamed: { from: string; to: string }[] = [];

  for (const file of incoming) {
    let path = file.path;
    if (taken.has(path)) {
      const extension = path.match(/\.(md|markdown|txt|png|jpe?g|gif|webp|svg)$/i)?.[0] ?? '';
      const base = path.slice(0, path.length - extension.length);
      let counter = 2;
      while (taken.has(`${base}-${counter}${extension}`)) counter += 1;
      path = `${base}-${counter}${extension}`;
      renamed.push({ from: file.path, to: path });
    }
    taken.add(path);
    files.push({ ...file, path, name: path.slice(path.lastIndexOf('/') + 1) });
  }

  return { files, added: incoming.length, renamed };
}

function parseSettings(value: unknown): Partial<ProjectSettings> {
  if (!isRecord(value)) return {};
  const settings: Partial<ProjectSettings> = {};
  if (value.theme === 'dark' || value.theme === 'light' || value.theme === 'auto') {
    settings.theme = value.theme;
  }
  if (
    value.editorMode === 'edit' ||
    value.editorMode === 'preview' ||
    value.editorMode === 'split'
  ) {
    settings.editorMode = value.editorMode;
  }
  if (typeof value.fontSize === 'number' && Number.isFinite(value.fontSize)) {
    settings.fontSize = Math.min(32, Math.max(10, Math.round(value.fontSize)));
  }
  if (typeof value.showLineNumbers === 'boolean') settings.showLineNumbers = value.showLineNumbers;
  if (typeof value.wordWrap === 'boolean') settings.wordWrap = value.wordWrap;
  if (typeof value.autoSave === 'boolean') settings.autoSave = value.autoSave;
  return settings;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
