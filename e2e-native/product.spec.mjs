import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const destination = resolve(process.env.PRODUCT_PROJECT_DIRECTORY);
const reportDirectory = resolve(process.env.PRODUCT_REPORT_DIRECTORY);
const intro = '# Packaged product smoke\n\nNative editing and preview work.';
const architecture = '# Packaged architecture\n\nThe second document must also be saved.';
const suffix = '\n\nSecond native disk write.';

async function replaceSource(text) {
  await $('.cm-content').click();
  await browser.keys(['Control', 'a']);
  await typeText(text);
}

async function typeText(text) {
  const lines = text.split('\n');
  for (const [index, line] of lines.entries()) {
    if (index) await browser.keys('Enter');
    if (line) await browser.keys(line);
  }
}

async function expectText(selector, text) {
  await browser.waitUntil(async () => (await $(selector).getText()).includes(text), {
    timeoutMsg: `Expected ${selector} to contain ${JSON.stringify(text)}.`,
  });
}

async function selectNativeFolder() {
  let window;
  await browser.waitUntil(() => {
    // Portal chooser titles can be empty, unlike their stable GTK application class.
    const result = spawnSync('xdotool', [
      'search', '--onlyvisible', '--class', '^[Xx]dg-desktop-portal-gtk$',
    ], { encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status !== 0 && result.status !== 1) throw new Error(result.stderr);
    const matches = result.stdout.trim().split('\n').filter(Boolean);
    if (matches.length > 1) throw new Error('Expected only one folder picker on the isolated display.');
    [window] = matches;
    return Boolean(window);
  }, { timeoutMsg: 'The real native folder picker did not open.' });
  execFileSync('xdotool', ['windowactivate', '--sync', window]);
  execFileSync('xdotool', ['key', '--clearmodifiers', 'alt+Home']);
  const result = execFileSync('python3', [
    fileURLToPath(new URL('./select-linux-folder.py', import.meta.url)), destination,
  ], { encoding: 'utf8', timeout: 35000 });
  writeFileSync(join(reportDirectory, 'native-picker.json'), result);
}

describe('unmodified packaged Docin product', () => {
  it('edits, previews, saves every document through native IO, and restores after relaunch', async () => {
    mkdirSync(destination, { recursive: true });
    mkdirSync(reportDirectory, { recursive: true });
    const completed = [];
    function record(check) {
      completed.push(check);
      writeFileSync(join(reportDirectory, 'progress.json'), `${JSON.stringify({
        result: 'in_progress', completed,
      }, null, 2)}\n`);
    }
    await $('.cm-content').waitForDisplayed();
    assert.equal(await browser.execute(() => Boolean(window.__TAURI_INTERNALS__)), true);

    await replaceSource(intro);
    await expectText('.editor-preview-panel h1', 'Packaged product smoke');
    await $('button=architecture.md').click();
    await replaceSource(architecture);
    await expectText('.editor-preview-panel h1', 'Packaged architecture');
    await $('button=intro.md').click();
    await expectText('.cm-content', 'Native editing and preview work.');
    record('native-edit-preview-document-switch');

    await browser.keys(['Control', 's']);
    await selectNativeFolder();
    record('verified-native-picker-action');
    const introPath = join(destination, 'docs', 'intro.md');
    const architecturePath = join(destination, 'docs', 'architecture.md');
    await browser.waitUntil(() => existsSync(join(destination, 'project.json')), {
      timeoutMsg: 'Native Save did not create project.json in the selected synthetic folder.',
    });
    assert.equal(readFileSync(introPath, 'utf8'), intro);
    assert.equal(readFileSync(architecturePath, 'utf8'), architecture);
    assert.equal(JSON.parse(readFileSync(join(destination, 'project.json'), 'utf8')).app, 'docin');
    record('whole-project-disk-save');

    await $('.cm-content').click();
    await browser.keys(['Control', 'End']);
    await typeText(suffix);
    await browser.keys(['Control', 's']);
    await browser.waitUntil(() => readFileSync(introPath, 'utf8') === intro + suffix, {
      timeoutMsg: 'Subsequent native Save did not update the existing project folder.',
    });
    assert.equal(readFileSync(architecturePath, 'utf8'), architecture);
    record('subsequent-disk-save');
    await browser.saveScreenshot(join(reportDirectory, 'before-relaunch.png'));
    await browser.reloadSession();
    const [handle] = await browser.getWindowHandles();
    assert.ok(handle, 'The packaged product must reopen after ending its first native session.');
    await browser.switchToWindow(handle);
    await expectText('.cm-content', 'Second native disk write.');
    await expectText('.editor-preview-panel h1', 'Packaged product smoke');
    record('process-relaunch-recovery');
    execFileSync('import', ['-window', 'root', join(reportDirectory, 'product.png')]);
    writeFileSync(join(reportDirectory, 'result.json'), `${JSON.stringify({
      result: 'passed',
      platform: process.platform,
      architecture: process.arch,
      binary: process.env.PRODUCT_BINARY,
      checks: ['native-runtime', 'edit', 'preview', 'document-switch', 'native-folder-picker',
        'whole-project-disk-save', 'subsequent-disk-save', 'process-relaunch-recovery'],
    }, null, 2)}\n`);
  });
});
