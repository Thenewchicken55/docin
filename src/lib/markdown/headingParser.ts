import GithubSlugger, { slug } from 'github-slugger';
import { unified, type Plugin } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';
import type { Root } from 'mdast';

export type Heading = {
  level: number;
  text: string;
  slug: string;
  line: number;
  offset: number;
  ordinal: number;
};

export function headingSlug(text: string): string {
  return slug(text.trim());
}

const parser = unified().use(remarkParse).use(remarkGfm);

export function parseMarkdown(markdown: string): Root {
  return parser.parse(markdown);
}

export function parseHeadings(markdown: string, tree = parseMarkdown(markdown)): Heading[] {
  const headings: Heading[] = [];
  const slugger = new GithubSlugger();
  visit(tree, 'heading', node => {
    if (!node.position) throw new Error('A parsed heading is missing its source position.');
    const text = toString(node);
    headings.push({
      level: node.depth, text, slug: slugger.slug(text),
      line: node.position.start.line, offset: node.position.start.offset!, ordinal: headings.length,
    });
  });
  return headings;
}

export const remarkHeadingIds: Plugin<[], Root> = () => tree => {
  const slugger = new GithubSlugger();
  visit(tree, 'heading', node => {
    node.data = { ...node.data, hProperties: { ...node.data?.hProperties, id: slugger.slug(toString(node)) } };
  });
};
