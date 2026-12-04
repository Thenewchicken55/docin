import type { DocumentFile } from '../../types/workspace';

/** Local copy of format.stripRelativePrefix to avoid a circular import. */
function stripPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] as const;

export const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

export const IMAGE_UPLOAD_DIR = 'docs/images';

export function imageExtension(path: string): string | null {
  const match = /\.([a-z0-9]+)$/i.exec(path);
  if (!match) return null;
  const extension = match[1].toLowerCase();
  return extension in IMAGE_MIME_BY_EXTENSION ? extension : null;
}

export function isImagePath(path: string): boolean {
  return imageExtension(stripPath(path)) !== null;
}

/**
 * Validates an image asset path inside a project: relative, under `docs/`,
 * no traversal or empty segments, and a supported image extension.
 */
export function normalizeAssetPath(rawPath: string): string | null {
  const cleaned = stripPath(rawPath);
  if (!cleaned || cleaned.startsWith('/') || /^[a-zA-Z]:/.test(cleaned)) return null;
  const segments = cleaned.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return null;
  const path = segments.join('/');
  if (!path.startsWith('docs/')) return null;
  return isImagePath(path) ? path : null;
}

export function imageMimeForPath(path: string): string | null {
  const extension = imageExtension(path);
  return extension ? IMAGE_MIME_BY_EXTENSION[extension] : null;
}

/**
 * Resolves a Markdown image destination to a project asset path.
 * Document-relative paths resolve against `fromPath`'s directory; `docs/…`
 * (optionally with a leading `/`) resolves from the project root. When
 * `imagePaths` is given, the first candidate that exists wins; otherwise the
 * first syntactically valid candidate is returned. Returns `null` for
 * external URLs, anchors, traversal, and non-image paths.
 */
export function resolveProjectImagePath(
  src: string,
  fromPath: string,
  imagePaths?: ReadonlySet<string>,
): string | null {
  const value = src.trim();
  if (!value || /[\r\n\\]/.test(value)) return null;
  if (/^[a-z][a-z\d+.-]*:/i.test(value) || value.startsWith('//')) return null;

  const unwrapped = value.startsWith('<') && value.endsWith('>') ? value.slice(1, -1) : value;
  const withoutFragment = unwrapped.split('#')[0];
  if (!withoutFragment) return null;

  const rootRelative = withoutFragment.startsWith('/') || withoutFragment.startsWith('docs/');
  const candidates = rootRelative
    ? [normalizeAssetPath(withoutFragment.replace(/^\/+/, ''))]
    : [
        normalizeAssetPath(resolveRelative(fromPath, withoutFragment)),
        normalizeAssetPath(withoutFragment.startsWith('docs/') ? withoutFragment : `docs/${withoutFragment}`),
      ];

  const valid = candidates.filter((path): path is string => path !== null);
  if (imagePaths) {
    const existing = valid.find((path) => imagePaths.has(path));
    if (existing) return existing;
  }
  return valid[0] ?? null;
}

function resolveRelative(fromPath: string, href: string): string {
  const segments = fromPath.split('/').slice(0, -1);
  for (const part of href.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') segments.pop();
    else segments.push(part);
  }
  return segments.join('/');
}

/** `docs/images/x.png` referenced from `docs/guide/intro.md` → `images/x.png`. */
export function relativeAssetHref(fromPath: string, assetPath: string): string {
  if (fromPath === assetPath) return assetPath;
  const source = fromPath.split('/').slice(0, -1);
  const destination = assetPath.split('/');
  while (source.length && destination.length && source[0] === destination[0]) {
    source.shift();
    destination.shift();
  }
  const encode = (part: string) =>
    encodeURIComponent(part).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${'../'.repeat(source.length)}${destination.map(encode).join('/')}`;
}

export function isWorkspaceImage(file: DocumentFile): boolean {
  return file.image !== undefined;
}

export function imageDataUri(file: DocumentFile): string | null {
  if (!file.image) return null;
  return `data:${file.image.mime};base64,${file.image.data}`;
}

function slugify(name: string): string {
  const slug = name
    .trim()
    .replace(/\.[a-z0-9]+$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'image';
}

/** Picks a free `docs/images/<slug>.<ext>` path, suffixing `-2`, `-3`, … on collision. */
export function allocateImagePath(name: string, files: DocumentFile[]): string | null {
  const extension = imageExtension(name);
  if (!extension) return null;
  const base = `${IMAGE_UPLOAD_DIR}/${slugify(name)}`;
  const taken = new Set(files.map((file) => file.path));
  let candidate = `${base}.${extension}`;
  let counter = 2;
  while (taken.has(candidate)) {
    candidate = `${base}-${counter}.${extension}`;
    counter += 1;
  }
  return candidate;
}

export type PickedImage = {
  name: string;
  mime: string;
  /** base64-encoded bytes */
  data: string;
  size: number;
};

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function readImageFile(file: File): Promise<PickedImage> {
  const extension = imageExtension(file.name);
  const mime = extension ? IMAGE_MIME_BY_EXTENSION[extension] : null;
  if (!mime) {
    throw new Error(`Unsupported image type. Use ${IMAGE_EXTENSIONS.join(', ')}.`);
  }
  if (file.type && file.type !== mime && !(mime === 'image/jpeg' && file.type === 'image/jpg')) {
    throw new Error(`"${file.name}" does not look like a ${mime} image.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { name: file.name, mime, data: bytesToBase64(bytes), size: bytes.length };
}
