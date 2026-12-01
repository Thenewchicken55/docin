import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const variant = process.argv[2];
if (!['legacy', 'proposed'].includes(variant)) {
  throw new Error('Choose the legacy or proposed native-test variant.');
}

const root = process.cwd();
const fixtureRoot = resolve(root, 'e2e-native', 'app');
const fixtureIcon = resolve(fixtureRoot, 'src-tauri', 'icons', 'icon.png');
const tauriCli = resolve(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
mkdirSync(resolve(fixtureRoot, 'src-tauri', 'icons'), { recursive: true });
copyFileSync(resolve(root, 'src-tauri', 'icons', 'icon.png'), fixtureIcon);
const args = [
  tauriCli,
  'build',
  '--debug',
  '--no-bundle',
  '--features',
  'native-test',
  '--ignore-version-mismatches',
  '--',
  '--locked',
];
if (variant === 'proposed') {
  args.splice(2, 0, '--config', 'src-tauri/tauri.native-test-proposed.conf.json');
}

const result = spawnSync(process.execPath, args, {
  cwd: fixtureRoot,
  stdio: 'inherit',
});
if (result.error) throw result.error;
if (result.status !== 0) process.exitCode = result.status ?? 1;
