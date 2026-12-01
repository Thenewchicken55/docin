import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { chromium, expect } from '@playwright/test';

if (process.platform !== 'win32') throw new Error('This runner requires Windows WebView2.');
const binary = resolve(process.env.PRODUCT_BINARY);
const root = resolve(process.env.PRODUCT_REPORT_DIRECTORY);
const project = join(root, 'saved-project');
const profile = join(root, 'isolated-profile');
const picker = resolve('e2e-native', 'select-windows-folder.ps1');
const port = 9473;
const intro = '# Windows product smoke\n\nNative editing and preview work.';
const architecture = '# Windows architecture\n\nThe second document must also reach disk.';
const updated = `${intro}\n\nNative rewrite confirmed.`;
let app;
let browser;
const pageErrors = [];

async function launch() {
  const probe = createServer();
  await new Promise((accept, reject) => {
    probe.once('error', reject);
    probe.listen(port, '127.0.0.1', accept);
  });
  await new Promise((accept, reject) => probe.close(error => error ? reject(error) : accept()));
  app = spawn(binary, [], {
    env: {
      ...process.env,
      ...(process.env.GITHUB_ACTIONS === 'true' ? {} : {
        APPDATA: join(profile, 'roaming'),
        LOCALAPPDATA: join(profile, 'local'),
      }),
      WEBVIEW2_USER_DATA_FOLDER: join(profile, 'webview'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
    },
    stdio: 'inherit',
  });
  let spawnError;
  app.once('error', error => { spawnError = error; });
  await expect.poll(async () => {
    if (spawnError) throw spawnError;
    if (app.exitCode !== null) throw new Error(`Product exited during startup: ${app.exitCode}`);
    try {
      return (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
    } catch (error) {
      if (error.cause?.code !== 'ECONNREFUSED') throw error;
      return false;
    }
  }, { timeout: 30000 }).toBe(true);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const [context] = browser.contexts();
  const page = context.pages()[0] ?? await context.waitForEvent('page', { timeout: 15000 });
  page.on('pageerror', error => pageErrors.push(error.message));
  await expect(page.locator('.cm-content')).toBeVisible();
  assert.equal(await page.evaluate(() => Boolean(window.__TAURI_INTERNALS__)), true);
  return page;
}

function chooseFolder(cancel = false) {
  execFileSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', picker,
    '-ProcessId', String(app.pid), '-Destination', project, ...(cancel ? ['-Cancel'] : []),
  ], { stdio: 'inherit', timeout: 25000 });
}

async function closeProduct() {
  if (app && app.exitCode === null) {
    execFileSync('powershell.exe', [
      '-NoProfile', '-Command',
      `if (-not (Get-Process -Id ${app.pid}).CloseMainWindow()) { throw 'The owned product window did not close.' }`,
    ], { stdio: 'inherit' });
    await expect.poll(() => app.exitCode, { timeout: 15000 }).not.toBe(null);
  }
  if (browser) await browser.close();
  await expect.poll(async () => {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
      return false;
    } catch (error) {
      if (error.cause?.code !== 'ECONNREFUSED') throw error;
      return true;
    }
  }, { timeout: 15000 }).toBe(true);
}

mkdirSync(project, { recursive: true });
for (const name of ['roaming', 'local', 'webview']) mkdirSync(join(profile, name), { recursive: true });
try {
  let page = await launch();
  const editor = page.locator('.cm-content');
  await editor.fill(intro);
  await expect(page.locator('.editor-preview-panel h1')).toHaveText('Windows product smoke');
  await page.getByRole('button', { name: 'architecture.md', exact: true }).click();
  await editor.fill(architecture);
  await page.getByRole('button', { name: 'intro.md', exact: true }).click();
  await expect(editor).toContainText('Native editing and preview work.');

  await editor.press('Control+s');
  chooseFolder(true);
  await expect(page.getByText('Saving or opening workspace...', { exact: true })).toHaveCount(0);
  assert.equal(existsSync(join(project, 'project.json')), false);
  await expect(editor).toContainText('Native editing and preview work.');
  await editor.press('Control+s');
  chooseFolder();
  await expect.poll(() => existsSync(join(project, 'project.json'))).toBe(true);
  assert.equal(readFileSync(join(project, 'docs', 'intro.md'), 'utf8'), intro);
  assert.equal(readFileSync(join(project, 'docs', 'architecture.md'), 'utf8'), architecture);

  await editor.fill(updated);
  if (process.env.PRODUCT_EXPECT_AUTHORING === 'true') {
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Undo/ }).click();
    await expect(editor).not.toContainText('Native rewrite confirmed.');
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Redo/ }).click();
    await expect(editor).toContainText('Native rewrite confirmed.');
  }
  await editor.press('Control+s');
  await expect.poll(() => readFileSync(join(project, 'docs', 'intro.md'), 'utf8')).toBe(updated);
  assert.equal(readFileSync(join(project, 'docs', 'architecture.md'), 'utf8'), architecture);
  await page.screenshot({ path: join(root, 'product.png') });
  await closeProduct();
  page = await launch();
  await expect(page.locator('.cm-content')).toContainText('Native rewrite confirmed.');
  await expect(page.locator('.editor-preview-panel h1')).toHaveText('Windows product smoke');
  assert.deepEqual(pageErrors, []);
  await closeProduct();
  writeFileSync(join(root, 'result.json'), `${JSON.stringify({
    result: 'passed',
    binary,
    checks: ['native-runtime', 'edit', 'preview', 'document-switch', 'native-picker-cancel',
      'verified-native-folder-picker', 'whole-project-disk-save', 'subsequent-disk-save',
      'process-relaunch-recovery', 'no-page-errors'],
    authoringMenus: process.env.PRODUCT_EXPECT_AUTHORING === 'true',
  }, null, 2)}\n`);
  console.log(`Windows product passed: ${binary}`);
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (page && !page.isClosed()) {
    writeFileSync(join(root, 'failure.txt'), await page.locator('body').innerText());
    await page.screenshot({ path: join(root, 'failure.png') });
  } else if (app?.pid && app.exitCode === null) {
    const diagnostics = execFileSync('powershell.exe', ['-NoProfile', '-Command', `
      Get-Process -Id ${app.pid} | Select-Object Id,MainWindowTitle,Responding,Path | ConvertTo-Json
      Get-CimInstance Win32_Process -Filter "ParentProcessId = ${app.pid}" |
        Select-Object ProcessId,ParentProcessId,ExecutablePath | ConvertTo-Json
    `], { encoding: 'utf8' });
    writeFileSync(join(root, 'startup.txt'), diagnostics);
  }
  throw error;
} finally {
  if (app?.exitCode === null && app.pid) {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `
      function Stop-OwnedTree([int]$processId) {
        foreach ($child in @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $processId")) {
          Stop-OwnedTree $child.ProcessId
        }
        if (Get-Process -Id $processId -ErrorAction SilentlyContinue) {
          Stop-Process -Id $processId -ErrorAction Stop
        }
      }
      Stop-OwnedTree ${app.pid}
    `]);
  }
  if (browser?.isConnected()) await browser.close();
}
