# Known issues

Code-inspected on 2026-11-30. Severity reflects user impact, not effort.

**Open issues only.** When one of these is fixed, delete its entry and every reference to it —
no "fixed" markers, no tombstones. IDs are permanent identifiers: gaps mean "fixed and
removed", so do not renumber. See the Documentation section of
[conventions.md](./conventions.md).

| ID | Severity | Area | Summary |
| --- | --- | --- | --- |
| K1 | High | Persistence | Documents never touch the filesystem; everything lives in `localStorage` |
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
| K20 | Medium | Import | Folder import relies on `webkitdirectory`, so in a webview without it the dialog only offers a file picker |
| K21 | High | Editor | Returning from preview can leave the source editor empty; imports at the same path can leave stale editor content |
| K22 | High | State | File creation/rename allows duplicate paths; rename/delete leaves composition paths stale |
| K23 | Low | Theme | Auto theme does not follow operating-system changes while the app stays open |
| K24 | Medium | Performance | Editor and highlighting ship together in a large initial JavaScript chunk |
| K25 | Medium | Web | The web manifest does not make the application available offline |
| K26 | Medium | Distribution | Windows installers are unsigned; macOS builds are ad-hoc signed, not notarized |
| K27 | Low | Licensing | README and crate declare MIT but no license file is present |
| K28 | Low | Desktop identity | The application identifier ends in `.app`, triggering a Tauri packaging warning |

---

## K1 — Documents are virtual

`workspaceStore.ts` persists the whole document set under `localStorage["docin-workspace"]`
(debounced and versioned, with quota failures surfaced — see D11).
`markSaved()` only flips `isDirty` and records a timestamp. `src/lib/files/tauri.ts` wraps real
Rust filesystem commands, but nothing imports it. Consequences:

- Clearing site data in the web app, or the webview's storage, destroys all documents.
- Two origins (web dev server, Tauri webview, PWA) hold separate copies.
- The desktop app cannot open an existing folder, so "workspace" is a logical prefix
  (`docs/…`), not a real directory.

`File → Export/Import Project…` round-trips a `project.json` + `docs/` folder (see D10), so
work can leave the browser, but the app itself still never opens or saves a real folder.

**Next step:** decide the persistence story before building more file features — either
(a) make Tauri authoritative with a folder picker + read on boot + write on save, or (b) keep
`localStorage`/IndexedDB and stop calling it a filesystem. `idb` is already a dependency.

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

- `plan.md` is a pasted assistant transcript, and `IMPLEMENTATION_PLAN.md` describes the
  pre-Zustand/pre-CodeMirror state ("no global state manager", files that already exist).
  Archive both (for example `docs/history/`) or delete them; keep this folder as the accurate
  source.

## K20 — Folder import depends on `webkitdirectory`

`ProjectModal` flags a hidden `<input type="file">` with `webkitdirectory` after mount and
calls it from "Choose folder...". Where the webview does not implement that attribute (reported
in the desktop shell), the button opens an ordinary file picker, so a project folder cannot be
chosen and the dialog looks like it wants a single file. The `.zip` path always works.

**Next step:** feature-detect the attribute and, when it is missing, either hide the folder
button with an explanation or read the folder through `tauri-plugin-dialog` and scoped Rust
commands. Never treat a single picked file as a project.

## K18 — CSP disabled

`src-tauri/tauri.conf.json` sets `"security": { "csp": null }`. User Markdown is sanitised by
`rehype-sanitize`, which limits the risk, but a restrictive CSP is still expected before
distributing binaries. Note that the preview intentionally loads remote images/links.

## K21 — CodeMirror lifecycle misses mode and replacement changes

`MarkdownEditor.tsx` conditionally removes the source container in preview mode, but its
mount effect does not depend on `editorMode`. Returning to edit/split with the same file
creates a new empty container without mounting an editor into it. Starting the app in a
persisted preview mode has the same problem. The effect also ignores replacement content:
importing a project whose selected path matches the current file updates the store/preview
but leaves the old CodeMirror document in place. Editing it can overwrite imported content.

**Next step:** tie view creation/destruction to container availability, and synchronize
external document replacements without echoing ordinary typing back into the editor.
Cover both paths in browser tests; merely checking the active mode button misses this.

## K22 — File identities and composition selection can diverge

`workspaceStore.ts` builds `docs/${name}` in `addFile` and `renameFile` without checking for
an existing path. Two documents can then share the same identity, so editing/deleting by
path affects both. These actions also do not normalize names using the project format's
path rules. Rename/delete does not update `compositionPaths`, so a renamed selected file
can silently disappear from composed output.

**Next step:** enforce unique, normalized paths at the store boundary, report conflicts in
the calling dialog, and update composition selection atomically with file mutations.

## K23 — Auto theme only resolves once

`App.tsx` reads `matchMedia('(prefers-color-scheme: dark)').matches` in an effect depending
only on the stored `theme`. Changing the OS appearance while `theme === 'auto'` does not
re-run it. Subscribe to the media query's `change` event in auto mode and remove the listener
when leaving auto mode or unmounting.

## K24 — Large initial bundle

The Vite 8 production build emits approximately 1.14 MB of minified JavaScript (378 KB gzip)
in one entry chunk and reports its 500 KB warning. `App.tsx` statically imports the editor,
dialogs and Markdown preview; syntax highlighting is included even for mobile preview.
Measure cold start and lazy-load expensive optional surfaces before raising warning limits.
Unused installed libraries are a separate dependency-maintenance cost; installed size does
not prove that a library is shipped in the bundle.

## K25 — No offline web app shell

`public/manifest.json` provides install metadata, but there is no service worker or offline
asset cache. Saved documents can remain in storage while the hosted application itself
cannot load without a network connection. Browser install support also varies. A future
`vite-plugin-pwa` integration needs an explicit update/reload policy so an update cannot
discard unsaved edits; desktop installers already bundle the web assets.

## K26 — Release signing is not production-ready

The release matrix builds Windows installers without an Authenticode certificate, so
SmartScreen warnings are expected. macOS uses the ad-hoc identity `-`, which is not an
Apple Developer ID signature or notarization and does not establish publisher trust.
No signing credentials are required to build draft artifacts, but this is not equivalent to
a publicly trusted release. See [releases.md](./releases.md) before publishing.

## K27 — Missing license text

The README says MIT and `src-tauri/Cargo.toml` declares MIT, but no `LICENSE` file is tracked.
The maintainer should confirm the copyright holder and add the actual license text before
store submission or redistribution. Do not invent a copyright attribution.

## K28 — Application identifier needs a deliberate migration

Tauri warns that `com.docin.app` ends with `.app`, conflicting with the macOS bundle
extension. It is intentionally unchanged here: the identifier also participates in
application identity and data-directory selection. Pick an owned, stable reverse-domain
identifier before store submission, and plan migration of existing desktop storage instead
of renaming it casually and making documents appear lost.
