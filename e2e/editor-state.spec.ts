import { test, expect } from '@playwright/test';

test('plain text stays literal and editable without changing Markdown view preferences', async ({ page }) => {
  const text = '# Literal text\n<b>Not HTML</b>\n```js\nalert(1)\n```';
  await page.addInitScript(content => {
    localStorage.setItem('docin-workspace', JSON.stringify({
      version: 3,
      state: {
        files: [
          { path: 'docs/raw.TXT', name: 'raw.TXT', content },
          { path: 'docs/guide.md', name: 'guide.md', content: '# Rendered heading' },
        ],
        selectedPath: 'docs/raw.TXT', editorMode: 'preview', autoSave: false,
      },
    }));
  }, text);
  await page.goto('/');
  for (const line of text.split('\n')) await expect(page.locator('.cm-content')).toContainText(line);
  await expect(page.locator('.editor-preview-panel')).toHaveCount(0);
  await expect(page.locator('.cm-content b, .cm-content script')).toHaveCount(0);
  await expect(page.locator('.status-bar')).toContainText('Plain text');
  await expect(page.getByRole('tablist', { name: 'Editor ribbon' })).toHaveCount(0);
  await page.locator('.tree-name').getByText('guide.md', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Rendered heading', exact: true })).toBeVisible();
  await expect(page.locator('.editor-source-panel')).toBeHidden();
});

test('selection remains painted over the active line in both themes', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.cm-content')).toBeVisible();
  for (const theme of ['dark', 'light']) {
    if (theme === 'light') await page.getByTitle('Theme: dark', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.locator('.cm-content').focus();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Shift+End');
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString().length ?? 0)).toBeGreaterThan(0);
    const paint = await page.locator('.cm-selectionBackground').first().evaluate(element => {
      const rect = element.getBoundingClientRect();
      const line = document.querySelector('.cm-activeLine');
      return {
        width: rect.width,
        height: rect.height,
        selectionColor: getComputedStyle(element).backgroundColor,
        lineColor: line && getComputedStyle(line).backgroundColor,
      };
    });
    expect(paint.width).toBeGreaterThan(30);
    expect(paint.height).toBeGreaterThan(10);
    expect(paint.selectionColor).not.toBe('rgba(0, 0, 0, 0)');
    expect(paint.lineColor, 'opaque active-line paint hides the lower selection layer').toBe('rgba(0, 0, 0, 0)');
  }
});

test('Edit menu performs undo/redo and opens working replace controls', async ({ page }) => {
  await page.goto('/');
  await page.locator('.cm-content').focus();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('Unique edit ');
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Undo/ }).click();
  await expect(page.locator('.cm-content')).not.toContainText('Unique edit');
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Redo/ }).click();
  await expect(page.locator('.cm-content')).toContainText('Unique edit');
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Replace/ }).click();
  await page.getByRole('textbox', { name: 'Find', exact: true }).fill('Unique');
  await page.getByRole('textbox', { name: 'Find', exact: true }).press('Tab');
  await page.getByRole('textbox', { name: 'Replace', exact: true }).fill('Replaced');
  await page.getByRole('textbox', { name: 'Replace', exact: true }).press('Tab');
  await page.getByRole('button', { name: 'replace all', exact: true }).click();
  await expect(page.locator('.cm-content')).toContainText('Replaced edit');
  await expect(page.locator('.cm-content')).not.toContainText('Unique edit');
});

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
  await page.locator('.cm-scroller').hover();
  // Wheel inertia must not change the expected viewport during the file switch.
  await page.locator('.cm-scroller').evaluate(element => {
    element.scrollTo({ top: 3000, behavior: 'instant' });
  });
  await expect.poll(() => page.locator('.cm-scroller').evaluate(element => element.scrollTop)).toBeGreaterThan(500);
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
