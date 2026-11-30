import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
});

test.describe('unsupported viewport', () => {
  test('shows the minimum screen requirements without workspace controls', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Docin needs a larger screen' })).toBeVisible();
    await expect(page.getByText(/768 pixels wide and 600 pixels tall/)).toBeVisible();
    await expect(page.locator('.cm-content')).toHaveCount(0);
    await expect(page.locator('.editor-pane')).toHaveCount(0);
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    await expect(page.getByRole('tab')).toHaveCount(0);
  });

  test('does not expose dialogs through desktop shortcuts', async ({ page }) => {
    await page.keyboard.press('Control+n');
    await page.keyboard.press('Control+Shift+P');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.unsupported-screen')).toBeVisible();
  });

  test('checks both dimensions and accepts the exact minimum', async ({ page }) => {
    for (const viewport of [
      { width: 767, height: 1024 },
      { width: 1024, height: 599 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(page.locator('.unsupported-screen')).toBeVisible();
      await expect(page.locator('.editor-pane')).toHaveCount(0);
    }

    await page.setViewportSize({ width: 768, height: 600 });
    await expect(page.locator('.editor-pane')).toBeVisible();
    await expect(page.locator('.unsupported-screen')).toHaveCount(0);
  });

  test('preserves documents while moving into and out of unsupported sizes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const editor = page.locator('.cm-content');
    await editor.fill('# Preserved while resizing');
    await expect(page.locator('.preview-content')).toContainText('Preserved while resizing');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.unsupported-screen')).toBeVisible();
    await expect(page.locator('.editor-pane')).toHaveCount(0);

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(editor).toContainText('# Preserved while resizing');
    await expect(page.locator('.preview-content')).toContainText('Preserved while resizing');
  });
});
