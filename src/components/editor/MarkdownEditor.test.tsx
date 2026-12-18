import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorView } from '@codemirror/view';
import { undo, undoDepth } from '@codemirror/commands';
import { language } from '@codemirror/language';
import { MarkdownEditor } from './MarkdownEditor';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useEditorCommands } from '../../lib/editor/commands';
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
  useWorkspaceStore.getState().replaceWorkspace([mockFile], mockFile.path);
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
  it('enables browser spellcheck, autocorrect and sentence capitalization on the editor surface', () => {
    const { container } = render(<StoreEditor />);
    const view = getEditor(container);
    expect(view.contentDOM).toHaveAttribute('spellcheck', 'true');
    expect(view.contentDOM).toHaveAttribute('autocorrect', 'on');
    expect(view.contentDOM).toHaveAttribute('autocapitalize', 'sentences');
  });

  it('switches Markdown and plain-text languages on rename without losing history or interpreting text', () => {
    const { container } = render(<StoreEditor />);
    const view = getEditor(container);
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\n<b>literal</b>\n# Not interpreted' } }));
    expect(view.state.facet(language)).not.toBeNull();
    act(() => { useWorkspaceStore.getState().renameFile(mockFile.path, 'raw.TXT'); });
    expect(getEditor(container)).toBe(view);
    expect(view.state.facet(language)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Insert/ })).not.toBeInTheDocument();
    expect(container.querySelector('.editor-preview-panel')).not.toBeInTheDocument();
    expect(view.contentDOM).toHaveTextContent('<b>literal</b>');
    expect(view.contentDOM.querySelector('b')).toBeNull();
    act(() => { expect(useEditorCommands.getState().commands?.undo()).toBe(true); });
    expect(view.state.doc.toString()).toBe(mockFile.content);
    act(() => { useWorkspaceStore.getState().renameFile('docs/raw.TXT', 'restored.md'); });
    expect(getEditor(container)).toBe(view);
    expect(view.state.facet(language)).not.toBeNull();
  });

  it('keeps plain text editable even when the saved Markdown view preference is preview-only', () => {
    const text = { path: 'docs/raw.txt', name: 'raw.txt', content: '# Literal\n<script>literal</script>' };
    useWorkspaceStore.getState().replaceWorkspace([text], text.path);
    useWorkspaceStore.getState().setEditorMode('preview');
    const { container } = render(<StoreEditor />);
    expect(container.querySelector('.editor-source-panel')).not.toHaveAttribute('hidden');
    expect(container.querySelector('.editor-preview-panel')).not.toBeInTheDocument();
    expect(getEditor(container).state.facet(language)).toBeNull();
    act(() => { useEditorCommands.getState().commands?.find(); });
    expect(useWorkspaceStore.getState().editorMode).toBe('preview');
  });

  it('publishes live undo/redo availability and invokes commands without editor focus', async () => {
    const user = userEvent.setup();
    const { container, unmount } = render(<StoreEditor />);
    const view = getEditor(container);
    expect(useEditorCommands.getState().canUndo).toBe(false);
    act(() => view.dispatch({ changes: { from: 0, insert: 'Edit ' } }));
    await user.click(screen.getByRole('button', { name: /preview/i }));
    expect(useEditorCommands.getState().canUndo).toBe(true);
    act(() => { expect(useEditorCommands.getState().commands?.undo()).toBe(true); });
    expect(view.state.doc.toString()).toBe(mockFile.content);
    expect(useWorkspaceStore.getState().editorMode).toBe('split');
    expect(useEditorCommands.getState().canUndo).toBe(false);
    expect(useEditorCommands.getState().canRedo).toBe(true);
    act(() => { expect(useEditorCommands.getState().commands?.redo()).toBe(true); });
    expect(view.state.doc.toString()).toBe(`Edit ${mockFile.content}`);
    const stale = useEditorCommands.getState().commands;
    unmount();
    expect(useEditorCommands.getState().commands).toBeNull();
    expect(stale?.undo()).toBe(false);
  });

  it('opens real search/replace controls and replaces every match', async () => {
    const user = userEvent.setup();
    render(<StoreEditor />);
    act(() => { useEditorCommands.getState().commands?.replace(); });
    await user.type(screen.getByRole('textbox', { name: 'Find' }), 'is');
    await user.type(screen.getByRole('textbox', { name: 'Replace' }), 'WAS');
    await user.click(screen.getByRole('button', { name: 'replace all' }));
    expect(useWorkspaceStore.getState().files[0].content).toBe('# Hello World\n\nThWAS WAS a test file.');
  });

  it('shows no-match and invalid-regexp feedback, then clears it for a valid match', async () => {
    const user = userEvent.setup();
    render(<StoreEditor />);
    act(() => { useEditorCommands.getState().commands?.find(); });
    const find = screen.getByRole('textbox', { name: 'Find' });
    await user.type(find, 'absent phrase');
    expect(screen.getByText('No matches found.')).toBeVisible();
    await user.clear(find);
    await user.type(find, '[[', { skipClick: true });
    await user.click(screen.getByRole('checkbox', { name: 'regexp' }));
    expect(screen.getByText('Invalid regular expression.')).toBeVisible();
    await user.clear(find);
    await user.type(find, 'Hello');
    expect(screen.queryByText('Invalid regular expression.')).not.toBeInTheDocument();
    expect(screen.queryByText('No matches found.')).not.toBeInTheDocument();
  });

  it('keeps following Markdown blocks separated when inserting a ribbon snippet', async () => {
    const user = userEvent.setup();
    render(<StoreEditor />);
    await user.click(screen.getByRole('tab', { name: 'Insert' }));
    await user.click(screen.getByRole('button', { name: 'Table' }));
    expect(useWorkspaceStore.getState().files[0].content).toContain(`\n\n${mockFile.content}`);
  });

  it('applies text formatting and paragraph styles from the ribbon', async () => {
    const user = userEvent.setup();
    const { container } = render(<StoreEditor />);
    const view = getEditor(container);
    act(() => view.dispatch({ selection: { anchor: 2, head: 7 } }));
    await user.click(screen.getByRole('button', { name: 'Bold' }));
    expect(view.state.doc.toString()).toContain('# **Hello** World');

    act(() => view.dispatch({ selection: { anchor: view.state.doc.line(3).from } }));
    await user.selectOptions(screen.getByLabelText('Paragraph style'), 'heading1');
    expect(view.state.doc.line(3).text).toBe('# This is a test file.');

    await user.click(screen.getByRole('tab', { name: 'Insert' }));
    await user.click(screen.getByRole('button', { name: 'Checklist' }));
    expect(useWorkspaceStore.getState().files[0].content).toContain('- [ ] Task 1');
  });

  it('restores independent undo histories and selections after switching files', () => {
    const other = { path: 'docs/other.md', name: 'other.md', content: '# Other' };
    useWorkspaceStore.getState().replaceWorkspace([mockFile, other], mockFile.path);
    const { container } = render(<StoreEditor />);
    const first = getEditor(container);
    act(() => first.dispatch({
      changes: { from: first.state.doc.length, insert: '\nFirst edit' },
      selection: { anchor: 4 },
    }));
    act(() => useWorkspaceStore.getState().setSelectedPath(other.path));
    const second = getEditor(container);
    act(() => second.dispatch({ changes: { from: second.state.doc.length, insert: '\nSecond edit' } }));
    act(() => useWorkspaceStore.getState().setSelectedPath(mockFile.path));
    const restored = getEditor(container);
    expect(restored.state.doc.toString()).toContain('First edit');
    expect(restored.state.selection.main.anchor).toBe(4);
    act(() => { expect(undo(restored)).toBe(true); });
    expect(useWorkspaceStore.getState().files[0].content).toBe(mockFile.content);
    expect(useWorkspaceStore.getState().files[1].content).toContain('Second edit');
    act(() => useWorkspaceStore.getState().setSelectedPath(other.path));
    act(() => { expect(undo(getEditor(container))).toBe(true); });
    expect(useWorkspaceStore.getState().files[1].content).toBe(other.content);
  });

  it('preserves undo on rename and directs later edits to the new path', () => {
    const { container } = render(<StoreEditor />);
    const view = getEditor(container);
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nBefore rename' } }));
    act(() => { useWorkspaceStore.getState().renameFile(mockFile.path, 'renamed.md'); });
    expect(getEditor(container)).toBe(view);
    act(() => { expect(undo(view)).toBe(true); });
    expect(useWorkspaceStore.getState().files[0]).toEqual({
      ...mockFile, path: 'docs/renamed.md', name: 'renamed.md',
    });
  });

  it('does not restore deleted history when a new file reuses its path', () => {
    const { container } = render(<StoreEditor />);
    const view = getEditor(container);
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: '\nPrivate deleted edit' } }));
    act(() => {
      useWorkspaceStore.getState().deleteFile(mockFile.path);
      useWorkspaceStore.getState().addFile(mockFile.name);
    });
    const replacement = getEditor(container);
    expect(replacement.state.doc.toString()).toBe('');
    expect(undoDepth(replacement.state)).toBe(0);
  });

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

  it('edits Markdown directly in the preview panel in preview mode', async () => {
    const user = userEvent.setup();
    useWorkspaceStore.getState().setEditorMode('preview');
    const { container } = render(<StoreEditor />);
    await screen.findByRole('heading', { name: 'Hello World' });
    const preview = container.querySelector<HTMLDivElement>('.md-preview')!;
    expect(preview).toHaveAttribute('contenteditable', 'true');

    preview.querySelector('h1')!.textContent = 'Edited title';
    fireEvent.input(preview);
    fireEvent.blur(preview);

    expect(useWorkspaceStore.getState().files[0].content).toBe('# Edited title\n\nThis is a test file.');
    expect(getEditor(container).state.doc.toString()).toBe('# Edited title\n\nThis is a test file.');

    await user.click(screen.getByRole('button', { name: /split/i }));
    const splitPreview = container.querySelector<HTMLDivElement>('.md-preview')!;
    expect(splitPreview).not.toHaveAttribute('contenteditable');
    expect(splitPreview).toHaveTextContent('Edited title');
  });

  it('keeps editor and preview scroll positions proportional in split mode', async () => {
    const { container } = render(<StoreEditor />);
    const view = getEditor(container);
    const editorScroller = view.scrollDOM;
    const preview = container.querySelector<HTMLDivElement>('.editor-preview-panel');
    if (!preview) throw new Error('Preview panel is not mounted.');

    const setScrollMetrics = (element: HTMLElement, scrollHeight: number, clientHeight: number) => {
      Object.defineProperty(element, 'scrollHeight', { configurable: true, value: scrollHeight });
      Object.defineProperty(element, 'clientHeight', { configurable: true, value: clientHeight });
    };
    setScrollMetrics(editorScroller, 200, 100);
    setScrollMetrics(preview, 400, 100);
    editorScroller.scrollTop = 50;
    preview.scrollTop = 0;

    act(() => { editorScroller.dispatchEvent(new Event('scroll')); });
    expect(preview.scrollTop).toBe(150);

    await act(async () => {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    });
    preview.scrollTop = 300;
    act(() => { preview.dispatchEvent(new Event('scroll')); });
    expect(editorScroller.scrollTop).toBe(100);
  });
});
