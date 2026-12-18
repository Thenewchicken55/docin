import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { resetWorkspaceDestination, useWorkspaceIO } from '../files/desktopWorkspace';
import { commitGit, fetchGit, refreshGitStatus, resetGitState, useGit, type GitStatus } from './desktopGit';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const dirtyStatus: GitStatus = {
  is_repo: true,
  branch: 'main',
  detached: false,
  dirty: true,
  changes: ['M docs/intro.md'],
  upstream: 'origin/main',
  ahead: 1,
  behind: 0,
};

const cleanStatus: GitStatus = {
  ...dirtyStatus,
  dirty: false,
  changes: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
  useWorkspaceStore.getState().reset();
  resetWorkspaceDestination();
  resetGitState();
  useWorkspaceIO.setState({ session: { token: 'root-token', name: 'Docs' }, busy: false, error: null });
});

afterEach(() => {
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  vi.restoreAllMocks();
});

describe('desktop Git integration', () => {
  it('does not expose Git operations in the browser', async () => {
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
    expect(await refreshGitStatus()).toBeNull();
    expect(await fetchGit()).toBe(false);
    expect(await commitGit('Update docs')).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
    expect(useGit.getState().error).toContain('desktop app');
  });

  it('requires an open desktop workspace session', async () => {
    useWorkspaceIO.setState({ session: null });
    expect(await refreshGitStatus()).toBeNull();
    expect(await fetchGit()).toBe(false);
    expect(await commitGit('Update docs')).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('reads repository status through the scoped native command', async () => {
    vi.mocked(invoke).mockResolvedValue(dirtyStatus);
    expect(await refreshGitStatus()).toEqual(dirtyStatus);
    expect(invoke).toHaveBeenCalledWith('git_status');
    expect(useGit.getState().status).toEqual(dirtyStatus);
    expect(useGit.getState().error).toBeNull();
  });

  it('surfaces Git status errors', async () => {
    vi.mocked(invoke).mockRejectedValue('Git is not installed or not on PATH.');
    expect(await refreshGitStatus()).toBeNull();
    expect(useGit.getState().error).toContain('Could not read Git status');
    expect(useGit.getState().error).toContain('Git is not installed');
  });

  it('fetches from the remote and updates status', async () => {
    vi.mocked(invoke).mockResolvedValue(cleanStatus);
    expect(await fetchGit()).toBe(true);
    expect(invoke).toHaveBeenCalledWith('git_fetch');
    expect(useGit.getState().status).toEqual(cleanStatus);
    expect(useGit.getState().notice).toContain('Fetched');
  });

  it('reports fetch failures without clearing the current status', async () => {
    useGit.setState({ status: dirtyStatus });
    vi.mocked(invoke).mockRejectedValue('No remote repository specified.');
    expect(await fetchGit()).toBe(false);
    expect(useGit.getState().status).toEqual(dirtyStatus);
    expect(useGit.getState().error).toContain('Could not fetch');
  });

  it('rejects empty commit messages before calling Git', async () => {
    expect(await commitGit('   ')).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
    expect(useGit.getState().error).toBe('Enter a commit message.');
  });

  it('commits the trimmed message and reports the commit hash', async () => {
    vi.mocked(invoke).mockResolvedValue({ hash: 'abc1234', status: cleanStatus });
    expect(await commitGit('  Update docs  ')).toBe(true);
    expect(invoke).toHaveBeenCalledWith('git_commit', { message: 'Update docs' });
    expect(useGit.getState().status).toEqual(cleanStatus);
    expect(useGit.getState().notice).toBe('Committed abc1234.');
  });

  it('saves unsaved workspace edits before invoking Git commit', async () => {
    const path = useWorkspaceStore.getState().files[0].path;
    useWorkspaceStore.getState().updateFileContent(path, '# Updated before commit');
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === 'save_workspace') return undefined;
      if (command === 'git_commit') return { hash: 'def5678', status: cleanStatus };
      throw new Error(`Unexpected command ${command}`);
    });

    expect(await commitGit('Save and commit')).toBe(true);
    expect(vi.mocked(invoke).mock.calls.map(call => call[0])).toEqual(['save_workspace', 'git_commit']);
    expect(invoke).toHaveBeenLastCalledWith('git_commit', { message: 'Save and commit' });
    expect(useWorkspaceStore.getState().isDirty).toBe(false);
  });

  it('does not commit when the workspace save fails', async () => {
    const path = useWorkspaceStore.getState().files[0].path;
    useWorkspaceStore.getState().updateFileContent(path, '# Never committed');
    vi.mocked(invoke).mockRejectedValue('External change detected');
    expect(await commitGit('Should not commit')).toBe(false);
    expect(vi.mocked(invoke).mock.calls.map(call => call[0])).toEqual(['save_workspace']);
    expect(useGit.getState().error).toContain('Could not commit');
  });
});
