import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) throw new Error('Pass the commit message file.');
const subject = readFileSync(file, 'utf8').split(/\r?\n/, 1)[0];
const conventional = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([^()\r\n]+\))?!?: \S.*$/;
const numbered = /^#\d+[ \t]+\S.*$/;
const generated = /^(Merge .+|Revert ".+")$/;

if (!conventional.test(subject) && !numbered.test(subject) && !generated.test(subject)) {
  console.error('Commit rejected: use a Conventional Commit such as "fix(editor): restore selection". A work-item number is optional.');
  process.exitCode = 1;
}
