import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  canWriteToFolder,
  downloadProjectZip,
  projectEntriesToZip,
  readProjectFolder,
  readProjectZip,
  slugifyProjectName,
  writeProjectToFolder,
} from './webTransfer';
import { parseProject, type ProjectFileEntry } from './format';

const entries: ProjectFileEntry[] = [
  {
    path: 'project.json',
    text: JSON.stringify({ schemaVersion: 1, app: 'docin', name: 'Docs', files: [] }),
  },
  { path: 'docs/intro.md', text: '# Intro' },
  { path: 'docs/nested/guide.md', text: '# Guide' },
];

function fakeDirectoryPicker() {
  const files = new Map<string, string>();
  const directories: string[] = [];

  const directory = (prefix: string) => ({
    getDirectoryHandle: async (name: string) => {
      const next = prefix ? `${prefix}/${name}` : name;
      directories.push(next);
      return directory(next);
    },
    getFileHandle: async (name: string) => ({
      createWritable: async () => ({
        write: async (text: string) => {
          files.set(prefix ? `${prefix}/${name}` : name, text);
        },
        close: async () => {},
      }),
    }),
  });

  return { files, directories, handle: directory('') };
}

function installPicker(picker?: () => Promise<unknown>) {
  Object.defineProperty(window, 'showDirectoryPicker', {
    value: picker,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  Object.assign(URL, {
    createObjectURL: vi.fn(() => 'blob:project'),
    revokeObjectURL: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  installPicker(undefined);
});

describe('slugifyProjectName', () => {
  it('produces a safe file name', () => {
    expect(slugifyProjectName('My Docs')).toBe('my-docs');
    expect(slugifyProjectName('  Handbook 2026!  ')).toBe('handbook-2026');
    expect(slugifyProjectName('///')).toBe('docin-project');
  });
});

describe('zip transport', () => {
  it('round-trips entries through a zip', async () => {
    const zip = projectEntriesToZip(entries);
    const read = await readProjectZip(new File([zip], 'project.zip'));

    expect(read.map((entry) => entry.path)).toEqual([
      'project.json',
      'docs/intro.md',
      'docs/nested/guide.md',
    ]);
    expect(parseProject(read).files).toHaveLength(2);
  });

  it('strips a single wrapper folder inside the archive', async () => {
    const wrapped = zipSync({
      'my-docs/project.json': strToU8(
        JSON.stringify({
          schemaVersion: 1,
          app: 'docin',
          files: [{ path: 'docs/intro.md' }],
        })
      ),
      'my-docs/docs/intro.md': strToU8('# Intro'),
    });

    const read = await readProjectZip(new File([wrapped], 'wrapped.zip'));
    expect(read.map((entry) => entry.path)).toEqual(['project.json', 'docs/intro.md']);
    expect(parseProject(read).files.map((file) => file.path)).toEqual(['docs/intro.md']);
  });

  it('rejects a file that is not a zip', async () => {
    await expect(readProjectZip(new File(['nope'], 'bad.zip'))).rejects.toThrow(
      /could not be read as a .zip/
    );
  });

  it('downloads with a slugified file name', () => {
    downloadProjectZip('My Docs', entries);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:project');
  });
});

describe('folder transport', () => {
  it('reports folder writing as unsupported without the File System Access API', async () => {
    installPicker(undefined);
    expect(canWriteToFolder()).toBe(false);
    await expect(writeProjectToFolder(entries)).resolves.toBe('unsupported');
  });

  it('writes project.json and nested documents into the picked folder', async () => {
    const picker = fakeDirectoryPicker();
    installPicker(async () => picker.handle);
    expect(canWriteToFolder()).toBe(true);

    await expect(writeProjectToFolder(entries)).resolves.toBe('written');

    expect([...picker.files.keys()]).toEqual([
      'project.json',
      'docs/intro.md',
      'docs/nested/guide.md',
    ]);
    expect(picker.files.get('docs/intro.md')).toBe('# Intro');
    expect(picker.directories).toContain('docs');
    expect(picker.directories).toContain('docs/nested');
  });

  it('treats a dismissed picker as cancelled', async () => {
    installPicker(async () => {
      throw new DOMException('The user aborted a request.', 'AbortError');
    });
    await expect(writeProjectToFolder(entries)).resolves.toBe('cancelled');
  });

  it('surfaces other picker failures', async () => {
    installPicker(async () => {
      throw new Error('permission denied');
    });
    await expect(writeProjectToFolder(entries)).rejects.toThrow('permission denied');
  });
});

describe('folder input', () => {
  function file(path: string, text: string) {
    const created = new File([text], path.split('/').pop() ?? path, { type: 'text/markdown' });
    Object.defineProperty(created, 'webkitRelativePath', { value: path });
    return created;
  }

  it('strips the chosen root folder and keeps markdown only', async () => {
    const read = await readProjectFolder([
      file('my-docs/project.json', '{"schemaVersion":1}'),
      file('my-docs/docs/a.md', '# A'),
      file('my-docs/node_modules/docs/b.md', 'ignored'),
      file('my-docs/docs/logo.png', 'binary'),
    ]);

    expect(read.map((entry) => entry.path)).toEqual(['project.json', 'docs/a.md']);
  });
});
