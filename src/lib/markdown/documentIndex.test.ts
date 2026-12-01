import { afterEach, expect, it, vi } from 'vitest';
import { DocumentIndexCache } from './documentIndex';
import * as parser from './headingParser';

afterEach(() => vi.restoreAllMocks());

it('reparses only changed identities, updates renamed paths, and prunes deletion/replacement/text entries', async () => {
  const parse = vi.spyOn(parser, 'parseHeadings');
  const cache = new DocumentIndexCache();
  const first = { path: 'docs/a.md', name: 'a.md', content: '# First' };
  const second = { path: 'docs/b.md', name: 'b.md', content: '# Second' };
  const text = { path: 'docs/raw.txt', name: 'raw.txt', content: '# Not Markdown' };
  const initial = await cache.update([first, second, text], { [first.path]: 1, [second.path]: 2, [text.path]: 3 }, 1);
  expect(initial.map(document => document.path)).toEqual([first.path, second.path]);
  expect(parse).toHaveBeenCalledTimes(2);
  const changed = { ...first, content: '# Changed' };
  const renamed = { ...second, path: 'docs/nested/renamed.md' };
  const next = await cache.update([changed, renamed], { [first.path]: 1, [renamed.path]: 2 }, 1);
  expect(parse).toHaveBeenCalledTimes(3);
  expect(next[1].path).toBe(renamed.path);
  expect(next[1].headings).toBe(initial[1].headings);
  await cache.update([renamed], { [renamed.path]: 2 }, 1);
  await cache.update([changed, renamed], { [first.path]: 1, [renamed.path]: 2 }, 1);
  expect(parse).toHaveBeenCalledTimes(4);
  await cache.update([changed, renamed], { [first.path]: 1, [renamed.path]: 2 }, 2);
  expect(parse).toHaveBeenCalledTimes(6);
  expect(await cache.update([{ ...renamed, path: 'docs/renamed.txt' }], { 'docs/renamed.txt': 2 }, 2)).toEqual([]);
});
