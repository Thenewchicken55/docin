import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { StatusBar } from './StatusBar';
import { useWorkspaceStore } from '../store/workspaceStore';
import { resetWorkspaceDestination, useWorkspaceIO } from '../lib/files/desktopWorkspace';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

beforeEach(() => {
  useWorkspaceStore.getState().reset();
  resetWorkspaceDestination();
});

describe('StatusBar', () => {
  it('labels text documents accurately without claiming they have a Markdown preview', () => {
    const text = { path: 'docs/raw.TXT', name: 'raw.TXT', content: '# Literal' };
    useWorkspaceStore.getState().replaceWorkspace([text], text.path);
    useWorkspaceStore.getState().setEditorMode('preview');
    render(<StatusBar />);
    expect(screen.getByText('Plain text')).toBeInTheDocument();
    expect(screen.getByText('edit')).toBeInTheDocument();
    expect(screen.queryByText('Markdown')).not.toBeInTheDocument();
  });

  it('shows a saved selected file without hiding another file or pending deletion', () => {
    const state = useWorkspaceStore.getState();
    state.updateFileContent(state.files[0].path, '# Unsaved elsewhere');
    state.setSelectedPath(state.files[1].path);
    useWorkspaceIO.setState({ browserFolder: 'Project' });
    const { rerender } = render(<StatusBar />);
    expect(screen.getByText('Saved')).toBeInTheDocument();
    expect(screen.getByText('1 other unsaved')).toBeInTheDocument();
    act(() => state.deleteFile(state.files[0].path));
    rerender(<StatusBar />);
    expect(screen.getByText('1 pending removals')).toBeInTheDocument();
  });

  it('shows selected file name', () => {
    render(<StatusBar />);
    expect(screen.getByText('intro.md')).toBeInTheDocument();
  });

  it('shows word count', () => {
    render(<StatusBar />);
    const wordCount = screen.getByText(/words/);
    expect(wordCount).toBeInTheDocument();
    const text = wordCount.textContent ?? '';
    const count = parseInt(text, 10);
    expect(count).toBeGreaterThan(0);
  });

  it('shows character count', () => {
    render(<StatusBar />);
    const charCount = screen.getByText(/chars/);
    expect(charCount).toBeInTheDocument();
    const text = charCount.textContent ?? '';
    const count = parseInt(text, 10);
    expect(count).toBeGreaterThan(0);
  });

  it('shows editor mode', () => {
    render(<StatusBar />);
    expect(screen.getByText('split')).toBeInTheDocument();
  });

  it('shows dirty state when file is modified', () => {
    const store = useWorkspaceStore.getState();
    store.updateFileContent(store.files[0].path, 'modified content');
    render(<StatusBar />);
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  it('does not call browser recovery a saved folder', () => {
    render(<StatusBar />);
    expect(screen.getByText('Recovery only')).toBeInTheDocument();
  });

  it('shows no file when none selected', () => {
    useWorkspaceStore.getState().setSelectedPath(null);
    render(<StatusBar />);
    expect(screen.getByText('No file')).toBeInTheDocument();
  });
});
