import { test, expect } from '@playwright/test';
import { expectDialogOnTop, startFresh } from './helpers';

test.beforeEach(async ({ page }) => { await startFresh(page); });

test('chooses a callout type and renders its label rather than its source marker', async ({ page }) => {
  await page.getByRole('button', { name: /^Insert/ }).click();
  await page.getByRole('menuitem', { name: 'Callout', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Warning', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Warning', exact: true }).click();
  await expect(page.locator('.cm-content')).toContainText('> [!WARNING]');
  await expect(page.locator('.md-callout-warning')).toContainText('WARNING');
  await expect(page.locator('.md-callout-warning')).not.toContainText('[!WARNING]');
  await expect(page.locator('.cm-content')).toBeFocused();
});

test('chooses a real heading and cancels without inserting a placeholder', async ({ page }) => {
  await page.getByRole('button', { name: /^References/ }).click();
  await page.getByRole('menuitem', { name: 'Heading Reference', exact: true }).click();
  await expectDialogOnTop(page);
  await expect(page.getByRole('list', { name: 'Choose a heading' })).toBeVisible();
  const choice = page.getByRole('dialog').getByRole('button').first();
  const heading = await choice.textContent();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: /^References/ }).click();
  await page.getByRole('menuitem', { name: 'Heading Reference', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: heading?.trim(), exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.cm-content')).toContainText('](#welcome-to-docin)');
});

test('validates figure fields, derives its number, and offers the resulting figure reference', async ({ page }) => {
  await page.getByRole('button', { name: /^Images/ }).click();
  await page.getByRole('menuitem', { name: 'Insert Figure', exact: true }).click();
  await expectDialogOnTop(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Insert figure', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Enter an image URL');
  await page.getByLabel('Image source').fill('icons/icon-192.png');
  await page.getByLabel('Alt text').fill('Docin application icon');
  await page.getByLabel('Caption', { exact: true }).fill('Application icon');
  await page.getByRole('dialog').getByRole('button', { name: 'Insert figure', exact: true }).click();
  await expect(page.locator('.cm-content')).toContainText('^^^');
  await expect(page.locator('.cm-content')).toContainText('^^^ Figure 1: Application icon');
  await page.getByRole('button', { name: /^References/ }).click();
  await page.getByRole('menuitem', { name: 'Figure Reference', exact: true }).click();
  await expectDialogOnTop(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Figure 1: Application icon', exact: true }).click();
  await expect(page.locator('.cm-content')).toContainText('](#figure-1)');
  await expect(page.locator('.preview-content #figure-1')).toHaveText('Figure 1: Application icon');
  await page.locator('.preview-content a[href="#figure-1"]').click();
  await expect(page).toHaveURL(/#figure-1$/);
});

test('cancels the figure input dialog without changing the document', async ({ page }) => {
  const before = await page.locator('.cm-content').textContent();
  await page.getByRole('button', { name: /^Images/ }).click();
  await page.getByRole('menuitem', { name: 'Insert Figure', exact: true }).click();
  await expectDialogOnTop(page);
  await page.getByLabel('Caption', { exact: true }).fill('Discard this');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.cm-content')).toHaveText(before ?? '');
});
