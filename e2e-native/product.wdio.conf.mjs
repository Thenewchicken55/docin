import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const application = process.env.PRODUCT_BINARY;
if (!application) throw new Error('PRODUCT_BINARY must identify an extracted product executable.');
if (process.platform !== 'linux') throw new Error('This configuration requires an isolated Linux display.');

export const config = {
  hostname: '127.0.0.1',
  port: 4444,
  runner: 'local',
  specs: [fileURLToPath(new URL('./product.spec.mjs', import.meta.url))],
  maxInstances: 1,
  connectionRetryTimeout: 15000,
  connectionRetryCount: 0,
  capabilities: [{ 'tauri:options': { application } }],
  framework: 'mocha',
  reporters: ['spec'],
  before: async () => {
    const [handle] = await browser.getWindowHandles();
    if (!handle) throw new Error('The packaged product did not open a window.');
    await browser.switchToWindow(handle);
  },
  afterTest: async (_test, _context, { passed }) => {
    if (!passed) {
      const directory = process.env.PRODUCT_REPORT_DIRECTORY;
      const found = spawnSync('xdotool', ['search', '--onlyvisible', '--class', '.'], { encoding: 'utf8' });
      if (found.error) throw found.error;
      const windows = found.stdout.trim().split('\n').filter(Boolean).map(id => ({
        id,
        title: spawnSync('xdotool', ['getwindowname', id], { encoding: 'utf8' }).stdout.trim(),
      }));
      writeFileSync(join(directory, 'native-windows.json'), `${JSON.stringify(windows, null, 2)}\n`);
      const desktop = spawnSync('import', ['-window', 'root', join(directory, 'native-desktop.png')], {
        encoding: 'utf8',
      });
      if (desktop.error) throw desktop.error;
      if (desktop.status !== 0) throw new Error(`Native screenshot failed: ${desktop.stderr}`);
      writeFileSync(join(directory, 'failure.txt'), await $('body').getText());
      await browser.saveScreenshot(join(directory, 'failure.png'));
    }
  },
  mochaOpts: { timeout: 90000 },
  waitforTimeout: 15000,
  logLevel: 'warn',
};
