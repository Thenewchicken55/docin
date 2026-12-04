import { describe, expect, it, beforeEach } from 'vitest';
import { useWorkspaceStore } from './workspaceStore';

beforeEach(() => {
  useWorkspaceStore.getState().reset();
});

describe('workspaceStore', () => {
  it('keeps plain-text documents but never selects them for Markdown composition', () => {
    const files = [
      { path: 'docs/guide.md', name: 'guide.md', content: '# Guide' },
      { path: 'docs/raw.TXT', name: 'raw.TXT', content: '# Literal' },
    ];
    const state = useWorkspaceStore.getState();
    state.replaceWorkspace(files, files[1].path);
    expect(useWorkspaceStore.getState().files).toEqual(files);
    expect(useWorkspaceStore.getState().compositionPaths).toEqual([files[0].path]);
    state.setCompositionPaths([files[1].path, files[0].path, 'docs/missing.md']);
    state.toggleCompositionPath(files[1].path);
    expect(useWorkspaceStore.getState().compositionPaths).toEqual([files[0].path]);
    state.renameFile(files[0].path, 'guide.txt');
    expect(useWorkspaceStore.getState().compositionPaths).toEqual([]);
    expect(useWorkspaceStore.getState().files[0].content).toBe('# Guide');
  });

  it('marks only the requested file saved without clearing another file', () => {
    const [first, second] = useWorkspaceStore.getState().files;
    useWorkspaceStore.getState().updateFileContent(first.path, '# First edit');
    useWorkspaceStore.getState().updateFileContent(second.path, '# Second edit');
    useWorkspaceStore.getState().setSelectedPath(second.path);
    useWorkspaceStore.getState().markSaved();
    const state = useWorkspaceStore.getState();
    expect(state.dirtyPaths).toEqual([first.path]);
    expect(state.isDirty).toBe(true);
    expect(state.savedAtByPath[second.path]).toBeGreaterThan(0);
    expect(state.savedAtByPath[first.path]).toBeUndefined();
  });

  it('does not acknowledge edits or deletions that arrived during a save', () => {
    const before = useWorkspaceStore.getState();
    const [first, second] = before.files;
    before.updateFileContent(first.path, '# Snapshot');
    const snapshot = useWorkspaceStore.getState().files;
    before.updateFileContent(first.path, '# Newer edit');
    before.deleteFile(second.path);
    before.acknowledgeSaved(snapshot);
    expect(useWorkspaceStore.getState().dirtyPaths).toEqual([first.path]);
    expect(useWorkspaceStore.getState().pendingDeletions).toEqual([second.path]);
    expect(useWorkspaceStore.getState().isDirty).toBe(true);
  });

  it('has initial state with starter files', () => {
    const state = useWorkspaceStore.getState();
    expect(state.files.length).toBeGreaterThan(0);
    expect(state.selectedPath).toBeDefined();
    expect(state.editorMode).toBe('split');
    expect(state.theme).toBe('dark');
    expect(state.autoSave).toBe(true);
  });

  it('adds a new file', () => {
    const store = useWorkspaceStore.getState();
    store.addFile('test.md');
    const state = useWorkspaceStore.getState();
    expect(state.files.some((f) => f.name === 'test.md')).toBe(true);
    expect(state.selectedPath).toBe('docs/test.md');
  });

  it.each(['intro.md', './intro.md', 'docs/intro.md', ' docs\\intro.md '])(
    'rejects a conflicting create path %j without changing the workspace',
    (name) => {
      const before = useWorkspaceStore.getState();
      expect(before.addFile(name)).toEqual({
        ok: false,
        error: expect.stringContaining('already exists'),
      });
      expect(useWorkspaceStore.getState()).toBe(before);
    }
  );

  it.each(['', ' ', '../outside.md', 'nested/../outside.md', '/absolute.md', 'C:\\absolute.md', '\\\\server\\share.md', 'empty//name.md', 'unsupported.json'])(
    'rejects invalid create and rename paths %j without changing the workspace',
    (name) => {
      const before = useWorkspaceStore.getState();
      expect(before.addFile(name).ok).toBe(false);
      expect(before.renameFile(before.files[0].path, name).ok).toBe(false);
      expect(useWorkspaceStore.getState()).toBe(before);
    }
  );

  it('normalizes a nested create path and derives the filename from its basename', () => {
    expect(useWorkspaceStore.getState().addFile(' ./docs\\guides\\NOTES.MD ')).toEqual({ ok: true });
    const state = useWorkspaceStore.getState();
    expect(state.selectedPath).toBe('docs/guides/NOTES.MD');
    expect(state.files[state.files.length - 1]).toEqual({
      path: 'docs/guides/NOTES.MD',
      name: 'NOTES.MD',
      content: '',
    });
  });

  it('rejects a conflicting rename and a missing source without changing the workspace', () => {
    const before = useWorkspaceStore.getState();
    expect(before.renameFile(before.files[0].path, 'docs\\architecture.md')).toEqual({
      ok: false,
      error: expect.stringContaining('already exists'),
    });
    expect(before.renameFile('docs/missing.md', 'new.md')).toEqual({
      ok: false,
      error: expect.stringContaining('no longer exists'),
    });
    expect(useWorkspaceStore.getState()).toBe(before);
  });

  it('treats a normalized rename to the same path as a no-op', () => {
    const before = useWorkspaceStore.getState();
    expect(before.renameFile('docs/intro.md', ' ./docs\\intro.md ')).toEqual({ ok: true });
    expect(useWorkspaceStore.getState()).toBe(before);
  });

  it('preserves the folder, content and composition order when renaming a nested file', () => {
    const files = [
      { path: 'docs/nested/intro.md', name: 'intro.md', content: '# Keep this content' },
      { path: 'docs/other.md', name: 'other.md', content: '# Other' },
    ];
    useWorkspaceStore.getState().replaceWorkspace(files, files[0].path);
    useWorkspaceStore.getState().setCompositionPaths([files[1].path, files[0].path]);

    expect(useWorkspaceStore.getState().renameFile(files[0].path, ' renamed.markdown ')).toEqual({ ok: true });
    const state = useWorkspaceStore.getState();
    expect(state.files).toEqual([
      { ...files[0], path: 'docs/nested/renamed.markdown', name: 'renamed.markdown' },
      files[1],
    ]);
    expect(state.selectedPath).toBe('docs/nested/renamed.markdown');
    expect(state.compositionPaths).toEqual(['docs/other.md', 'docs/nested/renamed.markdown']);

    state.deleteFile('docs/nested/renamed.markdown');
    expect(useWorkspaceStore.getState().compositionPaths).toEqual(['docs/other.md']);
  });

  it('does not select an excluded file for composition when it is renamed', () => {
    const before = useWorkspaceStore.getState();
    before.setCompositionPaths([before.files[0].path]);
    before.renameFile(before.files[1].path, 'excluded.txt');
    expect(useWorkspaceStore.getState().compositionPaths).toEqual([before.files[0].path]);
  });

  it('renames a file', () => {
    const store = useWorkspaceStore.getState();
    const firstPath = store.files[0].path;
    store.renameFile(firstPath, 'renamed.md');
    const state = useWorkspaceStore.getState();
    expect(state.files[0]).toEqual({
      ...store.files[0],
      path: 'docs/renamed.md',
      name: 'renamed.md',
    });
    expect(state.selectedPath).toBe('docs/renamed.md');
    expect(state.files.slice(1)).toEqual(store.files.slice(1));
  });

  it('deletes a file', () => {
    const store = useWorkspaceStore.getState();
    const initialLength = store.files.length;
    const firstPath = store.files[0].path;
    store.deleteFile(firstPath);
    const state = useWorkspaceStore.getState();
    expect(state.files.length).toBe(initialLength - 1);
    expect(state.files.some((file) => file.path === firstPath)).toBe(false);
    expect(state.selectedPath).toBe(state.files[0].path);
  });

  it('preserves the active document when renaming or deleting another file', () => {
    const store = useWorkspaceStore.getState();
    const selected = store.files[0];
    store.renameFile(store.files[1].path, 'another-name.md');
    expect(useWorkspaceStore.getState().selectedPath).toBe(selected.path);
    store.deleteFile('docs/another-name.md');
    expect(useWorkspaceStore.getState().selectedPath).toBe(selected.path);
    expect(useWorkspaceStore.getState().files).toEqual([selected]);
  });

  it('clears selection when the last document is deleted', () => {
    const store = useWorkspaceStore.getState();
    store.replaceWorkspace([store.files[0]], store.files[0].path);
    store.deleteFile(store.files[0].path);
    expect(useWorkspaceStore.getState().files).toEqual([]);
    expect(useWorkspaceStore.getState().selectedPath).toBeNull();
    expect(useWorkspaceStore.getState().compositionPaths).toEqual([]);
  });

  it('updates file content', () => {
    const store = useWorkspaceStore.getState();
    const firstPath = store.files[0].path;
    store.updateFileContent(firstPath, '# Updated Content');
    const state = useWorkspaceStore.getState();
    const file = state.files.find((f) => f.path === firstPath);
    expect(file?.content).toBe('# Updated Content');
    expect(state.isDirty).toBe(true);
    expect(state.files.slice(1)).toEqual(store.files.slice(1));
    expect(state.selectedPath).toBe(store.selectedPath);
  });

  it('toggles editor mode', () => {
    const store = useWorkspaceStore.getState();
    store.setEditorMode('edit');
    expect(useWorkspaceStore.getState().editorMode).toBe('edit');
    store.setEditorMode('preview');
    expect(useWorkspaceStore.getState().editorMode).toBe('preview');
  });

  it('marks saved resets dirty state', () => {
    const store = useWorkspaceStore.getState();
    store.updateFileContent(store.files[0].path, 'changed');
    expect(useWorkspaceStore.getState().isDirty).toBe(true);
    expect(useWorkspaceStore.getState().lastSaved).toBeNull();
    const beforeSave = Date.now();
    store.markSaved();
    expect(useWorkspaceStore.getState().isDirty).toBe(false);
    expect(useWorkspaceStore.getState().lastSaved).toBeGreaterThanOrEqual(beforeSave);
    expect(useWorkspaceStore.getState().lastSaved).toBeLessThanOrEqual(Date.now());
  });

  it('toggles line numbers', () => {
    const store = useWorkspaceStore.getState();
    const initial = store.showLineNumbers;
    store.toggleLineNumbers();
    expect(useWorkspaceStore.getState().showLineNumbers).toBe(!initial);
  });

  it('toggles word wrap', () => {
    const store = useWorkspaceStore.getState();
    const initial = store.wordWrap;
    store.toggleWordWrap();
    expect(useWorkspaceStore.getState().wordWrap).toBe(!initial);
  });

  it('toggles auto-save', () => {
    const store = useWorkspaceStore.getState();
    const initial = store.autoSave;
    store.toggleAutoSave();
    expect(useWorkspaceStore.getState().autoSave).toBe(!initial);
  });

  it('sets font size within bounds', () => {
    const store = useWorkspaceStore.getState();
    store.setFontSize(20);
    expect(useWorkspaceStore.getState().fontSize).toBe(20);
  });

  it('defaults the project name and normalises empty names', () => {
    expect(useWorkspaceStore.getState().projectName).toBe('Untitled project');
    const store = useWorkspaceStore.getState();
    store.setProjectName('  Handbook  ');
    expect(useWorkspaceStore.getState().projectName).toBe('Handbook');
    store.setProjectName('   ');
    expect(useWorkspaceStore.getState().projectName).toBe('Untitled project');
  });

  it('replaces the workspace from an import', () => {
    const store = useWorkspaceStore.getState();
    store.replaceWorkspace(
      [{ path: 'docs/a.md', name: 'a.md', content: '# A' }],
      'docs/a.md',
      'Imported'
    );
    const state = useWorkspaceStore.getState();
    expect(state.files.map((file) => file.path)).toEqual(['docs/a.md']);
    expect(state.selectedPath).toBe('docs/a.md');
    expect(state.projectName).toBe('Imported');
    expect(state.compositionPaths).toEqual(['docs/a.md']);
    expect(state.isDirty).toBe(false);
  });

  it('merges imported files and renames collisions', () => {
    const store = useWorkspaceStore.getState();
    const existing = store.files[0];
    const result = store.mergeWorkspace([
      { path: existing.path, name: existing.name, content: '# Different' },
    ]);
    const state = useWorkspaceStore.getState();
    expect(result.added).toBe(1);
    expect(result.renamed).toHaveLength(1);
    expect(state.files.some((file) => file.path === result.renamed[0].to)).toBe(true);
    expect(state.files.find((file) => file.path === existing.path)?.content).toBe(existing.content);
  });

  it.each([null, 'docs/missing.md'])('repairs invalid import selection %s while retaining omitted preferences', (selection) => {
    const store = useWorkspaceStore.getState();
    const imported = [{ path: 'docs/new.md', name: 'new.md', content: '# Imported' }];
    store.setProjectName('Keep this name');
    store.setTheme('light');
    store.updateFileContent(store.files[0].path, '# Unsaved old content');
    store.replaceWorkspace(imported, selection, '   ');

    expect(useWorkspaceStore.getState()).toMatchObject({
      files: imported,
      selectedPath: imported[0].path,
      compositionPaths: [imported[0].path],
      projectName: 'Keep this name',
      theme: 'light',
      isDirty: false,
    });
  });

  it('clears stale selection and composition when replacing with an empty workspace', () => {
    useWorkspaceStore.getState().replaceWorkspace([], 'docs/missing.md');
    expect(useWorkspaceStore.getState()).toMatchObject({
      files: [],
      selectedPath: null,
      compositionPaths: [],
    });
  });

  it('resets to initial state', () => {
    const store = useWorkspaceStore.getState();
    store.addFile('extra.md');
    store.setFontSize(24);
    store.reset();
    const state = useWorkspaceStore.getState();
    expect(state.files.length).toBe(2);
    expect(state.fontSize).toBe(14);
  });
});

describe('image assets', () => {
  const png = { name: 'shot.png', mime: 'image/png', data: 'aGk=', size: 2 };

  it('adds an image under docs/images without selecting it for editing', () => {
    const result = useWorkspaceStore.getState().addImageAsset(png);
    expect(result).toEqual({ ok: true, path: 'docs/images/shot.png' });
    const file = useWorkspaceStore.getState().files.find(f => f.path === 'docs/images/shot.png');
    expect(file?.image).toEqual({ mime: 'image/png', data: 'aGk=' });
    expect(file?.content).toBe('');
    expect(useWorkspaceStore.getState().compositionPaths).not.toContain('docs/images/shot.png');
    expect(useWorkspaceStore.getState().isDirty).toBe(true);
  });

  it('dedupes upload names and rejects unsupported types', () => {
    useWorkspaceStore.getState().addImageAsset(png);
    expect(useWorkspaceStore.getState().addImageAsset(png)).toEqual({ ok: true, path: 'docs/images/shot-2.png' });
    expect(useWorkspaceStore.getState().addImageAsset({ name: 'x.bmp', mime: 'image/bmp', data: 'eA==', size: 1 }).ok).toBe(false);
  });

  it('rewrites markdown references when an image is renamed', () => {
    const state = useWorkspaceStore.getState();
    state.replaceWorkspace([
      { path: 'docs/intro.md', name: 'intro.md', content: '![A](images/a.png)\n\n![B](https://x.test/b.png)' },
      { path: 'docs/images/a.png', name: 'a.png', content: '', image: { mime: 'image/png', data: 'aGk=' } },
    ], 'docs/intro.md');
    expect(state.renameFile('docs/images/a.png', 'renamed.png')).toEqual({ ok: true });
    const intro = useWorkspaceStore.getState().files.find(f => f.path === 'docs/intro.md');
    expect(intro?.content).toBe('![A](images/renamed.png)\n\n![B](https://x.test/b.png)');
    expect(useWorkspaceStore.getState().files.some(f => f.path === 'docs/images/renamed.png')).toBe(true);
  });

  it('fixes relative image sources when a document moves directories', () => {
    const state = useWorkspaceStore.getState();
    state.replaceWorkspace([
      { path: 'docs/guide/intro.md', name: 'intro.md', content: '![A](images/a.png)' },
      { path: 'docs/guide/images/a.png', name: 'a.png', content: '', image: { mime: 'image/png', data: 'aGk=' } },
    ], 'docs/guide/intro.md');
    expect(state.renameFile('docs/guide/intro.md', 'renamed/intro.md')).toEqual({ ok: true });
    // Deeper-directory rename keeps pointing at the same asset.
    expect(useWorkspaceStore.getState().files.find(f => f.path === 'docs/guide/renamed/intro.md')?.content).toBe('![A](../images/a.png)');

    expect(useWorkspaceStore.getState().renameFile('docs/guide/renamed/intro.md', 'docs/intro.md')).toEqual({ ok: true });
    const moved = useWorkspaceStore.getState().files.find(f => f.path === 'docs/intro.md');
    expect(moved?.content).toBe('![A](guide/images/a.png)');
  });

  it('does not mark an unchanged image as dirty after acknowledgeSaved', () => {
    const state = useWorkspaceStore.getState();
    state.replaceWorkspace([
      { path: 'docs/images/a.png', name: 'a.png', content: '', image: { mime: 'image/png', data: 'aGk=' } },
      { path: 'docs/intro.md', name: 'intro.md', content: '# Hi' },
    ], 'docs/intro.md');
    const snapshot = useWorkspaceStore.getState().files;
    useWorkspaceStore.getState().acknowledgeSaved(snapshot);
    expect(useWorkspaceStore.getState().isDirty).toBe(false);

    useWorkspaceStore.getState().addImageAsset(png);
    const during = useWorkspaceStore.getState().files;
    // Simulate the image bytes changing after the save snapshot was taken.
    useWorkspaceStore.setState(state => ({
      files: state.files.map(f => f.path === 'docs/images/shot.png'
        ? { ...f, image: { mime: 'image/png', data: 'aGk2' } }
        : f),
    }));
    useWorkspaceStore.getState().acknowledgeSaved(during);
    expect(useWorkspaceStore.getState().dirtyPaths).toContain('docs/images/shot.png');
  });
});
