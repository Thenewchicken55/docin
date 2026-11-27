import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
});

test.describe('narrow viewport', () => {
  test('shows the preview-only workspace instead of the editor', async ({ page }) => {
    await expect(page.getByText(/Preview only on this screen size/)).toBeVisible();
    await expect(page.locator('.cm-content')).toHaveCount(0);
    await expect(page.locator('.editor-pane')).toHaveCount(0);
  });

  test('reduces the menubar to View', async ({ page }) => {
    await expect(page.getByRole('menuitem', { name: 'View', exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'File', exact: true })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Insert', exact: true })).toHaveCount(0);
  });

  test('switching file tabs updates the preview', async ({ page }) => {
    await page.getByRole('tab', { name: 'architecture.md' }).click();
    await expect(page.locator('.mobile-preview-pane')).toContainText('Architecture');
  });

  test('returns to the editor when the viewport widens', async ({ page }) => {
    await expect(page.getByText(/Preview only on this screen size/)).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator('.editor-pane')).toBeVisible();
  });
});
