import { EditorView } from '@codemirror/view';
import { undo, redo, undoDepth, redoDepth } from '@codemirror/commands';
import { openSearchPanel } from '@codemirror/search';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useEditorCommands } from './commands';
import { isMarkdownPath } from '../project/format';

let activeView: EditorView | null = null;

type PreviewHistoryControls = {
  undo: () => boolean;
  redo: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
};

let previewHistory: (PreviewHistoryControls & { path: string }) | null = null;

function revealSource() {
  const workspace = useWorkspaceStore.getState();
  if (workspace.editorMode === 'preview' && isMarkdownPath(useEditorCommands.getState().path ?? '')) {
    workspace.setEditorMode('split');
  }
}

export function refreshEditorHistory(view?: EditorView) {
  const current = useEditorCommands.getState();
  if (previewHistory && current.path === previewHistory.path) {
    const canUndo = previewHistory.canUndo() || (activeView ? undoDepth(activeView.state) > 0 : false);
    const canRedo = previewHistory.canRedo() || (activeView ? redoDepth(activeView.state) > 0 : false);
    if (current.canUndo !== canUndo || current.canRedo !== canRedo) {
      useEditorCommands.setState({ canUndo, canRedo });
    }
    return;
  }
  if (!view || activeView !== view) return;
  const canUndo = undoDepth(view.state) > 0;
  const canRedo = redoDepth(view.state) > 0;
  if (current.canUndo !== canUndo || current.canRedo !== canRedo) {
    useEditorCommands.setState({ canUndo, canRedo });
  }
}

export function attachPreviewHistory(path: string, controls: PreviewHistoryControls) {
  previewHistory = { path, ...controls };
  const current = useEditorCommands.getState();
  if (current.path === path) refreshEditorHistory();
}

export function detachPreviewHistory(path: string) {
  if (previewHistory?.path !== path) return;
  previewHistory = null;
  if (activeView) refreshEditorHistory(activeView);
}

export function attachEditorCommands(view: EditorView, path: string) {
  activeView = view;
  const edit = (command: (view: EditorView) => boolean) => () => {
    if (activeView !== view) return false;
    revealSource();
    const result = command(view);
    view.focus();
    return result;
  };
  const find = (replace: boolean) => () => {
    if (activeView !== view) return false;
    revealSource();
    openSearchPanel(view);
    requestAnimationFrame(() => {
      if (activeView === view) {
        view.dom.querySelector<HTMLInputElement>(`input[name="${replace ? 'replace' : 'search'}"]`)?.focus();
      }
    });
    return true;
  };
  useEditorCommands.setState({
    path,
    revision: useWorkspaceStore.getState().workspaceRevision,
    commands: {
      undo: () => {
        if (previewHistory?.path === path && previewHistory.canUndo()) {
          const result = previewHistory.undo();
          refreshEditorHistory();
          return result;
        }
        return edit(undo)();
      },
      redo: () => {
        if (previewHistory?.path === path && previewHistory.canRedo()) {
          const result = previewHistory.redo();
          refreshEditorHistory();
          return result;
        }
        return edit(redo)();
      },
      find: find(false),
      replace: find(true),
      navigate: (line, reveal = true) => {
        if (activeView !== view) return;
        if (reveal) revealSource();
        const position = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, line))).from;
        view.dispatch({
          selection: { anchor: position },
          effects: EditorView.scrollIntoView(position, { y: 'center' }),
        });
        if (reveal || useWorkspaceStore.getState().editorMode !== 'preview') view.focus();
      },
    },
  });
  refreshEditorHistory(view);
}

export function detachEditorCommands(view: EditorView) {
  if (activeView !== view) return;
  activeView = null;
  useEditorCommands.setState({ path: null, revision: null, commands: null, canUndo: false, canRedo: false });
}
