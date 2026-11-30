import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('./check-release.mjs', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

describe('release version check', () => {
  it('accepts a tag matching all application manifests from another directory', () => {
    const result = spawnSync(process.execPath, [script, `v${pkg.version}`], {
      cwd: fileURLToPath(new URL('../src', import.meta.url)),
      encoding: 'utf8',
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Release versions match v${pkg.version}`);
  });

  it.each([undefined, '0.1.0', 'v999.0.0', 'v0.1.0; echo injected'])(
    'rejects a missing, mismatched or malformed tag: %s',
    (tag) => {
      const result = spawnSync(process.execPath, [script, ...(tag ? [tag] : [])], {
        encoding: 'utf8',
      });

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(`Release tag must be v${pkg.version}`);
    }
  );

  it.each(['tauri.conf.json', 'Cargo.toml'])('rejects a mismatched %s version', (manifest) => {
    const root = mkdtempSync(join(tmpdir(), 'docin-release-test-'));
    try {
      mkdirSync(join(root, 'scripts'));
      mkdirSync(join(root, 'src-tauri'));
      copyFileSync(script, join(root, 'scripts', 'check-release.mjs'));
      writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '1.0.0' }));
      writeFileSync(
        join(root, 'src-tauri', 'tauri.conf.json'),
        JSON.stringify({ version: manifest === 'tauri.conf.json' ? '2.0.0' : '1.0.0' })
      );
      writeFileSync(
        join(root, 'src-tauri', 'Cargo.toml'),
        `[package]\nversion = "${manifest === 'Cargo.toml' ? '2.0.0' : '1.0.0'}"\n`
      );

      const result = spawnSync(process.execPath, [join(root, 'scripts', 'check-release.mjs'), 'v1.0.0'], {
        encoding: 'utf8',
      });

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('Versions in package.json, tauri.conf.json and Cargo.toml must match.');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
