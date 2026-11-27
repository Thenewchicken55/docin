# Development

## Prerequisites

| Tool | Version / notes |
| --- | --- |
| Bun | 1.x (this repo was developed on 1.4.0); the only package manager |
| Rust | stable, `rustc >= 1.77.2` — only for `bun run tauri dev/build` |
| Node | not required to run the app, but the npm-script shims and `bun x` shell out to whatever `node` is on `PATH` |
| Playwright browsers | only for E2E: `bunx playwright install chromium` |

Platform build dependencies for Tauri are listed in the root [README](../README.md#development).

## Install and run

```bash
bun install
bun run dev          # Vite, http://localhost:5173
bun run build        # tsc -b && vite build → dist/
bun run preview      # serve dist/ (Vite default port 4173)
bun run tauri dev    # desktop shell, hot reload of the front end
bun run tauri build  # native bundles
```

`vite.config.ts` binds `0.0.0.0:5173`; Tauri's `devUrl` points at the same port, and
`beforeDevCommand` / `beforeBuildCommand` are `bun run dev` / `bun run build`.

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
| `type-check` | `tsc --noEmit` | |
| `test:e2e` | `playwright test` | see the caveat below |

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

### E2E caveat

`playwright.config.ts` starts `bun run preview` but waits on `http://localhost:5173`.
`vite preview` serves on **4173** unless `--port 5173` is passed, so `bun run test:e2e`
currently hangs at the web-server step. Either change `webServer.command` to
`bun run preview --port 5173` (and `url` to match) or point `url`/`baseURL` at 4173. There is
also a stale selector (`.file-name`) in `e2e/app.spec.ts`; the tree renders `.tree-name`.
See K3 in [known-issues.md](./known-issues.md).

## Desktop build

```bash
bun run tauri build
```

Outputs (per platform) under `src-tauri/target/release/bundle/`:

- macOS: `macos/*.app`, `macos/*.dmg`
- Windows: `msi/*.msi`, `nsis/*.exe`
- Linux: `deb/*.deb`, `appimage/*.AppImage`

Tauri config lives in `src-tauri/tauri.conf.json` (window 1400×900, min 1024×768, identifier
`com.docin.app`, `security.csp: null`). Capabilities are in
`src-tauri/capabilities/default.json` and grant only `core:default`.

Rust commands are registered in `src-tauri/src/lib.rs`; the frontend wrapper is
`src/lib/files/tauri.ts`. Adding a command means adding it to `generate_handler!` as well.

## Resetting local state

Documents and preferences are stored in `localStorage["docin-workspace"]`, not on disk.
To get starter files back:

```js
// DevTools console
for (const key of ['docin-workspace', 'docin-workspace.recovery', 'docin-workspace.corrupt']) {
  localStorage.removeItem(key);
}
location.reload();
```

`docin-workspace.recovery` is the backup copy read when the primary payload cannot be parsed;
`docin-workspace.corrupt` holds an unreadable payload that Docin parked instead of deleting.
If the app shows the storage banner, saving has stopped (see D11 in
[decisions.md](./decisions.md)) — export the project before clearing storage.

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
3. **tauri-build** matrix (macOS, Windows, Ubuntu 22.04): installs Rust + Linux deps and runs
   `tauri-apps/tauri-action`, uploading platform bundles.

`.github/workflows/release.yml` runs on `v*` tags and creates a **draft** release with
macOS (arm64 + Intel), Linux (x86_64 + aarch64) and Windows artifacts, then fills the body
with a generated changelog.
