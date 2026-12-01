import { parseHeadings } from '../markdown/headingParser';
import { extractFigureCaptions, stripFencedCodeBlocks } from '../images/imageSupport';

export interface Reference {
  type: 'heading' | 'figure';
  slug: string;
  line: number;
  text: string;
}

export interface LintError {
  type: 'broken_reference' | 'duplicate_reference' | 'index_error';
  reference: string;
  line: number;
  message: string;
}

export function extractReferences(markdown: string): Reference[] {
  const references: Reference[] = [];
  const lines = markdown.split('\n');

  lines.forEach((line, index) => {
    const referencePattern = /\[@sec:([^\]]+)\]|\[@fig:(\d+)\]/g;
    let match = referencePattern.exec(line);
    while (match) {
      const isHeading = match[1] !== undefined;
      references.push({
        type: isHeading ? 'heading' : 'figure',
        slug: isHeading ? match[1] : match[2],
        line: index + 1,
        text: match[0],
      });
      match = referencePattern.exec(line);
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

export function lintReferences(markdown: string): LintError[] {
  const references = extractReferences(markdown);
  const { headings, figures } = extractDefinedTargets(markdown);
  const errors: LintError[] = [];
  const seenReferences = new Map<string, number>();

  references.forEach(ref => {
    const refKey = `${ref.type}:${ref.slug}`;
    
    // Check for duplicates
    if (seenReferences.has(refKey)) {
      errors.push({
        type: 'duplicate_reference',
        reference: ref.text,
        line: ref.line,
        message: `Duplicate ${ref.type} reference: ${ref.text}`,
      });
    } else {
      seenReferences.set(refKey, ref.line);
    }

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

  return errors;
}
