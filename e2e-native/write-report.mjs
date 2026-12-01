import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const artifactDirectory = resolve(root, 'e2e-native', 'artifacts');
const reportPath = resolve(artifactDirectory, 'compatibility-report.json');
const scenariosPath = resolve(artifactDirectory, 'scenarios.json');
const scenarios = existsSync(scenariosPath)
  ? JSON.parse(readFileSync(scenariosPath, 'utf8'))
  : [];

function hashFile(path) {
  return existsSync(path)
    ? createHash('sha256').update(readFileSync(path)).digest('hex')
    : null;
}

function hashTree(path) {
  if (!existsSync(path)) return null;
  const files = [];
  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = resolve(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else files.push(file);
    }
  }
  visit(path);
  const hash = createHash('sha256');
  for (const file of files.sort()) {
    hash.update(relative(path, file));
    hash.update(hashFile(file));
  }
  return hash.digest('hex');
}

function binaryHash(variant) {
  return hashFile(
    resolve(
      artifactDirectory,
      `docin-${variant}${process.platform === 'win32' ? '.exe' : ''}`,
    ),
  );
}

const configFiles = [
  'src-tauri/tauri.conf.json',
  'e2e-native/app/src-tauri/tauri.conf.json',
  'e2e-native/app/src-tauri/tauri.native-test-proposed.conf.json',
  'src-tauri/capabilities/default.json',
  'e2e-native/app/src-tauri/capabilities/native-test.json',
  'e2e-native/app/src-tauri/Cargo.toml',
  'e2e-native/app/src-tauri/Cargo.lock',
  'e2e-native/app/src-tauri/icons/icon.png',
  'e2e-native/vite.config.ts',
  'e2e-native/index.html',
  'e2e-native/fixture.ts',
  'e2e-native/migration.spec.mjs',
  'e2e-native/run-scenarios.mjs',
  'e2e-native/wdio.conf.mjs',
  'package.json',
  'bun.lock',
];
const report = {
  schemaVersion: 1,
  testedAt: new Date().toISOString(),
  platform: {
    runnerOs: process.env.RUNNER_OS ?? process.platform,
    runnerImage: process.env.ImageOS ?? process.env.RUNNER_OS ?? 'unspecified',
    architecture: process.arch,
  },
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  identifiers: {
    legacy: 'com.docin.app',
    proposed: 'io.github.thenewchicken55.docin',
  },
  appVersion: '0.1.1 fixture build',
  fixtureTauriVersion: '2.10.0',
  embeddedDriverVersion: 'tauri-plugin-wdio-webdriver 1.5.1',
  productionTauriVersion: '2.13.0',
  scopeLimitation:
    'This native storage fixture is not the production app binary and does not establish installed-v0.1.1 upgrade compatibility.',
  fixtureExecutablesSha256: {
    legacy: binaryHash('legacy'),
    proposed: binaryHash('proposed'),
  },
  frontendBuildSha256: {
    production: hashTree(resolve(root, 'dist')),
    nativeFixture: hashTree(resolve(root, 'dist-native-test')),
  },
  configSha256: Object.fromEntries(
    configFiles.map((file) => [file, hashFile(resolve(root, file))]),
  ),
  scenarios,
  result:
    process.env.NATIVE_MATRIX_STATUS === 'success' &&
    scenarios.length === 9 &&
    scenarios.every((entry) => entry.status === 'passed')
      ? 'passed'
      : 'failed-or-incomplete',
  recovery: [
    'No real profile was read, copied, or modified.',
    'The legacy-ID copy remains in place throughout the fixture handoff and rollback checks.',
    'For installed users, keep the existing legacy installation and its project folders until a separately approved and validated bridge release is available.',
  ],
};

mkdirSync(artifactDirectory, { recursive: true });
writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Wrote compatibility report to ${reportPath}`);
