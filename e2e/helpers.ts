import { expect, type Page } from '@playwright/test';

/** Reset persisted workspace state and reload, so each test starts from starter files. */
export async function startFresh(page: Page) {
  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(page.locator('.menu-bar')).toBeVisible();
}

export async function openMenu(page: Page, name: string) {
  await page.getByRole('menuitem', { name, exact: true }).click();
  await expect(page.locator('.menu-dropdown').first()).toBeVisible();
}

export async function chooseMenuItem(page: Page, name: string | RegExp) {
  await page.locator('.menu-dropdown').getByRole('menuitem', { name }).click();
}

/**
 * A dialog must be fully on screen, horizontally and vertically centered, and the
 * topmost element at its center — this is what catches "dialog under the overlay"
 * and "dialog laid out at the end of the page" regressions that jsdom cannot see.
 */
export async function expectDialogOnTop(page: Page) {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error('Dialog or viewport has no size');

  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5);
  expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
  expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThanOrEqual(2);

  const topmost = await page.evaluate(() => {
    const element = document.querySelector('[role="dialog"]');
    if (!element) return false;
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2
    );
    return Boolean(hit && element.contains(hit));
  });
  expect(topmost, 'dialog is covered by another element').toBe(true);

  const stacking = await page.evaluate(() => {
    const content = document.querySelector('[role="dialog"]');
    const backdrop = document.querySelector('.dialog-backdrop, .modal-backdrop');
    if (!content) return 'no-dialog';
    if (!backdrop) return 'ok';
    // A nested content element paints above its backdrop by DOM order.
    if (backdrop.contains(content)) return 'ok';
    const z = (element: Element) => Number(window.getComputedStyle(element).zIndex) || 0;
    return z(content) > z(backdrop) ? 'ok' : 'behind-backdrop';
  });
  expect(stacking, 'dialog is not painted above its backdrop').toBe('ok');
}

/** The status bar and menu bar must never float above an open dialog. */
export async function expectChromeBelowDialog(page: Page) {
  const covered = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return 'no dialog';
    const rect = dialog.getBoundingClientRect();
    const hits = [document.elementFromPoint(rect.x + rect.width / 2, rect.y + 2)];
    if (hits.some((hit) => hit && dialog.contains(hit))) return 'ok';
    return 'covered';
  });
  expect(covered).toBe('ok');
}
