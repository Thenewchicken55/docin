import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { openDesktopWorkspace, projectEntries, resetWorkspaceDestination, saveWorkspace, useWorkspaceIO } from './desktopWorkspace';
import * as browserIO from './browserWorkspace';
import * as transfer from '../project/webTransfer';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
  useWorkspaceStore.getState().reset();
  resetWorkspaceDestination();
  useWorkspaceIO.setState({ session: null, busy: false, error: null });
});

afterEach(() => {
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  vi.restoreAllMocks();
});

describe('browser workspace coordinator', () => {
  beforeEach(() => {
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
    const state = useWorkspaceStore.getState();
    state.updateFileContent(state.files[0].path, '# Unsaved snapshot');
    vi.spyOn(browserIO, 'saveBrowserWorkspace').mockResolvedValue({ status: 'written', name: 'Chosen project' });
    vi.spyOn(transfer, 'downloadProjectZip').mockImplementation(() => {});
  });

  it('keeps recovery-only autosave separate from manual whole-project saves', async () => {
    expect(await saveWorkspace({ automatic: true })).toBe(false);
    expect(browserIO.saveBrowserWorkspace).not.toHaveBeenCalled();
    expect(transfer.downloadProjectZip).not.toHaveBeenCalled();
    expect(useWorkspaceStore.getState().isDirty).toBe(true);
    expect(await saveWorkspace()).toBe(true);
    expect(browserIO.saveBrowserWorkspace).toHaveBeenCalledWith(
      expect.arrayContaining(useWorkspaceStore.getState().files.map(file => ({ path: file.path, text: file.content }))),
      [], useWorkspaceStore.getState().workspaceRevision, {},
    );
    expect(useWorkspaceIO.getState().browserFolder).toBe('Chosen project');
    expect(useWorkspaceStore.getState().isDirty).toBe(false);
    await saveWorkspace({ automatic: true });
    expect(browserIO.saveBrowserWorkspace).toHaveBeenLastCalledWith(expect.any(Array), [], expect.any(Number), { automatic: true });
  });

  it('reports a ZIP handoff without acknowledging files or pending deletions', async () => {
    const state = useWorkspaceStore.getState();
    state.deleteFile(state.files[1].path);
    vi.mocked(browserIO.saveBrowserWorkspace).mockResolvedValue({ status: 'unsupported' });
    expect(await saveWorkspace()).toBe(false);
    expect(transfer.downloadProjectZip).toHaveBeenCalledOnce();
    expect(useWorkspaceIO.getState().notice).toContain('ZIP download started');
    expect(useWorkspaceStore.getState().isDirty).toBe(true);
    expect(useWorkspaceStore.getState().pendingDeletions).toHaveLength(1);
  });

  it('requires explicit folder confirmation and preserves edits after cancellation', async () => {
    vi.mocked(browserIO.saveBrowserWorkspace).mockResolvedValue({ status: 'confirm', name: 'Existing project' });
    expect(await saveWorkspace()).toBe(false);
    expect(useWorkspaceIO.getState().overwriteFolder).toBe('Existing project');
    expect(useWorkspaceStore.getState().isDirty).toBe(true);
    vi.mocked(browserIO.saveBrowserWorkspace).mockResolvedValue({ status: 'cancelled' });
    expect(await saveWorkspace()).toBe(false);
    expect(useWorkspaceStore.getState().isDirty).toBe(true);
    expect(useWorkspaceIO.getState().browserFolder).toBeNull();
  });

  it('acknowledges only the written snapshot and rejects workspace-replacement races', async () => {
    let finish!: (value: browserIO.BrowserSaveResult) => void;
    vi.mocked(browserIO.saveBrowserWorkspace).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const path = useWorkspaceStore.getState().files[0].path;
    const saving = saveWorkspace();
    useWorkspaceStore.getState().updateFileContent(path, '# Newer edit');
    finish({ status: 'written', name: 'Chosen project' });
    expect(await saving).toBe(true);
    expect(useWorkspaceStore.getState().dirtyPaths).toContain(path);
    const oldSaving = saveWorkspace();
    useWorkspaceStore.getState().replaceWorkspace([{ path, name: 'intro.md', content: '# New workspace' }], path);
    useWorkspaceStore.getState().updateFileContent(path, '# Keep dirty');
    finish({ status: 'written', name: 'Old destination' });
    expect(await oldSaving).toBe(false);
    expect(useWorkspaceStore.getState().isDirty).toBe(true);
    expect(useWorkspaceIO.getState().browserFolder).toBeNull();
  });

  it('serializes only project settings, never duplicated workspace contents or runtime fields', () => {
    const metadata = JSON.parse(projectEntries().find(entry => entry.path === 'project.json')!.text!);
    expect(Object.keys(metadata.settings).sort()).toEqual(
      ['autoSave', 'editorMode', 'fontSize', 'showLineNumbers', 'theme', 'wordWrap'],
    );
    expect(JSON.stringify(metadata)).not.toContain('# Unsaved snapshot');
  });
});

describe('desktop workspace', () => {
  it('keeps every native document even when the metadata roster is stale', async () => {
    vi.mocked(invoke).mockResolvedValue({
      token: 'chosen-root',
      name: 'Handbook',
      entries: [
        { path: 'project.json', text: JSON.stringify({ schemaVersion: 1, app: 'docin', files: [{ path: 'docs/missing.md' }] }) },
        { path: 'docs/nested/kept.md', text: '# Do not lose this' },
      ],
    });
    expect(await openDesktopWorkspace()).toBe(true);
    expect(useWorkspaceStore.getState().files).toEqual([
      { path: 'docs/nested/kept.md', name: 'kept.md', content: '# Do not lose this' },
    ]);
    expect(useWorkspaceIO.getState().session?.token).toBe('chosen-root');
    expect(invoke).toHaveBeenCalledWith('open_workspace_folder');
  });

  it('opens a metadata-free empty native docs folder', async () => {
    vi.mocked(invoke).mockResolvedValue({ token: 'empty', name: 'Empty folder', entries: [] });
    expect(await openDesktopWorkspace()).toBe(true);
    expect(useWorkspaceStore.getState().files).toEqual([]);
    expect(useWorkspaceStore.getState().selectedPath).toBeNull();
    expect(useWorkspaceStore.getState().projectName).toBe('Empty folder');
  });

  it('leaves the workspace and session unchanged when opening is cancelled', async () => {
    const before = useWorkspaceStore.getState();
    vi.mocked(invoke).mockResolvedValue(null);
    expect(await openDesktopWorkspace()).toBe(false);
    expect(useWorkspaceStore.getState()).toBe(before);
    expect(useWorkspaceIO.getState().session).toBeNull();
    expect(useWorkspaceIO.getState().error).toBeNull();
  });

  it('does not clear dirty files after a native write failure', async () => {
    useWorkspaceIO.setState({ session: { token: 'root', name: 'Root' } });
    const path = useWorkspaceStore.getState().files[0].path;
    useWorkspaceStore.getState().updateFileContent(path, '# Keep unsaved');
    vi.mocked(invoke).mockRejectedValue('External changes detected');
    expect(await saveWorkspace()).toBe(false);
    expect(useWorkspaceStore.getState().dirtyPaths).toContain(path);
    expect(useWorkspaceIO.getState().error).toContain('External changes detected');
  });

  it('brings in external changes and retries the native save once', async () => {
    useWorkspaceIO.setState({ session: { token: 'root', name: 'Root' } });
    const [externalPath, localPath] = useWorkspaceStore.getState().files;
    useWorkspaceStore.getState().updateFileContent(localPath.path, '# Local edit');
    vi.mocked(invoke)
      .mockRejectedValueOnce(`External change detected: ${externalPath.path}`)
      .mockResolvedValueOnce({
        token: 'root', name: 'Root',
        entries: [
          { path: 'project.json', text: JSON.stringify({ app: 'docin', schemaVersion: 1, files: [{ path: externalPath.path }, { path: localPath.path }] }) },
          { path: externalPath.path, text: '# External change' },
          { path: localPath.path, text: localPath.content },
        ],
      })
      .mockResolvedValueOnce(undefined);
    expect(await saveWorkspace()).toBe(true);
    const store = useWorkspaceStore.getState();
    expect(store.files.find(file => file.path === externalPath.path)?.content).toBe('# External change');
    expect(store.files.find(file => file.path === localPath.path)?.content).toBe('# Local edit');
    expect(store.isDirty).toBe(false);
    expect(useWorkspaceIO.getState().error).toBeNull();
    const calls = vi.mocked(invoke).mock.calls;
    expect(calls.map(call => call[0])).toEqual(['save_workspace', 'reload_workspace', 'save_workspace']);
    const retry = calls[2][1] as { entries: { path: string; text?: string }[] };
    expect(retry.entries.find(entry => entry.path === externalPath.path)?.text).toBe('# External change');
    expect(retry.entries.find(entry => entry.path === localPath.path)?.text).toBe('# Local edit');
  });

  it('keeps newer edits dirty when an earlier snapshot finishes writing', async () => {
    useWorkspaceIO.setState({ session: { token: 'root', name: 'Root' } });
    const path = useWorkspaceStore.getState().files[0].path;
    useWorkspaceStore.getState().updateFileContent(path, '# Saving snapshot');
    let finish: () => void = () => { throw new Error('Save has not started'); };
    vi.mocked(invoke).mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
    const saving = saveWorkspace();
    useWorkspaceStore.getState().updateFileContent(path, '# Newer edit');
    finish();
    expect(await saving).toBe(true);
    expect(useWorkspaceStore.getState().dirtyPaths).toContain(path);
    expect(useWorkspaceStore.getState().files[0].content).toBe('# Newer edit');
  });

  it('does not acknowledge another workspace after an in-flight save', async () => {
    useWorkspaceIO.setState({ session: { token: 'root', name: 'Root' } });
    let finish: () => void = () => { throw new Error('Save has not started'); };
    vi.mocked(invoke).mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
    const saving = saveWorkspace();
    useWorkspaceStore.getState().replaceWorkspace([{ path: 'docs/new.md', name: 'new.md', content: '# New' }], 'docs/new.md');
    useWorkspaceStore.getState().updateFileContent('docs/new.md', '# Not saved');
    finish();
    expect(await saving).toBe(false);
    expect(useWorkspaceStore.getState().dirtyPaths).toEqual(['docs/new.md']);
    expect(useWorkspaceIO.getState().session).toBeNull();
  });
});
