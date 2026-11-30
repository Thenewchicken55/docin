import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorView } from '@codemirror/view';
import { undo, undoDepth } from '@codemirror/commands';
import { MarkdownEditor } from './MarkdownEditor';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DocumentFile } from '../../types/workspace';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockFile: DocumentFile = {
  path: 'docs/test.md',
  name: 'test.md',
  content: '# Hello World\n\nThis is a test file.',
};

beforeEach(() => {
  useWorkspaceStore.getState().reset();
  useWorkspaceStore.setState({ files: [mockFile], selectedPath: mockFile.path });
});

function getEditor(container: HTMLElement) {
  const element = container.querySelector<HTMLDivElement>('.cm-editor');
  const view = element && EditorView.findFromDOM(element);
  if (!view) throw new Error('CodeMirror editor is not mounted.');
  return view;
}

function StoreEditor() {
  const file = useWorkspaceStore((state) =>
    state.files.find((entry) => entry.path === state.selectedPath) ?? null
  );
  return <MarkdownEditor file={file} />;
}

describe('MarkdownEditor', () => {
  it('renders empty state when no file selected', () => {
    render(<MarkdownEditor file={null} />);
    expect(screen.getByText('No file selected')).toBeInTheDocument();
    expect(screen.getByText(/Select a file from the sidebar/)).toBeInTheDocument();
  });

  it('renders CodeMirror editor when file is provided', () => {
    const { container } = render(<MarkdownEditor file={mockFile} />);
    const cmEditor = container.querySelector('.cm-editor');
    expect(cmEditor).toBeInTheDocument();
  });

  it('shows file name in footer', () => {
    render(<MarkdownEditor file={mockFile} />);
    expect(screen.getByText('test.md')).toBeInTheDocument();
  });

  it('shows mode toggle buttons', () => {
    render(<MarkdownEditor file={mockFile} />);
    expect(screen.getByRole('button', { name: /edit/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /split/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /preview/i })).toBeInTheDocument();
  });

  it('shows correct mode as active', () => {
    useWorkspaceStore.getState().setEditorMode('edit');
    const { rerender } = render(<MarkdownEditor file={mockFile} />);
    const editBtn = screen.getByRole('button', { name: /edit/i });
    expect(editBtn.className).toContain('active');

    useWorkspaceStore.getState().setEditorMode('preview');
    rerender(<MarkdownEditor file={mockFile} />);
    const previewBtn = screen.getByRole('button', { name: /preview/i });
    expect(previewBtn.className).toContain('active');
  });

  it('mode toggle buttons update store on click', async () => {
    const user = userEvent.setup();
    render(<MarkdownEditor file={mockFile} />);

    await user.click(screen.getByRole('button', { name: /edit/i }));
    expect(useWorkspaceStore.getState().editorMode).toBe('edit');

    await user.click(screen.getByRole('button', { name: /preview/i }));
    expect(useWorkspaceStore.getState().editorMode).toBe('preview');

    await user.click(screen.getByRole('button', { name: /split/i }));
    expect(useWorkspaceStore.getState().editorMode).toBe('split');
  });

  it('keeps the editor mounted when returning from preview', async () => {
    const user = userEvent.setup();
    const { container } = render(<StoreEditor />);
    const view = getEditor(container);
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: '\nBefore preview' } });
    });

    await user.click(screen.getByRole('button', { name: /preview/i }));
    await user.click(screen.getByRole('button', { name: /edit/i }));

    expect(getEditor(container)).toBe(view);
    expect(view.state.doc.toString()).toContain('Before preview');
    act(() => { undo(view); });
    expect(view.state.doc.toString()).toBe(mockFile.content);
  });

  it('mounts the source editor even when the initial mode is preview', async () => {
    useWorkspaceStore.getState().setEditorMode('preview');
    const user = userEvent.setup();
    const { container } = render(<MarkdownEditor file={mockFile} />);

    await user.click(screen.getByRole('button', { name: /split/i }));

    expect(getEditor(container).state.doc.toString()).toBe(mockFile.content);
  });

  it('replaces external content at the same path without echoing a user edit or retaining old undo', () => {
    const { container, rerender } = render(<MarkdownEditor file={mockFile} />);
    const view = getEditor(container);
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: '\nOld edits' } });
      useWorkspaceStore.setState({ isDirty: false });
    });
    expect(undoDepth(view.state)).toBeGreaterThan(0);

    rerender(<MarkdownEditor file={{ ...mockFile, content: '# Imported replacement' }} />);

    expect(getEditor(container)).toBe(view);
    expect(view.state.doc.toString()).toBe('# Imported replacement');
    expect(undoDepth(view.state)).toBe(0);
    expect(useWorkspaceStore.getState().isDirty).toBe(false);
  });

  it.each(['', '# Identical current content'])('clears old undo when an imported workspace has identical path, content and name: %j', (importedContent) => {
    const { container } = render(<StoreEditor />);
    const previous = getEditor(container);
    act(() => {
      previous.dispatch({
        changes: { from: 0, to: previous.state.doc.length, insert: importedContent },
      });
    });
    expect(undoDepth(previous.state)).toBeGreaterThan(0);
    act(() => {
      useWorkspaceStore.getState().replaceWorkspace(
        [{ ...mockFile, content: importedContent }],
        mockFile.path,
        useWorkspaceStore.getState().projectName
      );
    });

    const current = getEditor(container);
    expect(current.contentDOM).toHaveClass('cm-lineWrapping');
    expect(current.state.doc.toString()).toBe(importedContent);
    expect(undoDepth(current.state)).toBe(0);
    act(() => { expect(undo(current)).toBe(false); });
    expect(useWorkspaceStore.getState().files[0].content).toBe(importedContent);
    expect(useWorkspaceStore.getState().isDirty).toBe(false);

    act(() => {
      current.dispatch({ changes: { from: current.state.doc.length, insert: '\nNew edit' } });
    });
    act(() => { expect(undo(current)).toBe(true); });
    expect(current.state.doc.toString()).toBe(importedContent);
  });

  it('applies live preferences without losing selection or undo history', () => {
    const { container } = render(<StoreEditor />);
    const view = getEditor(container);
    const insertion = '\nKeep this undo';
    const anchor = view.state.doc.length + insertion.length;
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: insertion },
        selection: { anchor },
      });
    });
    act(() => {
      useWorkspaceStore.setState({
        fontSize: 20,
        wordWrap: false,
        showLineNumbers: false,
        theme: 'light',
      });
    });

    expect(getEditor(container)).toBe(view);
    expect(view.contentDOM).not.toHaveClass('cm-lineWrapping');
    expect(container.querySelector('.cm-lineNumbers')).not.toBeInTheDocument();
    expect(view.state.facet(EditorView.darkTheme)).toBe(false);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(undoDepth(view.state)).toBeGreaterThan(0);
    act(() => { undo(view); });
    expect(view.state.doc.toString()).toBe(mockFile.content);

    act(() => {
      useWorkspaceStore.setState({ wordWrap: true, showLineNumbers: true, theme: 'dark' });
    });
    expect(view.contentDOM).toHaveClass('cm-lineWrapping');
    expect(container.querySelector('.cm-lineNumbers')).toBeInTheDocument();
    expect(view.state.facet(EditorView.darkTheme)).toBe(true);
  });

  it('handles an empty selection and routes edits to the newly selected file', () => {
    const emptyFile = { path: 'docs/empty.md', name: 'empty.md', content: '' };
    useWorkspaceStore.setState({ files: [mockFile, emptyFile], selectedPath: null });
    const { container } = render(<StoreEditor />);
    expect(container.querySelector('.cm-editor')).not.toBeInTheDocument();

    act(() => { useWorkspaceStore.setState({ selectedPath: mockFile.path }); });
    expect(getEditor(container).state.doc.toString()).toBe(mockFile.content);
    act(() => { useWorkspaceStore.setState({ selectedPath: emptyFile.path }); });
    const view = getEditor(container);
    expect(view.state.doc.toString()).toBe('');
    expect(view.contentDOM).toHaveClass('cm-lineWrapping');
    act(() => { view.dispatch({ changes: { from: 0, insert: 'New file content' } }); });

    expect(useWorkspaceStore.getState().files.find((file) => file.path === emptyFile.path)?.content)
      .toBe('New file content');
    expect(useWorkspaceStore.getState().files.find((file) => file.path === mockFile.path)?.content)
      .toBe(mockFile.content);
  });
});
