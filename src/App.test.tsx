import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { useWorkspaceStore } from './store/workspaceStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('./hooks/useUnsupportedViewport', () => ({
  useUnsupportedViewport: () => false,
}));

beforeEach(() => {
  useWorkspaceStore.getState().reset();
});

describe('App', () => {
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
