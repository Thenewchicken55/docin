import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { expectDialogOnTop } from './helpers';

let server: Server;
let origin: string;
let workerVersion = 0;

test.beforeAll(async () => {
  const root = resolve('dist');
  server = createServer(async (request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    const relative = pathname === '/' ? 'index.html' : pathname.slice(1).split('/').join(sep);
    const file = resolve(root, relative);
    if (!file.startsWith(`${root}${sep}`)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(file);
      const types: Record<string, string> = {
        '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
        '.json': 'application/json', '.png': 'image/png',
      };
      response.writeHead(200, {
        'Content-Type': types[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      response.end(pathname === '/sw.js' ? `${body.toString()}\n// Test update ${workerVersion}` : body);
    } catch (error) {
      response.writeHead(500).end(String(error));
    }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Offline test server did not start');
  origin = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

async function openOfflineApp(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => { throw new Error('Offline updates must not open a file picker.'); },
    });
  });
  await page.goto(origin);
  await expect(page.locator('.cm-content')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
}

async function stageUpdate(page: Page) {
  workerVersion += 1;
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.update();
  });
  await expect(page.getByRole('button', { name: 'Review update' })).toBeVisible();
  await page.getByRole('button', { name: 'Review update' }).click();
  await expectDialogOnTop(page);
  await expect(page.getByRole('button', { name: 'Later' })).toBeFocused();
}

test('reloads the cached application offline without losing document edits', async ({ page, context }) => {
  await openOfflineApp(page);
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('\nOffline recovery check');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.cm-content')).toContainText('Offline recovery check');
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('\n\n```mermaid\nflowchart LR\n  A[Offline] --> B[Ready]\n```\n\n```javascript\nconst cached = true;\n```');
  await expect(page.locator('.preview-content .md-mermaid-svg svg')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('.preview-content .hljs-keyword')).toHaveText('const');
});

test('defers updates, refuses to interrupt another tab, then explicitly saves and reloads', async ({ page, context }) => {
  await openOfflineApp(page);
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('\nKeep through update');
  await page.evaluate(() => { document.body.dataset.testSession = 'original'; });
  await stageUpdate(page);
  await page.getByRole('button', { name: 'Later' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-test-session', 'original');
  const other = await context.newPage();
  await other.goto(origin);
  await expect(other.locator('.cm-content')).toBeVisible();
  await page.getByRole('button', { name: 'Review update' }).click();
  await page.getByRole('button', { name: 'Keep recovery and reload' }).click();
  await expect(page.getByText('Close other Docin tabs before updating. Their unsaved edits must not be interrupted.')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-test-session', 'original');
  await other.close();
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: 'Keep recovery and reload' }).click(),
  ]);
  await expect(page.locator('.cm-content')).toContainText('Keep through update');
  await expect(page.locator('body')).not.toHaveAttribute('data-test-session', 'original');
});

test('keeps the active version when browser persistence fails before an update', async ({ page }) => {
  await openOfflineApp(page);
  await page.evaluate(() => {
    document.body.dataset.testSession = 'unsaved-session';
    Storage.prototype.setItem = () => { throw new DOMException('Test quota exhaustion', 'QuotaExceededError'); };
  });
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('\nUnsaved during quota exhaustion');
  await stageUpdate(page);
  await page.getByRole('button', { name: 'Keep recovery and reload' }).click();
  await expect(page.getByText('Changes could not be saved to browser storage. Export a project ZIP before updating.')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-test-session', 'unsaved-session');
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state)).toBe('installed');
});
