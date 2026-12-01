import type { Root } from 'mdast';
import type { Plugin } from 'unified';

export const CALLOUT_TYPES = ['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION', 'ERROR'] as const;
export type CalloutType = typeof CALLOUT_TYPES[number];

type MarkdownNode = {
  type: string;
  children?: MarkdownNode[];
  value?: string;
  position?: {
    start?: {
      offset?: number;
    };
  };
  data?: Record<string, unknown>;
};

const markerPattern = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|ERROR)\](?:[ \t]*\r?\n[ \t]*|[ \t]+|$)/;

function visit(node: MarkdownNode, source: string): void {
  if (node.type === 'blockquote') {
    const firstParagraph = node.children?.[0];
    const firstText = firstParagraph?.type === 'paragraph' ? firstParagraph.children?.[0] : undefined;

    if (firstParagraph?.type === 'paragraph' && firstText?.type === 'text' && typeof firstText.value === 'string') {
      const marker = markerPattern.exec(firstText.value);
      const offset = firstText.position?.start?.offset;
      if (marker && offset !== undefined && source.startsWith(`[!${marker[1]}]`, offset)) {
        const type = marker[1] as CalloutType;
        firstText.value = firstText.value.slice(marker[0].length);
        if (!firstText.value) firstParagraph.children?.shift();
        if (!firstParagraph.children?.length) node.children?.shift();

        node.data = {
          ...node.data,
          hProperties: {
            className: ['md-callout', `md-callout-${type.toLowerCase()}`],
            dataCalloutType: type,
          },
        };
      }
    }
  }

  node.children?.forEach(child => visit(child, source));
}

export const remarkCallouts: Plugin<[], Root> = () => (tree, file) => {
  visit(tree as MarkdownNode, String(file.value));
};
