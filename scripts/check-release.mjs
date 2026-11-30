import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const tauri = JSON.parse(readFileSync(new URL('src-tauri/tauri.conf.json', root), 'utf8'));
const cargo = readFileSync(new URL('src-tauri/Cargo.toml', root), 'utf8');
const cargoVersion = cargo.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
const tag = process.argv[2];

if (pkg.version !== tauri.version || pkg.version !== cargoVersion) {
  throw new Error('Versions in package.json, tauri.conf.json and Cargo.toml must match.');
}

if (tag !== `v${pkg.version}`) {
  throw new Error(`Release tag must be v${pkg.version}; received ${JSON.stringify(tag)}.`);
}

console.log(`Release versions match ${tag}.`);
