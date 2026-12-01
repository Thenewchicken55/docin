import {
  MAX_FILE_BYTES, MAX_METADATA_BYTES, MAX_PROJECT_BYTES, MAX_PROJECT_FILES,
  PROJECT_METADATA_FILE, byteLength, normalizeProjectPath, parseProject,
  type ProjectFileEntry,
} from '../project/format';
import type { DirectoryHandleLike, DirectoryPickerWindow } from '../project/webTransfer';

type FolderSession = {
  root: DirectoryHandleLike;
  revision: number;
  baseline: Map<string, string | null>;
  baselineBytes: number;
  owned: Set<string>;
};

export type BrowserSaveResult =
  | { status: 'written' | 'confirm'; name: string }
  | { status: 'cancelled' | 'unsupported' | 'recovery' };

let attached: FolderSession | null = null;
let awaitingConfirmation: FolderSession | null = null;

export function clearBrowserWorkspace() {
  attached = null;
  awaitingConfirmation = null;
}

export function cancelBrowserOverwrite() {
  awaitingConfirmation = null;
}

function isMissing(error: unknown) {
  return error instanceof DOMException && error.name === 'NotFoundError';
}

async function directoryAt(root: DirectoryHandleLike, segments: string[], create = false) {
  let directory = root;
  for (const segment of segments) directory = await directory.getDirectoryHandle(segment, { create });
  return directory;
}

async function readAt(root: DirectoryHandleLike, path: string): Promise<string | null> {
  try {
    const segments = path.split('/');
    const directory = await directoryAt(root, segments.slice(0, -1));
    const handle = await directory.getFileHandle(segments[segments.length - 1]);
    const file = await handle.getFile();
    const limit = path === PROJECT_METADATA_FILE ? MAX_METADATA_BYTES : MAX_FILE_BYTES;
    if (file.size > limit) throw new Error(`${path} exceeds the ${limit / 1_000_000} MB file limit.`);
    return await file.text();
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function remember(session: FolderSession, path: string) {
  const known = session.baseline.get(path);
  if (known !== undefined) return known;
  const text = await readAt(session.root, path);
  session.baseline.set(path, text);
  session.baselineBytes += text === null ? 0 : byteLength(text);
  if (session.baselineBytes > MAX_PROJECT_BYTES) throw new Error('The existing project exceeds the 25 MB project limit.');
  return text;
}

function validateEntries(entries: ProjectFileEntry[]) {
  if (entries.length > MAX_PROJECT_FILES + 1) throw new Error('The project exceeds the 500 document limit.');
  const seen = new Set<string>();
  let total = 0;
  for (const entry of entries) {
    if (entry.path !== PROJECT_METADATA_FILE && normalizeProjectPath(entry.path) !== entry.path) {
      throw new Error(`Unsupported project path: ${entry.path}`);
    }
    if (seen.has(entry.path)) throw new Error(`Duplicate project path: ${entry.path}`);
    seen.add(entry.path);
    const size = byteLength(entry.text);
    if (size > (entry.path === PROJECT_METADATA_FILE ? MAX_METADATA_BYTES : MAX_FILE_BYTES)) {
      throw new Error(`${entry.path} exceeds its project file size limit.`);
    }
    total += size;
  }
  if (!seen.has(PROJECT_METADATA_FILE)) throw new Error('The project snapshot is missing project.json.');
  if (total > MAX_PROJECT_BYTES) throw new Error('The project exceeds the 25 MB project limit.');
}

async function prepare(root: DirectoryHandleLike, revision: number, entries: ProjectFileEntry[]) {
  const session: FolderSession = { root, revision, baseline: new Map(), baselineBytes: 0, owned: new Set() };
  const metadata = await remember(session, PROJECT_METADATA_FILE);
  if (metadata !== null) {
    let value: unknown;
    try { value = JSON.parse(metadata); }
    catch (cause) { throw new Error('The folder already contains an invalid project.json. Choose another folder; it was not overwritten.', { cause }); }
    if (!value || typeof value !== 'object' || !('app' in value) || value.app !== 'docin'
      || !('files' in value) || !Array.isArray(value.files) || value.files.length > MAX_PROJECT_FILES) {
      throw new Error('The existing project.json is not a recognized Docin project. Choose another folder.');
    }
    const existing = [{ path: PROJECT_METADATA_FILE, text: metadata }];
    for (const file of value.files) {
      if (!file || typeof file !== 'object' || !('path' in file) || typeof file.path !== 'string'
        || normalizeProjectPath(file.path) !== file.path || session.owned.has(file.path)) {
        throw new Error('The existing project contains invalid or duplicate document paths. It was not overwritten.');
      }
      session.owned.add(file.path);
      const text = await remember(session, file.path);
      if (text !== null) existing.push({ path: file.path, text });
    }
    parseProject(existing, { allowEmpty: true });
  }
  await addTargets(session, entries);
  return session;
}

async function addTargets(session: FolderSession, entries: ProjectFileEntry[]) {
  for (const entry of entries) {
    const text = await remember(session, entry.path);
    if (entry.path !== PROJECT_METADATA_FILE && text !== null && !session.owned.has(entry.path)) {
      throw new Error(`Refusing to overwrite untracked file ${entry.path}. Choose an empty project folder; the existing file was left untouched.`);
    }
  }
}

async function assertUnchanged(session: FolderSession, path: string) {
  if (await readAt(session.root, path) !== session.baseline.get(path)) {
    throw new Error(`${path} changed outside Docin. Your changes remain in recovery storage. Review the external file before saving again.`);
  }
}

async function writeAt(session: FolderSession, entry: ProjectFileEntry) {
  await assertUnchanged(session, entry.path);
  if (session.baseline.get(entry.path) === entry.text) return;
  const segments = entry.path.split('/');
  const directory = await directoryAt(session.root, segments.slice(0, -1), true);
  const handle = await directory.getFileHandle(segments[segments.length - 1], { create: true });
  if (session.baseline.get(entry.path) === null) {
    if ((await handle.getFile()).size !== 0) throw new Error(`${entry.path} appeared outside Docin before it could be created.`);
    session.baseline.set(entry.path, '');
    if (entry.path !== PROJECT_METADATA_FILE) session.owned.add(entry.path);
  }
  const writable = await handle.createWritable();
  try {
    await writable.write(entry.text);
    await writable.close();
  } catch (error) {
    try { await writable.abort?.(); }
    catch (cleanup) { throw new Error(`Writing ${entry.path} failed: ${String(error)}. Its temporary write could not be aborted: ${String(cleanup)}`, { cause: cleanup }); }
    throw new Error(`Could not write ${entry.path}: ${String(error)}`, { cause: error });
  }
  const previous = session.baseline.get(entry.path);
  session.baselineBytes += byteLength(entry.text) - (previous ? byteLength(previous) : 0);
  session.baseline.set(entry.path, entry.text);
  if (entry.path !== PROJECT_METADATA_FILE) session.owned.add(entry.path);
}

async function writeSnapshot(session: FolderSession, entries: ProjectFileEntry[], deletions: string[]) {
  await addTargets(session, entries);
  const paths = new Set(entries.map(entry => entry.path));
  const removed = [...new Set(deletions)].filter(path => !paths.has(path) && session.owned.has(path));
  for (const path of [...paths, ...removed]) await assertUnchanged(session, path);
  for (const entry of entries) if (entry.path !== PROJECT_METADATA_FILE) await writeAt(session, entry);
  for (const path of removed) {
    await assertUnchanged(session, path);
    if (session.baseline.get(path) !== null) {
      const segments = path.split('/');
      const directory = await directoryAt(session.root, segments.slice(0, -1));
      await directory.removeEntry(segments[segments.length - 1]);
    }
    const previous = session.baseline.get(path);
    session.baselineBytes -= previous ? byteLength(previous) : 0;
    session.baseline.set(path, null);
    session.owned.delete(path);
  }
  const metadata = entries.find(entry => entry.path === PROJECT_METADATA_FILE);
  if (!metadata) throw new Error('The project snapshot is missing project.json.');
  await writeAt(session, metadata);
  session.baseline = new Map(entries.map(entry => [entry.path, entry.text]));
  session.baselineBytes = entries.reduce((sum, entry) => sum + byteLength(entry.text), 0);
  session.owned = new Set(entries.filter(entry => entry.path !== PROJECT_METADATA_FILE).map(entry => entry.path));
}

export async function saveBrowserWorkspace(
  entries: ProjectFileEntry[],
  deletions: string[],
  revision: number,
  options: { automatic?: boolean; confirmOverwrite?: boolean } = {},
): Promise<BrowserSaveResult> {
  validateEntries(entries);
  if (attached?.revision !== revision) attached = null;
  if (awaitingConfirmation?.revision !== revision) awaitingConfirmation = null;
  if (options.automatic && !attached) return { status: 'recovery' };
  let session = attached;
  if (options.confirmOverwrite) {
    if (!awaitingConfirmation) throw new Error('The folder confirmation expired. Save again to choose a project folder.');
    session = awaitingConfirmation;
    awaitingConfirmation = null;
  }
  if (!session) {
    const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
    if (!picker) return { status: 'unsupported' };
    let root: DirectoryHandleLike;
    try { root = await picker({ mode: 'readwrite' }); }
    catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return { status: 'cancelled' };
      throw error;
    }
    session = await prepare(root, revision, entries);
    if (session.baseline.get(PROJECT_METADATA_FILE) !== null) {
      awaitingConfirmation = session;
      return { status: 'confirm', name: root.name };
    }
  }
  if (session.root.queryPermission && await session.root.queryPermission({ mode: 'readwrite' }) !== 'granted') {
    if (options.automatic || !session.root.requestPermission || await session.root.requestPermission({ mode: 'readwrite' }) !== 'granted') {
      throw new Error('Folder write permission is unavailable. Use Save to renew permission or export a project ZIP.');
    }
  }
  attached = session;
  await writeSnapshot(session, entries, deletions);
  return { status: 'written', name: session.root.name };
}

export async function exportBrowserProject(
  entries: ProjectFileEntry[],
): Promise<'written' | 'cancelled' | 'unsupported'> {
  validateEntries(entries);
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) return 'unsupported';
  let root: DirectoryHandleLike;
  try { root = await picker({ mode: 'readwrite' }); }
  catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    throw error;
  }
  const session = await prepare(root, 0, entries);
  if (session.baseline.get(PROJECT_METADATA_FILE) !== null) {
    throw new Error('That folder already contains a project. Choose an empty folder for a backup, or use Save to confirm replacing an existing project.');
  }
  await writeSnapshot(session, entries, []);
  return 'written';
}
