import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const cargo = readFileSync(resolve(root, 'src-tauri', 'Cargo.toml'), 'utf8');
const fixtureCargo = readFileSync(
  resolve(root, 'e2e-native', 'app', 'src-tauri', 'Cargo.toml'),
  'utf8',
);
const productionConfig = JSON.parse(
  readFileSync(resolve(root, 'src-tauri', 'tauri.conf.json'), 'utf8'),
);
const productionCapabilities = JSON.parse(
  readFileSync(resolve(root, 'src-tauri', 'capabilities', 'default.json'), 'utf8'),
);
const nativeCapability = JSON.parse(
  readFileSync(
    resolve(root, 'e2e-native', 'app', 'src-tauri', 'capabilities', 'native-test.json'),
    'utf8',
  ),
);

assert.equal(productionConfig.identifier, 'com.docin.app');
assert.notEqual(productionConfig.app?.withGlobalTauri, true);
assert.ok(!JSON.stringify(productionConfig).includes('native-test'));
assert.ok(!JSON.stringify(productionCapabilities).includes('wdio:'));
assert.ok(productionCapabilities.permissions.length > 0);
assert.deepEqual(nativeCapability.permissions, ['core:default']);
assert.match(
  fixtureCargo,
  /tauri\s*=\s*\{\s*version\s*=\s*"=2\.10\.0"/,
);
assert.match(
  fixtureCargo,
  /native-test\s*=\s*\["dep:tauri-plugin-wdio-webdriver"\]/,
);
assert.match(
  fixtureCargo,
  /tauri-plugin-wdio-webdriver\s*=\s*\{\s*version\s*=\s*"=1\.5\.1",\s*optional\s*=\s*true\s*\}/,
);
assert.ok(!cargo.includes('tauri-plugin-wdio-webdriver'));
assert.ok(!cargo.includes('native-test'));

const productionAssets = resolve(root, 'dist');
assert.ok(existsSync(resolve(productionAssets, 'index.html')), 'Build the production frontend first.');
const forbidden = /@wdio|wdio-webdriver|native-migration\.workspace|NATIVE_WEBDRIVER/i;
const files = [];
function visit(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) visit(path);
    else files.push(path);
  }
}
visit(productionAssets);
for (const file of files) {
  assert.doesNotMatch(readFileSync(file, 'utf8'), forbidden, `${file} contains native test code.`);
}

console.log('Production identifier, capabilities, frontend, and Cargo dependencies are isolated.');
