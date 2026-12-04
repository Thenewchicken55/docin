import { describe, expect, it } from 'vitest';
import {
  documentsReferencingImage,
  imageReferenceIndex,
  rewriteImagePath,
  rewriteImagePathsForMovedDocument,
  rewriteImageReferences,
} from './references';
import type { DocumentFile } from '../../types/workspace';

const doc = (path: string, content: string): DocumentFile => ({ path, name: path.split('/').pop()!, content });
const image = (path: string): DocumentFile => ({
  path, name: path.split('/').pop()!, content: '', image: { mime: 'image/png', data: 'aGk=' },
});

const IMAGES = new Set(['docs/images/a.png', 'docs/images/b.png']);

describe('image reference index', () => {
  it('maps image paths to the documents that reference them', () => {
    const files = [
      doc('docs/intro.md', '![A](images/a.png)\n\n![B](<docs/images/b.png>)'),
      doc('docs/guide/intro.md', '![A](../images/a.png)'),
      doc('docs/other.md', 'No images here'),
      image('docs/images/a.png'),
      image('docs/images/b.png'),
    ];
    const index = imageReferenceIndex(files);
    expect(index.get('docs/images/a.png')?.map(s => s.documentPath)).toEqual(['docs/intro.md', 'docs/guide/intro.md']);
    expect(index.get('docs/images/b.png')?.map(s => s.documentPath)).toEqual(['docs/intro.md']);
    expect(documentsReferencingImage(files, 'docs/images/a.png')).toEqual(['docs/intro.md', 'docs/guide/intro.md']);
  });

  it('resolves reference-style image definitions', () => {
    const files = [
      doc('docs/intro.md', '![Alt][pic]\n\n[pic]: images/a.png "Title"'),
      image('docs/images/a.png'),
    ];
    expect(documentsReferencingImage(files, 'docs/images/a.png')).toEqual(['docs/intro.md']);
  });

  it('ignores images inside fenced code', () => {
    const files = [
      doc('docs/intro.md', '```\n![A](images/a.png)\n```'),
      image('docs/images/a.png'),
    ];
    expect(imageReferenceIndex(files).size).toBe(0);
  });
});

describe('rewriteImagePath', () => {
  it('rewrites inline destinations to the new relative path', () => {
    const content = 'Before\n\n![A](images/a.png)\n\nAfter';
    const next = rewriteImagePath(content, 'docs/images/a.png', 'docs/images/b.png', 'docs/intro.md', IMAGES);
    expect(next).toBe('Before\n\n![A](images/b.png)\n\nAfter');
  });

  it('rewrites reference-style definitions', () => {
    const content = '![Alt][pic]\n\n[pic]: images/a.png';
    const next = rewriteImagePath(content, 'docs/images/a.png', 'docs/images/b.png', 'docs/intro.md', IMAGES);
    expect(next).toBe('![Alt][pic]\n\n[pic]: images/b.png');
  });

  it('recomputes the relative path per document', () => {
    const content = '![A](../images/a.png)';
    const next = rewriteImagePath(content, 'docs/images/a.png', 'docs/images/deep/b.png', 'docs/guide/intro.md', new Set(['docs/images/a.png', 'docs/images/deep/b.png']));
    expect(next).toBe('![A](../images/deep/b.png)');
  });

  it('leaves unrelated destinations untouched', () => {
    const content = '![A](images/other.png)\n\n[link](https://example.com)';
    expect(rewriteImagePath(content, 'docs/images/a.png', 'docs/images/b.png', 'docs/intro.md', IMAGES)).toBe(content);
  });
});

describe('rewriteImageReferences', () => {
  it('updates every document referencing a renamed image', () => {
    const files = [
      doc('docs/intro.md', '![A](images/a.png)'),
      doc('docs/guide/intro.md', '![A](../images/a.png)'),
      image('docs/images/a.png'),
    ];
    const updates = rewriteImageReferences(files, 'docs/images/a.png', 'docs/images/b.png');
    expect(updates.get('docs/intro.md')).toBe('![A](images/b.png)');
    expect(updates.get('docs/guide/intro.md')).toBe('![A](../images/b.png)');
    expect(updates.has('docs/images/a.png')).toBe(false);
  });
});

describe('rewriteImagePathsForMovedDocument', () => {
  it('keeps image destinations pointed at the same assets after a move', () => {
    const content = '![A](images/a.png)\n\n![B](../shared/b.png)';
    const next = rewriteImagePathsForMovedDocument(
      content,
      'docs/guide/intro.md',
      'docs/intro.md',
      new Set(['docs/guide/images/a.png', 'docs/shared/b.png']),
    );
    expect(next).toBe('![A](guide/images/a.png)\n\n![B](shared/b.png)');
  });

  it('does not rewrite references to missing images', () => {
    const content = '![A](images/missing.png)';
    expect(rewriteImagePathsForMovedDocument(content, 'docs/guide/intro.md', 'docs/intro.md', IMAGES)).toBe(content);
  });
});
