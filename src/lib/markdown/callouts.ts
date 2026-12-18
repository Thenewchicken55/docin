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

const markerPattern = /^\[!\s*(NOTE|TIP|IMPORTANT|WARNING|CAUTION|ERROR)\s*\](?:[ \t]*\r?\n[ \t]*|[ \t]+|$)/i;

function calloutData(type: CalloutType) {
  return {
    hProperties: {
      className: ['md-callout', `md-callout-${type.toLowerCase()}`],
      dataCalloutType: type,
    },
  };
}

/** Strips a leading callout marker and returns its type when the marker is real source text. */
function takeMarker(node: MarkdownNode, source: string): CalloutType | null {
  if (node.type !== 'paragraph') return null;
  const first = node.children?.[0];
  if (first?.type !== 'text' || typeof first.value !== 'string') return null;
  const match = markerPattern.exec(first.value);
  const offset = first.position?.start?.offset;
  if (!match || offset === undefined) return null;
  // The AST normalizes escapes, so only accept a marker that is unescaped in the source.
  const sourceMatch = markerPattern.exec(source.slice(offset));
  if (!sourceMatch || sourceMatch[1].toUpperCase() !== match[1].toUpperCase()) return null;

  const type = match[1].toUpperCase() as CalloutType;
  first.value = first.value.slice(match[0].length);
  if (!first.value) node.children?.shift();
  if (!node.children?.length) node.children = [];
  return type;
}

function visit(node: MarkdownNode, source: string, parent?: MarkdownNode): void {
  if (node.type === 'blockquote') {
    const first = node.children?.[0];
    if (first?.type === 'paragraph') {
      const type = takeMarker(first, source);
      if (type) {
        if (!first.children?.length) node.children?.shift();
        node.data = { ...node.data, ...calloutData(type) };
      }
    }
  }

  if (node.type === 'paragraph' && parent?.type === 'root' && node.children) {
    const type = takeMarker(node, source);
    if (type && parent.children) {
      const index = parent.children.indexOf(node);
      if (index !== -1) {
        parent.children[index] = {
          type: 'blockquote',
          children: node.children.length ? [node] : [],
          position: node.position,
          data: calloutData(type),
        };
        return;
      }
    }
  }

  node.children?.forEach(child => visit(child, source, node));
}

export const remarkCallouts: Plugin<[], Root> = () => (tree, file) => {
  visit(tree as MarkdownNode, String(file.value));
};
