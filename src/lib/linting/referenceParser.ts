import { parseHeadings, parseMarkdown } from '../markdown/headingParser';
import { visit } from 'unist-util-visit';
import { resolveWorkspaceLink } from '../markdown/workspaceLinks';
import type { IndexedDocument } from '../markdown/documentIndex';
import type { Root } from 'mdast';
import { extractFigureCaptions, stripFencedCodeBlocks } from '../images/imageSupport';

export interface Reference {
  type: 'heading' | 'figure';
  slug: string;
  line: number;
  text: string;
}

export interface LintError {
  type: 'broken_reference' | 'duplicate_reference' | 'index_error' | 'grammar';
  reference: string;
  line: number;
  message: string;
}

export function extractReferences(markdown: string, tree: Root = parseMarkdown(markdown)): Reference[] {
  const references: Reference[] = [];
  visit(tree, 'text', node => {
    if (!node.position) throw new Error('A reference text node has no source position.');
    const text = markdown.slice(node.position.start.offset, node.position.end.offset);
    const referencePattern = /\[@sec:([^\]]+)\]|\[@fig:(\d+)\]/g;
    let match = referencePattern.exec(text);
    while (match) {
      if ((text.slice(0, match.index).match(/\\+$/)?.[0].length ?? 0) % 2) {
        match = referencePattern.exec(text);
        continue;
      }
      const isHeading = match[1] !== undefined;
      references.push({
        type: isHeading ? 'heading' : 'figure',
        slug: isHeading ? match[1] : match[2],
        line: node.position.start.line + text.slice(0, match.index).split('\n').length - 1,
        text: match[0],
      });
      match = referencePattern.exec(text);
    }
  });

  return references;
}

export function extractDefinedTargets(markdown: string): { headings: Set<string>; figures: Set<number> } {
  const content = stripFencedCodeBlocks(markdown);
  const headings = parseHeadings(content);
  const headingSlugs = new Set(headings.map(h => h.slug));
  const figures = new Set(extractFigureCaptions(content).map(caption => caption.figureNumber));

  return { headings: headingSlugs, figures };
}

export function lintReferences(markdown: string, workspace?: { path: string; documents: IndexedDocument[] }): LintError[] {
  const tree = parseMarkdown(markdown);
  const references = extractReferences(markdown, tree);
  const current = workspace?.documents.find(document => document.path === workspace.path);
  const headings = new Set((current?.headings ?? parseHeadings(markdown)).map(heading => heading.slug));
  const figures = new Set(extractFigureCaptions(markdown).map(figure => figure.figureNumber));
  const errors: LintError[] = [];

  references.forEach(ref => {
    // Check for broken references
    if (ref.type === 'heading' && !headings.has(ref.slug)) {
      errors.push({
        type: 'broken_reference',
        reference: ref.text,
        line: ref.line,
        message: `Broken heading reference: ${ref.slug} not found`,
      });
    }

    if (ref.type === 'figure' && !figures.has(parseInt(ref.slug, 10))) {
      errors.push({
        type: 'broken_reference',
        reference: ref.text,
        line: ref.line,
        message: `Broken figure reference: figure ${ref.slug} not found`,
      });
    }
  });

  const path = workspace?.path ?? 'docs/current.md';
  const documents = workspace?.documents ?? [{ path, identity: path, headings: parseHeadings(markdown) }];
  const definitions = new Map<string, string>();
  visit(tree, 'definition', node => { definitions.set(node.identifier.toUpperCase(), node.url); });
  visit(tree, node => {
    const href = node.type === 'link' ? node.url : node.type === 'linkReference' ? definitions.get(node.identifier.toUpperCase()) : undefined;
    if (href === undefined) return;
    const figure = href.match(/^#figure-(\d+)$/);
    if (figure && figures.has(Number(figure[1]))) return;
    const target = resolveWorkspaceLink(href, path, documents);
    if (target.kind === 'broken') errors.push({
      type: 'broken_reference', reference: href, line: node.position?.start.line ?? 1, message: target.message,
    });
  });

  return errors;
}
