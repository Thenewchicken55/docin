import { describe, expect, it } from 'vitest';
import { MAX_FONT_SIZE, MIN_FONT_SIZE, normalizeWorkspace } from './migrateWorkspace';

const valid = {
  files: [
    { path: 'docs/a.md', name: 'a.md', content: '# A' },
    { path: 'docs/b.md', name: 'b.md', content: '# B' },
  ],
  selectedPath: 'docs/b.md',
  projectName: 'Handbook',
  compositionPaths: ['docs/a.md'],
  editorMode: 'edit',
  theme: 'light',
  fontSize: 18,
  showLineNumbers: false,
  wordWrap: false,
  autoSave: false,
  lastSaved: 1_700_000_000_000,
  isDirty: true,
};

describe('normalizeWorkspace', () => {
  it('preserves plain text and its dirty state while pruning it only from composition selection', () => {
    const text = { path: 'docs/raw.TXT', name: 'raw.TXT', content: '# Literal\n<script>literal</script>' };
    const state = normalizeWorkspace({
      ...valid,
      files: [...valid.files, text],
      selectedPath: text.path,
      dirtyPaths: [text.path],
      compositionPaths: [text.path, 'docs/a.md', 'docs/gone.md'],
    });
    expect(state.files).toContainEqual(text);
    expect(state.selectedPath).toBe(text.path);
    expect(state.dirtyPaths).toEqual([text.path]);
    expect(state.compositionPaths).toEqual(['docs/a.md']);
    expect(normalizeWorkspace({ files: [text, ...valid.files] }).compositionPaths).toEqual(['docs/a.md', 'docs/b.md']);
  });

  it('restores per-file recovery status while filtering unknown paths and invalid timestamps', () => {
    const state = normalizeWorkspace({
      ...valid,
      dirtyPaths: ['docs/a.md', 'docs/a.md', 'docs/missing.md', 1],
      pendingDeletions: ['docs/deleted.md', 'docs/a.md', 1],
      savedAtByPath: { 'docs/a.md': 123, 'docs/b.md': 'invalid', 'docs/missing.md': 456 },
    });
    expect(state.dirtyPaths).toEqual(['docs/a.md']);
    expect(state.pendingDeletions).toEqual(['docs/deleted.md']);
    expect(state.savedAtByPath).toEqual({ 'docs/a.md': 123 });
    expect(state.isDirty).toBe(true);
  });

  it('keeps a well-formed payload', () => {
    expect(normalizeWorkspace(valid)).toEqual({
      ...valid,
      isDirty: false,
      dirtyPaths: [],
      pendingDeletions: [],
      savedAtByPath: {},
    });
  });

  it('returns an empty slice for anything that is not an object', () => {
    expect(normalizeWorkspace(null)).toEqual({});
    expect(normalizeWorkspace('corrupt')).toEqual({});
    expect(normalizeWorkspace([1, 2, 3])).toEqual({});
  });

  it('drops malformed files and keeps sane ones', () => {
    const result = normalizeWorkspace({
      files: [
        { path: 'docs/a.md', name: 'a.md', content: '# A' },
        { path: 'docs/a.md', name: 'duplicate.md', content: 'dup' },
        { path: '   ', name: 'blank.md', content: '' },
        { name: 'no-path.md', content: '' },
        { path: 'docs/c.md' },
        null,
        'nope',
      ],
    });

    expect(result.files).toEqual([
      { path: 'docs/a.md', name: 'a.md', content: '# A' },
      { path: 'docs/c.md', name: 'c.md', content: '' },
    ]);
  });

  it('repairs a selection that points at a missing file', () => {
    const result = normalizeWorkspace({
      files: [{ path: 'docs/a.md', name: 'a.md', content: '' }],
      selectedPath: 'docs/deleted.md',
    });
    expect(result.selectedPath).toBe('docs/a.md');
  });

  it('filters composition paths and defaults them to every file', () => {
    const files = [
      { path: 'docs/a.md', name: 'a.md', content: '' },
      { path: 'docs/b.md', name: 'b.md', content: '' },
    ];
    expect(
      normalizeWorkspace({ files, compositionPaths: ['docs/a.md', 'docs/gone.md'] }).compositionPaths
    ).toEqual(['docs/a.md']);
    expect(normalizeWorkspace({ files }).compositionPaths).toEqual(['docs/a.md', 'docs/b.md']);
  });

  it('clamps the font size and rejects unknown theme/mode values', () => {
    expect(normalizeWorkspace({ fontSize: 500 }).fontSize).toBe(MAX_FONT_SIZE);
    expect(normalizeWorkspace({ fontSize: 1 }).fontSize).toBe(MIN_FONT_SIZE);
    expect(normalizeWorkspace({ fontSize: 16.6 }).fontSize).toBe(17);
    expect(normalizeWorkspace({ fontSize: Number.NaN }).fontSize).toBeUndefined();

    expect(normalizeWorkspace({ theme: 'neon' }).theme).toBeUndefined();
    expect(normalizeWorkspace({ editorMode: 'zen' }).editorMode).toBeUndefined();
  });

  it('drops non-boolean flags so defaults apply', () => {
    const result = normalizeWorkspace({ wordWrap: 'yes', autoSave: 1, showLineNumbers: null });
    expect(result.wordWrap).toBeUndefined();
    expect(result.autoSave).toBeUndefined();
    expect(result.showLineNumbers).toBeUndefined();
  });

  it('ignores a blank project name', () => {
    expect(normalizeWorkspace({ projectName: '   ' }).projectName).toBeUndefined();
  });

  it('treats a freshly loaded workspace as not dirty', () => {
    expect(normalizeWorkspace({ ...valid, isDirty: true }).isDirty).toBe(false);
  });
});
