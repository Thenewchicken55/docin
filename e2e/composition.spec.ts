import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expectDialogOnTop } from './helpers';

const files = [
  { path: 'docs/one.md', name: 'one.md', content: '# Same\n\nDistinct A\n\n[Second](nested/two.md#same)' },
  { path: 'docs/nested/two.md', name: 'two.md', content: '# Same\n\nDistinct B' },
  { path: 'docs/three.md', name: 'three.md', content: '# Third\n\nDistinct C' },
  { path: 'docs/empty.md', name: 'empty.md', content: '' },
  { path: 'docs/plain.txt', name: 'plain.txt', content: 'Do not compose me' },
];
const expected = '# Same\n\nDistinct A\n\n[Second](#same-1)\n\n# Same\n\nDistinct B\n\n# Third\n\nDistinct C';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(files => localStorage.setItem('docin-workspace', JSON.stringify({
    version: 3, state: { files, selectedPath: files[0].path, compositionPaths: [files[0].path], autoSave: false },
  })), files);
  await page.goto('/');
  await expect(page.locator('.cm-content')).toBeVisible();
});

test('all Markdown files produce identical preview, real clipboard text and downloaded bytes', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await expectDialogOnTop(page);
  const dialog = page.getByRole('dialog', { name: 'Compose Document' });
  await expect(dialog.getByRole('checkbox')).toHaveCount(4);
  for (const checkbox of await dialog.getByRole('checkbox').all()) await expect(checkbox).toBeChecked();
  await expect(dialog.getByLabel('docs/empty.md (empty)')).toBeChecked();
  await expect(dialog).not.toContainText('docs/plain.txt');
  await expect(dialog.locator('.composed-preview h1').first()).toHaveText('Same');
  const headingPrefix = await dialog.locator('.composed-preview [data-heading-prefix]').getAttribute('data-heading-prefix');
  await expect(dialog.locator('.composed-preview a').first()).toHaveAttribute('href', `#${headingPrefix}same-1`);
  await dialog.getByRole('button', { name: 'Copy to Clipboard' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Composition copied to clipboard.');
  // Windows clipboard text uses native CRLF line endings.
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')).toBe(expected);
  await dialog.getByLabel('File name', { exact: true }).fill('All Documents.MD.md');
  const pendingDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download .md' }).click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toBe('all-documents.md');
  expect(await readFile((await download.path())!, 'utf8')).toBe(expected);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Compose', exact: true })).toBeFocused();
});

test('choices stay deliberate while open, reset on reopening, and the composer fits tablet dimensions', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 600 });
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await expectDialogOnTop(page);
  const dialog = page.getByRole('dialog', { name: 'Compose Document' });
  await expect(dialog.getByLabel('File name', { exact: true })).toBeFocused();
  await dialog.getByLabel('docs/nested/two.md').uncheck();
  await expect(dialog.getByRole('list', { name: 'Composition warnings' })).toContainText('excluded documents are not embedded');
  await dialog.getByLabel('File name', { exact: true }).fill('Changed title');
  await expect(dialog.getByLabel('docs/nested/two.md')).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Clear selection' }).click();
  await expect(dialog.getByRole('button', { name: 'Download .md' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Select all' }).click();
  await dialog.getByLabel('docs/one.md').uncheck();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Insert', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Compose Document', exact: true }).click();
  await expectDialogOnTop(page);
  await expect(dialog.getByLabel('docs/one.md')).toBeChecked();
  await page.mouse.click(4, 4);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Insert', exact: true })).toBeFocused();
});
