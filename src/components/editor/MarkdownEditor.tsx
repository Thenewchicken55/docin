import { lazy, Suspense, useCallback, useRef, useEffect, useMemo, useState } from 'react';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { Compartment, EditorState } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { defaultKeymap, indentWithTab, history, historyKeymap } from '@codemirror/commands';
import { search, searchKeymap } from '@codemirror/search';
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching, foldGutter, indentOnInput } from '@codemirror/language';
import { EditorRibbon } from '../toolbar/EditorRibbon';
import { applyBlockStyle, applyTextStyle, type BlockStyle, type MarkdownEdit, type TextStyle } from '../../lib/editor/markdownFormatting';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useResolvedTheme } from '../../hooks/useResolvedTheme';
import { useEditorCommands } from '../../lib/editor/commands';
import { attachEditorCommands, attachPreviewHistory, detachEditorCommands, detachPreviewHistory, refreshEditorHistory } from '../../lib/editor/activeEditor';
import { searchFeedback } from '../../lib/editor/searchFeedback';
import { codeMirrorShortcut, shortcutLabel } from '../../lib/shortcuts';
import { isMarkdownPath } from '../../lib/project/format';
import { imageDataUri, resolveProjectImagePath } from '../../lib/images/assets';
import { carriesFiles, insertImageFiles } from '../../lib/editor/mediaInsert';
import type { DocumentFile } from '../../types/workspace';
import clsx from 'clsx';
import type { WorkspaceIndex } from '../../lib/markdown/documentIndex';
import type { MarkdownPreviewHandle } from '../../lib/markdown/renderer';

const MarkdownPreview = lazy(() => import('../../lib/markdown/renderer').then(module => ({ default: module.MarkdownPreview })));

type MarkdownEditorProps = {
  file: DocumentFile | null;
  index?: WorkspaceIndex;
  onNavigate?: (href: string) => boolean;
};

function createExtensions() {
  return [
    history(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    foldGutter(),
    search({ top: true }),
    searchFeedback,
    EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences' }),
    keymap.of([
      { key: codeMirrorShortcut('replace'), run: () => useEditorCommands.getState().commands?.replace() ?? false },
      ...searchKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      indentWithTab,
    ]),
  ];
}

function createSettings(fontSize: number, showLineNumbers: boolean, wordWrap: boolean, dark: boolean) {
  return [
    ...(wordWrap ? [EditorView.lineWrapping] : []),
    ...(showLineNumbers ? [lineNumbers(), highlightActiveLine(), highlightActiveLineGutter()] : []),
    EditorView.theme({
      '&': { height: '100%', backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)' },
      '.cm-scroller': { overflow: 'auto', fontFamily: 'var(--font-mono)', fontSize: `${fontSize}px`, lineHeight: '1.6' },
      '.cm-content': { padding: '12px 0' },
      '.cm-gutters': { background: 'var(--bg-secondary)', borderRight: '1px solid var(--border)', color: 'var(--text-muted)' },
      '.cm-activeLineGutter': { background: 'var(--bg-hover)' },
      '.cm-activeLine': { background: 'transparent', boxShadow: 'inset 0 -1px var(--border)' },
      '.cm-selectionBackground': { background: 'var(--accent-dim) !important', opacity: '0.35' },
      '.cm-cursor': { borderLeftColor: 'var(--accent)' },
      '.cm-panels': { background: 'var(--bg-secondary)', color: 'var(--text-primary)' },
      '.cm-search-feedback': { padding: '4px 8px', color: 'var(--text-primary)' },
    }, { dark }),
    ...(dark ? [oneDark] : [syntaxHighlighting(defaultHighlightStyle)]),
  ];
}

export function MarkdownEditor({ file, index, onNavigate }: MarkdownEditorProps) {
  const updateFileContent = useWorkspaceStore((s) => s.updateFileContent);
  const editorMode = useWorkspaceStore((s) => s.editorMode);
  const setEditorMode = useWorkspaceStore((s) => s.setEditorMode);
  const showLineNumbers = useWorkspaceStore((s) => s.showLineNumbers);
  const fontSize = useWorkspaceStore((s) => s.fontSize);
  const wordWrap = useWorkspaceStore((s) => s.wordWrap);
  const resolvedTheme = useResolvedTheme();
  const workspaceRevision = useWorkspaceStore((s) => s.workspaceRevision);
  const fileIds = useWorkspaceStore((s) => s.fileIds);
  const files = useWorkspaceStore((s) => s.files);

  const editorContainerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewEditorRef = useRef<MarkdownPreviewHandle>(null);
  const syncingRef = useRef<'editor' | 'preview' | null>(null);
  const [configuration] = useState(() => new Compartment());
  const [extensions] = useState(createExtensions);
  const cacheRef = useRef({
    revision: workspaceRevision,
    states: new Map<number | string, { state: EditorState; scroll: ReturnType<EditorView['scrollSnapshot']> }>(),
  });
  const path = file?.path;
  const identity = path === undefined ? undefined : fileIds[path] ?? path;
  const content = file?.content ?? '';
  const markdownDocument = path !== undefined && isMarkdownPath(path);
  const imagePaths = useMemo(
    () => new Set(files.filter(f => f.image).map(f => f.path)),
    [files]
  );
  const resolveImage = useCallback(
    (src: string): string | null => {
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(src)) return src;
      const projectPath = path ? resolveProjectImagePath(src, path, imagePaths) : null;
      if (!projectPath) return src;
      const asset = files.find(f => f.path === projectPath);
      return asset?.image ? imageDataUri(asset) : null;
    },
    [files, imagePaths, path]
  );
  const visibleMode = markdownDocument ? editorMode : 'edit';
  const settings = useMemo(
    () => [
      ...createSettings(fontSize, showLineNumbers, wordWrap, resolvedTheme === 'dark'),
      ...(markdownDocument ? [markdown()] : []),
      EditorView.updateListener.of(update => {
        if (update.docChanged && path) updateFileContent(path, update.state.doc.toString());
        refreshEditorHistory(update.view);
      }),
      EditorView.domEventHandlers({
        paste: (event, view) => insertImageFiles(event.clipboardData, view, path),
        drop: (event, view) => {
          if (insertImageFiles(event.dataTransfer, view, path)) event.preventDefault();
        },
        dragover: (event) => {
          if (carriesFiles(event.dataTransfer)) event.preventDefault();
        },
      }),
    ],
    [fontSize, showLineNumbers, wordWrap, resolvedTheme, path, markdownDocument, updateFileContent]
  );

  useEffect(() => {
    const cache = cacheRef.current;
    const identities = new Set<number | string>(files.map(file => fileIds[file.path] ?? file.path));
    for (const key of cache.states.keys()) {
      if (!identities.has(key)) cache.states.delete(key);
    }
  }, [files, fileIds]);

  useEffect(() => {
    if (identity === undefined || !editorContainerRef.current) return;
    const cache = cacheRef.current;
    if (cache.revision !== workspaceRevision) {
      cache.states.clear();
      cache.revision = workspaceRevision;
    }
    const cached = cache.states.get(identity);

    const view = new EditorView({
      state: cached?.state ?? EditorState.create({ extensions: [extensions, configuration.of([])] }),
      scrollTo: cached?.scroll,
      parent: editorContainerRef.current,
    });
    viewRef.current = view;

    return () => {
      cache.states.set(identity, { state: view.state, scroll: view.scrollSnapshot() });
      detachEditorCommands(view);
      view.destroy();
      viewRef.current = null;
    };
  }, [identity, extensions, configuration, workspaceRevision]);

  useEffect(() => {
    const view = viewRef.current;
    if (view && view.state.doc.toString() !== content) {
      // External replacements must not retain undo entries from the previous document.
      view.setState(EditorState.create({
        doc: content,
        extensions: [extensions, configuration.of(settings)],
      }));
      refreshEditorHistory(view);
    }
  }, [content, extensions, configuration, settings, workspaceRevision]);

  useEffect(() => {
    const view = viewRef.current;
    if (view && path) {
      view.dispatch({ effects: configuration.reconfigure(settings) });
      attachEditorCommands(view, path);
    }
  }, [settings, extensions, configuration, workspaceRevision, path, identity]);

  useEffect(() => {
    if (visibleMode !== 'split') return;
    const view = viewRef.current;
    const preview = previewRef.current;
    if (!view || !preview) return;

    /** Scroll positions are matched proportionally so both panels stay aligned. */
    const applyRatio = (source: HTMLElement, target: HTMLElement) => {
      const sourceMax = source.scrollHeight - source.clientHeight;
      const ratio = sourceMax > 0 ? source.scrollTop / sourceMax : 0;
      const targetMax = target.scrollHeight - target.clientHeight;
      const next = ratio * Math.max(0, targetMax);
      if (Math.abs(target.scrollTop - next) > 1) target.scrollTop = next;
    };

    const syncEditor = () => {
      if (syncingRef.current === 'preview') return;
      syncingRef.current = 'editor';
      applyRatio(view.scrollDOM, preview);
      requestAnimationFrame(() => { if (syncingRef.current === 'editor') syncingRef.current = null; });
    };
    const syncPreview = () => {
      if (syncingRef.current === 'editor') return;
      syncingRef.current = 'preview';
      applyRatio(preview, view.scrollDOM);
      requestAnimationFrame(() => { if (syncingRef.current === 'preview') syncingRef.current = null; });
    };

    view.scrollDOM.addEventListener('scroll', syncEditor, { passive: true });
    preview.addEventListener('scroll', syncPreview, { passive: true });
    return () => {
      view.scrollDOM.removeEventListener('scroll', syncEditor);
      preview.removeEventListener('scroll', syncPreview);
      syncingRef.current = null;
    };
  }, [visibleMode, path, identity]);

  const handleInsert = useCallback(
    (value: string) => {
      if (visibleMode === 'preview') {
        previewEditorRef.current?.insertMarkdown(value);
        return;
      }
      const view = viewRef.current;
      if (view) {
        const pos = view.state.selection.main.head;
        view.dispatch({
          changes: { from: pos, insert: '\n\n' + value + '\n\n' },
          selection: { anchor: pos + value.length + 2 },
        });
        view.focus();
      }
    },
    [visibleMode]
  );

  const applyEdit = useCallback((edit: MarkdownEdit) => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      changes: { from: edit.from, to: edit.to, insert: edit.insert },
      selection: { anchor: edit.selection.anchor, head: edit.selection.head },
    });
    view.focus();
  }, []);

  const handleTextStyle = useCallback((style: TextStyle) => {
    if (visibleMode === 'preview') {
      previewEditorRef.current?.applyTextStyle(style);
      return;
    }
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    applyEdit(applyTextStyle(view.state.doc.toString(), from, to, style));
  }, [applyEdit, visibleMode]);

  const handleBlockStyle = useCallback((style: BlockStyle) => {
    if (visibleMode === 'preview') {
      previewEditorRef.current?.applyBlockStyle(style);
      return;
    }
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    applyEdit(applyBlockStyle(view.state.doc.toString(), from, to, style));
  }, [applyEdit, visibleMode]);

  const handlePreviewChange = useCallback((markdown: string) => {
    if (path) updateFileContent(path, markdown);
  }, [path, updateFileContent]);

  const handlePreviewHistoryChange = useCallback(() => {
    refreshEditorHistory();
  }, []);

  useEffect(() => {
    if (visibleMode !== 'preview' || !path) return;
    attachPreviewHistory(path, {
      undo: () => previewEditorRef.current?.undo() ?? false,
      redo: () => previewEditorRef.current?.redo() ?? false,
      canUndo: () => previewEditorRef.current?.canUndo() ?? false,
      canRedo: () => previewEditorRef.current?.canRedo() ?? false,
    });
    return () => detachPreviewHistory(path);
  }, [visibleMode, path]);

  if (!file) {
    return (
      <div className="editor-empty-state">
        <div className="editor-empty-icon">📝</div>
        <h2>No file selected</h2>
        <p>Select a file from the sidebar or create a new one to get started.</p>
      </div>
    );
  }

  if (file.image) {
    const uri = imageDataUri(file);
    const size = Math.round((file.image.data.length * 3) / 4);
    return (
      <div className="editor-card ide-editor">
        <div className="editor-toolbar">
          <span>Image asset</span>
        </div>
        <div className="editor-split mode-edit">
          <div className="editor-panel">
            <div className="image-asset-preview">
              {uri && <img src={uri} alt={file.name} />}
              <dl className="image-asset-meta">
                <dt>File</dt><dd>{file.path}</dd>
                <dt>Type</dt><dd>{file.image.mime}</dd>
                <dt>Size</dt><dd>{size >= 1_000_000 ? `${(size / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1000))} KB`}</dd>
              </dl>
            </div>
          </div>
        </div>
        <div className="editor-footer">
          <span className="editor-file-info">{file.name}</span>
          <span className="editor-stat">{file.image.mime}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="editor-card ide-editor">
      <div className="editor-toolbar">
        {markdownDocument ? (
          <EditorRibbon
            markdown={content}
            index={index}
            currentPath={path}
            onInsert={handleInsert}
            onTextStyle={handleTextStyle}
            onBlockStyle={handleBlockStyle}
            modeToggle={<div className="editor-mode-toggle">
              <button
                className={clsx('mode-btn', editorMode === 'edit' && 'active')}
                onClick={() => setEditorMode('edit')}
                title={`Edit Mode (${shortcutLabel('edit')})`}
              >
                Edit
              </button>
              <button
                className={clsx('mode-btn', editorMode === 'split' && 'active')}
                onClick={() => setEditorMode('split')}
                title={`Split Mode (${shortcutLabel('split')})`}
              >
                Split
              </button>
              <button
                className={clsx('mode-btn', editorMode === 'preview' && 'active')}
                onClick={() => setEditorMode('preview')}
                title={`Preview Mode (${shortcutLabel('preview')})`}
              >
                Preview
              </button>
            </div>}
          />
        ) : <span>Plain text</span>}
      </div>

      <div className={clsx('editor-split', `mode-${visibleMode}`)}>
        <div className="editor-panel editor-source-panel" hidden={visibleMode === 'preview'}>
          <div ref={editorContainerRef} className="cm-editor-container" />
        </div>

        {(visibleMode === 'preview' || visibleMode === 'split') && (
          <div className="editor-panel editor-preview-panel" ref={previewRef}>
            <Suspense fallback={<p role="status">Loading preview...</p>}>
              <MarkdownPreview
                ref={previewEditorRef}
                content={content}
                className="preview-content"
                onNavigate={onNavigate}
                resolveImage={resolveImage}
                editable={visibleMode === 'preview'}
                onChange={visibleMode === 'preview' ? handlePreviewChange : undefined}
                onHistoryChange={visibleMode === 'preview' ? handlePreviewHistoryChange : undefined}
              />
            </Suspense>
          </div>
        )}
      </div>

      <div className="editor-footer">
        <span className="editor-file-info">{file.name}</span>
        <span className="editor-stat">{content.split('\n').length} lines</span>
        <span className="editor-stat">{content.length} chars</span>
      </div>
    </div>
  );
}
