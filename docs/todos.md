# TODOs

Prioritised so the next session can start without re-triaging. IDs match
[known-issues.md](./known-issues.md). Check items off or delete them as you go; do not let
this file drift into fiction.

## P0 — finish the pull and stabilize the baseline

- [ ] Confirm the uncommitted WIP (mobile preview workspace, `MenuBar readOnly`, status bar
      changes) still behaves as intended, then either commit it as one focused commit or
      discard it deliberately.
- [ ] Once the WIP is safe in a commit, delete the recovery branches `backup/pre-pull-7f31762`
      and `backup/local-20261126-081101` and drop `stash@{0}` / `stash@{1}`. Do not do this
      before verifying the WIP, and do not push without asking.
- [ ] Get `bun run type-check`, `bun run lint` and the Vitest suite green on a clean checkout
      (fix the local Node/simdjson install if needed — K19).
- [x] Fix CI so it actually runs the suite: `bun test` → `bun run test` (K2).

## P1 — obvious broken behavior

- [ ] Wire `Insert → Command Palette…` (K4).
- [ ] Make font size affect CodeMirror (K5).
- [ ] Make the word-wrap toggle work (K6).
- [ ] Apply a light CodeMirror theme in light mode (K7).
- [ ] Fix Playwright's port and the stale `.file-name` selector (K3).
- [ ] Route sidebar delete through the existing confirmation dialog (K11).
- [ ] Read `files` reactively in `MenuBar` (K14).
- [ ] Gate desktop shortcuts in mobile/read-only mode (K15).

## P1 — decide the persistence story (K1)

This is the largest product gap and blocks the "documentation IDE" promise.

- [ ] Choose: Tauri-authoritative workspace (folder picker, read on boot, write on save,
      watch for external changes) or browser-local storage (localStorage/IndexedDB) with the
      documentation updated to say so.
- [ ] If Tauri: add a folder picker, keep documents relative to the chosen root, validate
      paths inside that root (K10), and keep a fallback for the web build.
- [ ] If browser-local: migrate documents to IndexedDB (`idb` is already installed), add
      export/import, and stop presenting `docs/` as a real folder.
- [ ] Add a persistence round-trip test either way.

## P2 — reference and authoring quality

- [ ] Derive figure numbers from document captions instead of a module counter (K8).
- [ ] Replace toolbar placeholder inserts with pickers over real headings/figures (K9).
- [ ] Support multiple references per line in the linter (K16).
- [ ] Per-file dirty/save state (K12).
- [ ] Keep one CodeMirror instance across file switches to preserve undo/scroll (K13).
- [ ] Outline panel: jump-to-heading and insert `[@sec:]` from a real heading
      (`SidebarTabs` already accepts `onInsertReference`, but `App.tsx` never passes it).
- [ ] Composition: heading renumbering and reference rewriting, not just concatenation.

## P3 — features that are scaffolded but unused

Dependencies exist, features do not:

- [ ] `fuse.js` — fuzzy file search (⌘P) in the palette.
- [ ] `idb` — see persistence above.
- [ ] `@radix-ui/react-toast` — save/delete/error notifications.
- [ ] `@radix-ui/react-tooltip` — toolbar and icon-button hints.
- [ ] `react-syntax-highlighter` — evaluate against `rehype-highlight`; remove if redundant.
- [ ] `codemirror` meta-package — the app imports the `@codemirror/*` packages directly;
      remove if unused.
- [ ] `WorkspaceSidebar.tsx`, `CompositionPanel.tsx`, `InsertToolbar.tsx`,
      `ImageToolbar.tsx`, `ReferenceToolbar.tsx`, `FigureReferenceToolbar.tsx` — confirmed
      unreferenced by any other module; delete them (or wire them up if they were meant to
      replace the current toolbar/sidebar).

## P3 — roadmap (from the README)

- [ ] **Phase 3 publishing:** export to a static site or Markdown bundle, full-site preview,
      Git integration and publishing hooks. None of this exists yet; no code paths assume it.
- [ ] Templates/snippets browser beyond the static `insertSnippet` strings.
- [ ] Settings surface for theme, font, auto-save (currently only menu/status-bar toggles).

## Docs housekeeping

- [x] Update the root `README.md`: `bun test` wording fixed, link to this folder added.
- [ ] Still stale in the root `README.md`: mobile is preview-only, not blocked (K17).
- [ ] Move `plan.md` and `IMPLEMENTATION_PLAN.md` into `docs/history/` or delete them — they
      describe the pre-migration app and mislead new contributors.
- [ ] Keep [known-issues.md](./known-issues.md) and this file in sync when you close items.
- [ ] If a convention changes (new CSS variable set, new store slice, new test helper),
      update [conventions.md](./conventions.md) in the same PR.
