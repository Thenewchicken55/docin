import { test, expect } from '@playwright/test';

const sourcePath = 'docs/first/intro.md';
const targetPath = 'docs/second/intro.md';
const targetContent = '# Target\n\n' + Array.from({ length: 160 }, (_, index) => `Paragraph ${index}.\n`).join('\n') + '\n# Target\n\nTarget tail.';
const files = [
  { path: sourcePath, name: 'intro.md', content: '# First\n\n[Next](../second/intro.md#target-1)\n\n[Broken](missing.md#gone)' },
  { path: targetPath, name: 'intro.md', content: targetContent },
  { path: 'docs/raw.txt', name: 'raw.txt', content: '# Not a Markdown heading' },
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(files => localStorage.setItem('docin-workspace', JSON.stringify({
    version: 3, state: { files, selectedPath: 'docs/first/intro.md', editorMode: 'split', autoSave: false },
  })), files);
  await page.goto('/');
  await expect(page.locator('.preview-content')).toBeVisible();
  await page.getByRole('button', { name: 'Outline', exact: true }).click();
  await expect(page.getByRole('region', { name: targetPath, exact: true }).getByRole('button', { name: 'Target', exact: true }).last()).toBeEnabled();
  await page.getByRole('button', { name: 'Explorer', exact: true }).click();
});

test('outline groups every Markdown path and navigates to the actual duplicate source heading', async ({ page }) => {
  await page.getByRole('button', { name: 'Outline', exact: true }).click();
  const target = page.getByRole('region', { name: targetPath, exact: true });
  await expect(target.getByRole('button', { name: 'Target', exact: true })).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'docs/raw.txt' })).toHaveCount(0);
  await target.getByRole('button', { name: 'Target', exact: true }).nth(1).click();
  await expect(page.locator('.cm-activeLine')).toHaveText('# Target');
  await expect.poll(() => page.locator('.cm-scroller').evaluate(element => element.scrollTop)).toBeGreaterThan(1000);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('docin-workspace')!).state.selectedPath)).toBe(targetPath);
  await expect(page.locator('.editor-preview-panel')).toContainText('Target tail.');
});

test('preview links open the right workspace file without a new tab or changing preview-only mode', async ({ page }) => {
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.locator('.preview-content').getByRole('link', { name: 'Next', exact: true }).click();
  await expect(page.locator('.preview-content')).toContainText('Target tail.');
  await expect(page.locator('.editor-source-panel')).toBeHidden();
  await expect.poll(() => page.locator('.preview-content').evaluate(element => element.scrollTop)).toBeGreaterThan(1000);
  await expect(page.locator('.preview-content h1').last()).toBeInViewport();
  expect(page.context().pages()).toHaveLength(1);
  await page.getByRole('button', { name: 'Outline', exact: true }).click();
  await page.getByRole('region', { name: sourcePath, exact: true }).getByRole('button', { name: 'First', exact: true }).click();
  await page.locator('.preview-content').getByRole('link', { name: 'Broken', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Document not found: docs/first/missing.md');
  await expect(page.locator('.preview-content')).toContainText('First');
});

test('heading picker searches full paths and inserts a real cross-file duplicate anchor', async ({ page }) => {
  await page.getByRole('button', { name: /^References/ }).click();
  await page.getByRole('menuitem', { name: 'Heading Reference', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Choose a heading' });
  await dialog.getByLabel('Search headings or file paths').fill(targetPath);
  const choices = dialog.getByRole('button', { name: /docs\/second\/intro.md/ });
  await expect(choices).toHaveCount(2);
  await choices.last().click();
  await expect(page.locator('.cm-content')).toContainText('[Target](../second/intro.md#target-1)');
  await expect(dialog).toHaveCount(0);
});
