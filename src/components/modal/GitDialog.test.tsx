import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { invoke } from '@tauri-apps/api/core';
import { GitDialog } from './GitDialog';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { resetWorkspaceDestination, useWorkspaceIO } from '../../lib/files/desktopWorkspace';
import { resetGitState, type GitStatus } from '../../lib/git/desktopGit';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const dirtyStatus: GitStatus = {
  is_repo: true,
  branch: 'main',
  detached: false,
  dirty: true,
  changes: ['M docs/intro.md', '?? docs/new.md'],
  upstream: 'origin/main',
  ahead: 2,
  behind: 1,
};

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
  useWorkspaceStore.getState().reset();
  resetWorkspaceDestination();
  resetGitState();
  useWorkspaceIO.setState({ session: { token: 'root', name: 'Docs' }, busy: false, error: null });
});

afterEach(() => {
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  vi.restoreAllMocks();
});

describe('GitDialog', () => {
  it('shows repository status and supports fetch and commit', async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === 'git_status' || command === 'git_fetch') return dirtyStatus;
      if (command === 'git_commit') {
        return { hash: 'abc1234', status: { ...dirtyStatus, dirty: false, changes: [], ahead: 3 } };
      }
      throw new Error(`Unexpected command ${command}`);
    });

    render(<GitDialog open onOpenChange={vi.fn()} />);
    expect(await screen.findByText(/Branch: main/)).toBeInTheDocument();
    expect(screen.getByText(/ahead 2 behind 1/)).toBeInTheDocument();
    expect(screen.getByText('M docs/intro.md')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fetch' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Fetch' }));
    expect(await screen.findByText('Fetched the latest changes from the remote.')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('git_fetch');

    const commitButton = screen.getByRole('button', { name: 'Commit changes' });
    expect(commitButton).toBeDisabled();
    await user.type(screen.getByLabelText('Commit message'), 'Update docs');
    expect(commitButton).toBeEnabled();
    await user.click(commitButton);

    expect(await screen.findByText('Committed abc1234.')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('git_commit', { message: 'Update docs' });
    expect(await screen.findByText('No uncommitted changes in the workspace folder.')).toBeInTheDocument();
  });

  it('explains when the workspace folder is not a Git repository', async () => {
    vi.mocked(invoke).mockResolvedValue({
      is_repo: false,
      branch: null,
      detached: false,
      dirty: false,
      changes: [],
      upstream: null,
      ahead: 0,
      behind: 0,
    });
    render(<GitDialog open onOpenChange={vi.fn()} />);
    expect(await screen.findByText(/not inside a Git repository/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fetch' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Commit changes' })).toBeDisabled();
  });

  it('asks for an open workspace folder when no desktop session exists', () => {
    useWorkspaceIO.setState({ session: null });
    render(<GitDialog open onOpenChange={vi.fn()} />);
    expect(screen.getByText('Open a workspace folder before using Git.')).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('shows Git command errors', async () => {
    vi.mocked(invoke).mockRejectedValue('fatal: not a git repository');
    render(<GitDialog open onOpenChange={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not read Git status/);
  });
});
