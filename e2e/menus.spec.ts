import { expect, test } from '@playwright/test';
import { expectDialogOnTop, openMenu, chooseMenuItem } from './helpers';

test('ribbon callouts dismiss outside and reference dialogs restore focus', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Insert' }).click();
  await expect(page.getByRole('button', { name: 'Table', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Callout', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Note', exact: true })).toBeVisible();
  await page.mouse.click(1000, 500);
  await expect(page.getByRole('menuitem', { name: 'Note', exact: true })).toHaveCount(0);

  await page.getByRole('tab', { name: 'References' }).click();
  const headingReference = page.getByRole('button', { name: 'Heading Reference', exact: true });
  await headingReference.click();
  await expectDialogOnTop(page);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(headingReference).toBeFocused();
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
