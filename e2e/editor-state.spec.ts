import { test, expect } from '@playwright/test';

test('restores independent undo and scroll after switching documents', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('docin-workspace', JSON.stringify({
      version: 3,
      state: {
        files: [
          { path: 'docs/first.md', name: 'first.md', content: Array.from({ length: 400 }, (_, i) => `Line ${i}`).join('\n') },
          { path: 'docs/second.md', name: 'second.md', content: '# Second' },
        ],
        selectedPath: 'docs/first.md', editorMode: 'edit', autoSave: false,
      },
    }));
  });
  await page.goto('/');
  await expect(page.locator('.cm-content')).toBeVisible();
  await page.locator('.cm-content').focus();
  await page.keyboard.insertText('First edit');
  await page.locator('.cm-scroller').evaluate(element => { element.scrollTop = 3000; });
  await expect.poll(() => page.locator('.cm-scroller').evaluate(element => element.scrollTop)).toBeGreaterThan(2900);
  const scroll = await page.locator('.cm-scroller').evaluate(element => element.scrollTop);
  await page.locator('.tree-name').getByText('second.md', { exact: true }).click();
  await page.locator('.cm-content').focus();
  await page.keyboard.insertText('Second edit');
  await page.locator('.tree-name').getByText('first.md', { exact: true }).click();
  await expect.poll(async () => Math.abs(await page.locator('.cm-scroller').evaluate(element => element.scrollTop) - scroll)).toBeLessThan(30);
  await page.locator('.cm-content').focus();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Home');
  await expect(page.locator('.cm-content')).not.toContainText('First edit');
  await page.locator('.tree-name').getByText('second.md', { exact: true }).click();
  await expect(page.locator('.cm-content')).toContainText('Second edit');
  await page.locator('.cm-content').focus();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.cm-content')).toHaveText('# Second');
});
