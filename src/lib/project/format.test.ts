import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_BYTES,
  MAX_METADATA_BYTES,
  MAX_PROJECT_FILES,
  ProjectImportError,
  isDocumentPath,
  isMarkdownPath,
  normalizeProjectPath,
  parseProject,
  planFileMerge,
  serializeProject,
  type ProjectFileEntry,
  type ProjectSettings,
} from './format';
import type { DocumentFile } from '../../types/workspace';

const settings: ProjectSettings = {
  theme: 'dark',
  editorMode: 'split',
  fontSize: 14,
  showLineNumbers: true,
  wordWrap: true,
  autoSave: true,
};

const files: DocumentFile[] = [
  { path: 'docs/intro.md', name: 'intro.md', content: '# Intro' },
  { path: 'docs/guide.md', name: 'guide.md', content: '# Guide' },
];

function metadata(overrides: Record<string, unknown> = {}): ProjectFileEntry {
  return { path: 'project.json', text: JSON.stringify({ schemaVersion: 1, app: 'docin', ...overrides }) };
}

describe('normalizeProjectPath', () => {
  it('distinguishes Markdown from supported plain text without dropping text on project round trips', () => {
    expect(isMarkdownPath('docs/README.MD')).toBe(true);
    expect(isMarkdownPath('docs/guide.Markdown')).toBe(true);
    expect(isMarkdownPath('docs/raw.TXT')).toBe(false);
    expect(isDocumentPath('docs/raw.TXT')).toBe(true);
    expect(isDocumentPath('docs/source.ts')).toBe(false);
    const text = { path: 'docs/raw.TXT', name: 'raw.TXT', content: '# Not a heading\n\n<b>literal</b>\n```js\nalert(1)\n```' };
    expect(parseProject(serializeProject({ name: 'Mixed', files: [...files, text], selectedPath: text.path, settings })).files).toEqual([...files, text]);
  });

  it('accepts markdown under docs/', () => {
    expect(normalizeProjectPath('docs/intro.md')).toBe('docs/intro.md');
    expect(normalizeProjectPath('./docs/notes.markdown')).toBe('docs/notes.markdown');
    expect(normalizeProjectPath('docs/nested/file.txt')).toBe('docs/nested/file.txt');
  });

  it('rejects absolute paths, traversal and non-markdown files', () => {
    expect(normalizeProjectPath('/etc/passwd.md')).toBeNull();
    expect(normalizeProjectPath('C:/docs/file.md')).toBeNull();
    expect(normalizeProjectPath('docs/../secret.md')).toBeNull();
    expect(normalizeProjectPath('docs/..\\secret.md')).toBeNull();
    expect(normalizeProjectPath('other/file.md')).toBeNull();
    expect(normalizeProjectPath('docs/image.png')).toBeNull();
  });
});

describe('serializeProject / parseProject', () => {
  it('round-trips files, order, name and settings', () => {
    const entries = serializeProject({
      name: 'My Docs',
      files,
      selectedPath: 'docs/guide.md',
      settings,
    });

    expect(entries[0].path).toBe('project.json');
    expect(entries.map((entry) => entry.path)).toEqual([
      'project.json',
      'docs/intro.md',
      'docs/guide.md',
    ]);

    const parsed = parseProject(entries);
    expect(parsed.name).toBe('My Docs');
    expect(parsed.files.map((file) => file.path)).toEqual(['docs/intro.md', 'docs/guide.md']);
    expect(parsed.files[1].content).toBe('# Guide');
    expect(parsed.selectedPath).toBe('docs/guide.md');
    expect(parsed.settings).toEqual(settings);
    expect(parsed.warnings).toEqual([]);
  });

  it('round-trips binary image entries alongside documents', () => {
    const base64 = 'iVBORw0KGgo=';
    const entries = serializeProject({
      name: 'With Images',
      files: [
        ...files,
        { path: 'docs/images/shot.png', name: 'shot.png', content: '', image: { mime: 'image/png', data: base64 } },
      ],
      selectedPath: 'docs/intro.md',
      settings,
    });

    expect(entries.map((entry) => entry.path)).toEqual([
      'project.json',
      'docs/intro.md',
      'docs/guide.md',
      'docs/images/shot.png',
    ]);
    const imageEntry = entries.find((entry) => entry.path === 'docs/images/shot.png');
    expect(imageEntry?.text).toBeUndefined();
    expect(imageEntry?.data).toBeInstanceOf(Uint8Array);
    expect(imageEntry?.data).toHaveLength(8);

    const parsed = parseProject(entries);
    const imageFile = parsed.files.find((file) => file.path === 'docs/images/shot.png');
    expect(imageFile?.image).toEqual({ mime: 'image/png', data: base64 });
    expect(imageFile?.content).toBe('');
  });

  it('skips image files without binary payloads', () => {
    const parsed = parseProject([
      metadata({ files: [{ path: 'docs/intro.md' }, { path: 'docs/images/broken.png' }] }),
      { path: 'docs/intro.md', text: '# Intro' },
      { path: 'docs/images/broken.png', text: 'not binary' },
    ]);
    expect(parsed.files.map((file) => file.path)).toEqual(['docs/intro.md']);
    expect(parsed.warnings.some((warning) => warning.includes('outside docs/'))).toBe(true);
  });

  it('falls back to the first file when selectedPath is unknown', () => {
    const entries = serializeProject({
      name: 'Docs',
      files,
      selectedPath: 'docs/missing.md',
      settings,
    });
    expect(parseProject(entries).selectedPath).toBe('docs/intro.md');
  });

  it('rejects an archive without project.json', () => {
    expect(() => parseProject([{ path: 'docs/intro.md', text: '# Intro' }])).toThrow(
      ProjectImportError
    );
  });

  it('rejects invalid JSON and newer schema versions', () => {
    expect(() => parseProject([{ path: 'project.json', text: '{ nope' }])).toThrow(/not valid JSON/);
    expect(() => parseProject([metadata({ schemaVersion: 2 }), { path: 'docs/a.md', text: 'a' }])).toThrow(
      /schema version 2/
    );
  });

  it.each(['null', '[]', '"not an object"'])('rejects non-object metadata: %s', (text) => {
    expect(() => parseProject([{ path: 'project.json', text }])).toThrow(/JSON object/);
  });

  it.each([
    { overrides: { schemaVersion: 0 }, message: /Unsupported project schema version/ },
    { overrides: { app: 'another-app' }, message: /does not belong to a Docin project/ },
  ])('rejects incompatible metadata: $overrides', ({ overrides, message }) => {
    expect(() => parseProject([
      metadata(overrides),
      { path: 'docs/a.md', text: 'a' },
    ])).toThrow(message);
  });

  it('enforces the metadata limit in UTF-8 bytes rather than character count', () => {
    const entry = metadata({ name: '\u00e9'.repeat(MAX_METADATA_BYTES / 2) });
    expect(entry.text!.length).toBeLessThan(MAX_METADATA_BYTES);
    expect(() => parseProject([entry])).toThrow(/project.json is larger than 1 MB/);
  });

  it('accepts a document at the byte limit and skips an oversized selected document', () => {
    const content = '\u00e9'.repeat(MAX_FILE_BYTES / 2);
    const parsed = parseProject([
      metadata({
        files: [{ path: 'docs/too-big.md' }, { path: 'docs/limit.md' }],
        selectedPath: 'docs/too-big.md',
      }),
      { path: 'docs/too-big.md', text: `${content}a` },
      { path: 'docs/limit.md', text: content },
    ]);

    expect(parsed.files).toEqual([{ path: 'docs/limit.md', name: 'limit.md', content }]);
    expect(parsed.selectedPath).toBe('docs/limit.md');
    expect(parsed.warnings).toEqual(['docs/too-big.md is larger than 5 MB and was skipped.']);
  });

  it('caps imports at the file limit in metadata order and repairs a skipped selection', () => {
    const documents = Array.from({ length: MAX_PROJECT_FILES + 1 }, (_, index) => ({
      path: `docs/file-${index}.md`,
      text: `Document ${index}`,
    }));
    const ordered = [...documents].reverse();
    const parsed = parseProject([
      metadata({
        files: ordered.map(({ path }) => ({ path })),
        selectedPath: ordered[MAX_PROJECT_FILES].path,
      }),
      ...documents,
    ]);

    expect(parsed.files.map(({ path }) => path)).toEqual(
      ordered.slice(0, MAX_PROJECT_FILES).map(({ path }) => path)
    );
    expect(parsed.selectedPath).toBe(ordered[0].path);
    expect(parsed.warnings).toEqual([`Only the first ${MAX_PROJECT_FILES} files were imported.`]);
  });

  it.each([[1, 10], [40, 32], [17.6, 18]])('normalises imported font size %s to %s without losing false settings', (fontSize, expected) => {
    const parsed = parseProject([
      metadata({
        settings: {
          theme: 'auto',
          editorMode: 'preview',
          fontSize,
          showLineNumbers: false,
          wordWrap: false,
          autoSave: false,
        },
      }),
      { path: 'docs/a.md', text: 'a' },
    ]);

    expect(parsed.settings).toEqual({
      theme: 'auto',
      editorMode: 'preview',
      fontSize: expected,
      showLineNumbers: false,
      wordWrap: false,
      autoSave: false,
    });
  });

  it('ignores malformed settings rather than coercing them into valid preferences', () => {
    const parsed = parseProject([
      metadata({
        settings: {
          theme: 'blue',
          editorMode: 'unknown',
          fontSize: '18',
          showLineNumbers: 'false',
          wordWrap: 0,
          autoSave: null,
        },
      }),
      { path: 'docs/a.md', text: 'a' },
    ]);

    expect(parsed.settings).toEqual({});
  });

  it('falls back to discovered files when all metadata entries are invalid', () => {
    const parsed = parseProject([
      metadata({
        files: [null, { path: 42 }, { path: '../escape.md' }],
        selectedPath: 'docs\\z.md',
      }),
      { path: 'docs/z.md', text: 'Z' },
      { path: 'docs/a.md', text: 'A' },
    ]);

    expect(parsed.files.map(({ path }) => path)).toEqual(['docs/a.md', 'docs/z.md']);
    expect(parsed.selectedPath).toBe('docs/z.md');
    expect(parsed.warnings).toEqual([
      '3 entr(ies) in project.json pointed outside docs/ and were ignored.',
    ]);
  });

  it('exports legacy file names safely and does not overwrite the first duplicate', () => {
    const exported = serializeProject({
      name: 'Docs',
      files: [
        { path: 'legacy/intro.md', name: 'intro.md', content: 'Keep this version' },
        { path: 'docs/intro.md', name: 'intro.md', content: 'Duplicate content' },
        { path: '../secret.md', name: '../secret.md', content: 'Not a project document' },
      ],
      selectedPath: null,
      settings,
    });

    expect(exported.map(({ path }) => path)).toEqual(['project.json', 'docs/intro.md']);
    expect(parseProject(exported).files).toEqual([
      { path: 'docs/intro.md', name: 'intro.md', content: 'Keep this version' },
    ]);
  });

  it('skips traversal entries and warns about them', () => {
    const entries: ProjectFileEntry[] = [
      metadata({
        files: [{ path: 'docs/ok.md' }, { path: 'docs/../secret.md' }],
        selectedPath: 'docs/ok.md',
      }),
      { path: 'docs/ok.md', text: '# ok' },
      { path: 'docs/../secret.md', text: 'nope' },
    ];

    const parsed = parseProject(entries);
    expect(parsed.files.map((file) => file.path)).toEqual(['docs/ok.md']);
    expect(parsed.warnings.join(' ')).toMatch(/outside docs\//);
  });

  it('warns about missing files while preserving metadata order and deduplicating entries', () => {
    const entries: ProjectFileEntry[] = [
      metadata({
        files: [
          { path: 'docs/gone.md' },
          { path: 'docs/z.md' },
          { path: 'docs/z.md' },
          { path: 'docs/here.md' },
        ],
      }),
      { path: 'docs/here.md', text: '# here' },
      { path: 'docs/z.md', text: '# last alphabetically' },
    ];

    const parsed = parseProject(entries);
    expect(parsed.files.map((file) => file.path)).toEqual(['docs/z.md', 'docs/here.md']);
    expect(parsed.warnings).toEqual(['docs/gone.md is listed in project.json but missing from the folder.']);
  });

  it('rejects a project with no markdown files', () => {
    expect(() => parseProject([metadata()])).toThrow(/no supported documents/);
  });
});

describe('planFileMerge', () => {
  it('adds new files without touching existing ones', () => {
    const result = planFileMerge(files, [
      { path: 'docs/extra.md', name: 'extra.md', content: '# Extra' },
    ]);
    expect(result.added).toBe(1);
    expect(result.renamed).toEqual([]);
    expect(result.files.map((file) => file.path)).toContain('docs/extra.md');
  });

  it('renames collisions instead of overwriting', () => {
    const result = planFileMerge(files, [
      { path: 'docs/intro.md', name: 'intro.md', content: '# Imported intro' },
    ]);
    expect(result.renamed).toEqual([{ from: 'docs/intro.md', to: 'docs/intro-2.md' }]);
    const renamed = result.files.find((file) => file.path === 'docs/intro-2.md');
    expect(renamed?.content).toBe('# Imported intro');
    expect(renamed?.name).toBe('intro-2.md');
    expect(result.files.find((file) => file.path === 'docs/intro.md')?.content).toBe('# Intro');
  });

  it('reserves generated names across multiple collisions without mutating either input', () => {
    const existing = [
      { path: 'docs/nested/guide.MD', name: 'nested/guide.MD', content: 'Original' },
      { path: 'docs/nested/guide-2.MD', name: 'nested/guide-2.MD', content: 'Already taken' },
    ];
    const incoming = [
      { path: 'docs/nested/guide.MD', name: 'nested/guide.MD', content: 'First import' },
      { path: 'docs/nested/guide.MD', name: 'nested/guide.MD', content: 'Second import' },
    ];
    const existingBefore = existing.map((file) => ({ ...file }));
    const incomingBefore = incoming.map((file) => ({ ...file }));

    const result = planFileMerge(existing, incoming);

    expect(result.files).toEqual([
      ...existingBefore,
      { path: 'docs/nested/guide-3.MD', name: 'guide-3.MD', content: 'First import' },
      { path: 'docs/nested/guide-4.MD', name: 'guide-4.MD', content: 'Second import' },
    ]);
    expect(result.renamed).toEqual([
      { from: 'docs/nested/guide.MD', to: 'docs/nested/guide-3.MD' },
      { from: 'docs/nested/guide.MD', to: 'docs/nested/guide-4.MD' },
    ]);
    expect(result.added).toBe(2);
    expect(existing).toEqual(existingBefore);
    expect(incoming).toEqual(incomingBefore);
  });
});
