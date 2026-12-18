import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { useWorkspaceStore } from './store/workspaceStore';
import * as workspaceIO from './lib/files/desktopWorkspace';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('./hooks/useUnsupportedViewport', () => ({
  useUnsupportedViewport: () => false,
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  const getBounds = HTMLElement.prototype.getBoundingClientRect;
  // Zero-sized jsdom separators otherwise intercept every pointerdown at (0, 0).
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute('data-separator') ? new DOMRect(220, 36, 4, 700) : getBounds.call(this);
  });
  useWorkspaceStore.getState().reset();
  workspaceIO.resetWorkspaceDestination();
  workspaceIO.useWorkspaceIO.setState({ session: null, busy: false, error: null });
});

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('App', () => {
  it('restores the sidebar from the reveal button after hiding it in the View menu', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByRole('button', { name: 'Delete architecture.md' })).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'View' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: /Hide Sidebar/ }));
    expect(screen.queryByRole('button', { name: 'Delete architecture.md' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show sidebar' }));
    expect(screen.getByRole('button', { name: 'Delete architecture.md' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show sidebar' })).not.toBeInTheDocument();
  });

  it('resumes auto-save after an occupied IO operation without retrying a reported error', async () => {
    vi.useFakeTimers();
    const save = vi.spyOn(workspaceIO, 'saveWorkspace').mockResolvedValue(true);
    const path = useWorkspaceStore.getState().files[0].path;
    useWorkspaceStore.getState().updateFileContent(path, '# Waiting to save');
    workspaceIO.useWorkspaceIO.setState({ busy: true });
    render(<App />);
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(save).not.toHaveBeenCalled();
    act(() => workspaceIO.useWorkspaceIO.setState({ busy: false }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(save).toHaveBeenCalledOnce();
    act(() => workspaceIO.useWorkspaceIO.setState({ error: 'External edits detected' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
    expect(save).toHaveBeenCalledOnce();
  });

  it('cancels a native folder switch without opening a picker or changing documents', async () => {
    vi.spyOn(workspaceIO, 'isDesktop').mockReturnValue(true);
    const open = vi.spyOn(workspaceIO, 'openDesktopWorkspace').mockResolvedValue(false);
    const before = useWorkspaceStore.getState().files;
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    await user.click(screen.getByRole('menuitem', { name: 'Open Workspace Folder...' }));
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(open).not.toHaveBeenCalled();
    expect(useWorkspaceStore.getState().files).toBe(before);
  });

  it('refuses a native folder switch when saving fails', async () => {
    vi.spyOn(workspaceIO, 'isDesktop').mockReturnValue(true);
    const open = vi.spyOn(workspaceIO, 'openDesktopWorkspace').mockResolvedValue(false);
    vi.spyOn(workspaceIO, 'saveWorkspace').mockResolvedValue(false);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    await user.click(screen.getByRole('menuitem', { name: 'Open Workspace Folder...' }));
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(open).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a failed create open, then creates the corrected filename', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    await user.click(screen.getByRole('menuitem', { name: /New File/ }));
    const input = screen.getByRole('textbox', { name: /File name/ });
    await user.type(input, 'intro.md');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByRole('alert')).toHaveTextContent('already exists');
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(useWorkspaceStore.getState().files).toHaveLength(2);
    await user.clear(input);
    await user.type(input, 'corrected.md{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useWorkspaceStore.getState().selectedPath).toBe('docs/corrected.md');
  });

  it('cancels sidebar deletion and confirms the requested file rather than the active one', async () => {
    const user = userEvent.setup();
    render(<App />);
    const target = screen.getByRole('button', { name: 'Delete architecture.md' });
    await user.click(target);
    expect(screen.getByRole('dialog')).toHaveTextContent('docs/architecture.md');
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(useWorkspaceStore.getState().files).toHaveLength(2);
    await user.click(target);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(useWorkspaceStore.getState().files.map(file => file.path)).toEqual(['docs/intro.md']);
    expect(useWorkspaceStore.getState().compositionPaths).toEqual(['docs/intro.md']);
    expect(useWorkspaceStore.getState().selectedPath).toBe('docs/intro.md');
  });

  it('keeps the original menu delete target if selection changes while confirming', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete File' }));
    act(() => useWorkspaceStore.getState().setSelectedPath('docs/architecture.md'));
    expect(screen.getByRole('dialog')).toHaveTextContent('docs/intro.md');
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(useWorkspaceStore.getState().files.map(file => file.path)).toEqual(['docs/architecture.md']);
    expect(useWorkspaceStore.getState().selectedPath).toBe('docs/architecture.md');
  });

  it('dismisses an obsolete confirmation after replacing the workspace at the same path', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Delete intro.md' }));
    act(() => useWorkspaceStore.getState().replaceWorkspace([
      { path: 'docs/intro.md', name: 'intro.md', content: '# Replacement' },
    ], 'docs/intro.md'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useWorkspaceStore.getState().files[0].content).toBe('# Replacement');
  });

  it('opens the command palette from the Insert menu', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('menuitem', { name: 'Insert' }));
    await user.click(screen.getByRole('menuitem', { name: /Command Palette/ }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Switch to Split Mode/)).toBeInTheDocument();
  });
});
