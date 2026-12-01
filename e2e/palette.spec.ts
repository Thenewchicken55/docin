import { test, expect } from '@playwright/test';
import { chooseMenuItem, expectDialogOnTop, openMenu, startFresh } from './helpers';

test.beforeEach(async ({ page }) => {
  await startFresh(page);
});

test.describe('command palette', () => {
  test('opens with Ctrl+Shift+P and closes with Escape', async ({ page }) => {
    await page.keyboard.press('Control+Shift+P');
    await expect(page.locator('[role="dialog"]')).toBeVisible();
    await expect(page.locator('[cmdk-input]')).toBeVisible();

    await page.keyboard.press('Control+Shift+P');
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    await page.keyboard.press('Control+Shift+P');
    await expect(page.locator('[role="dialog"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
  });

  test('opens from Insert → Command Palette (regression: menu was a no-op)', async ({ page }) => {
    await openMenu(page, 'Insert');
    await chooseMenuItem(page, /Command Palette/);

    await expect(page.locator('[cmdk-input]')).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText('intro.md');
    await expectDialogOnTop(page);
  });

  test('lists files, view and project commands', async ({ page }) => {
    await page.keyboard.press('Control+Shift+P');
    await expect(page.getByRole('dialog')).toContainText('Switch to Split Mode');
    await expect(page.getByRole('dialog')).toContainText('Toggle Word Wrap');
    await expect(page.getByRole('dialog')).toContainText('Import Project');
    await expect(page.getByRole('dialog')).toContainText('Export Project');
  });

  test('creates a file through the shared New File form', async ({ page }) => {
    await page.keyboard.press('Control+Shift+P');
    await page.locator('[cmdk-input]').fill('new-file');
    await page.keyboard.press('Enter');
    await page.getByRole('textbox', { name: /File name/ }).fill('from-palette.md');
    await page.keyboard.press('Enter');

    await expect(page.locator('.tree-name')).toHaveText([
      'docs',
      'intro.md',
      'architecture.md',
      'from-palette.md',
    ]);
  });

  test('keeps a failed create open until its conflicting filename is corrected', async ({ page }) => {
    await page.keyboard.press('Control+Shift+P');
    await page.locator('[cmdk-input]').fill('new-file');
    await page.keyboard.press('Enter');
    const input = page.getByRole('textbox', { name: /File name/ });
    await input.fill('./intro.md');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toContainText('already exists');
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await input.fill('corrected-palette.md');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.tree-name')).toHaveText([
      'docs', 'intro.md', 'architecture.md', 'corrected-palette.md',
    ]);
  });

  test('uses the shared safe delete confirmation', async ({ page }) => {
    await page.keyboard.press('Control+Shift+P');
    await page.locator('[cmdk-input]').fill('delete-file');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('docs/intro.md');
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.tree-name')).toHaveCount(3);

    await page.keyboard.press('Control+Shift+P');
    await page.locator('[cmdk-input]').fill('delete-file');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.tree-file .tree-name')).toHaveText(['architecture.md']);
    await expect(page.locator('.cm-content')).toBeFocused();
  });

  test('switches editor mode from the palette', async ({ page }) => {
    await page.keyboard.press('Control+Shift+P');
    await page.locator('[cmdk-input]').fill('edit-mode');
    await page.keyboard.press('Enter');
    await expect(page.locator('.mode-btn.active')).toHaveText('Edit');
  });
});
