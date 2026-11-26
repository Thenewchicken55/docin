import { describe, expect, it } from 'vitest';
import {
  ProjectImportError,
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

  it('warns when a listed file is missing from the folder', () => {
    const entries: ProjectFileEntry[] = [
      metadata({ files: [{ path: 'docs/gone.md' }, { path: 'docs/here.md' }] }),
      { path: 'docs/here.md', text: '# here' },
    ];

    const parsed = parseProject(entries);
    expect(parsed.files.map((file) => file.path)).toEqual(['docs/here.md']);
    expect(parsed.warnings.join(' ')).toMatch(/docs\/gone\.md/);
  });

  it('rejects a project with no markdown files', () => {
    expect(() => parseProject([metadata()])).toThrow(/no Markdown files/);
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
});
