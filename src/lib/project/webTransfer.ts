import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  MAX_FILE_BYTES,
  MAX_METADATA_BYTES,
  MAX_PROJECT_BYTES,
  MAX_PROJECT_ENTRIES,
  PROJECT_METADATA_FILE,
  ProjectImportError,
  isProjectEntryPath,
  normalizeProjectPath,
  stripRelativePrefix,
  type ProjectFileEntry,
} from './format';

export type WritableLike = {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
  abort?: () => Promise<void>;
};

export type FileHandleLike = {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<WritableLike>;
};

export type DirectoryHandleLike = {
  kind: 'directory';
  name: string;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<DirectoryHandleLike>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FileHandleLike>;
  values: () => AsyncIterableIterator<DirectoryHandleLike | FileHandleLike>;
  removeEntry: (name: string) => Promise<void>;
  queryPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
};

export type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<DirectoryHandleLike>;
};

export function canWriteToFolder(): boolean {
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';
}

export async function readProjectDirectory(): Promise<ProjectFileEntry[] | null> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) throw new ProjectImportError('Directory selection is unavailable. Choose a project ZIP instead.');
  let root: DirectoryHandleLike;
  try {
    root = await picker({ mode: 'read' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
  const entries: ProjectFileEntry[] = [];
  let count = 0;
  let total = 0;
  const visit = async (directory: DirectoryHandleLike, prefix: string) => {
    for await (const handle of directory.values()) {
      if (++count > MAX_PROJECT_ENTRIES) {
        throw new ProjectImportError(`The project contains more than ${MAX_PROJECT_ENTRIES} entries.`);
      }
      if (!handle.name || /[/\\]/.test(handle.name) || handle.name === '.' || handle.name === '..') {
        throw new ProjectImportError('The selected folder contains an invalid entry name.');
      }
      const path = `${prefix}${handle.name}`;
      if (handle.kind === 'directory') {
        if (path === 'docs' || prefix.startsWith('docs/')) await visit(handle, `${path}/`);
      } else if (isProjectEntryPath(path)) {
        const file = await handle.getFile();
        const limit = path === PROJECT_METADATA_FILE ? MAX_METADATA_BYTES : MAX_FILE_BYTES;
        if (file.size > limit) throw new ProjectImportError(`${path} exceeds the ${limit / 1_000_000} MB file limit.`);
        total += file.size;
        if (total > MAX_PROJECT_BYTES) throw new ProjectImportError('The project is larger than the 25 MB import limit.');
        entries.push({ path, text: await file.text() });
      }
    }
  };
  await visit(root, '');
  return entries;
}

export function slugifyProjectName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'docin-project';
}

export function projectEntriesToZip(entries: ProjectFileEntry[]): Blob {
  const zipEntries: Record<string, Uint8Array> = {};
  for (const entry of entries) {
    const path =
      stripRelativePrefix(entry.path) === PROJECT_METADATA_FILE
        ? PROJECT_METADATA_FILE
        : normalizeProjectPath(entry.path);
    if (!path) continue;
    zipEntries[path] = strToU8(entry.text);
  }
  return new Blob([zipSync(zipEntries, { level: 6 })], { type: 'application/zip' });
}

/** Downloads the project as a zip. The browser build cannot pick a writable folder everywhere. */
export function downloadProjectZip(name: string, entries: ProjectFileEntry[]): void {
  const url = URL.createObjectURL(projectEntriesToZip(entries));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slugifyProjectName(name)}.zip`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Writes the project into a folder the user picks. Only `project.json` and
 * `docs/**` are written; nothing else in the chosen folder is touched.
 */
export async function writeProjectToFolder(
  entries: ProjectFileEntry[]
): Promise<'written' | 'cancelled' | 'unsupported'> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) return 'unsupported';

  let root: DirectoryHandleLike;
  try {
    root = await picker({ mode: 'readwrite' });
  } catch (error) {
    if (error instanceof DOMException && (error.name === 'AbortError' || error.name === 'NotAllowedError')) {
      return 'cancelled';
    }
    throw error;
  }

  for (const entry of entries) {
    if (stripRelativePrefix(entry.path) === PROJECT_METADATA_FILE) {
      await writeFileAt(root, [PROJECT_METADATA_FILE], entry.text);
      continue;
    }
    const path = normalizeProjectPath(entry.path);
    if (!path) continue;
    await writeFileAt(root, path.split('/'), entry.text);
  }

  return 'written';
}

async function writeFileAt(
  root: DirectoryHandleLike,
  segments: string[],
  text: string
): Promise<void> {
  let directory = root;
  for (const segment of segments.slice(0, -1)) {
    directory = await directory.getDirectoryHandle(segment, { create: true });
  }
  const handle = await directory.getFileHandle(segments[segments.length - 1], { create: true });
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
}

export async function readProjectZip(file: File): Promise<ProjectFileEntry[]> {
  if (file.size > MAX_PROJECT_BYTES) {
    throw new ProjectImportError('The .zip archive is larger than the 25 MB import limit.');
  }
  const data = new Uint8Array(await file.arrayBuffer());
  const limit = MAX_FILE_BYTES + MAX_METADATA_BYTES;
  let count = 0;
  let expandedBytes = 0;
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(data, {
      filter: (entry) => {
        if (++count > MAX_PROJECT_ENTRIES) {
          throw new ProjectImportError(`The project contains more than ${MAX_PROJECT_ENTRIES} entries.`);
        }
        if (entry.originalSize > limit || !hasProjectExtension(entry.name)) return false;
        expandedBytes += entry.originalSize;
        if (expandedBytes > MAX_PROJECT_BYTES) {
          throw new ProjectImportError('The expanded project is larger than the 25 MB import limit.');
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ProjectImportError) throw error;
    throw new Error('That file could not be read as a .zip archive.', { cause: error });
  }

  const paths = Object.keys(unzipped);
  const strip = archivePathNormalizer(paths);
  return paths.map((path) => ({ path: strip(path), text: strFromU8(unzipped[path]) }));
}

export async function readProjectFolder(files: FileList | File[]): Promise<ProjectFileEntry[]> {
  if (files.length > MAX_PROJECT_ENTRIES) {
    throw new ProjectImportError(`The project contains more than ${MAX_PROJECT_ENTRIES} entries.`);
  }
  const entries: ProjectFileEntry[] = [];
  let expandedBytes = 0;
  for (const file of Array.from(files)) {
    const relative = file.webkitRelativePath || file.name;
    const segments = stripRelativePrefix(relative).split('/');
    const path = segments.length > 1 ? segments.slice(1).join('/') : relative;
    if (segments.some((segment) => segment === 'node_modules' || segment === '.git')) continue;
    if (!hasProjectExtension(path)) continue;
    const isMetadata = path === PROJECT_METADATA_FILE;
    if (file.size > (isMetadata ? MAX_METADATA_BYTES : MAX_FILE_BYTES)) continue;
    expandedBytes += file.size;
    if (expandedBytes > MAX_PROJECT_BYTES) {
      throw new ProjectImportError('The project is larger than the 25 MB import limit.');
    }
    entries.push({ path, text: await file.text() });
  }
  return entries;
}

/** Accepts entries from a folder picker: `project.json` plus the docs tree. */
export function entriesFromFolder(files: FileList | File[]): Promise<ProjectFileEntry[]> {
  return readProjectFolder(files);
}

function hasProjectExtension(path: string): boolean {
  return /\.(md|markdown|txt|json)$/i.test(stripRelativePrefix(path));
}

/**
 * Zips usually contain a single wrapper folder. Drop it when `project.json` is
 * not at the archive root, so both layouts import.
 */
function archivePathNormalizer(paths: string[]): (path: string) => string {
  if (paths.some((path) => stripRelativePrefix(path) === PROJECT_METADATA_FILE)) {
    return stripRelativePrefix;
  }
  const roots = new Set(paths.map((path) => stripRelativePrefix(path).split('/')[0]));
  if (roots.size !== 1) return stripRelativePrefix;
  const [root] = [...roots];
  const nested = paths.every((path) => stripRelativePrefix(path).includes('/'));
  if (!nested) return stripRelativePrefix;
  return (path) => stripRelativePrefix(stripRelativePrefix(path).slice(root.length + 1));
}

export function isProjectEntry(entry: ProjectFileEntry): boolean {
  return isProjectEntryPath(entry.path);
}
