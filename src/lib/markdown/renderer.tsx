import '../../styles/markdown.css';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type rehypeHighlight from 'rehype-highlight';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import type { Components } from 'react-markdown';
import { Children, cloneElement, isValidElement, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { remarkHeadingIds } from './headingParser';
import { CALLOUT_TYPES, remarkCallouts } from './callouts';
import { remarkFigures } from './figures';
import { htmlToMarkdown } from './htmlToMarkdown';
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
};

export function MarkdownPreview({ content, className, onNavigate, resolveImage, editable = false, onChange }: MarkdownPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputTimer = useRef<number | null>(null);
  const currentMarkdown = useRef(content);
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
  }), [prefix, onNavigate, resolveImage]);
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
    currentMarkdown.current = markdown;
    setRenderState(prev => ({ ...prev, skipContent: markdown }));
    onChange(markdown);
  }, [onChange]);

  useEffect(() => {
    currentMarkdown.current = renderState.content;
  }, [renderState.content]);

  const handleInput = () => {
    if (inputTimer.current !== null) window.clearTimeout(inputTimer.current);
    inputTimer.current = window.setTimeout(emitEdit, 250);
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

  return (
    <div
      ref={containerRef}
      data-heading-prefix={prefix}
      className={`md-preview ${className ?? ''}`}
      contentEditable={editable || undefined}
      suppressContentEditableWarning={editable || undefined}
      spellCheck={editable || undefined}
      data-editable={editable ? 'true' : undefined}
      onInput={editable ? handleInput : undefined}
      onBlur={editable ? emitEdit : undefined}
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
}
