import '../../styles/markdown.css';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type rehypeHighlight from 'rehype-highlight';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import type { Components } from 'react-markdown';
import { Children, cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import { headingSlug } from './headingParser';
import { CALLOUT_TYPES, remarkCallouts } from './callouts';
import { MermaidDiagram } from './MermaidDiagram';

const markdownSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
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
  a: ({ href, children, node: _node, ...props }) => {
    const external = !href?.startsWith('#');
    return (
      <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined} {...props}>{children}</a>
    );
  },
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
};

type MarkdownPreviewProps = {
  content: string;
  className?: string;
};

export function MarkdownPreview({ content, className }: MarkdownPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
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
      const headings = containerRef.current.querySelectorAll('h1, h2, h3, h4, h5, h6');
      headings.forEach((heading) => {
        heading.id = headingSlug(heading.textContent || '');
      });
      containerRef.current.querySelectorAll('em').forEach(caption => {
        const number = caption.textContent?.match(/^Figure\s+(\d+):/)?.[1];
        if (number) caption.id = `figure-${number}`;
        else if (caption.id.startsWith('figure-')) caption.removeAttribute('id');
      });
    }
  }, [content]);

  return (
    <div ref={containerRef} className={`md-preview ${className ?? ''}`}>
      {highlightError && <p role="status">Syntax highlighting could not load; code is shown as plain text.</p>}
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkCallouts]}
        rehypePlugins={[
          [rehypeSanitize, markdownSchema],
          ...(highlight ? [highlight] : []),
        ]}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
