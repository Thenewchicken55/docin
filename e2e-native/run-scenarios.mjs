import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const artifactDirectory = resolve(root, 'e2e-native', 'artifacts');
const snapshotPath = resolve(artifactDirectory, 'legacy-snapshot.json');
const scenarioReportPath = resolve(artifactDirectory, 'scenarios.json');
const wdio = resolve(root, 'node_modules', '@wdio', 'cli', 'bin', 'wdio.js');
const scenarios = [
  ['legacy-seed', 'legacy'],
  ['legacy-relaunch', 'legacy'],
  ['proposed-clean', 'proposed'],
  ['proposed-existing', 'proposed'],
  ['proposed-existing-relaunch', 'proposed'],
  ['handoff-stage-interruption', 'proposed'],
  ['handoff-commit-interruption', 'proposed'],
  ['handoff-retry', 'proposed'],
  ['legacy-rollback-check', 'legacy'],
];
const results = [];

mkdirSync(artifactDirectory, { recursive: true });
rmSync(snapshotPath, { force: true });
rmSync(scenarioReportPath, { force: true });

try {
  for (const [scenario, variant] of scenarios) {
    const appBinaryPath = resolve(
      artifactDirectory,
      `docin-${variant}${process.platform === 'win32' ? '.exe' : ''}`,
    );
    const env = {
      ...process.env,
      NATIVE_APP_BINARY: appBinaryPath,
      NATIVE_SCENARIO: scenario,
      NATIVE_SNAPSHOT_PATH: snapshotPath,
      TAURI_WEBDRIVER_PORT: '4445',
    };
    const command = process.platform === 'linux' ? 'xvfb-run' : process.execPath;
    const args =
      process.platform === 'linux'
        ? ['-a', process.execPath, wdio, 'run', 'e2e-native/wdio.conf.mjs']
        : [wdio, 'run', 'e2e-native/wdio.conf.mjs'];
    const outcome = spawnSync(command, args, {
      cwd: root,
      env,
      encoding: 'utf8',
      stdio: 'inherit',
    });
    const result = {
      scenario,
      variant,
      status: outcome.status === 0 ? 'passed' : 'failed',
      exitCode: outcome.status,
      signal: outcome.signal,
    };
    results.push(result);
    writeFileSync(scenarioReportPath, `${JSON.stringify(results, null, 2)}\n`);
    if (outcome.error) throw outcome.error;
    if (outcome.status !== 0) {
      throw new Error(`${scenario} failed with exit code ${outcome.status}.`);
    }
  }
} finally {
  rmSync(snapshotPath, { force: true });
  writeFileSync(scenarioReportPath, `${JSON.stringify(results, null, 2)}\n`);
}

console.log(`Completed ${results.length} isolated native migration scenarios.`);
