import '../../styles/markdown.css';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type rehypeHighlight from 'rehype-highlight';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import type { Components } from 'react-markdown';
import { renderToStaticMarkup } from 'react-dom/server';
import { Children, cloneElement, forwardRef, isValidElement, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { remarkHeadingIds } from './headingParser';
import { CALLOUT_TYPES, remarkCallouts } from './callouts';
import { remarkFigures } from './figures';
import { htmlToMarkdown } from './htmlToMarkdown';
import { applyPreviewBlockStyle, applyPreviewTextStyle, insertPreviewHtml } from './previewEditing';
import { MermaidDiagram } from './MermaidDiagram';

const markdownSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'figure', 'figcaption', 'mark'],
  attributes: {
    ...defaultSchema.attributes,
    figure: [...(defaultSchema.attributes?.figure ?? []), ['className', 'md-figure']],
    figcaption: [...(defaultSchema.attributes?.figcaption ?? []), ['className', 'md-figure-caption']],
    blockquote: [
      ...(defaultSchema.attributes?.blockquote ?? []),
      ['className', 'md-callout', ...CALLOUT_TYPES.map(type => `md-callout-${type.toLowerCase()}`)],
      ['dataCalloutType', ...CALLOUT_TYPES],
    ],
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ['className', /^language-[\w-]+$/],
    ],
  },
};

const components: Components = {
  table: ({ children, node: _node, ...props }) => (
    <div className="md-table-wrapper">
      <table {...props}>{children}</table>
    </div>
  ),
  pre: ({ children, node: _node, ...props }) => {
    const code = Children.only(children);
    if (!isValidElement<{ className?: string; children?: React.ReactNode }>(code)) {
      return <pre {...props}>{children}</pre>;
    }

    const className = code.props.className ?? '';
    if (/\blanguage-mermaid\b/i.test(className)) {
      return <MermaidDiagram source={String(code.props.children ?? '').replace(/\n$/, '')} />;
    }

    return (
      <pre className="md-code-block-wrapper" {...props}>
        {cloneElement(code, { className: className.replace(/\bmd-inline-code\b/g, '') || undefined })}
      </pre>
    );
  },
  code: ({ className, children, node: _node, ...props }) => (
    <code className={className ?? 'md-inline-code'} {...props}>{children}</code>
  ),
  blockquote: ({ children, className, node: _node, ...props }) => {
    const attributes = props as typeof props & { 'data-callout-type'?: unknown; dataCalloutType?: unknown };
    const typeValue = attributes['data-callout-type'] ?? attributes.dataCalloutType;
    const type = CALLOUT_TYPES.find(item => item === typeValue);
    return (
      <blockquote
        className={`md-blockquote${className ? ` ${className}` : ''}`}
        data-callout-type={type}
      >
        {type && <span className="md-callout-label">{type}</span>}
        {children}
      </blockquote>
    );
  },
  em: ({ children, node: _node, ...props }) => {
    const text = typeof children === 'string'
      ? children
      : Array.isArray(children) && children.every(child => typeof child === 'string')
        ? children.join('')
        : '';
    const figure = /^Figure\s+\d+:/.test(text);
    return <em className={figure ? 'md-figure-caption' : undefined} {...props}>{children}</em>;
  },
};

type MarkdownPreviewProps = {
  content: string;
  className?: string;
  onNavigate?: (href: string) => boolean;
  /** Maps a Markdown image source to a display URL, or null when it is missing. */
  resolveImage?: (src: string) => string | null;
  /** When true, edits made directly in the preview are serialized back to Markdown. */
  editable?: boolean;
  onChange?: (content: string) => void;
  /** Called when Preview-mode undo/redo availability changes. */
  onHistoryChange?: () => void;
};

export type MarkdownPreviewHandle = {
  applyTextStyle: (style: 'bold' | 'italic' | 'strikethrough' | 'highlight' | 'subscript' | 'superscript' | 'inlineCode') => void;
  applyBlockStyle: (style: 'paragraph' | 'heading1' | 'heading2' | 'heading3' | 'quote' | 'codeBlock' | 'bulletList' | 'numberedList' | 'checklist') => void;
  insertMarkdown: (markdown: string) => void;
  undo: () => boolean;
  redo: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
  focus: () => void;
};

function renderMarkdownSnippet(markdown: string, resolveImage?: (src: string) => string | null): string {
  const snippetComponents: Components = resolveImage ? {
    ...components,
    img: ({ src, alt, node: _node, ...props }) => {
      if (typeof src === 'string' && src) {
        const resolved = resolveImage(src);
        if (resolved === null) {
          return <span className="md-image-missing" title={src} data-src={src} data-alt={alt ?? ''}>Image not found: {src}</span>;
        }
        return <img {...props} src={resolved} alt={alt ?? ''} data-markdown-src={src} />;
      }
      return <img {...props} src={src} alt={alt ?? ''} data-markdown-src={typeof src === 'string' ? src : undefined} />;
    },
  } : components;
  return renderToStaticMarkup(
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkFigures, remarkCallouts, remarkHeadingIds]}
      rehypePlugins={[[rehypeSanitize, { ...markdownSchema, clobberPrefix: 'user-content-snippet-' }]]}
      components={snippetComponents}
    >
      {markdown}
    </ReactMarkdown>,
  );
}

export const MarkdownPreview = forwardRef<MarkdownPreviewHandle, MarkdownPreviewProps>(function MarkdownPreview(
  { content, className, onNavigate, resolveImage, editable = false, onChange, onHistoryChange },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputTimer = useRef<number | null>(null);
  const currentMarkdown = useRef(content);
  const savedRange = useRef<Range | null>(null);
  const historyRef = useRef({ past: [] as string[], future: [] as string[] });
  const pendingHistoryFocus = useRef(false);
  const [renderState, setRenderState] = useState({
    content,
    source: content,
    skipContent: null as string | null,
    key: 0,
  });
  const prefix = `user-content-${useId().replace(/:/g, '')}-`;
  const renderedContent = renderState.content;

  // Keep the rendered DOM stable while the user edits it; resync only when the
  // incoming Markdown changes externally or the preview leaves edit mode.
  const needsExternalSync = editable
    ? content !== renderState.skipContent
      && (content !== renderState.source || renderState.skipContent !== null)
    : renderState.skipContent !== null || renderState.source !== content;
  if (needsExternalSync) {
    setRenderState({ content, source: content, skipContent: null, key: renderState.key + 1 });
  }
  const previewComponents = useMemo<Components>(() => ({
    ...components,
    a: ({ href, children, node: _node, ...props }) => {
      const local = href?.startsWith('#');
      const destination = local && !/^#figure-\d+$/.test(href!) ? `#${prefix}${href!.slice(1)}` : href;
      return <a
        {...props} href={destination} target={!local ? '_blank' : undefined} rel={!local ? 'noopener noreferrer' : undefined}
        onClick={event => {
          if (!href || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          if (local) {
            try {
              const id = decodeURIComponent(destination!.slice(1));
              if (Array.from(containerRef.current?.querySelectorAll('[id]') ?? []).some(element => element.id === id)) return;
            } catch {
              if (onNavigate?.(href)) event.preventDefault();
              return;
            }
          }
          if (onNavigate?.(href)) event.preventDefault();
        }}
      >{children}</a>;
    },
    img: ({ src, alt, node: _node, ...props }) => {
      if (resolveImage && typeof src === 'string' && src) {
        const resolved = resolveImage(src);
        if (resolved === null) {
          return <span className="md-image-missing" title={src} data-src={src} data-alt={alt ?? ''}>Image not found: {src}</span>;
        }
        return <img {...props} src={resolved} alt={alt ?? ''} data-markdown-src={src} />;
      }
      return <img {...props} src={src} alt={alt ?? ''} data-markdown-src={typeof src === 'string' ? src : undefined} />;
    },
    input: ({ type, checked, node: _node, ...props }) => {
      if (type === 'checkbox') {
        return <input {...props} type="checkbox" defaultChecked={Boolean(checked)} disabled={!editable} />;
      }
      return <input {...props} type={type} />;
    },
  }), [prefix, onNavigate, resolveImage, editable]);
  const [highlight, setHighlight] = useState<typeof rehypeHighlight | null>(null);
  const [highlightError, setHighlightError] = useState(false);
  const hasHighlightableFence = [...renderedContent.matchAll(/^[ \t]*(?:```|~~~)[ \t]*([^\s`~]*)/gm)]
    .some(match => Boolean(match[1]) && !/^(?:text|plain|plaintext|mermaid)$/i.test(match[1]));

  useEffect(() => {
    if (highlight || highlightError || !hasHighlightableFence) return;
    let disposed = false;
    void import('rehype-highlight').then(module => {
      if (!disposed) setHighlight(() => module.default);
    }).catch(() => { if (!disposed) setHighlightError(true); });
    return () => { disposed = true; };
  }, [renderedContent, hasHighlightableFence, highlight, highlightError]);

  const emitEdit = useCallback(() => {
    if (inputTimer.current !== null) {
      window.clearTimeout(inputTimer.current);
      inputTimer.current = null;
    }
    if (!containerRef.current || !onChange) return;
    const markdown = htmlToMarkdown(containerRef.current);
    if (markdown === currentMarkdown.current) return;
    const previous = currentMarkdown.current;
    const history = historyRef.current;
    history.past.push(previous);
    if (history.past.length > 100) history.past.shift();
    history.future = [];
    currentMarkdown.current = markdown;
    setRenderState(prev => ({ ...prev, skipContent: markdown }));
    onChange(markdown);
    onHistoryChange?.();
  }, [onChange, onHistoryChange]);

  const historyNavigation = useRef(false);
  const previousRenderedContent = useRef(content);
  useEffect(() => {
    const rendered = renderState.content;
    const changed = rendered !== previousRenderedContent.current;
    previousRenderedContent.current = rendered;
    currentMarkdown.current = rendered;
    if (changed && !historyNavigation.current) {
      historyRef.current = { past: [], future: [] };
      onHistoryChange?.();
    }
    historyNavigation.current = false;
  }, [renderState.content, onHistoryChange]);

  useEffect(() => {
    if (!editable) {
      historyRef.current = { past: [], future: [] };
    }
    onHistoryChange?.();
  }, [editable, onHistoryChange]);

  const rememberSelection = useCallback(() => {
    const root = containerRef.current;
    if (!editable || !root) return;
    if (document.activeElement !== root && !root.contains(document.activeElement)) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (root.contains(range.startContainer) && root.contains(range.endContainer)) {
      savedRange.current = range.cloneRange();
    }
  }, [editable]);

  useEffect(() => {
    if (!editable) return;
    document.addEventListener('selectionchange', rememberSelection);
    return () => document.removeEventListener('selectionchange', rememberSelection);
  }, [editable, rememberSelection]);

  const getActiveRange = useCallback((): Range | null => {
    const root = containerRef.current;
    if (!root) return null;
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      if (root.contains(range.startContainer) && root.contains(range.endContainer)) return range;
    }
    const saved = savedRange.current;
    if (saved && root.contains(saved.startContainer) && root.contains(saved.endContainer)) return saved.cloneRange();
    const fallback = document.createRange();
    fallback.selectNodeContents(root);
    fallback.collapse(false);
    return fallback;
  }, []);

  const restorePreviewRange = useCallback((range: Range) => {
    const root = containerRef.current;
    if (!root) return;
    root.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (!selection) return;
    selection.removeAllRanges();
    selection.addRange(range);
    savedRange.current = range.cloneRange();
  }, []);

  const previewApplyTextStyle = useCallback((style: Parameters<MarkdownPreviewHandle['applyTextStyle']>[0]) => {
    const root = containerRef.current;
    const range = getActiveRange();
    if (!root || !range) return;
    restorePreviewRange(applyPreviewTextStyle(root, range, style));
    emitEdit();
  }, [emitEdit, getActiveRange, restorePreviewRange]);

  const previewApplyBlockStyle = useCallback((style: Parameters<MarkdownPreviewHandle['applyBlockStyle']>[0]) => {
    const root = containerRef.current;
    const range = getActiveRange();
    if (!root || !range) return;
    restorePreviewRange(applyPreviewBlockStyle(root, range, style));
    emitEdit();
  }, [emitEdit, getActiveRange, restorePreviewRange]);

  const showHistoryMarkdown = useCallback((markdown: string) => {
    if (!containerRef.current) return;
    historyNavigation.current = true;
    pendingHistoryFocus.current = true;
    currentMarkdown.current = markdown;
    setRenderState(prev => ({ content: markdown, source: markdown, skipContent: null, key: prev.key + 1 }));
    onChange?.(markdown);
    onHistoryChange?.();
  }, [onChange, onHistoryChange]);

  const previewInsertMarkdown = useCallback((markdown: string) => {
    const root = containerRef.current;
    const range = getActiveRange();
    if (!root || !range) return;
    const html = renderMarkdownSnippet(markdown, resolveImage);
    restorePreviewRange(insertPreviewHtml(root, range, html));
    emitEdit();
    // Mermaid needs its React component effect to start rendering after insertion.
    if (html.includes('md-mermaid')) showHistoryMarkdown(currentMarkdown.current);
  }, [emitEdit, getActiveRange, restorePreviewRange, resolveImage, showHistoryMarkdown]);

  const previewUndo = useCallback(() => {
    if (inputTimer.current !== null) emitEdit();
    const history = historyRef.current;
    const previous = history.past.pop();
    if (previous === undefined) return false;
    history.future.push(currentMarkdown.current);
    showHistoryMarkdown(previous);
    return true;
  }, [emitEdit, showHistoryMarkdown]);

  const previewRedo = useCallback(() => {
    if (inputTimer.current !== null) emitEdit();
    const history = historyRef.current;
    const next = history.future.pop();
    if (next === undefined) return false;
    history.past.push(currentMarkdown.current);
    showHistoryMarkdown(next);
    return true;
  }, [emitEdit, showHistoryMarkdown]);

  const previewCanUndo = useCallback(() => historyRef.current.past.length > 0, []);
  const previewCanRedo = useCallback(() => historyRef.current.future.length > 0, []);

  useImperativeHandle(ref, () => ({
    applyTextStyle: previewApplyTextStyle,
    applyBlockStyle: previewApplyBlockStyle,
    insertMarkdown: previewInsertMarkdown,
    undo: previewUndo,
    redo: previewRedo,
    canUndo: previewCanUndo,
    canRedo: previewCanRedo,
    focus: () => containerRef.current?.focus({ preventScroll: true }),
  }), [previewApplyTextStyle, previewApplyBlockStyle, previewInsertMarkdown, previewUndo, previewRedo, previewCanUndo, previewCanRedo]);

  const handleInput = () => {
    if (inputTimer.current !== null) window.clearTimeout(inputTimer.current);
    inputTimer.current = window.setTimeout(emitEdit, 250);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!editable || event.defaultPrevented || event.altKey) return;
    if (!(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) previewRedo();
      else previewUndo();
      return;
    }
    if (key === 'y') {
      event.preventDefault();
      previewRedo();
      return;
    }
    if (event.shiftKey) return;
    if (key === 'b') {
      event.preventDefault();
      previewApplyTextStyle('bold');
    } else if (key === 'i') {
      event.preventDefault();
      previewApplyTextStyle('italic');
    }
  };

  useEffect(() => () => {
    if (inputTimer.current !== null) window.clearTimeout(inputTimer.current);
  }, []);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.querySelectorAll('figcaption, em').forEach(caption => {
        const number = caption.textContent?.match(/^Figure\s+(\d+):/)?.[1];
        if (number) caption.id = `figure-${number}`;
        else if (caption.id.startsWith('figure-')) caption.removeAttribute('id');
      });
    }
  }, [renderedContent, renderState.key]);

  useEffect(() => {
    if (!pendingHistoryFocus.current) return;
    pendingHistoryFocus.current = false;
    const root = containerRef.current;
    if (!root) return;
    root.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(false);
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
      savedRange.current = range.cloneRange();
    }
  }, [renderState.key]);

  return (
    <div
      key={renderState.key}
      ref={containerRef}
      data-heading-prefix={prefix}
      className={`md-preview ${className ?? ''}`}
      contentEditable={editable || undefined}
      suppressContentEditableWarning={editable || undefined}
      spellCheck={editable || undefined}
      data-editable={editable ? 'true' : undefined}
      onInput={editable ? handleInput : undefined}
      onChange={editable ? emitEdit : undefined}
      onBlur={editable ? emitEdit : undefined}
      onKeyDown={editable ? handleKeyDown : undefined}
      onKeyUp={editable ? rememberSelection : undefined}
      onMouseUp={editable ? rememberSelection : undefined}
    >
      {highlightError && <p role="status">Syntax highlighting could not load; code is shown as plain text.</p>}
      <ReactMarkdown
        key={renderState.key}
        remarkPlugins={[remarkGfm, remarkFigures, remarkCallouts, remarkHeadingIds]}
        rehypePlugins={[
          [rehypeSanitize, { ...markdownSchema, clobberPrefix: prefix }],
          ...(highlight ? [highlight] : []),
        ]}
        components={previewComponents}
      >
        {renderedContent}
      </ReactMarkdown>
    </div>
  );
});
