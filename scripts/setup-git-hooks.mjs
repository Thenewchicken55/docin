import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const previousKey = 'docin.previousHooksPath';

function git(args, optional = false) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (optional && result.status === 1) return null;
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(' ')} failed.`);
  return result.stdout.trim();
}

if (resolve(git(['rev-parse', '--show-toplevel'])) !== resolve(root)) {
  throw new Error('Hook setup must belong to this repository root.');
}

if (process.argv.includes('--restore')) {
  const saved = git(['config', '--local', '--get', previousKey], true);
  if (saved === null) throw new Error('No previous hook configuration was recorded.');
  if (git(['config', '--local', '--get', 'core.hooksPath'], true) !== '.githooks') {
    throw new Error('The local hook path changed after setup; refusing to overwrite it.');
  }
  const previous = JSON.parse(saved);
  if (previous === null) git(['config', '--local', '--unset', 'core.hooksPath']);
  else git(['config', '--local', 'core.hooksPath', previous]);
  git(['config', '--local', '--unset', previousKey]);
  console.log('Restored the previous repository hook configuration.');
} else {
  if (!existsSync(new URL('../.githooks/commit-msg', import.meta.url))) {
    throw new Error('The repository commit-msg hook is missing.');
  }
  const current = git(['config', '--local', '--get', 'core.hooksPath'], true);
  if (current === '.githooks') {
    console.log('Repository hooks are already configured.');
  } else {
    const effective = git(['config', '--path', '--get', 'core.hooksPath'], true);
    if (effective && existsSync(resolve(root, effective))) {
      const additional = readdirSync(resolve(root, effective), { withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name !== 'commit-msg' && !/\.(md|sample)$/i.test(entry.name));
      if (additional.length) {
        throw new Error(`Preserve these existing hooks before changing paths: ${additional.map(entry => entry.name).join(', ')}`);
      }
    }
    git(['config', '--local', previousKey, JSON.stringify(current)]);
    git(['config', '--local', 'core.hooksPath', '.githooks']);
    console.log('Configured Conventional Commit validation for this repository only.');
  }
}
