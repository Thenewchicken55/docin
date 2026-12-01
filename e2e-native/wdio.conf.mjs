import { fileURLToPath } from 'node:url';

const appBinaryPath = process.env.NATIVE_APP_BINARY;
if (!appBinaryPath) {
  throw new Error('Set NATIVE_APP_BINARY to the isolated native-test executable.');
}

export const config = {
  runner: 'local',
  specs: [fileURLToPath(new URL('./migration.spec.mjs', import.meta.url))],
  maxInstances: 1,
  capabilities: [{ browserName: 'tauri' }],
  services: [
    [
      '@wdio/tauri-service',
      {
        appBinaryPath,
        driverProvider: 'embedded',
        startTimeout: 90000,
        commandTimeout: 30000,
      },
    ],
  ],
  framework: 'mocha',
  reporters: ['spec'],
  before: async () => {
    const [windowHandle] = await browser.getWindowHandles();
    if (!windowHandle) throw new Error('The native fixture window did not open.');
    await browser.switchToWindow(windowHandle);
  },
  mochaOpts: {
    timeout: 90000,
  },
  waitforTimeout: 10000,
  logLevel: 'info',
};
