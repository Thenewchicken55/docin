import { test, expect } from '@playwright/test';
import { startFresh } from './helpers';

test.beforeEach(async ({ page }) => {
  await startFresh(page);
});

test.describe('app shell', () => {
  test('loads with title, menubar, sidebar and status bar', async ({ page }) => {
    await expect(page).toHaveTitle('Docin');
    await expect(page.locator('.menu-bar')).toBeVisible();
    await expect(page.locator('.menu-bar-logo')).toHaveText('Docin');
    await expect(page.locator('.status-bar')).toBeVisible();
    await expect(page.locator('.sidebar-title')).toHaveText('Docin');
  });

  test('lists the starter documents in the tree', async ({ page }) => {
    await expect(page.locator('.tree-name').first()).toBeVisible();
    await expect(page.locator('.tree-name')).toHaveText(['docs', 'intro.md', 'architecture.md']);
  });

  test('selecting a file shows it in the editor and the status bar', async ({ page }) => {
    await page.getByRole('button', { name: 'architecture.md' }).click();
    await expect(page.locator('.status-bar')).toContainText('architecture.md');
    await expect(page.locator('.cm-content')).toContainText('Architecture');
  });

  test('typing in the editor updates the preview', async ({ page }) => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n\nHello from the browser suite.');
    await expect(page.locator('.preview-content')).toContainText('Hello from the browser suite.');
  });

  test('mode buttons switch the editor mode', async ({ page }) => {
    await page.locator('.mode-btn', { hasText: 'Edit' }).click();
    await expect(page.locator('.mode-btn.active')).toHaveText(/Edit/);
    await page.locator('.mode-btn', { hasText: 'Preview' }).click();
    await expect(page.locator('.mode-btn.active')).toHaveText(/Preview/);
  });

  test('theme toggle flips the document theme', async ({ page }) => {
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await page.locator('.status-bar').getByRole('button', { name: /dark|light|auto/i }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
  });

  test('View menu toggles the sidebar', async ({ page }) => {
    await page.getByRole('menuitem', { name: 'View', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Toggle Sidebar' }).click();
    await expect(page.locator('.sidebar')).toHaveCount(0);
  });

  test('unimplemented menu items stay visible and disabled', async ({ page }) => {
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: /Undo/ })).toBeDisabled();
    await expect(page.getByRole('menuitem', { name: /Find/ })).toBeDisabled();
  });
});
