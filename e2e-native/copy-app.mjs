import { chmodSync, copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const variant = process.argv[2];
if (!['legacy', 'proposed'].includes(variant)) {
  throw new Error('Choose the legacy or proposed native-test variant.');
}

const executable = process.platform === 'win32' ? 'docin.exe' : 'docin';
const source = resolve('e2e-native', 'app', 'src-tauri', 'target', 'debug', executable);
const target = resolve(
  'e2e-native',
  'artifacts',
  `docin-${variant}${process.platform === 'win32' ? '.exe' : ''}`,
);

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
chmodSync(target, statSync(source).mode);
console.log(`Copied ${variant} fixture app to ${target}`);
