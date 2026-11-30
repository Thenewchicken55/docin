import { test, expect } from '@playwright/test';
import { startFresh } from './helpers';

test.beforeEach(async ({ page }) => {
  await startFresh(page);
});

test('keyboard-focused file actions are visible without hover', async ({ page }) => {
  const tree = page.getByRole('tree', { name: 'File explorer' });
  await tree.focus();
  await page.keyboard.press('Tab');
  const rename = page.getByRole('button', { name: 'Rename intro.md', exact: true });
  await expect(rename).toBeFocused();
  await expect(rename.locator('..')).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Rename File' })).toBeVisible();
});

test('side panels remain bounded from 4K to tablet after resizing', async ({ page }) => {
  await page.setViewportSize({ width: 3840, height: 2160 });
  await page.locator('.cm-content').fill('# Resize audit\n\n[@sec:missing]');
  const sidebar = page.locator('.ide-sidebar');
  const lint = page.locator('.lint-sidebar');
  await expect(lint).toBeVisible();
  await expect.poll(async () => (await sidebar.boundingBox())?.width ?? Infinity).toBeLessThanOrEqual(360.5);
  await expect.poll(async () => (await lint.boundingBox())?.width ?? Infinity).toBeLessThanOrEqual(420.5);

  const before = await sidebar.boundingBox();
  await page.getByRole('separator').first().press('ArrowRight');
  await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 0).toBeGreaterThan(before?.width ?? 0);
  const resized = await sidebar.boundingBox();
  if (!resized) throw new Error('Sidebar has no size after resizing');

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => Math.abs(((await sidebar.boundingBox())?.width ?? 0) - resized.width)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.locator('.cm-content')).toContainText('# Resize audit');
  await expect(page.getByRole('button', { name: 'Preview', exact: true })).toBeInViewport({ ratio: 1 });
});

test.describe('touch tablet', () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });

  test('long filenames keep large file actions visible and clickable', async ({ page }) => {
    const name = 'a-very-long-document-filename-for-tablet-layout-regression.md';
    await page.keyboard.press('Control+n');
    await page.getByPlaceholder('filename.md').fill(name);
    await page.getByRole('button', { name: 'Create', exact: true }).click();

    const actions = [
      page.getByRole('button', { name: `Rename ${name}`, exact: true }),
      page.getByRole('button', { name: `Delete ${name}`, exact: true }),
    ];
    for (const action of actions) {
      await expect(action).toBeInViewport({ ratio: 1 });
      await expect(action.locator('..')).toHaveCSS('opacity', '1');
      const box = await action.boundingBox();
      if (!box) throw new Error('File action has no size');
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const overflow = await page.locator('.sidebar-content').evaluate(element => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await actions[0].tap();
    await expect(page.getByRole('dialog', { name: 'Rename File' })).toBeVisible();
  });

  test('mode controls remain usable with the lint panel open', async ({ page }) => {
    await page.locator('.cm-content').fill('# Responsive viewport audit\n\n[@sec:missing]');
    await expect(page.locator('.lint-sidebar')).toBeVisible();
    await page.getByRole('button', { name: 'Preview', exact: true }).tap();
    await expect(page.locator('.editor-source-panel')).toBeHidden();
    await page.getByRole('button', { name: 'Split', exact: true }).tap();
    await expect(page.locator('.cm-content')).toBeVisible();
    await expect(page.locator('.preview-content')).toContainText('Responsive viewport audit');
    const source = await page.locator('.editor-source-panel').boundingBox();
    const preview = await page.locator('.editor-preview-panel').boundingBox();
    if (!source || !preview) throw new Error('Split view panels have no size');
    expect(preview.y).toBeGreaterThanOrEqual(source.y + source.height - 1);
    const headingOverflow = await page.locator('.preview-content h1').evaluate(element => element.scrollWidth - element.clientWidth);
    expect(headingOverflow).toBeLessThanOrEqual(1);
  });
});

test('the browser favicon resolves to an image', async ({ page, request }) => {
  const icon = await page.locator('link[rel="icon"]').getAttribute('href');
  if (!icon) throw new Error('No browser favicon is configured');
  const response = await request.get(icon);
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toContain('image/');
});
