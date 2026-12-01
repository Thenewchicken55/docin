import { test, expect } from '@playwright/test';
import { chooseMenuItem, expectChromeBelowDialog, expectDialogOnTop, openMenu, startFresh } from './helpers';

test.beforeEach(async ({ page }) => {
  await startFresh(page);
});

test.describe('dialogs', () => {
  test('New File from the sidebar is centered and above everything', async ({ page }) => {
    await page.getByRole('button', { name: 'New File' }).click();
    await expect(page.getByRole('dialog')).toContainText('New File');
    await expectDialogOnTop(page);
    await expectChromeBelowDialog(page);
  });

  test('New File from the menu creates the file and selects it', async ({ page }) => {
    await openMenu(page, 'File');
    await chooseMenuItem(page, /New File/);
    await expectDialogOnTop(page);

    await page.getByPlaceholder('filename.md').fill('e2e-notes.md');
    await page.getByRole('button', { name: 'Create' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.tree-name')).toHaveText([
      'docs',
      'intro.md',
      'architecture.md',
      'e2e-notes.md',
    ]);
    await expect(page.locator('.status-bar')).toContainText('e2e-notes.md');
  });

  for (const entry of ['sidebar', 'menu']) {
    test(`New File from the ${entry} reports conflicts and invalid paths without closing`, async ({ page }) => {
      if (entry === 'sidebar') {
        await page.getByRole('button', { name: 'New File', exact: true }).click();
      } else {
        await openMenu(page, 'File');
        await chooseMenuItem(page, /New File/);
      }
      const input = page.getByRole('textbox', { name: /File name/ });
      await input.fill('docs\\intro.md');
      await page.getByRole('button', { name: 'Create', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('already exists');
      await expect(input).toBeFocused();
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await input.fill('../outside.md');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('alert')).toContainText('Enter a relative path');
      await input.fill('corrected.md');
      await expect(input).toHaveAttribute('aria-invalid', 'false');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.locator('.tree-name')).toHaveText([
        'docs', 'intro.md', 'architecture.md', 'corrected.md',
      ]);
    });
  }

  test('Rename preserves the original file on conflict and accepts a corrected name', async ({ page }) => {
    await page.getByRole('button', { name: 'Rename intro.md', exact: true }).click();
    const input = page.getByRole('textbox', { name: /File name/ });
    await input.fill('architecture.md');
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('already exists');
    await expect(input).toBeFocused();
    await input.fill('renamed.md');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.tree-name')).toHaveText(['docs', 'renamed.md', 'architecture.md']);
    await expect(page.locator('.cm-content')).toContainText('Welcome to Docin');
  });

  test('Ctrl+N opens the same dialog and Escape closes it', async ({ page }) => {
    const editor = page.locator('.cm-content');
    await editor.click();
    await page.keyboard.press('Control+n');
    await expectDialogOnTop(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(editor).toBeFocused();
    await page.keyboard.type('Still editing');
    await expect(editor).toContainText('Still editing');
  });

  test('creating a file through Ctrl+N focuses the new editor', async ({ page }) => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+n');
    await page.getByPlaceholder('filename.md').fill('keyboard-created.md');
    await page.keyboard.press('Control+n');
    await expect(page.getByPlaceholder('filename.md')).toHaveValue('keyboard-created.md');
    await page.getByRole('button', { name: 'Create', exact: true }).click();

    const editor = page.locator('.cm-content');
    await expect(editor).toBeFocused();
    await page.keyboard.type('New document text');
    await expect(page.locator('.preview-content')).toContainText('New document text');
    await expect(page.locator('.status-bar')).toContainText('keyboard-created.md');
  });

  test('Delete File asks for confirmation in a centered dialog', async ({ page }) => {
    await openMenu(page, 'File');
    await chooseMenuItem(page, 'Delete File');
    await expect(page.getByRole('dialog')).toContainText('Delete File');
    await expectDialogOnTop(page);

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.tree-name')).toHaveCount(3);
  });

  test('sidebar deletion defaults to Cancel, then deletes only the requested file', async ({ page }) => {
    const target = page.getByRole('button', { name: 'Delete architecture.md', exact: true });
    await target.click();
    await expect(page.getByRole('dialog')).toContainText('docs/architecture.md');
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(target).toBeFocused();
    await expect(page.locator('.tree-name')).toHaveCount(3);
    await target.click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.tree-file .tree-name')).toHaveText(['intro.md']);
    await expect(page.locator('.status-bar')).toContainText('intro.md');
    await expect(page.locator('.cm-content')).toBeFocused();
  });

  test('Export Project opens centered with a file summary', async ({ page }) => {
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Export Project/);

    await expect(page.getByRole('dialog')).toContainText('Export Project');
    await expect(page.getByRole('dialog')).toContainText('2 documents (Markdown or plain text)');
    await expect(page.getByLabel('Project name')).toHaveValue('Untitled project');
    await expectDialogOnTop(page);
  });

  test('Import Project opens centered and explains a bad archive', async ({ page }) => {
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Import Project/);
    await expectDialogOnTop(page);

    await page.locator('input[accept=".zip,application/zip"]').setInputFiles({
      name: 'broken.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('this is not a zip'),
    });

    await expect(page.getByRole('alert')).toContainText('could not be read as a .zip');
  });

  test('Compose modal is centered over the app', async ({ page }) => {
    await page.getByRole('button', { name: 'Compose' }).click();
    await expect(page.getByRole('dialog')).toContainText('Compose Document');
    await expect(page.locator('.modal-content')).toBeVisible();
    await expectDialogOnTop(page);
    const box = await page.locator('.modal-content').boundingBox();
    const viewport = page.viewportSize();
    expect(box && viewport).toBeTruthy();
    if (!box || !viewport) return;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5);
  });
});
