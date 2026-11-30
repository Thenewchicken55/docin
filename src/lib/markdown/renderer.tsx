import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type rehypeHighlight from 'rehype-highlight';
import rehypeSanitize from 'rehype-sanitize';
import type { Components } from 'react-markdown';
import { useEffect, useRef, useState } from 'react';
import { headingSlug } from './headingParser';

const components: Components = {
  table: ({ children, ...props }) => (
    <div className="md-table-wrapper">
      <table {...props}>{children}</table>
    </div>
  ),
  code: ({ className, children, ...props }) => {
    const isBlock = className?.includes('language-');
    if (isBlock) {
      return (
        <div className="md-code-block-wrapper">
          <code className={className} {...props}>{children}</code>
        </div>
      );
    }
    return (
      <code className="md-inline-code" {...props}>{children}</code>
    );
  },
  a: ({ href, children, ...props }) => {
    const external = !href?.startsWith('#');
    return (
      <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined} {...props}>{children}</a>
    );
  },
  blockquote: ({ children, ...props }) => (
    <blockquote className="md-blockquote" {...props}>{children}</blockquote>
  ),
};

type MarkdownPreviewProps = {
  content: string;
  className?: string;
};

export function MarkdownPreview({ content, className }: MarkdownPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState<typeof rehypeHighlight | null>(null);
  const [highlightError, setHighlightError] = useState(false);

  useEffect(() => {
    if (highlight || !/^\s*(```|~~~)/m.test(content)) return;
    let disposed = false;
    void import('rehype-highlight').then(module => {
      if (!disposed) setHighlight(() => module.default);
    }).catch(() => { if (!disposed) setHighlightError(true); });
    return () => { disposed = true; };
  }, [content, highlight]);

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
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[...(highlight ? [highlight] : []), rehypeSanitize]}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
