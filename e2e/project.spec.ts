import { test, expect } from '@playwright/test';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_PROJECT_ENTRIES } from '../src/lib/project/format';
import { chooseMenuItem, expectDialogOnTop, openMenu, startFresh } from './helpers';

const zipInput = 'input[accept=".zip,application/zip"]';

function projectZip(files: Record<string, string>): Buffer {
  const entries: Record<string, Uint8Array> = {};
  for (const [path, text] of Object.entries(files)) entries[path] = strToU8(text);
  return Buffer.from(zipSync(entries));
}

const metadata = JSON.stringify({
  schemaVersion: 1,
  app: 'docin',
  name: 'Imported Docs',
  selectedPath: 'docs/imported.md',
  files: [{ path: 'docs/imported.md' }],
  settings: { theme: 'light' },
});

test.beforeEach(async ({ page }) => {
  await startFresh(page);
});

test.describe('project export', () => {
  test('downloads a zip named after the project', async ({ page }) => {
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Export Project/);

    await expect(page.getByLabel('Project name')).toHaveValue('Untitled project');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download .zip' }).click(),
    ]);

    expect(download.suggestedFilename()).toBe('untitled-project.zip');
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
  });

  test('uses the edited project name for the file', async ({ page }) => {
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Export Project/);
    await page.getByLabel('Project name').fill('Handbook 2026');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download .zip' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('handbook-2026.zip');
  });
});

test.describe('project import', () => {
  test('imports an actual selected directory and exports nested Markdown and plain text intact', async ({ page }, testInfo) => {
    const folder = testInfo.outputPath('folder-project');
    await mkdir(join(folder, 'docs', 'nested'), { recursive: true });
    const text = '# Literal text\n<b>Do not interpret this</b>\n```js\nalert(1)\n```';
    await writeFile(join(folder, 'project.json'), JSON.stringify({
      schemaVersion: 1, app: 'docin', name: 'Folder round trip',
      files: [{ path: 'docs/nested/guide.md' }, { path: 'docs/raw.TXT' }],
    }));
    await writeFile(join(folder, 'docs', 'nested', 'guide.md'), '# Nested guide');
    await writeFile(join(folder, 'docs', 'raw.TXT'), text);
    await page.evaluate(() => { Object.defineProperty(window, 'showDirectoryPicker', { value: undefined, configurable: true }); });
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Import Project/);
    await expect(page.getByLabel('Project folder')).toHaveAttribute('webkitdirectory', '');
    for (let attempt = 0; attempt < 2; attempt++) {
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Choose folder...' }).click();
      await (await chooser).setFiles(folder);
      await expect(page.getByRole('dialog')).toContainText('Folder round trip');
    }
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page.locator('.tree-name').getByText('raw.TXT', { exact: true })).toBeVisible();
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Export Project/);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download .zip', exact: true }).click();
    const download = await downloading;
    const path = await download.path();
    expect(path).not.toBeNull();
    const archive = unzipSync(await readFile(path!));
    expect(strFromU8(archive['docs/raw.TXT'])).toBe(text);
    expect(strFromU8(archive['docs/nested/guide.md'])).toBe('# Nested guide');
    expect(JSON.parse(strFromU8(archive['project.json'])).files).toEqual([
      { path: 'docs/nested/guide.md' }, { path: 'docs/raw.TXT' },
    ]);
  });

  for (const identicalContent of [false, true]) {
    test(`replaces the active editor without restoring old undo (identical content: ${identicalContent})`, async ({ page }) => {
      const importedContent = '# Replacement\n\nImported at the same path.';
      await page.locator('.cm-content').click();
      if (identicalContent) {
        await page.keyboard.press('Control+a');
        await page.keyboard.type(importedContent);
      } else {
        await page.keyboard.press('Control+End');
        await page.keyboard.type('\nContent from the old workspace.');
      }
      await openMenu(page, 'File');
      await chooseMenuItem(page, /Import Project/);
      await page.locator(zipInput).setInputFiles({
        name: 'replacement.zip',
        mimeType: 'application/zip',
        buffer: projectZip({
          'project.json': JSON.stringify({
            schemaVersion: 1,
            app: 'docin',
            name: 'Replacement',
            selectedPath: 'docs/intro.md',
            files: [{ path: 'docs/intro.md' }],
          }),
          'docs/intro.md': importedContent,
        }),
      });
      await page.getByRole('button', { name: 'Import', exact: true }).click();

      const guard = page.getByRole('dialog', { name: 'Keep your workspace changes?' });
      if (!identicalContent) {
        await guard.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(page.locator('.cm-content')).toContainText('Content from the old workspace.');
        await page.getByRole('button', { name: 'Import', exact: true }).click();
      }
      await guard.getByRole('button', { name: 'Discard changes', exact: true }).click();
      await expect(page.locator('.cm-content')).toContainText('Imported at the same path.');
      await page.locator('.cm-content').click();
      await page.keyboard.press('Control+z');
      await expect(page.locator('.cm-content')).toContainText('Imported at the same path.');
      await expect(page.locator('.cm-content')).not.toContainText('Content from the old workspace.');
      await page.keyboard.press('Control+End');
      await page.keyboard.type('\nEditing the replacement.');
      await expect(page.locator('.preview-content')).toContainText('Imported at the same path.');
      await expect(page.locator('.preview-content')).toContainText('Editing the replacement.');
    });
  }

  test('rejects excessive archive entries without changing the current workspace', async ({ page }) => {
    const previous = await page.locator('.tree-name').allTextContents();
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Import Project/);
    await page.locator(zipInput).setInputFiles({
      name: 'too-many.zip',
      mimeType: 'application/zip',
      buffer: projectZip(Object.fromEntries(
        Array.from({ length: MAX_PROJECT_ENTRIES + 1 }, (_, index) => [`ignored/${index}.bin`, ''])
      )),
    });

    await expect(page.getByRole('alert')).toContainText(`more than ${MAX_PROJECT_ENTRIES} entries`);
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
    await expect(page.locator('.tree-name')).toHaveText(previous);
  });

  test('replaces the workspace from a zip', async ({ page }) => {
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Import Project/);
    await expectDialogOnTop(page);

    await page.locator(zipInput).setInputFiles({
      name: 'project.zip',
      mimeType: 'application/zip',
      buffer: projectZip({
        'project.json': metadata,
        'docs/imported.md': '# Imported\n\nCame from a zip.',
      }),
    });

    await expect(page.getByRole('dialog')).toContainText('Imported Docs — 1 file');
    await page.getByRole('button', { name: 'Import' }).click();

    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    await expect(page.locator('.tree-name')).toHaveText(['imported.md']);
    await expect(page.locator('.status-bar')).toContainText('imported.md');
    await expect(page.locator('.preview-content')).toContainText('Came from a zip.');
  });

  test('merges into the workspace and renames collisions', async ({ page }) => {
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Import Project/);

    await page.locator(zipInput).setInputFiles({
      name: 'project.zip',
      mimeType: 'application/zip',
      buffer: projectZip({
        'project.json': JSON.stringify({
          schemaVersion: 1,
          app: 'docin',
          name: 'Merge Me',
          files: [{ path: 'docs/intro.md' }],
        }),
        'docs/intro.md': '# Imported intro',
      }),
    });

    await expect(page.getByRole('dialog')).toContainText('Merge Me');
    await page.getByLabel('Merge into current workspace').check();
    await page.getByRole('button', { name: 'Import' }).click();

    await expect(page.locator('.tree-name')).toHaveText([
      'docs',
      'intro.md',
      'architecture.md',
      'intro-2.md',
    ]);
  });

  test('refuses a zip without project.json', async ({ page }) => {
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Import Project/);

    await page.locator(zipInput).setInputFiles({
      name: 'no-metadata.zip',
      mimeType: 'application/zip',
      buffer: projectZip({ 'docs/only.md': '# Only' }),
    });

    await expect(page.getByRole('alert')).toContainText('project.json is missing');
  });

  test('refuses a newer schema version', async ({ page }) => {
    await openMenu(page, 'File');
    await chooseMenuItem(page, /Import Project/);

    await page.locator(zipInput).setInputFiles({
      name: 'future.zip',
      mimeType: 'application/zip',
      buffer: projectZip({
        'project.json': JSON.stringify({ schemaVersion: 99, app: 'docin', files: [] }),
        'docs/a.md': '# A',
      }),
    });

    await expect(page.getByRole('alert')).toContainText('schema version 99');
  });
});
