import { test, expect } from '@playwright/test';
import { chooseMenuItem, openMenu, startFresh } from './helpers';

test.beforeEach(async ({ page }) => {
  await startFresh(page);
});

test.describe('app shell', () => {
  test('loads with title, menubar, sidebar and status bar', async ({ page }) => {
    await expect(page).toHaveTitle('Docin');
    await expect(page.locator('.menu-bar')).toBeVisible();
    await expect(page.locator('.menu-bar-logo')).toHaveText('Docin');
    await expect(page.locator('.status-bar')).toBeVisible();
    await expect(page.locator('.sidebar-title')).toHaveText('Untitled project');
  });

  test('lists the starter documents in the tree', async ({ page }) => {
    await expect(page.locator('.tree-name').first()).toBeVisible();
    await expect(page.locator('.tree-name')).toHaveText(['docs', 'intro.md', 'architecture.md']);
  });

  test('selecting a file shows it in the editor and the status bar', async ({ page }) => {
    await page.getByRole('button', { name: 'architecture.md', exact: true }).click();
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
    await expect(page.locator('.editor-source-panel')).toBeHidden();
    await page.locator('.mode-btn', { hasText: 'Split' }).click();
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\nStill editable after preview.');
    await expect(page.locator('.preview-content')).toContainText('Still editable after preview.');
  });

  test('edits Markdown directly in the preview panel', async ({ page }) => {
    await page.locator('.mode-btn', { hasText: 'Preview' }).click();
    const preview = page.locator('.preview-content');
    await expect(preview).toHaveAttribute('contenteditable', 'true');
    await preview.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Added in preview.');
    await page.locator('.mode-btn', { hasText: 'Edit' }).click();
    await expect(page.locator('.cm-content')).toContainText('Added in preview.');
  });

  test('restores an editable source after booting in persisted preview mode', async ({ page }) => {
    await page.locator('.mode-btn', { hasText: 'Preview' }).click();
    await expect.poll(() => page.evaluate(() => {
      const saved = localStorage.getItem('docin-workspace');
      return saved ? JSON.parse(saved).state.editorMode : null;
    })).toBe('preview');
    await page.reload();

    await expect(page.locator('.mode-btn.active')).toHaveText(/Preview/);
    await page.locator('.mode-btn', { hasText: 'Edit' }).click();
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\nEdited after reload.');
    await expect(page.locator('.cm-content')).toContainText('Edited after reload.');
  });

  test('applies editor preferences without discarding undo history', async ({ page }) => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\nUndo survives preference changes.');

    await openMenu(page, 'View');
    await chooseMenuItem(page, 'Increase Font Size');
    await expect(page.locator('.cm-scroller')).toHaveCSS('font-size', '16px');
    await openMenu(page, 'View');
    await chooseMenuItem(page, 'Toggle Word Wrap');
    await expect(page.locator('.cm-content')).toHaveCSS('white-space', 'pre');
    await openMenu(page, 'View');
    await chooseMenuItem(page, 'Toggle Line Numbers');
    await expect(page.locator('.cm-lineNumbers')).toHaveCount(0);

    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+z');
    await expect(page.locator('.cm-content')).not.toContainText('Undo survives preference changes.');

    await openMenu(page, 'View');
    await chooseMenuItem(page, 'Toggle Word Wrap');
    await expect(page.locator('.cm-content')).toHaveCSS('white-space', 'break-spaces');
  });

  test('theme toggle flips the document theme', async ({ page }) => {
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await page.locator('.status-bar').getByRole('button', { name: /dark|light|auto/i }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('.cm-editor')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('.cm-editor')).toHaveCSS('color', 'rgb(31, 35, 40)');
  });

  test('auto theme follows system changes but an explicit override stays pinned', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    const themeButton = page.locator('.status-bar').getByRole('button', { name: /dark|light|auto/i });
    await themeButton.click();
    await themeButton.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('.cm-editor')).toHaveCSS('background-color', 'rgb(255, 255, 255)');

    await themeButton.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('.cm-editor')).toHaveCSS('background-color', 'rgb(13, 17, 23)');
  });

  test('View menu toggles the sidebar', async ({ page }) => {
    await page.getByRole('menuitem', { name: 'View', exact: true }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Hide Sidebar' }).click();
    await expect(page.locator('.sidebar')).toHaveCount(0);
  });

  test('history starts unavailable while Find opens a working focused search panel', async ({ page }) => {
    await expect(page.locator('.cm-content')).toBeVisible();
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: /Undo/ })).toBeDisabled();
    await page.getByRole('menuitem', { name: /Find/ }).click();
    await expect(page.getByRole('textbox', { name: 'Find', exact: true })).toBeFocused();
  });
});
