import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  canWriteToFolder,
  downloadProjectZip,
  projectEntriesToZip,
  readProjectFolder,
  readProjectDirectory,
  readProjectZip,
  slugifyProjectName,
  writeProjectToFolder,
} from './webTransfer';
import {
  parseProject,
  type ProjectFileEntry,
} from './format';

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
    getFileHandle: async (name: string, options?: { create?: boolean }) => {
      const path = prefix ? `${prefix}/${name}` : name;
      if (!files.has(path)) {
        if (!options?.create) throw new DOMException('Missing', 'NotFoundError');
        files.set(path, '');
      }
      return {
        getFile: async () => new File([files.get(path)!], name),
        createWritable: async () => ({
          write: async (text: string) => {
            files.set(path, text);
          },
          close: async () => {},
        }),
      };
    },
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

describe('directory picker import', () => {
  const file = (name: string, text: string) => ({
    kind: 'file', name, getFile: async () => new File([text], name),
  });
  const directory = (name: string, children: unknown[]) => ({
    kind: 'directory', name, async *values() { yield* children; },
  });

  it('reads nested project documents locally and skips unrelated directories', async () => {
    const ignored = { kind: 'directory', name: '.git', values: vi.fn(() => { throw new Error('Must not inspect .git'); }) };
    const picker = vi.fn(async () => directory('project', [
      file('project.json', entries[0].text ?? ''),
      directory('docs', [directory('nested', [file('guide.md', '# Guide')]), file('raw.TXT', '<b>literal</b>')]),
      ignored,
      file('unrelated.txt', 'Not in docs'),
    ]));
    installPicker(picker);
    expect(await readProjectDirectory()).toEqual([
      entries[0], { path: 'docs/nested/guide.md', text: '# Guide' }, { path: 'docs/raw.TXT', text: '<b>literal</b>' },
    ]);
    expect(picker).toHaveBeenCalledWith({ mode: 'read' });
    expect(ignored.values).not.toHaveBeenCalled();
  });

  it('treats cancellation as cancellation but surfaces denied permission', async () => {
    installPicker(async () => { throw new DOMException('Cancelled', 'AbortError'); });
    expect(await readProjectDirectory()).toBeNull();
    installPicker(async () => { throw new DOMException('Denied', 'NotAllowedError'); });
    await expect(readProjectDirectory()).rejects.toThrow('Denied');
  });

  it('accepts a directory with many ignored files', async () => {
    installPicker(async () => directory('project', [
      file('project.json', entries[0].text ?? ''),
      directory('docs', [file('a.md', '# A')]),
      ...Array.from({ length: 300 }, (_, index) => file(`ignored${index}.bin`, '')),
    ]));
    expect((await readProjectDirectory())?.map(entry => entry.path)).toEqual(['project.json', 'docs/a.md']);
  });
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

  it('does not strip unrelated root folders into a single project', async () => {
    const zip = zipSync({
      'one/project.json': strToU8(entries[0].text ?? ''),
      'two/docs/intro.md': strToU8('# From another root'),
    });
    const read = await readProjectZip(new File([zip], 'unrelated.zip'));

    expect(read.map(({ path }) => path)).toEqual(['one/project.json', 'two/docs/intro.md']);
    expect(() => parseProject(read)).toThrow(/project.json is missing/);
  });

  it('filters unsupported archive entries but keeps large documents', async () => {
    const large = { path: 'docs/large.md', text: 'x'.repeat(6_000_000) };
    const zip = zipSync({
      ...Object.fromEntries([...entries, large].map(({ path, text }) => [path, strToU8(text ?? '')])),
      'docs/image.bmp': strToU8('Not a document'),
    });
    const read = await readProjectZip(new File([zip], 'filtered.zip'));

    expect(read).toEqual([...entries, large]);
  });

  it('omits unsupported and escaping paths when exporting a zip', async () => {
    const zip = projectEntriesToZip([
      ...entries,
      { path: 'docs/../escape.md', text: 'Outside docs' },
      { path: '/docs/absolute.md', text: 'Absolute' },
      { path: 'docs/logo.bmp', text: 'Not Markdown' },
    ]);

    expect(await readProjectZip(new File([zip], 'safe.zip'))).toEqual(entries);
  });

  it('reads large archives and ignores entries with unsupported extensions', async () => {
    const documents: Record<string, Uint8Array> = {
      'project.json': strToU8(entries[0].text ?? ''),
    };
    for (let index = 0; index < 6; index += 1) {
      documents[`docs/${index}.md`] = new Uint8Array(5_000_000);
    }
    documents['ignored/blob.bin'] = new Uint8Array(1_000);
    const zip = zipSync(documents);
    const read = await readProjectZip(new File([zip], 'large.zip'));

    expect(read).toHaveLength(7);
    expect(read.filter(entry => entry.path.startsWith('docs/'))).toHaveLength(6);
  });

  it('downloads with a slugified file name', () => {
    const append = vi.spyOn(document.body, 'appendChild');
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.isConnected).toBe(true);
    });
    downloadProjectZip('My Docs', entries);
    const downloadedLink = append.mock.calls[0]?.[0];
    expect(downloadedLink).toHaveAttribute('download', 'my-docs.zip');
    expect(downloadedLink).toHaveAttribute('href', 'blob:project');
    expect(downloadedLink).not.toBeInTheDocument();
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
      'docs/intro.md',
      'docs/nested/guide.md',
      'project.json',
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

  it.each(['write', 'close'] as const)('surfaces a filesystem %s failure instead of reporting success', async (operation) => {
    const failure = new DOMException('Disk is full', 'QuotaExceededError');
    const writable = {
      write: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    writable[operation].mockRejectedValue(failure);
    let created = false;
    installPicker(async () => ({
      getFileHandle: async (_name: string, options?: { create?: boolean }) => {
        if (!created && !options?.create) throw new DOMException('Missing', 'NotFoundError');
        created = true;
        return { getFile: async () => new File([''], 'project.json'), createWritable: async () => writable };
      },
    }));

    await expect(writeProjectToFolder([entries[0]])).rejects.toMatchObject({ cause: failure });
    expect(writable.write).toHaveBeenCalledWith(entries[0].text ?? '');
  });
});

describe('folder input', () => {
  function file(path: string, text: string) {
    const created = new File([text], path.split('/').pop() ?? path, { type: 'text/markdown' });
    Object.defineProperty(created, 'webkitRelativePath', { value: path });
    return created;
  }

  it('strips the chosen root folder and keeps project documents and images', async () => {
    const read = await readProjectFolder([
      file('my-docs/project.json', '{"schemaVersion":1}'),
      file('my-docs/docs/a.md', '# A'),
      file('my-docs/node_modules/docs/b.md', 'ignored'),
      file('my-docs/.git/notes.md', 'ignored'),
      file('my-docs/docs/logo.png', 'binary'),
    ]);

    expect(read.map((entry) => entry.path)).toEqual(['project.json', 'docs/a.md', 'docs/logo.png']);
  });

  it('reads large folder documents without a per-file or aggregate cap', async () => {
    const documents = Array.from(
      { length: 6 },
      (_, index) => file(`project/docs/large${index}.md`, 'x'.repeat(1_000_000))
    );

    const read = await readProjectFolder(documents);
    expect(read).toHaveLength(6);
    expect(read[0].path).toBe('docs/large0.md');
  });
});
