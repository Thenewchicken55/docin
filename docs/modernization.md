# Tooling and library research

Researched 2026-11-30 against upstream documentation and npm registry metadata. The starting
point already used Bun, React 18, Radix, CodeMirror, Zustand and Tauri 2; replacing all of
them would be a rewrite, not a prerequisite for desktop distribution.

## Decisions and migration

| Candidate | Decision for Docin | Reason / trade-off |
| --- | --- | --- |
| Bun | Keep; pin 1.4.5 | Existing `bun.lock` uses format 2, which installed Bun 1.3.14 cannot read. CI and local setup now select a compatible version; frozen installs protect the lockfile. |
| pnpm | Good alternative; do not migrate now | Its content-addressable store and strict dependency layout are useful, especially for monorepos. Docin is a single package and already migrated to Bun; another package-manager change has no measured benefit here. |
| npm | Supported ecosystem, not the chosen manager | Comes with Node and minimizes bootstrap tools, but would introduce a second dependency-resolution migration. Do not generate `package-lock.json`. |
| Yarn | Do not adopt now | Modern PnP catches undeclared imports but changes resolution to a loader rather than normal `node_modules`. That is extra integration work without a current requirement. |
| mise | Add optional `mise.toml` | Selects Node 24 and Bun 1.4.5 on developer machines without changing shared/global installs. CI uses explicit setup actions reading `.node-version` and `.bun-version`. Node 24 is a major-version track, not an exact patch pin. |
| Vite | Migrate 5 to 8.4 | Current build pipeline uses Rolldown/Oxc. This repository has no custom Rollup/esbuild hooks requiring translation. Review migration guides for 6, 7 and 8 together. |
| React Vite plugin | Migrate 4 to 6.3 | Matches Vite 8 without opting into React Compiler or adding Babel configuration. |
| Vitest | Migrate 2 to 5.1 | Shares the Vite 8 dependency, keeps existing Testing Library tests, adds the matching v8 coverage provider. App tests stay in jsdom; release-tool tests use a separate Node project. |
| Tauri | Keep; align Rust/API on 2.13 | Existing shell already bundles the frontend for all requested platforms. Commit Cargo.lock and build with `--locked`; matching minor ranges avoid resolving a Rust/API mismatch. |
| Electron | Keep as a fallback option | Embeds Chromium and Node, offering a consistent browser runtime at the cost of shipping them with every app. No demonstrated WebKit blocker currently justifies replacing Tauri. |
| Astro / Starlight | Defer to a future publishing feature | Islands/static-content rendering fits a documentation website, not the highly interactive editing workspace. Could become an export target or a separate documentation site without rewriting the editor. |
| Radix UI | Keep | Already supplies accessible React dialog primitives and matches the current custom CSS. No need for a second component system. |
| MudBlazor | Not applicable | A Blazor/.NET component library; using it means replacing the application runtime. If Material styling becomes a requirement, evaluate a React library separately rather than introducing Blazor. |
| IndexedDB (`idb`) | Evaluate next for persistence | Already installed. Moves large documents out of synchronous, quota-limited localStorage, but requires async hydration, migration, recovery and export tests. It does not by itself provide filesystem workspaces. |
| Tauri dialog/fs plugins | Next desktop feature, not enabled by this migration | Native folder picking and scoped file access can reuse `project.json` plus `docs/`. Establish a workspace root and permissions before exposing the existing unscoped Rust commands. |
| `vite-plugin-pwa` | Defer pending an update strategy | A service worker could cache the hosted app; uncontrolled activation/reload could interrupt editing. The existing manifest alone is not offline support. |

The migration also declares the directly imported `@codemirror/commands` dependency,
changes `type-check` from the empty root project's `tsc --noEmit` to `tsc -b`, and fixes the
desktop dev server to loopback port 5173 with `strictPort`. Other devices can opt into a LAN
server explicitly with `bun run dev --host 0.0.0.0`; normal authoring does not need exposure.

Vite's browser defaults became newer in versions 7/8. An explicit `es2020` + `safari14`
output target keeps the previous Safari syntax floor rather than silently raising it.
This only controls syntax lowering, not DOM API polyfills. Test the actual WebKitGTK,
WKWebView and WebView2 runtimes before claiming older OS support.

Node is still needed for the standard CLI binaries. Use Node 24.15+ LTS (or the other
versions admitted by `engines`); the existing jsdom 29 dependency is stricter than Vite's
minimum Node version. Continue using `bun run test`, not Bun's separate `bun test` runner.

## Follow-up priorities

Fix the editor lifecycle and file-identity issues in [known-issues.md](./known-issues.md)
before expanding features. Then decide whether documents are browser-local or backed by a
native workspace folder. Optimize the measured initial bundle rather than removing
libraries solely because they appear in `node_modules`.

No automatic updater, full UI framework replacement, native filesystem migration, Snap,
Flatpak or npm publishing is included. See [releases.md](./releases.md) for distribution.

## Primary sources

- [Bun lockfiles](https://bun.sh/docs/pm/lockfile)
- [pnpm motivation and strict layout](https://pnpm.io/motivation)
- [Yarn Plug'n'Play](https://yarnpkg.com/features/pnp)
- [npm CLI documentation](https://docs.npmjs.com/cli/)
- [mise getting started](https://mise.jdx.dev/getting-started.html)
- [Vite 5 to 6](https://v6.vite.dev/guide/migration.html),
  [6 to 7](https://v7.vite.dev/guide/migration.html),
  [7 to 8](https://vite.dev/guide/migration)
- [Vitest migration](https://vitest.dev/guide/migration/)
- [Tauri GitHub Actions](https://v2.tauri.app/distribute/pipelines/github/)
- [Electron architecture](https://www.electronjs.org/docs/latest/)
- [Astro islands](https://docs.astro.build/en/concepts/islands/)
- [Radix primitives](https://www.radix-ui.com/primitives/docs/overview/introduction)
- [MudBlazor](https://github.com/MudBlazor/MudBlazor)
- [Tauri dialog](https://v2.tauri.app/plugin/dialog/),
  [filesystem permissions](https://v2.tauri.app/plugin/file-system/)
- [IndexedDB helper](https://github.com/jakearchibald/idb),
  [Vite PWA](https://vite-pwa-org.netlify.app/guide/)
