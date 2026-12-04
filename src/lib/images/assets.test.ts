import { describe, expect, it } from 'vitest';
import {
  allocateImagePath,
  imageDataUri,
  isImagePath,
  normalizeAssetPath,
  relativeAssetHref,
  resolveProjectImagePath,
} from './assets';
import type { DocumentFile } from '../../types/workspace';

const IMAGES = new Set(['docs/images/a.png', 'docs/images/b.svg', 'docs/guide/pic.jpg']);

describe('image path helpers', () => {
  it('recognizes supported image extensions only', () => {
    expect(isImagePath('docs/images/a.png')).toBe(true);
    expect(isImagePath('docs/images/a.PNG')).toBe(true);
    expect(isImagePath('docs/a.svg')).toBe(true);
    expect(isImagePath('docs/a.bmp')).toBe(false);
    expect(isImagePath('docs/a.md')).toBe(false);
  });

  it('normalizes asset paths under docs/ with image extensions', () => {
    expect(normalizeAssetPath('docs/images/a.png')).toBe('docs/images/a.png');
    expect(normalizeAssetPath('./docs/images/a.png')).toBe('docs/images/a.png');
    expect(normalizeAssetPath('images/a.png')).toBeNull();
    expect(normalizeAssetPath('docs/../a.png')).toBeNull();
    expect(normalizeAssetPath('docs/a.bmp')).toBeNull();
    expect(normalizeAssetPath('/docs/a.png')).toBeNull();
  });

  it('allocates unique upload paths under docs/images', () => {
    const files: DocumentFile[] = [
      { path: 'docs/images/shot.png', name: 'shot.png', content: '', image: { mime: 'image/png', data: 'AA==' } },
    ];
    expect(allocateImagePath('shot.png', files)).toBe('docs/images/shot-2.png');
    expect(allocateImagePath('My Diagram.SVG', files)).toBe('docs/images/my-diagram.svg');
    expect(allocateImagePath('archive.zip', files)).toBeNull();
  });
});

describe('resolveProjectImagePath', () => {
  it('resolves document-relative paths', () => {
    expect(resolveProjectImagePath('pic.jpg', 'docs/guide/intro.md', IMAGES)).toBe('docs/guide/pic.jpg');
    expect(resolveProjectImagePath('../images/a.png', 'docs/guide/intro.md', IMAGES)).toBe('docs/images/a.png');
  });

  it('resolves project-root paths with and without a leading slash', () => {
    expect(resolveProjectImagePath('docs/images/a.png', 'docs/guide/intro.md', IMAGES)).toBe('docs/images/a.png');
    expect(resolveProjectImagePath('/docs/images/a.png', 'docs/guide/intro.md', IMAGES)).toBe('docs/images/a.png');
  });

  it('prefers the document-relative candidate when both exist', () => {
    const both = new Set(['docs/guide/images/a.png', 'docs/images/a.png']);
    expect(resolveProjectImagePath('images/a.png', 'docs/guide/intro.md', both)).toBe('docs/guide/images/a.png');
  });

  it('falls back to the project-root candidate when the relative one is absent', () => {
    expect(resolveProjectImagePath('images/a.png', 'docs/guide/intro.md', IMAGES)).toBe('docs/images/a.png');
  });

  it('rejects external URLs, anchors, and non-image paths', () => {
    expect(resolveProjectImagePath('https://x.test/a.png', 'docs/a.md', IMAGES)).toBeNull();
    expect(resolveProjectImagePath('//x.test/a.png', 'docs/a.md', IMAGES)).toBeNull();
    expect(resolveProjectImagePath('#figure-1', 'docs/a.md', IMAGES)).toBeNull();
    expect(resolveProjectImagePath('images/a.bmp', 'docs/a.md', IMAGES)).toBeNull();
    expect(resolveProjectImagePath('../outside/a.png', 'docs/a.md', IMAGES)).toBeNull();
  });
});

describe('relativeAssetHref', () => {
  it('computes relative hrefs between documents and assets', () => {
    expect(relativeAssetHref('docs/intro.md', 'docs/images/a.png')).toBe('images/a.png');
    expect(relativeAssetHref('docs/guide/intro.md', 'docs/images/a.png')).toBe('../images/a.png');
    expect(relativeAssetHref('docs/images/a.png', 'docs/images/a.png')).toBe('docs/images/a.png');
  });
});

describe('imageDataUri', () => {
  it('builds a data URI only for image files', () => {
    const image: DocumentFile = { path: 'docs/a.png', name: 'a.png', content: '', image: { mime: 'image/png', data: 'aGk=' } };
    expect(imageDataUri(image)).toBe('data:image/png;base64,aGk=');
    expect(imageDataUri({ path: 'docs/a.md', name: 'a.md', content: 'x' })).toBeNull();
  });
});
