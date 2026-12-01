import { fileURLToPath } from 'node:url';

const application = process.env.PRODUCT_BINARY;
if (!application) throw new Error('PRODUCT_BINARY must identify an extracted product executable.');
if (process.platform !== 'linux') throw new Error('This configuration requires an isolated Linux display.');

export const config = {
  hostname: '127.0.0.1',
  port: 4444,
  runner: 'local',
  specs: [fileURLToPath(new URL('./product.spec.mjs', import.meta.url))],
  maxInstances: 1,
  capabilities: [{ 'tauri:options': { application } }],
  framework: 'mocha',
  reporters: ['spec'],
  before: async () => {
    const [handle] = await browser.getWindowHandles();
    if (!handle) throw new Error('The packaged product did not open a window.');
    await browser.switchToWindow(handle);
  },
  afterTest: async (_test, _context, { passed }) => {
    if (!passed) await browser.saveScreenshot(`${process.env.PRODUCT_REPORT_DIRECTORY}/failure.png`);
  },
  mochaOpts: { timeout: 90000 },
  waitforTimeout: 15000,
  logLevel: 'warn',
};
