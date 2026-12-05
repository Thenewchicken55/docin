# Development

## Prerequisites

| Tool | Version / notes |
| --- | --- |
| Bun | 1.4.5, pinned in `.bun-version`; the only JavaScript package manager |
| Rust | current stable via rustup, only for desktop; Windows build verified with 1.99.1 |
| Node | 24.15+ LTS recommended; required for CLI binaries, see `package.json` engines |
| Playwright browsers | Chromium for the full suite; Firefox/WebKit for focused compatibility checks |

Platform build dependencies for Tauri are listed in the root [README](../README.md#development).
Optional `mise install` selects the Node 24 track and pinned Bun from `mise.toml`;
it does not replace rustup. Bun 1.3 cannot read this repository's lockfile format.

## Install and run

```bash
bun install --frozen-lockfile
bun run dev          # Vite, http://localhost:5173
bun run build        # tsc -b && vite build → dist/
bun run preview      # serve dist/ (Vite default port 4173)
bun run tauri dev    # desktop shell, hot reload of the front end
bun run tauri build  # native bundles
```

`vite.config.ts` binds loopback `127.0.0.1:5173` with `strictPort`; Tauri's `devUrl` points at the same port, and
`beforeDevCommand` / `beforeBuildCommand` are `bun run dev` / `bun run build`.
An occupied port now produces an error rather than silently moving to a URL Tauri does
not load. Use `bun run dev --host 0.0.0.0` only when LAN access is intentional.

## Scripts

| Script | Command | Notes |
| --- | --- | --- |
| `dev` | `vite` | web dev server |
| `build` | `tsc -b && vite build` | type-checks the project references first |
| `preview` | `vite preview` | production build preview, port 4173 by default |
| `tauri` | `tauri` | pass-through CLI (`bun run tauri dev`) |
| `test` | `vitest run` | single run |
| `test:watch` | `vitest` | watch mode |
| `test:coverage` | `vitest run --coverage` | v8 coverage, `text`/`json`/`html` |
| `lint` | `eslint src` | flat config, `eslint.config.js` |
| `lint:fix` | `eslint src --fix` | |
| `type-check` | `tsc -b` | checks app and tooling project references, not just the empty root |
| `test:e2e` | `bun run build && playwright test` | serves production output on port 4173 |
| `check:release` | `node scripts/check-release.mjs` | pass the expected `vX.Y.Z` tag |

### `bun test` vs `bun run test`

`bun test` is a **Bun subcommand** and runs Bun's own test runner; it ignores the `test`
script. On this project it fails on jsdom-related incompatibilities. Use:

```bash
bun run test
# or, if the npm shim is broken:
bun node_modules/vitest/vitest.mjs run
bun node_modules/vitest/vitest.mjs run src/components/MenuBar.test.tsx
```

### Toolchain quirks

On one development machine (`/usr/local/Cellar/node/26.9.0`), every npm-style script aborted
with:

```text
dyld: Library not loaded: /usr/local/opt/simdjson/lib/libsimdjson.33.dylib
```

That is a broken Homebrew Node install, not a project problem. It affected `bun run type-check`,
`bun run build`, and `bun x tsc`, because they shell out to `node`. It was cleared by
reinstalling Node (`bun run type-check` exits 0 as of 2026-11-26); the notes below remain the
diagnosis if it returns. Workarounds:

```bash
# type-check without the shim
bun node_modules/typescript/lib/tsc.js --noEmit

# permanent fix
brew reinstall node
# or
brew reinstall simdjson
```

`bun --version` still works because Bun does not use that Node binary.

### Browser tests

Install the matching browser after a Playwright upgrade with
`bunx playwright install chromium`. The suite starts a strict-port production preview at
`http://127.0.0.1:4173`; it does not depend on the desktop dev server.

## Desktop build

```bash
bun run tauri build -- --locked
```

Outputs (per platform) under `src-tauri/target/release/bundle/`:

- macOS: `macos/*.app`, `dmg/*.dmg`
- Windows: `msi/*.msi`, `nsis/*.exe`
- Linux: `deb/*.deb`, `appimage/*.AppImage`

Tauri config lives in `src-tauri/tauri.conf.json` (window 1400×900, min 1024×768, identifier
`com.docin.app`, separate production/development CSP). Capabilities are in
`src-tauri/capabilities/default.json`: main-window scoped workspace commands and native close
guard support, not generic filesystem access.

Rust commands are registered in `src-tauri/src/lib.rs`; scoped storage lives in
`src-tauri/src/workspace.rs`, and the frontend service is `src/lib/files/desktopWorkspace.ts`.
Register new commands with `generate_handler!`, the build manifest and main-window capability.
`src-tauri/Cargo.lock` is committed for reproducible dependencies. With `--target`, Tauri
inserts the target triple before `release/`. The Rust `tauri` crate and JS API use matching
2.13 minor ranges; refresh both when upgrading. The crate's historical `rust-version`
field is not a guarantee that every newly resolved transitive dependency supports that
old compiler; use current stable (minimum 1.90). `src-tauri/rustfmt.toml` preserves the
repository's two-space Rust indentation.

Run native checks with `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` and
`cargo test --manifest-path src-tauri/Cargo.toml --locked`. CI also audits Cargo.lock.
Vite scripts explicitly select `vite.config.ts` so ignored legacy `vite.config.js` output
cannot silently bypass the offline plugin or current server settings.

## Resetting local state

Browser documents, desktop recovery copies and preferences use
`localStorage["docin-workspace"]`. Desktop Save writes the selected native workspace folder.
Export unsaved recovery documents before resetting storage; the following resets only the
local copy, not a previously saved native folder:

```js
// DevTools console
for (const key of ['docin-workspace', 'docin-workspace.recovery', 'docin-workspace.corrupt']) {
  localStorage.removeItem(key);
}
location.reload();
```

`docin-workspace.recovery` is the backup copy read when the primary payload cannot be parsed;
`docin-workspace.corrupt` holds an unreadable payload that Docin parked instead of deleting.
If the app shows a browser-storage error, recovery persistence has failed (see D11 in
[decisions.md](./decisions.md)); native folder IO errors are reported separately. Export the
project before clearing storage.

The same keys are used by the web app and the Tauri webview, but they are separate origins in
some setups, so the two can hold different document sets.

## Linting and formatting

- ESLint flat config, TypeScript recommended + React Hooks + React Refresh.
- `react-refresh/only-export-components` is a warning, `no-unused-vars` an error (prefix
  unused args with `_`), `no-explicit-any` a warning.
- There is no Prettier config; match the surrounding formatting (2 spaces, single quotes,
  semicolons, trailing commas in multiline literals).
- `dist/`, `src-tauri/` and `node_modules/` are ignored by ESLint.

## CI

`.github/workflows/ci.yml` runs on push to `main`/`master`/`develop` and PRs to `main`/`master`:

1. **test** job: `bun install --frozen-lockfile` → `bun run type-check` → `bun run lint` →
   `bun run test` (Vitest; it used to run bare `bun test`, i.e. Bun's runner — see above).
2. **build** job: `bun run build`, uploads `dist/`.
3. **e2e** job: builds production output and runs Playwright Chromium.
4. **tauri-build** matrix (macOS, Windows, Ubuntu 22.04): installs Rust + Linux deps and runs
   `tauri-apps/tauri-action` with locked Cargo dependencies, uploading platform bundles.

Both workflows explicitly select Node and Bun using the version files.
`.github/workflows/release.yml` runs the full five-target matrix on `v*` tags or manual
dispatch. Successful tag builds publish a GitHub release with generated notes and SHA256
checksums; signed manual dispatches stay drafts. See [releases.md](./releases.md) for
signing, platform details and the manual build-only path.

`bun run check` runs the same gates locally (type check, ESLint, `cargo fmt --check`,
`cargo check --locked`, unit tests), so a push does not fail CI over drift a local run
would have caught. It does not run Playwright, the production build or platform bundles.
