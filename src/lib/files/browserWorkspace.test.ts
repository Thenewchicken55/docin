import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelBrowserOverwrite, clearBrowserWorkspace, exportBrowserProject, saveBrowserWorkspace } from './browserWorkspace';
import { MAX_FILE_BYTES, serializeProject, type ProjectFileEntry } from '../project/format';
import type { DirectoryHandleLike, FileHandleLike } from '../project/webTransfer';

function snapshot(documents: Record<string, string>): ProjectFileEntry[] {
  return serializeProject({
    name: 'Test project',
    files: Object.entries(documents).map(([path, content]) => ({ path, name: path.split('/').pop()!, content })),
    selectedPath: Object.keys(documents)[0],
    settings: { theme: 'dark', editorMode: 'split', fontSize: 14, showLineNumbers: true, wordWrap: true, autoSave: true },
  });
}

function folder(initial: Record<string, string | Uint8Array> = {}) {
  const files = new Map<string, string | Uint8Array>(Object.entries(initial));
  const directories = new Set<string>(['']);
  for (const path of files.keys()) {
    const segments = path.split('/');
    for (let count = 1; count < segments.length; count++) directories.add(segments.slice(0, count).join('/'));
  }
  const writes: string[] = [];
  const abort = vi.fn(async () => {});
  const control = { fail: '', permission: 'granted' as PermissionState };
  const permission = vi.fn(async () => control.permission);
  const request = vi.fn(async (): Promise<PermissionState> => { control.permission = 'granted'; return control.permission; });
  const missing = () => new DOMException('Missing', 'NotFoundError');
  const fileAt = (path: string): FileHandleLike => ({
    kind: 'file', name: path.split('/').pop()!,
    getFile: async () => {
      if (!files.has(path)) throw missing();
      const content = files.get(path)!;
      return new File([typeof content === 'string' ? content : new Uint8Array(content)], path);
    },
    createWritable: async () => {
      let pending: string | Uint8Array = '';
      return {
        write: async (data: string | Uint8Array) => {
          if (control.fail === path) throw new Error('Simulated disk failure');
          pending = data;
        },
        close: async () => { files.set(path, pending); writes.push(path); },
        abort,
      };
    },
  });
  const directoryAt = (prefix: string): DirectoryHandleLike => ({
    kind: 'directory', name: prefix.split('/').pop() || 'Chosen folder',
    queryPermission: permission, requestPermission: request,
    getDirectoryHandle: async (name, options) => {
      const path = prefix ? `${prefix}/${name}` : name;
      if (!directories.has(path) && !options?.create) throw missing();
      directories.add(path);
      return directoryAt(path);
    },
    getFileHandle: async (name, options) => {
      const path = prefix ? `${prefix}/${name}` : name;
      if (!files.has(path)) {
        if (!options?.create) throw missing();
        files.set(path, '');
      }
      return fileAt(path);
    },
    removeEntry: async name => { files.delete(prefix ? `${prefix}/${name}` : name); },
    async *values() {
      for (const path of directories) {
        if (path && path.slice(0, path.lastIndexOf('/')) === prefix) yield directoryAt(path);
      }
      for (const path of files.keys()) {
        if (path.slice(0, Math.max(0, path.lastIndexOf('/'))) === prefix) yield fileAt(path);
      }
    },
  });
  const picker = vi.fn(async () => directoryAt(''));
  vi.stubGlobal('showDirectoryPicker', picker);
  return { files, writes, control, permission, request, picker, abort };
}

afterEach(() => {
  clearBrowserWorkspace();
  vi.unstubAllGlobals();
});

describe('browser project folder saves', () => {
  it('protects existing backup files and never attaches an export destination', async () => {
    const entries = snapshot({ 'docs/a.md': '# A' });
    const disk = folder();
    expect(await exportBrowserProject(entries)).toBe('written');
    expect(disk.writes).toEqual(['docs/a.md', 'project.json']);
    await expect(exportBrowserProject(entries)).rejects.toThrow('already contains a project');
    expect(await saveBrowserWorkspace(entries, [], 1, { automatic: true })).toEqual({ status: 'recovery' });
    disk.files.delete('project.json');
    await expect(exportBrowserProject(entries)).rejects.toThrow('untracked file');
  });
  it('writes every document before metadata, reuses the folder, and removes only tracked deletions', async () => {
    const disk = folder({ 'unrelated.txt': 'Keep me' });
    const first = snapshot({ 'docs/a.md': '# A', 'docs/nested/raw.txt': '# Literal' });
    expect(await saveBrowserWorkspace(first, [], 1)).toEqual({ status: 'written', name: 'Chosen folder' });
    expect(disk.writes).toEqual(['docs/a.md', 'docs/nested/raw.txt', 'project.json']);
    disk.files.set('docs/untracked.md', 'Keep this too');
    const second = snapshot({ 'docs/renamed.md': '# A' });
    await saveBrowserWorkspace(second, ['docs/a.md', 'docs/nested/raw.txt', 'docs/untracked.md', '../unrelated.txt'], 1);
    expect(disk.picker).toHaveBeenCalledTimes(1);
    expect(disk.files.get('docs/renamed.md')).toBe('# A');
    expect(disk.files.has('docs/a.md')).toBe(false);
    expect(disk.files.has('docs/nested/raw.txt')).toBe(false);
    expect(disk.files.get('docs/untracked.md')).toBe('Keep this too');
    expect(disk.files.get('unrelated.txt')).toBe('Keep me');
    expect(disk.writes[disk.writes.length - 1]).toBe('project.json');
  });

  it('requires explicit confirmation before overwriting an existing recognized project', async () => {
    const original = snapshot({ 'docs/a.md': '# Original' });
    const disk = folder(Object.fromEntries(original.map(entry => [entry.path, entry.text ?? ''])));
    const changed = snapshot({ 'docs/a.md': '# Changed' });
    expect(await saveBrowserWorkspace(changed, [], 1)).toEqual({ status: 'confirm', name: 'Chosen folder' });
    expect(disk.writes).toEqual([]);
    await saveBrowserWorkspace(changed, [], 1, { confirmOverwrite: true });
    expect(disk.picker).toHaveBeenCalledTimes(1);
    expect(disk.files.get('docs/a.md')).toBe('# Changed');
  });

  it('does not turn a rejected untracked-file collision into permission to overwrite on retry', async () => {
    const disk = folder();
    await saveBrowserWorkspace(snapshot({ 'docs/a.md': '# A' }), [], 1);
    disk.files.set('docs/new.md', 'External document');
    const changed = snapshot({ 'docs/a.md': '# A', 'docs/new.md': 'App document' });
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(saveBrowserWorkspace(changed, [], 1)).rejects.toThrow(/untracked file/);
      expect(disk.files.get('docs/new.md')).toBe('External document');
    }
  });

  it('detects observed external changes before writing any part of the next snapshot', async () => {
    const disk = folder();
    const first = snapshot({ 'docs/a.md': '# A' });
    await saveBrowserWorkspace(first, [], 1);
    disk.files.set('docs/a.md', '# External change');
    const count = disk.writes.length;
    await expect(saveBrowserWorkspace(snapshot({ 'docs/a.md': '# App change' }), [], 1)).rejects.toThrow(/changed outside Docin/);
    expect(disk.writes).toHaveLength(count);
    expect(disk.files.get('docs/a.md')).toBe('# External change');
  });

  it('keeps metadata last and can retry a partial write without losing its known baseline', async () => {
    const disk = folder();
    disk.control.fail = 'docs/b.md';
    const entries = snapshot({ 'docs/a.md': '# A', 'docs/b.md': '# B' });
    await expect(saveBrowserWorkspace(entries, [], 1)).rejects.toThrow(/Simulated disk failure/);
    expect(disk.files.get('docs/a.md')).toBe('# A');
    expect(disk.files.has('project.json')).toBe(false);
    expect(disk.abort).toHaveBeenCalledTimes(1);
    disk.control.fail = '';
    expect((await saveBrowserWorkspace(entries, [], 1)).status).toBe('written');
    expect(disk.picker).toHaveBeenCalledTimes(1);
    expect(disk.writes).toEqual(['docs/a.md', 'docs/b.md', 'project.json']);
  });

  it('never opens a picker for autosave, including while overwrite confirmation is pending', async () => {
    const entries = snapshot({ 'docs/a.md': '# A' });
    const disk = folder(Object.fromEntries(entries.map(entry => [entry.path, entry.text ?? ''])));
    expect((await saveBrowserWorkspace(entries, [], 1, { automatic: true })).status).toBe('recovery');
    expect(disk.picker).not.toHaveBeenCalled();
    await saveBrowserWorkspace(entries, [], 1);
    expect((await saveBrowserWorkspace(entries, [], 1, { automatic: true })).status).toBe('recovery');
    expect(disk.picker).toHaveBeenCalledTimes(1);
    cancelBrowserOverwrite();
    await expect(saveBrowserWorkspace(entries, [], 1, { confirmOverwrite: true })).rejects.toThrow(/confirmation expired/);
  });

  it('retries a failed metadata write without rewriting documents or choosing another folder', async () => {
    const disk = folder();
    const entries = snapshot({ 'docs/a.md': '', 'docs/nested/raw.txt': 'Literal text' });
    disk.control.fail = 'project.json';
    await expect(saveBrowserWorkspace(entries, [], 1)).rejects.toThrow('Could not write project.json');
    expect(disk.writes).toEqual(['docs/a.md', 'docs/nested/raw.txt']);
    expect(disk.files.get('docs/a.md')).toBe('');
    expect(disk.abort).toHaveBeenCalledOnce();

    disk.control.fail = '';
    expect((await saveBrowserWorkspace(entries, [], 1)).status).toBe('written');
    expect(disk.picker).toHaveBeenCalledOnce();
    expect(disk.writes).toEqual(['docs/a.md', 'docs/nested/raw.txt', 'project.json']);
    expect(disk.files.get('project.json')).toBe(entries[0].text ?? '');
  });

  it('refuses all writes if metadata changes while overwrite confirmation is open', async () => {
    const original = snapshot({ 'docs/a.md': '# Original' });
    const disk = folder(Object.fromEntries(original.map(entry => [entry.path, entry.text ?? ''])));
    const changed = snapshot({ 'docs/a.md': '# Changed', 'docs/new.md': '# New' });
    expect((await saveBrowserWorkspace(changed, [], 1)).status).toBe('confirm');
    const externalMetadata = `${disk.files.get('project.json')}\n`;
    disk.files.set('project.json', externalMetadata);
    await expect(saveBrowserWorkspace(changed, [], 1, { confirmOverwrite: true })).rejects.toThrow('project.json changed outside Docin');
    expect(disk.writes).toEqual([]);
    expect(disk.files.get('docs/a.md')).toBe('# Original');
    expect(disk.files.has('docs/new.md')).toBe(false);
    expect(disk.files.get('project.json')).toBe(externalMetadata);
  });

  it('does not request renewed permission from autosave but allows an explicit Save to renew it', async () => {
    const disk = folder();
    const entries = snapshot({ 'docs/a.md': '# A' });
    await saveBrowserWorkspace(entries, [], 1);
    disk.control.permission = 'prompt';
    await expect(saveBrowserWorkspace(entries, [], 1, { automatic: true })).rejects.toThrow(/permission is unavailable/);
    expect(disk.request).not.toHaveBeenCalled();
    await saveBrowserWorkspace(entries, [], 1);
    expect(disk.request).toHaveBeenCalledTimes(1);
  });

  it('does not write or reopen the picker when a manual permission renewal is denied', async () => {
    const disk = folder();
    const entries = snapshot({ 'docs/a.md': '# Original' });
    await saveBrowserWorkspace(entries, [], 1);
    const writes = [...disk.writes];
    disk.control.permission = 'denied';
    disk.request.mockResolvedValue('denied');
    await expect(saveBrowserWorkspace(snapshot({ 'docs/a.md': '# Keep unsaved' }), [], 1)).rejects.toThrow('permission is unavailable');
    expect(disk.request).toHaveBeenCalledOnce();
    expect(disk.picker).toHaveBeenCalledOnce();
    expect(disk.writes).toEqual(writes);
    expect(disk.files.get('docs/a.md')).toBe('# Original');
  });

  it('keeps cancellation distinct from denied permission and unsupported folder APIs', async () => {
    const entries = snapshot({ 'docs/a.md': '# A' });
    vi.stubGlobal('showDirectoryPicker', async () => { throw new DOMException('Cancelled', 'AbortError'); });
    expect((await saveBrowserWorkspace(entries, [], 1)).status).toBe('cancelled');
    vi.stubGlobal('showDirectoryPicker', async () => { throw new DOMException('Denied', 'NotAllowedError'); });
    await expect(saveBrowserWorkspace(entries, [], 1)).rejects.toThrow('Denied');
    vi.stubGlobal('showDirectoryPicker', undefined);
    expect((await saveBrowserWorkspace(entries, [], 1)).status).toBe('unsupported');
  });

  it('drops old capabilities and confirmations when the workspace revision changes', async () => {
    const disk = folder();
    const entries = snapshot({ 'docs/a.md': '# A' });
    await saveBrowserWorkspace(entries, [], 1);
    expect((await saveBrowserWorkspace(entries, [], 2, { automatic: true })).status).toBe('recovery');
    expect(disk.picker).toHaveBeenCalledTimes(1);
    await saveBrowserWorkspace(entries, [], 2);
    await expect(saveBrowserWorkspace(entries, [], 3, { confirmOverwrite: true })).rejects.toThrow(/confirmation expired/);
  });

  it('rejects oversized snapshots before opening a picker or creating files', async () => {
    const disk = folder();
    await expect(saveBrowserWorkspace(snapshot({ 'docs/a.md': 'x'.repeat(MAX_FILE_BYTES + 1) }), [], 1)).rejects.toThrow(/size limit/);
    expect(disk.picker).not.toHaveBeenCalled();
    expect(disk.writes).toEqual([]);
  });
});
