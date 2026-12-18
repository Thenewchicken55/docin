import '../../styles/markdown.css';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type rehypeHighlight from 'rehype-highlight';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import type { Components } from 'react-markdown';
import { Children, cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState } from 'react';
import { remarkHeadingIds } from './headingParser';
import { CALLOUT_TYPES, remarkCallouts } from './callouts';
import { remarkFigures } from './figures';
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
};

export function MarkdownPreview({ content, className, onNavigate, resolveImage }: MarkdownPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const prefix = `user-content-${useId().replace(/:/g, '')}-`;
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
          return <span className="md-image-missing" title={src}>Image not found: {src}</span>;
        }
        return <img {...props} src={resolved} alt={alt ?? ''} />;
      }
      return <img {...props} src={src} alt={alt ?? ''} />;
    },
  }), [prefix, onNavigate, resolveImage]);
  const [highlight, setHighlight] = useState<typeof rehypeHighlight | null>(null);
  const [highlightError, setHighlightError] = useState(false);
  const hasHighlightableFence = [...content.matchAll(/^[ \t]*(?:```|~~~)[ \t]*([^\s`~]*)/gm)]
    .some(match => Boolean(match[1]) && !/^(?:text|plain|plaintext|mermaid)$/i.test(match[1]));

  useEffect(() => {
    if (highlight || highlightError || !hasHighlightableFence) return;
    let disposed = false;
    void import('rehype-highlight').then(module => {
      if (!disposed) setHighlight(() => module.default);
    }).catch(() => { if (!disposed) setHighlightError(true); });
    return () => { disposed = true; };
  }, [content, hasHighlightableFence, highlight, highlightError]);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.querySelectorAll('figcaption, em').forEach(caption => {
        const number = caption.textContent?.match(/^Figure\s+(\d+):/)?.[1];
        if (number) caption.id = `figure-${number}`;
        else if (caption.id.startsWith('figure-')) caption.removeAttribute('id');
      });
    }
  }, [content]);

  return (
    <div ref={containerRef} data-heading-prefix={prefix} className={`md-preview ${className ?? ''}`}>
      {highlightError && <p role="status">Syntax highlighting could not load; code is shown as plain text.</p>}
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkFigures, remarkCallouts, remarkHeadingIds]}
        rehypePlugins={[
          [rehypeSanitize, { ...markdownSchema, clobberPrefix: prefix }],
          ...(highlight ? [highlight] : []),
        ]}
        components={previewComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
