import { test, expect } from '@playwright/test';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chooseMenuItem, openMenu, startFresh } from './helpers';

// 1x1 transparent PNG.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG_BYTES = Buffer.from(PNG_BASE64, 'base64');

const zipInput = 'input[accept=".zip,application/zip"]';

test.beforeEach(async ({ page }) => {
  await startFresh(page);
});

test.describe('local images', () => {
  test('uploads a screenshot, embeds it, previews it, and exports its bytes', async ({ page }) => {
    await page.getByRole('button', { name: /^Images/ }).click();
    await page.getByRole('menuitem', { name: 'Insert Figure', exact: true }).click();

    await page.locator('input[aria-label="Upload image"]').setInputFiles({
      name: 'shot.png',
      mimeType: 'image/png',
      buffer: PNG_BYTES,
    });

    await expect(page.getByLabel('Image source')).toHaveValue('images/shot.png');
    await expect(page.getByLabel('Alt text')).toHaveValue('shot');
    await page.getByLabel('Caption', { exact: true }).fill('Uploaded screenshot');
    await page.getByRole('dialog').getByRole('button', { name: 'Insert figure', exact: true }).click();

    await expect(page.locator('.cm-content')).toContainText('![shot](<images/shot.png>)');
    await expect(page.locator('.tree-name').getByText('images', { exact: true })).toBeVisible();
    await expect(page.locator('.tree-name').getByText('shot.png', { exact: true })).toBeVisible();

    const preview = page.locator('.preview-content img');
    await expect(preview).toHaveCount(1);
    await expect(preview).toHaveAttribute('src', /^data:image\/png/);
    await expect(preview).toHaveAttribute('alt', 'shot');

    await openMenu(page, 'File');
    await chooseMenuItem(page, /Export Project/);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download .zip' }).click(),
    ]);
    const zipPath = await download.path();
    const entries = unzipSync(new Uint8Array(await readFile(zipPath!)));
    const imageEntry = entries['docs/images/shot.png'];
    expect(imageEntry).toBeDefined();
    expect(Buffer.from(imageEntry!).equals(PNG_BYTES)).toBe(true);
  });

  test('imports a project whose markdown references a bundled image', async ({ page }) => {
    const entries: Record<string, Uint8Array> = {
      'project.json': strToU8(JSON.stringify({
        schemaVersion: 1,
        app: 'docin',
        name: 'Image project',
        files: [{ path: 'docs/intro.md' }, { path: 'docs/images/pic.png' }],
      })),
      'docs/intro.md': strToU8('# Intro\n\n![Diagram](images/pic.png)\n'),
      'docs/images/pic.png': new Uint8Array(PNG_BYTES),
    };
    const zip = Buffer.from(zipSync(entries));

    await openMenu(page, 'File');
    await chooseMenuItem(page, /Import Project/);
    await page.locator(zipInput).setInputFiles({
      name: 'project.zip',
      mimeType: 'application/zip',
      buffer: zip,
    });
    await page.getByRole('button', { name: 'Import', exact: true }).click();

    await expect(page.locator('.tree-name').getByText('pic.png', { exact: true })).toBeVisible();
    const preview = page.locator('.preview-content img');
    await expect(preview).toHaveCount(1);
    await expect(preview).toHaveAttribute('src', /^data:image\/png/);
    await expect(preview).toHaveAttribute('alt', 'Diagram');
  });
});
