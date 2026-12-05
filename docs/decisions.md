# Decisions

Short records of choices already made in the code. Add an entry when a change is expensive to
reverse or will otherwise be re-litigated. Format: context → decision → consequences.

## D1 — Tauri 2 + React/Vite, one codebase

**Context:** local-first documentation tool that must ship installers for macOS/Windows/Linux
and also run in a browser.
**Decision:** one React 18 + TypeScript + Vite front end, wrapped by Tauri 2 for desktop, with
a PWA manifest for browser install.
**Consequences:** Tauri adds native packaging and scoped folder access. Desktop-only features
must keep a web fallback. Tauri v2 config,
capabilities and the Rust crate live in `src-tauri/`.

## D2 — Zustand with `persist` over Context/Redux/IndexedDB

**Context:** document list, selection, editor preferences and composition selection are shared
across distant components; the pre-migration app kept everything in `App.tsx` `useState`.
**Decision:** a single Zustand store (`src/store/workspaceStore.ts`) with the `persist`
middleware and `localStorage` key `docin-workspace`.
**Consequences:** trivial selector-based access and no provider tree. Persistence is
synchronous and quota-limited; versioned normalization and failures are explicit (D11).
It is the browser's document store and a desktop recovery copy, not a filesystem grant.

## D3 — CodeMirror 6 as the editor

**Context:** the original editor was a styled `<textarea>` with an overlay; it needed line
numbers, folding, bracket matching, Markdown syntax and undo.
**Decision:** CodeMirror 6, built from `@codemirror/*` packages, instantiated imperatively in
`MarkdownEditor.tsx`.
**Consequences:** the React component owns an imperative view. It stays mounted across mode
changes, while a compartment applies font, wrapping, gutter and resolved-theme settings
without discarding selection or undo. External content replacements reset the editor state
and undo history without emitting a user edit. Workspace replacement/reset uses a non-persisted
revision to invalidate history even when the path and content are identical. Per-file state
and scroll snapshots survive switches and renames; runtime identities prevent history reuse
after deletion/recreation. Monaco was rejected as too heavy for a Tauri bundle.

## D4 — react-markdown pipeline with sanitisation

**Decision:** `react-markdown` + `remark-gfm` + `rehype-highlight` + `rehype-sanitize`, with a
small `components` map for tables/code/links/blockquotes and a post-render effect that adds
heading ids.
**Consequences:** preview is safe to render untrusted Markdown and supports GFM. Custom
reference syntax (`[@sec:]`, `[@fig:]`) is *not* rewritten in the preview today; it stays
literal text. Heading anchors are derived client-side with the same slug rule as the parser, so
the two must change together.

## D5 — Radix UI for dialogs, not native `confirm`/`prompt`

**Context:** an earlier menubar used `window.confirm` for deletion.
**Decision:** all confirmations and prompts are Radix `Dialog`s with the shared
`dialog-backdrop` / `dialog-content` classes; buttons are `primary-button` / `secondary-button`.
**Consequences:** consistent styling, focus trapping and Escape handling; more markup per
dialog (and some duplication of the new-file/delete dialogs across `App.tsx`,
`SidebarTabs.tsx` and `CommandPalette.tsx`). Native browser prompts are not used in the Tauri
webview.

## D6 — Bun as the package manager and script runner

**Context:** the project started on npm (`package-lock.json`) and migrated.
**Decision:** Bun 1.4.5 pinned in `.bun-version` and `packageManager`, `bun.lock` committed,
`package-lock.json` deleted. Scripts still
call standard binaries (`vite`, `tsc`, `eslint`, `vitest`) so they run under any runner.
**Consequences:** fast installs and a single lockfile. Two traps: bare `bun test` selects Bun's
test runner instead of Vitest, and `bun run <npm script>` shells out to the system `node`, so a
broken Node install breaks type-check/build (symptoms and fix in
`development.md`).

## D12 — Modern build tooling, unchanged application framework

**Context:** upstream already provides Bun and Tauri, but Vite 5/Vitest 2 were old, the
standalone type-check command did not traverse project references, and the release matrix
attempted Linux ARM cross-compilation without an ARM native toolchain.
**Decision:** keep React/Radix/CodeMirror/Zustand and Bun; migrate Vite to 8, its React plugin
to 6, Vitest/coverage to 5, and the Tauri crate/API to matching 2.13 minor ranges. Add optional
mise setup, current Node LTS selection, committed Cargo.lock and locked builds.
**Consequences:** no UI rewrite or persistence format change. Release jobs build installers
with explicit targets, including a native Linux ARM runner; only a final job can publish a
release after every platform succeeds, and a signed manual dispatch stays a draft. Unsigned
manual dispatch is build-only. Signing,
notarization, native workspace access and store publishing remain separate decisions.
See [modernization.md](./modernization.md) for alternatives/sources and
[releases.md](./releases.md) for operating instructions.

## D10 — Projects are a folder with `project.json`, zipped for the browser

**Context:** moving browser-local documents between machines or into git needs an interchange
format independent of the application's persistence mechanism.
**Decision:** a project is `project.json` + `docs/**/*.md`. The metadata file holds the schema
version, project name, ordered file list, `selectedPath` and editor settings; contents stay in
the Markdown files, so the folder is readable and diffable without Docin. The web build
downloads that layout as a `.zip` (`fflate`) and uses the File System Access API for direct
folder writes where available; import accepts either a folder or a zip, replacing the
workspace or merging into it. Tauri uses the same format with native folder access.
**Consequences:** one format, browser and native transports. Anything added to the format must bump
`schemaVersion` and be handled by `parseProject`. Paths are attacker-controlled on import, so
validation lives in `lib/project/format.ts` and is covered by tests.

## D11 — Persistence is debounced, versioned, and reports failures

**Context:** `persist` wrote the whole workspace to `localStorage` on every keystroke,
swallowed quota errors after logging them, and rehydrated whatever it found with no
validation — so a malformed blob reset the app to the template documents without a word.
This can be the only copy of browser-local or unsaved recovery work, making silent failure
the worst possible outcome.
**Decision:** `src/lib/persistence/storage.ts` wraps `localStorage` as a Zustand
`PersistStorage`. Writes coalesce into a 300 ms window and flush on
`pagehide`/`visibilitychange`; a failed write keeps its pending payload so a later attempt can
succeed; an unreadable payload is parked under `docin-workspace.corrupt` instead of being
overwritten; a `docin-workspace.recovery` copy is refreshed every 30 s and read when the
primary copy cannot be parsed (which then repairs it). Failures publish through
`lib/persistence/health.ts` into the `PersistenceNotice` banner. `version: 3` plus
`normalizeWorkspace` bounds every field on read, including for payloads already at the
current version.
**Consequences:** typing no longer re-serializes the workspace per character, full or blocked
storage is visible instead of silent, and a corrupt primary copy boots from the backup. The
banner is the contract: while it is showing, files are not being saved. Any newly persisted
field must be added to `normalizeWorkspace` or it is dropped on reload.

## D7 — Explicit pixel bounds for side panels

**Context:** percentage-only side panels overflowed at tablet widths and consumed 42% of
a 4K workspace by default. React-resizable-panels v4 interprets numbers as pixels.
**Decision:** use explicit `px` strings for side-panel defaults and bounds, preserve their
pixel sizes across group resizing, and let the editor fill the remainder with a 40% minimum.
**Consequences:** side panels remain bounded on large displays; editor toolbars wrap and
split views stack at narrow pane widths. Keep units explicit instead of relying on numeric
interpretation.

## D8 — Require a usable tablet or desktop viewport

**Context:** the requested support policy excludes mobile screens; a width-only preview
fallback still exposed the full editor on landscape phones.
**Decision:** require at least 768x600 CSS pixels. Otherwise show an unsupported-screen
notice and unmount the workspace, including menus, dialogs and shortcut listeners.
**Consequences:** portrait tablets remain supported, while typical landscape phones and
small desktop windows are blocked. No user-agent detection is involved. Documents remain
in the workspace store when the window is resized; the notice also explains the minimum.

## D9 — Merge commits when integrating upstream

**Context:** local `master` had an unpushed migration commit plus uncommitted WIP when
`origin/master` advanced by several PRs touching the same files (`MenuBar`, `App`,
`globals.css`).
**Decision:** stash WIP, merge `origin/master` into `master`, resolve conflicts, re-apply WIP.
**Consequences:** history keeps both lines and the WIP stays uncommitted (so it can still be
split). Rebasing unpushed-but-shared work was rejected to avoid rewriting a branch that an
external process had already reset once.

## D13 — Explicit native roots and snapshot acknowledgements

**Decision:** native folder pickers own capability-scoped sessions; frontend IPC passes only
session tokens and relative project entries. Save/auto-save writes the full chosen snapshot.
Browser storage remains recovery only on desktop, and the authoritative store in the web app.
**Consequences:** reopening a root is explicit each session. Baseline conflicts and IO errors
keep edits dirty; Save/Discard/Cancel guards navigation. Per-file acknowledgement cannot
clear newer edits, pending deletions or a replacement workspace. Atomic file replacement is
not an external-editor transaction lock; concurrent-writer races remain possible.

## D14 — Versioned offline shell, explicit activation

**Decision:** precache versioned build assets, not user documents; serve matching cached HTML
and scripts. Never reload just because an update was discovered. Flush browser persistence
and require a single remaining Docin tab before activation.
**Consequences:** offline reload works after the first complete online install. Updates reset
session-only undo history only after consent. Native apps use their bundled assets. Browser
storage clearing still removes web documents; service-worker caching is not document backup.
