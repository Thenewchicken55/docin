import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { isDesktop, saveWorkspace, useWorkspaceIO } from '../files/desktopWorkspace';

export type GitStatus = {
  is_repo: boolean;
  branch: string | null;
  detached: boolean;
  dirty: boolean;
  changes: string[];
  upstream: string | null;
  ahead: number;
  behind: number;
};

export type GitCommitResult = {
  hash: string | null;
  status: GitStatus;
};

type GitIO = {
  status: GitStatus | null;
  busy: boolean;
  error: string | null;
  notice: string | null;
};

export const useGit = create<GitIO>(() => ({
  status: null,
  busy: false,
  error: null,
  notice: null,
}));

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hasDesktopSession(): boolean {
  return isDesktop() && Boolean(useWorkspaceIO.getState().session);
}

export function resetGitState() {
  useGit.setState({ status: null, busy: false, error: null, notice: null });
}

export async function refreshGitStatus(): Promise<GitStatus | null> {
  if (!hasDesktopSession()) {
    resetGitState();
    return null;
  }
  if (useGit.getState().busy) return useGit.getState().status;
  useGit.setState({ busy: true, error: null });
  try {
    const status = await invoke<GitStatus>('git_status');
    useGit.setState({ status });
    return status;
  } catch (error) {
    useGit.setState({ error: `Could not read Git status: ${errorMessage(error)}` });
    return null;
  } finally {
    useGit.setState({ busy: false });
  }
}

export async function fetchGit(): Promise<boolean> {
  if (!isDesktop()) {
    useGit.setState({ error: 'Git integration is available only in the desktop app.' });
    return false;
  }
  if (!useWorkspaceIO.getState().session) {
    useGit.setState({ error: 'Open a workspace folder before fetching from Git.' });
    return false;
  }
  if (useGit.getState().busy) return false;
  useGit.setState({ busy: true, error: null, notice: null });
  try {
    const status = await invoke<GitStatus>('git_fetch');
    useGit.setState({ status, notice: 'Fetched the latest changes from the remote.' });
    return true;
  } catch (error) {
    useGit.setState({ error: `Could not fetch: ${errorMessage(error)}` });
    return false;
  } finally {
    useGit.setState({ busy: false });
  }
}

export async function commitGit(message: string): Promise<boolean> {
  if (!isDesktop()) {
    useGit.setState({ error: 'Git integration is available only in the desktop app.' });
    return false;
  }
  if (!useWorkspaceIO.getState().session) {
    useGit.setState({ error: 'Open a workspace folder before making a Git commit.' });
    return false;
  }
  const trimmed = message.trim();
  if (!trimmed) {
    useGit.setState({ error: 'Enter a commit message.' });
    return false;
  }
  if (useGit.getState().busy) return false;
  useGit.setState({ busy: true, error: null, notice: null });
  try {
    if (useWorkspaceStore.getState().isDirty) {
      const saved = await saveWorkspace();
      if (!saved || useWorkspaceStore.getState().isDirty) {
        throw new Error(useWorkspaceIO.getState().error ?? 'Save the workspace before committing, then try again.');
      }
    }
    const result = await invoke<GitCommitResult>('git_commit', { message: trimmed });
    useGit.setState({
      status: result.status,
      notice: result.hash ? `Committed ${result.hash}.` : 'Commit created.',
    });
    return true;
  } catch (error) {
    useGit.setState({ error: `Could not commit: ${errorMessage(error)}` });
    return false;
  } finally {
    useGit.setState({ busy: false });
  }
}
