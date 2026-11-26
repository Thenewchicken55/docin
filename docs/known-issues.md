# Known issues

Verified against the code on 2026-11-26. Severity reflects user impact, not effort.

| ID | Severity | Area | Summary |
| --- | --- | --- | --- |
| K1 | High | Persistence | Documents never touch the filesystem; everything lives in `localStorage` |
| K2 | Fixed | CI | CI ran `bun test` (Bun's runner) instead of Vitest |
| K3 | High | E2E | Playwright waits on port 5173 while `vite preview` serves 4173 |
| K4 | Medium | Menu | `Insert → Command Palette…` is a no-op |
| K5 | Medium | Editor | Font size setting does not change the editor font |
| K6 | Medium | Editor | Word-wrap toggle has no effect |
| K7 | Medium | Editor | Light theme still renders the editor with the dark `oneDark` theme |
| K8 | Medium | Figures | Figure numbers come from a module-level counter, not from the document |
| K9 | Medium | Toolbar | Reference/image insert buttons insert hard-coded placeholders |
| K10 | Medium | Tauri | File commands accept arbitrary paths and are unreachable from the UI |
| K11 | Low | Delete | Sidebar delete has no confirmation, unlike the menu and palette |
| K12 | Low | State | `isDirty` is global, not per file |
| K13 | Low | Editor | Switching files recreates CodeMirror and loses undo history/scroll |
| K14 | Low | Menu | Delete-confirm filename is read with `getState()` during render |
| K15 | Low | Mobile | Desktop keyboard shortcuts stay active in mobile preview mode |
| K16 | Low | Lint | Only the first reference per line is checked |
| K17 | Low | Docs | Root README and `IMPLEMENTATION_PLAN.md` describe an older app |
| K18 | Low | Security | Tauri CSP is disabled (`security.csp: null`) |
| K19 | Low | Toolchain | A broken Homebrew Node once made npm-style scripts fail (resolved by reinstall) |

---

## K1 — Documents are virtual

`workspaceStore.ts` persists the whole document set under `localStorage["docin-workspace"]`.
`markSaved()` only flips `isDirty` and records a timestamp. `src/lib/files/tauri.ts` wraps real
Rust filesystem commands, but nothing imports it. Consequences:

- Clearing site data in the web app, or the webview's storage, destroys all documents.
- Two origins (web dev server, Tauri webview, PWA) hold separate copies.
- The desktop app cannot open an existing folder, so "workspace" is a logical prefix
  (`docs/…`), not a real directory.

**Next step:** decide the persistence story before building more file features — either
(a) make Tauri authoritative with a folder picker + read on boot + write on save, or (b) keep
`localStorage`/IndexedDB and stop calling it a filesystem. `idb` is already a dependency.

## K2 — CI ran the wrong test runner (fixed)

`.github/workflows/ci.yml` used to run `bun test` in the `Tests` step. Bun intercepts that
subcommand and runs its own runner instead of `vitest run`, so ~41 jsdom-dependent component
tests failed while the local Vitest run was green. The step now runs `bun run test`, and the
coverage artifact upload uses `if-no-files-found: ignore` since a plain run writes no
`coverage/`. If this regresses, check whether someone "simplified" it back to `bun test`.

## K3 — E2E web server port mismatch

```ts
// playwright.config.ts
use: { baseURL: 'http://localhost:5173' },
webServer: { command: 'bun run preview', url: 'http://localhost:5173' },
```

`vite preview` defaults to **4173**. The run hangs until timeout. Also
`e2e/app.spec.ts` asserts `.file-name`, but the tree renders `.tree-name` (the class
`.file-name` no longer exists). Fix both before trusting E2E results.

## K4 — Command palette menu item does nothing

`MenuBar` accepts `onOpenCommandPalette` and its `Insert → Command Palette…` item calls it,
but `App.tsx` renders `<MenuBar onNewFile onToggleSidebar onOpenCompose readOnly />` without
that prop. The item silently closes the menu. The palette itself still opens with ⌘⇧P because
`CommandPalette` registers its own window listener.

**Fix:** expose an open/setOpen handler from `CommandPalette`, or lift palette visibility into
`App.tsx` and pass it down.

## K5 — Font size does not affect the editor

`setFontSize` is wired to ⌘+/⌘-, the View menu and the palette, and `fontSize` is persisted.
But `MarkdownEditor` hard-codes the CodeMirror theme:

```ts
'.cm-scroller': { fontFamily: 'var(--font-mono)', fontSize: '14px', lineHeight: '1.6' },
```

and `createExtensions` does not take `fontSize`. Read the value from the store and interpolate
it (and add it to the effect dependencies).

## K6 — Word wrap toggle does nothing

`toggleWordWrap` updates the store, but `createExtensions` unconditionally includes
`EditorView.lineWrapping` and does not read `wordWrap`. Make the extension conditional on the
store value and re-create/configure the editor when it changes.

## K7 — Light theme editor stays dark

`oneDark` is always added to the extension list. In light theme the chrome switches to light
variables while the editor keeps `oneDark`'s background and syntax colours. Pick a light
CodeMirror theme (or a CSS-variable-driven theme) based on the resolved theme, and react to
theme changes.

## K8 — Figure numbering is a global counter

`src/lib/images/imageSupport.ts` keeps `let nextFigureNumber = 1` at module scope. Numbering
continues across every document in a session and resets to 1 on reload, so inserted captions
can collide with `*Figure N:*` captions already in the file — and the linter then reports
duplicate/broken references. Derive the next number from the target document's existing
`*Figure N:*` captions instead.

## K9 — Toolbar inserts placeholders

`CollapsibleToolbar` inserts fixed content:

- Heading reference → `#intro` / "Introduction"
- Figure reference → figure `1`
- Insert Figure → `/assets/example.png` / "System architecture"

None of these prompt the user or read the document. Either remove them from the toolbar until
a picker exists, or open a small dialog listing real headings/figures.

## K10 — Desktop file layer is inert and unscoped

The Rust commands write any path passed by the frontend (`std::fs::write`), with no
path-jail, no canonicalisation, and no dialog. They can only be invoked from the app's own
JS (capability `core:default`), but once wired into the UI they become a path-traversal risk
with symlinks. Before enabling them: pick a workspace root, validate that resolved paths stay
inside it, and use `tauri-plugin-dialog`/`fs` scoping rather than hand-rolled `std::fs`.

## K11 — Inconsistent delete confirmation

`MenuBar → File → Delete File` and the palette both open a confirmation. `SidebarTabs`'
trash button calls `onDeleteFile` immediately. Deletion is irreversible (no undo, see K1), so
route the sidebar through the same confirmation.

## K12 — One dirty flag for all files

`isDirty` flips on any edit and clears on any save, so editing `a.md`, switching to `b.md`,
and saving reports the wrong state. If per-file save status matters, store `dirtyPaths: Set<string>`
or a `dirty: boolean` on `DocumentFile`.

## K13 — Editor is rebuilt on every file switch

The mount effect depends on `file?.path` and destroys/recreates the `EditorView`, which drops
undo history, scroll position and selection. Acceptable for now, but a single editor instance
reconfigured via `view.setState`/compartments would be better.

## K14 — Stale read in `MenuBar`

```ts
const selectedFile = selectedPath ? useWorkspaceStore.getState().files.find(...) : null;
```

This runs during render and does not subscribe to `files`, so the delete dialog can name a
renamed/stale file. Use the hook form: `const files = useWorkspaceStore((s) => s.files)`.

## K15 — Shortcuts stay active on mobile

`useKeyboardShortcuts` is registered unconditionally. With a hardware keyboard on a narrow
window, ⌘N opens the new-file dialog and ⌘1/2/3 change a mode that the mobile preview ignores,
even though `MenuBar` is in `readOnly` mode. Gate the hook on `!isMobile` or ignore
edit-related chords in read-only mode.

## K16 — Lint sees one reference per line

`extractReferences` uses `line.match(/\[@sec:([^\]]+)\]/)` (no `g`), so a line containing two
references only reports the first. Use `matchAll` if multi-reference lines matter.

## K17 — Stale documentation

- Root `README.md` says mobile is blocked ("desktop-only, min 768px"); the WIP replaces that
  with a preview-only mobile workspace.
- Root `README.md` says `bun test` runs Vitest; it does not.
- `plan.md` is a pasted assistant transcript, and `IMPLEMENTATION_PLAN.md` describes the
  pre-Zustand/pre-CodeMirror state ("no global state manager", files that already exist).
  Archive both (for example `docs/history/`) or delete them; keep this folder as the accurate
  source.

## K18 — CSP disabled

`src-tauri/tauri.conf.json` sets `"security": { "csp": null }`. User Markdown is sanitised by
`rehype-sanitize`, which limits the risk, but a restrictive CSP is still expected before
distributing binaries. Note that the preview intentionally loads remote images/links.

## K19 — Local Node install breaks npm-style scripts

Seen on one development machine and **resolved by reinstalling Node**; `bun run type-check`
returns 0 as of 2026-11-26. Keep this as troubleshooting context, not an open bug. Symptom:
`dyld: Library not loaded: /usr/local/opt/simdjson/lib/libsimdjson.33.dylib` from the Homebrew
`node` binary. Workaround: run `bun node_modules/typescript/lib/tsc.js --noEmit`; fix:
`brew reinstall node` (or `brew reinstall simdjson`).
