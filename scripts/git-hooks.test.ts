import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const temporary: string[] = [];

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'docin-hook-test-'));
  temporary.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('commit message validation', () => {
  it.each([
    ['fix(editor): restore selection\r\n\r\nCo-authored-by: Fixture <fixture@example.com>\r\n', true],
    ['feat!: change a contract\n', true],
    ['#1234 Keep existing numbered commits\n', true],
    ['Merge branch fixture\n', true],
    ['fix:   \n', false],
    ['fix(): missing scope\n', false],
    ['\nfix: missing subject\n', false],
    ['unstructured message\n', false],
  ])('validates %j', (message, valid) => {
    const file = join(fixture(), 'message');
    writeFileSync(file, message);
    const result = spawnSync(process.execPath, [join(root, 'scripts', 'check-commit-message.mjs'), file]);
    expect(result.status).toBe(valid ? 0 : 1);
  });
});

describe('repository hook setup', () => {
  function setup() {
    const directory = fixture();
    const global = join(directory, 'global-config');
    const hooks = join(directory, 'global-hooks');
    mkdirSync(hooks);
    writeFileSync(join(hooks, 'commit-msg'), '#!/bin/sh\nexit 1\n');
    mkdirSync(join(directory, 'scripts'));
    mkdirSync(join(directory, '.githooks'));
    copyFileSync(join(root, 'scripts', 'setup-git-hooks.mjs'), join(directory, 'scripts', 'setup-git-hooks.mjs'));
    writeFileSync(join(directory, '.githooks', 'commit-msg'), '#!/bin/sh\nexit 0\n');
    const env = { ...process.env, GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: '1' };
    const git = (...args: string[]) => spawnSync('git', args, { cwd: directory, env, encoding: 'utf8' });
    expect(git('init', '--quiet').status).toBe(0);
    expect(git('config', '--global', 'core.hooksPath', hooks).status).toBe(0);
    const run = (...args: string[]) => spawnSync(process.execPath, [join(directory, 'scripts', 'setup-git-hooks.mjs'), ...args], { cwd: directory, env, encoding: 'utf8' });
    return { git, run, global, hooks };
  }

  it('is idempotent and restores inherited hooks without changing global configuration', () => {
    const { git, run, global, hooks } = setup();
    const before = readFileSync(global, 'utf8');
    expect(run().status).toBe(0);
    expect(run().status).toBe(0);
    expect(git('config', '--local', '--get', 'core.hooksPath').stdout.trim()).toBe('.githooks');
    expect(run('--restore').status).toBe(0);
    expect(git('config', '--get', 'core.hooksPath').stdout.trim()).toBe(hooks);
    expect(readFileSync(global, 'utf8')).toBe(before);
  });

  it('preserves a previous local path and refuses to discard additional hooks', () => {
    const { git, run, hooks } = setup();
    expect(git('config', '--local', 'core.hooksPath', hooks).status).toBe(0);
    writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\nexit 0\n');
    expect(run().status).not.toBe(0);
    expect(git('config', '--local', '--get', 'core.hooksPath').stdout.trim()).toBe(hooks);
    rmSync(join(hooks, 'pre-commit'));
    expect(run().status).toBe(0);
    expect(run('--restore').status).toBe(0);
    expect(git('config', '--local', '--get', 'core.hooksPath').stdout.trim()).toBe(hooks);
  });
});
