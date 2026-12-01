import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('docin-workspace', JSON.stringify({
      version: 3,
      state: {
        files: [
          { path: 'docs/first.md', name: 'first.md', content: '# First' },
          { path: 'docs/nested/second.md', name: 'second.md', content: '# Second' },
          { path: 'docs/raw.txt', name: 'raw.txt', content: '<b>Literal text</b>' },
        ],
        selectedPath: 'docs/first.md', editorMode: 'edit', autoSave: false,
        dirtyPaths: ['docs/first.md'], isDirty: true,
      },
    }));
  });
});

async function installFolderFixture(page: Page, initial: Record<string, string> = {}) {
  await page.addInitScript(initial => {
    const disk: Record<string, string> = { ...initial };
    const writes: string[] = [];
    let picks = 0;
    let activated = false;
    const directory = (prefix: string): object => ({
      name: 'Test destination', kind: 'directory',
      getDirectoryHandle: async (name: string) => directory(`${prefix}${name}/`),
      getFileHandle: async (name: string, options?: { create?: boolean }) => {
        const path = `${prefix}${name}`;
        if (!(path in disk)) {
          if (!options?.create) throw new DOMException('Missing', 'NotFoundError');
          disk[path] = '';
        }
        return {
          getFile: async () => new File([disk[path]], name),
          createWritable: async () => {
            let pending = '';
            return {
              write: async (value: string) => { pending = value; },
              close: async () => { disk[path] = pending; writes.push(path); },
            };
          },
        };
      },
      queryPermission: async () => 'granted',
    });
    Object.assign(window, {
      showDirectoryPicker: async () => {
        picks++;
        activated = navigator.userActivation.isActive;
        return directory('');
      },
      docinSaveFixture: () => ({ disk, writes, picks, activated }),
    });
  }, initial);
}

test('menu Save writes the whole project and Ctrl+S reuses the attached folder once', async ({ page }) => {
  await installFolderFixture(page);
  await page.goto('/');
  await expect(page.locator('.cm-content')).toBeVisible();
  await page.getByRole('menuitem', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Save/ }).click();
  await expect(page.getByText('Project saved to folder: Test destination', { exact: true })).toBeVisible();
  const first = await page.evaluate(() => Reflect.get(window, 'docinSaveFixture')());
  expect(first.activated).toBe(true);
  expect(first.picks).toBe(1);
  expect(first.writes).toEqual(['docs/first.md', 'docs/nested/second.md', 'docs/raw.txt', 'project.json']);
  expect(first.disk['docs/raw.txt']).toBe('<b>Literal text</b>');
  await page.locator('.cm-content').focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('\nSaved through the shortcut');
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0);
  const second = await page.evaluate(() => Reflect.get(window, 'docinSaveFixture')());
  expect(second.picks).toBe(1);
  expect(second.disk['docs/first.md']).toBe('# First\nSaved through the shortcut');
  expect(second.writes.filter((path: string) => path === 'docs/first.md')).toHaveLength(2);
  expect(second.writes.at(-1)).toBe('project.json');
});

test('an existing project stays untouched until its folder overwrite is explicitly confirmed', async ({ page }) => {
  await installFolderFixture(page, {
    'project.json': JSON.stringify({ app: 'docin', schemaVersion: 1, name: 'Existing project', files: [{ path: 'docs/first.md' }] }),
    'docs/first.md': '# Existing on disk',
    'unrelated.txt': 'Keep this file',
  });
  await page.goto('/');
  await expect(page.locator('.cm-content')).toBeVisible();
  await page.keyboard.press('Control+s');
  const confirmation = page.getByRole('dialog', { name: 'Save over the existing project?' });
  await expect(confirmation).toBeVisible();
  const before = await page.evaluate(() => Reflect.get(window, 'docinSaveFixture')());
  expect(before.writes).toEqual([]);
  expect(before.disk['docs/first.md']).toBe('# Existing on disk');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  const cancelled = await page.evaluate(() => Reflect.get(window, 'docinSaveFixture')());
  expect(cancelled.disk).toEqual(before.disk);
  expect(cancelled.writes).toEqual([]);

  await page.locator('.cm-content').focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('\nLatest edit');
  await page.keyboard.press('Control+s');
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: 'Save to this folder', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByText('Project saved to folder: Test destination', { exact: true })).toBeVisible();
  await expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0);
  const after = await page.evaluate(() => Reflect.get(window, 'docinSaveFixture')());
  expect(after.picks).toBe(2);
  expect(after.disk['docs/first.md']).toBe('# First\nLatest edit');
  expect(after.disk['docs/nested/second.md']).toBe('# Second');
  expect(after.disk['docs/raw.txt']).toBe('<b>Literal text</b>');
  expect(after.disk['unrelated.txt']).toBe('Keep this file');
  expect(after.writes.at(-1)).toBe('project.json');
  expect(JSON.parse(after.disk['project.json']).files).toHaveLength(3);
});

test('unsupported folder writing downloads every file without calling recovery a disk save', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'showDirectoryPicker', { value: undefined }));
  await page.goto('/');
  await expect(page.locator('.cm-content')).toBeVisible();
  const downloading = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const download = await downloading;
  const contents = unzipSync(new Uint8Array(await readFile((await download.path())!)));
  expect(Object.keys(contents)).toEqual(['project.json', 'docs/first.md', 'docs/nested/second.md', 'docs/raw.txt']);
  expect(strFromU8(contents['docs/nested/second.md'])).toBe('# Second');
  expect(strFromU8(contents['docs/raw.txt'])).toBe('<b>Literal text</b>');
  await expect(page.getByText(/ZIP download started/)).toBeVisible();
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
});

test('cancelling the folder picker leaves the workspace unsaved and recoverable', async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, {
    showDirectoryPicker: async () => { throw new DOMException('Cancelled', 'AbortError'); },
  }));
  await page.goto('/');
  await expect(page.locator('.cm-content')).toBeVisible();
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Save cancelled. Your changes remain in browser recovery.')).toBeVisible();
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
});
