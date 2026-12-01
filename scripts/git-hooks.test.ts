import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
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
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: '1' };
    const git = (...args: string[]) => spawnSync('git', args, { cwd: directory, env, encoding: 'utf8' });
    expect(git('init', '--quiet').status).toBe(0);
    expect(git('config', '--global', 'core.hooksPath', hooks).status).toBe(0);
    const run = (...args: string[]) => spawnSync(process.execPath, [join(directory, 'scripts', 'setup-git-hooks.mjs'), ...args], { cwd: directory, env, encoding: 'utf8' });
    return { git, run, global, hooks, directory, env };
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

  it('limits the Conventional Commit exception to this repository during real commits', () => {
    const { run, global, hooks, directory, env } = setup();
    const globalHook = join(hooks, 'commit-msg');
    writeFileSync(globalHook, '#!/bin/sh\nhead -n 1 "$1" | grep -Eq \'^#[0-9]+[[:blank:]]+[^[:space:]]\'\n');
    chmodSync(globalHook, 0o755);
    const localHook = join(directory, '.githooks', 'commit-msg');
    copyFileSync(join(root, '.githooks', 'commit-msg'), localHook);
    chmodSync(localHook, 0o755);
    copyFileSync(join(root, 'scripts', 'check-commit-message.mjs'), join(directory, 'scripts', 'check-commit-message.mjs'));
    const before = readFileSync(global, 'utf8');
    const unrelated = fixture();
    expect(spawnSync('git', ['init', '--quiet'], { cwd: unrelated, env }).status).toBe(0);
    // npm's Windows node shim is not a POSIX executable, so resolve this runner explicitly.
    const bin = join(directory, 'hook-bin');
    mkdirSync(bin);
    const node = join(bin, 'node');
    const executable = process.execPath.replaceAll('\\', '/').replaceAll("'", "'\\''");
    writeFileSync(node, `#!/bin/sh\nexec '${executable}' "$@"\n`);
    chmodSync(node, 0o755);
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH';
    const commitEnv = {
      ...env,
      [pathKey]: `${bin}${delimiter}${env[pathKey] ?? ''}`,
      GIT_AUTHOR_NAME: 'Hook fixture',
      GIT_AUTHOR_EMAIL: 'hook-fixture@example.test',
      GIT_COMMITTER_NAME: 'Hook fixture',
      GIT_COMMITTER_EMAIL: 'hook-fixture@example.test',
    };
    const commit = (cwd: string, subject: string) => spawnSync(
      'git', ['-c', 'commit.gpgSign=false', 'commit', '--allow-empty', '-m', subject],
      { cwd, env: commitEnv, encoding: 'utf8' },
    );

    expect(run().status).toBe(0);
    expect(commit(unrelated, 'fix: missing work item').status).not.toBe(0);
    expect(commit(unrelated, '#1234 Include a work item').status).toBe(0);
    const localCommit = commit(directory, 'fix: repository-local exception');
    expect(localCommit.status, localCommit.stderr).toBe(0);
    expect(commit(directory, 'unstructured message').status).not.toBe(0);
    expect(run('--restore').status).toBe(0);
    expect(commit(directory, 'fix: exception was removed').status).not.toBe(0);
    expect(commit(directory, '#1234 Restore work item enforcement').status).toBe(0);
    expect(readFileSync(global, 'utf8')).toBe(before);
  });
});
