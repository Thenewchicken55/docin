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

## 60-second orientation

```text
src/store/workspaceStore.ts   single source of truth (Zustand + localStorage)
src/App.tsx                   shell: menubar, resizable panes, status bar, dialogs
src/components/editor/        CodeMirror 6 editor + mode toggle (edit/split/preview)
src/lib/markdown/renderer.tsx react-markdown preview (sanitized, GFM, highlighted)
src/lib/linting/              [@sec:slug] / [@fig:n] reference extraction and linting
src-tauri/src/lib.rs          Rust commands: create/rename/delete/read file (std::fs)
```

Three facts that surprise people:

1. **Documents are virtual.** They live in the Zustand store and are persisted to
   `localStorage` under `docin-workspace`. The Tauri file commands exist but no UI calls them
   yet, so nothing is written to a real folder. See [known-issues.md](./known-issues.md).
2. **"Save" only clears the dirty flag.** `markSaved()` sets `isDirty: false` and `lastSaved`;
   it does not persist to disk. Persistence happens continuously through Zustand `persist`.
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

## Repository state (as of 2026-11-26)

This is transient state, but it is the state the next person will inherit:

- `master` is 2 commits ahead of `origin/master` and **not pushed**:
  `7f31762` (npm → bun migration) and `add6b9f` (merge of `origin/master`).
- The working tree has uncommitted WIP: preview-only mobile workspace, `MenuBar readOnly`
  mode, and the accompanying status-bar styles. `src/components/mobile/MobileBlocker.tsx`
  is deleted in that WIP.
- Safety nets from an interrupted pull (an external `git reset` happened mid-session):
  branches `backup/pre-pull-7f31762` and `backup/local-20261126-081101`, plus stashes
  `stash@{0}` and `stash@{1}`. Confirm the WIP is intact before dropping any of them.
- Pushing, tagging, or releasing was never authorized. Ask before doing any of it.

## Ground rules for changes

- Keep the Zustand store as the single source of truth for document state; components read
  through selectors, not props threaded from `App.tsx`.
- Do not reintroduce `package-lock.json`; `bun.lock` is the lockfile.
- Prefer editing existing files and following the patterns in [conventions.md](./conventions.md)
  over adding new abstractions.
- Every change that affects user-visible behavior should keep `bun run type-check`,
  `bun run lint` and the Vitest suite green.
