import { expect, test } from '@playwright/test';
import { expectDialogOnTop, openMenu, chooseMenuItem } from './helpers';

test('toolbar dismisses outside and on Escape, and hands focus to reference dialogs', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Insert [▶▼]/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Table', exact: true })).toBeVisible();
  await page.mouse.click(1000, 500);
  await expect(page.getByRole('menuitem', { name: 'Table', exact: true })).toHaveCount(0);
  const references = page.getByRole('button', { name: /^References [▶▼]/ });
  await references.click();
  await page.keyboard.press('Escape');
  await expect(references).toBeFocused();
  await references.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expectDialogOnTop(page);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(references).toBeFocused();
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('platform shortcuts and Help actions are real, keyboard reachable dialogs', async ({ page }) => {
  await page.goto('/');
  await openMenu(page, 'File');
  await expect(page.getByRole('menuitem', { name: /^Save/ })).toContainText('Ctrl+S');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menuitem', { name: /^Replace/ })).toContainText('Ctrl+H');
  await page.keyboard.press('Escape');
  await openMenu(page, 'Help');
  await chooseMenuItem(page, 'Keyboard Shortcuts');
  await expectDialogOnTop(page);
  await expect(page.getByRole('dialog')).toContainText('Ctrl+H');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await openMenu(page, 'Help');
  await chooseMenuItem(page, 'About Docin');
  await expectDialogOnTop(page);
  await expect(page.getByRole('dialog')).toContainText('Docin version');
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Source code' })).toHaveAttribute('href', 'https://github.com/Thenewchicken55/docin');
});
