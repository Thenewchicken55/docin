import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { openDesktopWorkspace, saveWorkspace, useWorkspaceIO } from './desktopWorkspace';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
  useWorkspaceStore.getState().reset();
  useWorkspaceIO.setState({ session: null, busy: false, error: null });
});

afterEach(() => {
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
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
