# Docin — maintainer docs

Docin is a local-first Markdown documentation IDE: a React 18 + TypeScript + Vite front end,
packaged with Tauri 2 for macOS/Windows/Linux and installable as a PWA. It targets technical
writers who need structured docs: heading/figure references, linting, multi-file composition.

Start here, then read only the doc that matches your task.

| Doc | Read it when you need to… |
| --- | --- |
| [architecture.md](./architecture.md) | understand how the app is put together, where data lives, and where to add code |
| [conventions.md](./conventions.md) | match the existing code, CSS, state, Markdown and git conventions |
| [development.md](./development.md) | set up, run, build, or debug the project locally |
| [testing.md](./testing.md) | run or add unit/E2E tests and understand what is covered |
| [known-issues.md](./known-issues.md) | avoid or fix the current rough edges and broken paths |
| [todos.md](./todos.md) | pick up the next piece of work in priority order |
| [decisions.md](./decisions.md) | understand why a library or approach was chosen |
| [modernization.md](./modernization.md) | review tooling/library research and the Vite/Vitest migration |
| [releases.md](./releases.md) | build installers, prepare a draft release, and plan store distribution |

## 60-second orientation

```text
src/store/workspaceStore.ts   single source of truth (Zustand + localStorage)
src/App.tsx                   shell: menubar, resizable panes, status bar, dialogs
src/components/editor/        CodeMirror 6 editor + mode toggle (edit/split/preview)
src/lib/markdown/renderer.tsx react-markdown preview (sanitized, GFM, highlighted)
src/lib/linting/              [@sec:slug] / [@fig:n] reference extraction and linting
src/lib/files/desktopWorkspace.ts folder sessions, save snapshots and explicit IO errors
src-tauri/src/workspace.rs    scoped native storage and external-change checks
src/sw.ts                    offline shell and explicit update activation
```

Three facts that surprise people:

1. **Desktop folders are authoritative.** Choose a workspace explicitly each session.
   Startup `localStorage` is a recovery copy, not permission to reopen an arbitrary root.
2. **Save is a snapshot operation.** Desktop writes the chosen folder; web flushes browser
   persistence. Later edits stay dirty. Export ZIP backups separately from offline app caching.
3. **`bun test` is not Vitest.** The script `bun run test` runs Vitest; the bare `bun test`
   command runs Bun's built-in runner and fails on this jsdom setup. Use the Vitest binary as
   shown in [testing.md](./testing.md).

## Fast start

```bash
bun install
bun run dev            # http://localhost:5173
bun run tauri dev      # desktop shell (needs Rust)
bun run type-check
bun run lint
bun node_modules/vitest/vitest.mjs run
```

If `bun run type-check` dies with a `libsimdjson` dyld error, the failure is in the local
Homebrew Node install, not the code — see [development.md](./development.md#toolchain-quirks).

## Repository branches

Check `git status --short --branch` and the remote's current default branch rather than
relying on a historical working-tree snapshot. A local `main` branch does not rename the
remote default branch. Never remove other contributors' branches/stashes or push, tag or
publish without authorization.

## Ground rules for changes

- Keep the Zustand store as the single source of truth for document state; components read
  through selectors, not props threaded from `App.tsx`.
- Do not reintroduce `package-lock.json`; `bun.lock` is the lockfile.
- Prefer editing existing files and following the patterns in [conventions.md](./conventions.md)
  over adding new abstractions.
- Every change that affects user-visible behavior should keep `bun run type-check`,
  `bun run lint` and the Vitest suite green.
