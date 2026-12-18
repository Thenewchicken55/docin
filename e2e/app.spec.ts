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

  test('formats and inserts content in the preview with the ribbon', async ({ page }) => {
    await page.locator('.cm-content').click();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.insertText('Hello world\n\nSecond paragraph');
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const preview = page.locator('.preview-content');
    await expect(preview).toHaveAttribute('contenteditable', 'true');
    await expect(preview).toHaveText('Hello world\n\nSecond paragraph');

    await page.evaluate(() => {
      const previewRoot = document.querySelector<HTMLElement>('.preview-content')!;
      previewRoot.focus();
      const text = previewRoot.querySelector('p')!.firstChild!;
      const index = text.textContent!.indexOf('world');
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + 'world'.length);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.getByRole('button', { name: 'Bold', exact: true }).click();
    await expect(preview.locator('strong')).toHaveText('world');

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.locator('.cm-content')).toContainText('Hello **world**');

    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await preview.locator('p').nth(1).click();
    await page.getByLabel('Paragraph style').selectOption('heading2');
    await expect(preview.locator('h2')).toHaveText('Second paragraph');

    await preview.locator('h2').click();
    await page.keyboard.press('End');
    await page.getByRole('tab', { name: 'Insert' }).click();
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await expect(preview.locator('table')).toBeVisible();
    await page.getByRole('button', { name: 'Checklist', exact: true }).click();
    const checkboxes = preview.locator('input[type="checkbox"]');
    await expect(checkboxes).toHaveCount(3);
    await checkboxes.first().click();
    await expect(checkboxes.first()).toBeChecked();

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.locator('.cm-content')).toContainText('## Second paragraph');
    await expect(page.locator('.cm-content')).toContainText('| Column 1 | Column 2 | Column 3 |');
    await expect(page.locator('.cm-content')).toContainText('- [x] Task 1');

    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(preview.locator('table')).toHaveCount(1);
    await page.getByRole('button', { name: 'architecture.md', exact: true }).click();
    await expect(preview).toContainText('Architecture');
    await expect(preview.locator('table')).toHaveCount(0);
    await page.getByRole('button', { name: 'intro.md', exact: true }).click();
    await expect(preview.locator('table')).toHaveCount(1);
    await expect(preview.locator('ul.contains-task-list')).toHaveCount(1);
  });

  test('undoes and redoes preview edits without leaving Preview mode', async ({ page }) => {
    await page.locator('.cm-content').click();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.insertText('Hello world');
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const preview = page.locator('.preview-content');
    await expect(preview).toHaveAttribute('contenteditable', 'true');
    await expect(preview).toHaveText('Hello world');

    await page.evaluate(() => {
      const previewRoot = document.querySelector<HTMLElement>('.preview-content')!;
      previewRoot.focus();
      const text = previewRoot.querySelector('p')!.firstChild!;
      const index = text.textContent!.indexOf('world');
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + 'world'.length);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.getByRole('button', { name: 'Bold', exact: true }).click();
    await expect(preview.locator('strong')).toHaveText('world');

    await openMenu(page, 'Edit');
    const undoItem = page.locator('.menu-dropdown').getByRole('menuitem', { name: /^Undo/ });
    await expect(undoItem).not.toHaveAttribute('aria-disabled', 'true');
    await undoItem.click();
    await expect(preview.locator('strong')).toHaveCount(0);
    await expect(preview).toHaveText('Hello world');
    await expect(page.locator('.mode-btn.active')).toHaveText(/Preview/);

    await openMenu(page, 'Edit');
    await page.locator('.menu-dropdown').getByRole('menuitem', { name: /^Redo/ }).click();
    await expect(preview.locator('strong')).toHaveText('world');
    await page.keyboard.press('Control+z');
    await expect(preview.locator('strong')).toHaveCount(0);
    await expect(preview).toHaveText('Hello world');
    await expect(page.locator('.mode-btn.active')).toHaveText(/Preview/);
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
