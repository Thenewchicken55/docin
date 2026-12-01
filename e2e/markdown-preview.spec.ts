import { expect, test } from '@playwright/test';
import { startFresh } from './helpers';

const productionCsp = [
  "default-src 'self'",
  "script-src 'self' 'report-sample'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' asset: data: blob: https: http:",
  "font-src 'self' data:",
  "connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "form-action 'none'",
].join('; ');

test.beforeEach(async ({ page }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname !== '/' && url.pathname !== '/index.html') {
      await route.continue();
      return;
    }

    const response = await route.fetch();
    const html = (await response.text()).replace(
      '<head>',
      `<head><meta http-equiv="Content-Security-Policy" content="${productionCsp}">`,
    );
    await route.fulfill({ response, body: html });
  });
  await startFresh(page);
});

test('renders local Mermaid diagrams and highlighted code under the production CSP', async ({ page }) => {
  const externalRequests: string[] = [];
  const consoleErrors: string[] = [];
  const origin = new URL(page.url()).origin;
  page.on('request', request => {
    if (new URL(request.url()).origin !== origin) externalRequests.push(request.url());
  });
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  const source = [
    '# Browser preview',
    '',
    '```javascript',
    'const answer = 42;',
    '```',
    '',
    '> [!NOTE]',
    '> Static callout label.',
    '',
    '```mermaid',
    'flowchart LR',
    '  A[Start] --> B[Finish]',
    '```',
    '',
    '```mermaid',
    'sequenceDiagram',
    '  Alice->>Bob: Hello',
    '  Bob-->>Alice: Hi',
    '```',
  ].join('\n');

  const editor = page.locator('.cm-content');
  await editor.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(source);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();

  const diagrams = page.locator('.preview-content .md-mermaid-svg svg');
  await expect(diagrams).toHaveCount(2, { timeout: 15_000 });
  await expect(page.locator('.preview-content')).toContainText('Start');
  await expect(page.locator('.preview-content')).toContainText('Finish');
  await expect(page.locator('.preview-content')).toContainText('Hello');
  await expect(page.locator('.preview-content .md-callout-label')).toHaveText('NOTE');
  await expect(page.locator('.preview-content .hljs-keyword')).toHaveText('const');

  const darkDiagramId = await diagrams.first().getAttribute('id');
  const darkTokenColor = await page.locator('.preview-content .hljs-keyword').evaluate(element => getComputedStyle(element).color);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await expect.poll(() => page.locator('.preview-content .hljs-keyword').evaluate(element => getComputedStyle(element).color)).not.toBe(darkTokenColor);
  await expect.poll(() => diagrams.first().getAttribute('id')).not.toBe(darkDiagramId);
  expect(externalRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
