import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { expectDialogOnTop, openMenu, chooseMenuItem } from './helpers';

test('runs native folder/save guards under production CSP using an isolated IPC fixture', async ({ page }) => {
  const csp: string = JSON.parse(readFileSync(resolve('src-tauri', 'tauri.conf.json'), 'utf8')).app.security.csp;
  await page.route('http://127.0.0.1:4173/', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
  });
  await page.addInitScript(() => {
    const calls: string[] = [];
    const violations: string[] = [];
    Object.defineProperty(window, '__DOCIN_COMMANDS__', { value: calls });
    Object.defineProperty(window, '__DOCIN_CSP__', { value: violations });
    document.addEventListener('securitypolicyviolation', event => { violations.push(event.violatedDirective); });
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (command: string) => {
          calls.push(command);
          if (command === 'plugin:event|listen') return 1;
          if (command === 'plugin:event|unlisten') return;
          if (command === 'open_workspace_folder') return {
            token: 'test-root', name: 'Test folder',
            entries: [{ path: 'docs/native.md', text: '# Native fixture' }],
          };
          if (command === 'save_workspace') {
            if (Reflect.get(window, '__DOCIN_FAIL_SAVE__')) throw new Error('External change test');
            return;
          }
          throw new Error(`Unexpected IPC command: ${command}`);
        },
      },
    });
  });
  await page.goto('/');
  await expect(page.locator('.cm-content')).toBeVisible();
  await openMenu(page, 'File');
  await chooseMenuItem(page, 'Open Workspace Folder...');
  await expectDialogOnTop(page);
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await page.evaluate(() => Reflect.get(window, '__DOCIN_COMMANDS__'))).not.toContain('open_workspace_folder');
  await openMenu(page, 'File');
  await chooseMenuItem(page, 'Open Workspace Folder...');
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.locator('.cm-content')).toContainText('# Native fixture');
  await page.locator('.cm-content').focus();
  await page.keyboard.insertText('Saved native edit');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => Reflect.get(window, '__DOCIN_COMMANDS__'))).toContain('save_workspace');
  await page.evaluate(() => { Reflect.set(window, '__DOCIN_FAIL_SAVE__', true); });
  await page.keyboard.insertText('Keep failed edit');
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('alert')).toContainText('External change test');
  await expect(page.locator('.status-bar')).toContainText('Unsaved changes');
  expect(await page.evaluate(() => Reflect.get(window, '__DOCIN_CSP__'))).toEqual([]);
});
