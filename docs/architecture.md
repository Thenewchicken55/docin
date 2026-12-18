# Architecture

## Runtime shapes

Docin is one web front end with three ways to run it:

| Target | Entry | Notes |
| --- | --- | --- |
| Web / PWA | `index.html` → `src/main.tsx` → `src/App.tsx` | `vite dev` on port 5173, `vite build` to `dist/`, PWA manifest in `public/manifest.json` |
| Desktop | same front end inside Tauri 2 | `src-tauri/tauri.conf.json`, dev URL 5173, bundled `dist/` |
| Tests | jsdom via Vitest | `src/test-setup.ts` provides missing browser APIs |

There is no application server or authentication. Remote Markdown images/links are intentional;
the browser also fetches versioned application assets and service-worker updates. Vercel
hosting settings live in `vercel.json`; see [deployment.md](./deployment.md).

## Directory map

```text
index.html                  Vite entry
src/main.tsx                React root
src/App.tsx                 app shell: menubar, panes, status bar, dialogs
src/store/workspaceStore.ts Zustand store + localStorage persistence
src/types/workspace.ts      DocumentFile (path, name, content, optional image payload)

src/components/
  MenuBar.tsx               File/Edit/View/Insert/Help actions
  CommandPalette.tsx        cmdk palette (⌘⇧P), file search, new-file sub-view
  FileNameForm.tsx          shared create/rename form and validation feedback
  StatusBar.tsx             file name, counts, theme cycle, save state, mode
  editor/MarkdownEditor.tsx CodeMirror 6 instance, toolbar, mode toggle, footer
  sidebar/
    SidebarTabs.tsx         Explorer/Outline tabs, file tree, rename/create dialogs
    OutlinePanel.tsx        headings from the active document
    CompositionPanel.tsx    composition selection UI
    WorkspaceSidebar.tsx    thin wrapper around SidebarTabs
  toolbar/                  EditorRibbon (Home/Insert/References tabs), dialogs, legacy variants
  linting/LintPanel.tsx     list of broken/duplicate references
  modal/CompositionModal.tsx multi-file compose, copy, download
  modal/ProjectModal.tsx    project export/import dialog (zip or folder)
  modal/GitDialog.tsx       desktop-only Git status, fetch and commit dialog

src/hooks/
  useKeyboardShortcuts.ts   global ⌘ shortcuts
  useUnsupportedViewport.ts matchMedia minimum 768x600 CSS-pixel viewport
  useResolvedTheme.ts       explicit appearance or live system color-scheme preference

src/lib/
  files/workspace.ts        starterFiles, getSelectedFile
  files/desktopWorkspace.ts scoped native sessions, snapshots, browser flushes, IO errors
  markdown/headingParser.ts heading extraction + slug rules
  markdown/renderer.tsx     MarkdownPreview (react-markdown pipeline, heading ids, editable preview, preview undo/redo)
  markdown/htmlToMarkdown.ts preview DOM → Markdown serializer for WYSIWYG editing
  markdown/previewEditing.ts selection-aware preview formatting, list/heading changes and snippet insertion
  linting/referenceParser.ts [@sec:] / [@fig:] extraction and linting
  refs/                     heading/figure reference factory + render helpers
  images/imageSupport.ts    figure entry + Markdown rendering
  images/assets.ts          image path/mime rules, src resolution, upload-to-store helpers
  images/references.ts      find/rewrite Markdown image destinations on rename/delete/move
  git/desktopGit.ts         desktop-only Git status/fetch/commit store and IPC calls
  editor/mediaInsert.ts     paste/drop image insertion into the editor
  workspace/composition.ts  joins selected Markdown bodies and rebases document links
  project/format.ts         project.json schema, serialize/parse, path validation, merge
  project/webTransfer.ts    zip + File System Access folder transport (browser)

src/features/markdown/snippets.ts  table/code/callout/checklist/link/diagram snippets
src/styles/globals.css     all application CSS (1550+ lines, CSS variables + themes)
src/test-setup.ts          jest-dom, ResizeObserver/Range/scrollIntoView/matchMedia/localStorage polyfills

e2e/app.spec.ts            Playwright smoke tests
src/sw.ts                 versioned offline shell + explicit multi-tab-safe activation
src-tauri/src/lib.rs       Tauri builder + picker-owned workspace commands
src-tauri/src/workspace.rs capability-scoped filesystem, baselines, atomic file replacement
```

## Data flow

### Document state

```text
CodeMirror doc change
  → MarkdownEditor updateListener
  → store.updateFileContent(path, content)   // sets isDirty = true
  → Zustand persist → createSafeStorage coalesces a write (300 ms) to localStorage "docin-workspace"
  → subscribed components re-render (StatusBar counts, preview, outline, lint)
```

`DocumentFile` is `{ path, name, content, image? }`. `content` holds Markdown/plain text;
`image` (`{ mime, data }`, base64) marks a binary asset such as `docs/images/shot.png`.
Paths are logical (`docs/intro.md`); they are not
validated against the filesystem and need not exist on disk. Manual creation and rename
use the project format's normalized, case-preserving path rules and reject duplicate paths.
Names must end in `.md`, `.markdown` or `.txt`; image assets use `.png`, `.jpg`, `.jpeg`,
`.gif`, `.webp` or `.svg`. Creation is relative to `docs/`; renaming
is relative to the file's current folder unless an explicit `docs/` path is supplied.
Both actions return `{ ok: true }` or `{ ok: false, error }`; callers keep their dialog open
and display the error without changing the workspace. Project merges still suffix collisions.

Store state includes `files`, selection/composition, preferences, `dirtyPaths`,
`pendingDeletions` and `savedAtByPath`; `isDirty` summarizes outstanding workspace changes.
Runtime-only file identities survive renames but are regenerated on replacement/reload.

`selectedFile` is derived, never stored: `files.find(f => f.path === selectedPath) ?? files[0]`.
`deleteFile` reselects the first remaining file when the active one is removed. Rename
preserves composition membership/order, and deletion removes the corresponding selection.

Sidebar, menu and palette deletion all request the shared confirmation in `App.tsx`, showing
the full target path with Cancel focused initially. The request captures the file object
and workspace revision, not the current selection: changing selection cannot redirect the
delete, and modifying/removing that file or replacing the workspace dismisses an obsolete
confirmation. Focus returns to the invoker, or the editor if that control was removed.

### Local images

Screenshots and other raster/vector images live as real binary files under `docs/` (typically
`docs/images/`). `DocumentFile.image` carries `{ mime, data }` where `data` is base64 in
memory; project serialization (`serializeProject`/`parseProject`), zip/folder web transfer,
and the native Tauri session all treat image entries as binary payloads rather than text.
Uploads enter through the Insert Figure dialog, or paste/drop in the editor
(`src/lib/editor/mediaInsert.ts`), which allocates a unique path under `docs/images/` and
inserts a Markdig figure block (`^^^`, `![alt](relative/path.png)`, `^^^ Figure N: caption`)
into the Markdown.

`resolveProjectImagePath` maps a Markdown `src` to a workspace path by trying the
document-relative candidate first, then the `docs/` root candidate, and only when the target
exists as an image asset — external URLs and missing files are left alone. The preview
`img` override renders resolved assets as data URIs and missing ones as an explicit
"Image not found" placeholder. Renaming or deleting an image rewrites every Markdown
destination that resolves to it (`rewriteImageReferences`), and moving a document across
directories recomputes its relative `src`s (`rewriteImagePathsForMovedDocument`). Image
files are excluded from composition selection, and deleting one warns about referencing
documents.

### Editing and saving

- Editor modes are `edit | split | preview`, stored in the store and switched by the ribbon
  header, the View menu, and ⌘1/⌘2/⌘3.
- Preview mode is directly editable (WYSIWYG): the preview container is `contenteditable`
  and edits are serialized back to Markdown by `lib/markdown/htmlToMarkdown.ts` on a short
  debounce and on blur, updating the source document. The serializer preserves headings,
  emphasis, links (stripping the preview heading prefix), local image paths, Markdig figure
  blocks, callouts, lists/task lists, tables, code blocks and Mermaid diagram sources.
  Split mode keeps the preview read-only.
- In Preview mode the preview selection is kept while the ribbon is used. Text styles,
  paragraph styles, lists, quotes, code blocks and Insert snippets/figures/references act
  on that preview selection through `lib/markdown/previewEditing.ts`; inline formatting also
  works with `Cmd/Ctrl+B` and `Cmd/Ctrl+I`. Task-list checkboxes are clickable in editable
  preview. Preview edits have session undo/redo through the Edit menu and `Cmd/Ctrl+Z`
  without leaving Preview mode; when no preview edit is pending, undo falls back to the
  source editor history. External content changes clear preview history.
- Markdown documents show a Word-like ribbon above the panes. The Home tab has paragraph
  styles (Normal, headings, quote, code block), inline text tools (bold, italic,
  strikethrough, highlight, sub/superscript, inline code) and list/quote toggles; Insert has
  snippets and image insertion; References opens the heading/figure pickers. In Edit/Split
  mode formatting is applied to the active CodeMirror selection through pure helpers in
  `lib/editor/markdownFormatting.ts`; in Preview mode it is applied to the preview DOM.
- The source editor stays mounted but hidden in preview mode. A CodeMirror compartment
  applies font size, wrapping, line numbers and resolved theme without resetting undo or
  selection. Replacing the document externally updates its content and clears old undo
  without marking the imported content dirty. Workspace replacement/reset increments a
  non-persisted revision, clearing old undo even if the new path and content are identical.
  File switches restore cached per-file state, selection and scroll snapshots; deletion,
  replacement and path reuse cannot recover another file's undo history.
- `useResolvedTheme` resolves explicit light/dark choices or subscribes to OS appearance
  changes for auto mode. The app shell and editor share that resolution; OS changes do not
  rewrite the stored preference.
- ⌘S, `File → Save`, and auto-save call `saveWorkspace()`. Desktop writes a full snapshot
  into the explicitly selected native folder. If a clean file changed outside Docin, the
  save reloads that file, merges the external content, and retries once; a file edited in
  Docin that also changed outside still stops the save. Web flushes browser persistence.
- Auto-save is debounced for 2 seconds and never opens a native picker. Without a native
  session, Save asks the user to choose a folder; startup storage is recovery only.
- An acknowledgement clears only paths matching the saved snapshot. Later edits/deletions
  remain dirty, and a completed save cannot mark a replacement workspace saved.
- Native folder switches, replace imports and dirty window closes offer Save/Discard/Cancel.
- Persistence goes through `src/lib/persistence/storage.ts` (D11): writes are coalesced into a
  300 ms window and flushed on `pagehide`/`visibilitychange`, the payload is versioned and
  normalized by `normalizeWorkspace` on read, a recovery copy is refreshed every 30 s, and an
  unreadable payload is parked under `docin-workspace.corrupt` rather than deleted. Write
  failures publish to `src/lib/persistence/health.ts` and render in `PersistenceNotice`.
- Browser persistence remains a recovery/interchange copy, not a filesystem permission grant.

### Preview

`MarkdownPreview` (`src/lib/markdown/renderer.tsx`) renders:

```text
react-markdown
  + remark-gfm          tables, task lists, strikethrough
  + rehype-sanitize     strips unsafe HTML, independently of native CSP
  + rehype-highlight    trusted token transform after sanitization; deferred until fences
```

Custom components wrap tables/code blocks and render typed callouts. Mermaid loads locally
on demand, with strict configuration and a separate SVG sanitization boundary. The canonical
AST/GitHub heading model assigns IDs before sanitization; each preview has its own clobber
prefix. Internal Markdown links navigate within the workspace; external links use
`target="_blank" rel="noopener noreferrer"`. Figure-caption anchors are refreshed after rendering.
The preview, editor, parser/index, palette and optional dialogs have deferred chunks.
The initial entry is approximately 370 KB minified / 117 KB gzip, rather than 1.14 MB.
The deferred editor still exceeds Vite's 500 KB warning threshold; no warning limit was raised.

### Reference linting

```text
App.tsx: deferred changed-file index + selected-document lint debounce
  → lintReferences(markdown, path, workspaceIndex)
      extractReferences       standard links, definitions and structural legacy tokens
      extractDefinedTargets   canonical headings + document-local Markdig / legacy figure captions
  → LintError[] (broken_reference | duplicate_reference)
  → LintPanel; the panel is rendered only when errors.length > 0 and takes 22% of the width
```

`headingParser.ts` uses a Markdown AST and GitHub-compatible slugger, including Unicode,
setext headings, duplicate suffixes and source positions. Code examples are ignored.
The incremental index updates changed files, renames, deletions and workspace revisions;
the outline, picker, preview and checker share it. Repeated valid links are not errors.

`grammarCheck.ts` runs local grammar/style rules over Markdown prose (repeated words,
article agreement, common confusions, punctuation spacing) and ignores fenced code, inline
code, links, URLs and table separators. The Problems panel combines these findings with
reference errors and can jump to the source line. The CodeMirror editor also enables the
browser's native `spellcheck`, `autocorrect` and `autocapitalize` attributes on its editable
surface for inline spelling feedback while typing.

### Composition

Each explicit composer open selects all current Markdown files; choices remain deliberate
while open. Text files are excluded and empty files labelled. One builder preserves
selected non-empty bodies in display order, calculates combined heading slugs, and rebases
included-document links without reserializing whole documents. Reference labels are scoped
per source to avoid cross-binding; excluded/broken links are retained with warnings.
Preview, clipboard and download use the same result. Figures are not globally renumbered.

### Project import / export

```text
File → Export Project… / Import Project…, or the palette's "Project" group
  → ProjectModal
      export: serializeProject({name, files, selectedPath, settings})
                → downloadProjectZip   (fflate, always available)
                → writeProjectToFolder (File System Access API, Chromium)
      import: readProjectZip / readProjectFolder
                → parseProject → validation + warnings
                → replaceWorkspace | mergeWorkspace (collisions renamed `-2`)
                → applyProjectSettings
```

A project folder is `project.json` plus `docs/**/*.md`. `project.json` carries the schema
version, project name, ordered file list, `selectedPath` and editor settings; file contents
live only in the Markdown files. Paths are validated (`docs/` only, no absolute paths, no
`..`). There are no artificial size or count limits for projects, archives, documents or image
assets; the browser and native transports read and write whatever the user selects. Structural
checks still reject invalid paths, duplicate entries and malformed `project.json`, and those
errors reject the import without replacing the workspace. Desktop uses a Rust-owned directory
picker; web feature-detects directory inputs and explains when unavailable. Native folders may
omit metadata or contain an empty `docs/`; all valid documents are retained even if a metadata
roster is stale.

### Supported viewport and pane sizing

`useUnsupportedViewport()` tracks `(min-width: 768px) and (min-height: 600px)`.
Smaller viewports show an unsupported-screen notice, not a document preview. The workspace,
menus, dialogs and editing shortcuts are unmounted until both dimensions are supported.
This is a usable-space rule, not phone or user-agent detection; it also applies to small
desktop windows. Resizing does not clear the workspace store.

The sidebar defaults to 220 pixels with 180-360 pixel bounds; lint defaults to 260 pixels
with 160-420 pixel bounds. Both preserve pixel size on group resizing while the editor fills
the remaining space with a 40% minimum. The editor toolbar wraps when the available pane
width cannot hold both control groups. A container query stacks source and preview below
34rem of editor width, preserving readable panes without changing the selected editor mode.

### Desktop layer

`src-tauri/src/lib.rs` registers commands available only to the main window:

| Command | Behavior |
| --- | --- |
| `open_workspace_folder()` | Native picker returns a scoped session token, name and entries |
| `create_workspace_folder(entries)` | Picker creates an initial workspace without overwriting untracked documents |
| `save_workspace(token, entries)` | Validates the session and external-change baseline before snapshot writes |
| `import_project_folder()` | Native picker returns import entries without granting a save session |
| `git_status()` | Reports branch/upstream/ahead/behind and changed paths scoped to the session root, or `is_repo: false` |
| `git_fetch()` | Runs `git fetch --prune` for the session repository with terminal prompts disabled |
| `git_commit(message)` | Saves nothing itself; stages and commits workspace-folder changes with `git add -A -- .` and `git commit -m <message> -- .`, returning the short hash and status |

`cap-std`/`cap-fs-ext` confine operations to the chosen root; no arbitrary frontend absolute
paths or generic filesystem permissions are exposed. Writes use exclusive temporary files,
sync and atomic file replacement. Untracked files are not recursively deleted. Baseline
checks reject detected external edits, but are not cross-process atomic compare-and-swap:
an external writer racing after the last check can still conflict. Reopen after conflicts.

### Desktop Git integration

Git tools are desktop-only: `App.tsx` passes the Git menu action only when `isDesktop()` is
true and renders `GitDialog` only in Tauri, so the web build has no Git menu or IPC surface.
The dialog (`Git` → `Status, Fetch & Commit...`) reads status on open, shows branch,
upstream, ahead/behind and changed files, and provides **Fetch** and **Commit changes**.

Rust commands in `src-tauri/src/git.rs` use the active `Session` root path, invoke the `git`
executable directly with argument arrays (never through a shell), set
`GIT_TERMINAL_PROMPT=0` so missing credentials fail instead of prompting, and scope changes
with pathspec `.` so commits include only files under the workspace folder. The frontend
`commitGit` saves unsaved workspace edits through `saveWorkspace()` before invoking
`git_commit`, so committed files match the editor state; if saving fails, no commit runs.
Credentials are never read, stored or forwarded by Docin, and pushing is intentionally not
exposed.

Production CSP disallows inline/eval scripts, objects, frames and form submission; Tauri
adds its generated script hashes/nonces. Inline styles remain necessary for CodeMirror,
Radix and panel sizing. Remote images remain allowed. Development has a separate local HMR
policy; it is not the shipped policy.

### Offline web lifecycle

The production web app precaches only versioned build assets, never documents. A navigation
loads the same-version cached shell, not fresh HTML with old scripts. Updates wait for a
visible confirmation, successful browser persistence and a single remaining in-scope tab.
Activation is requested over a message channel; controller change reloads only after approval.
Undo history is deliberately not persisted. Desktop uses bundled assets, not a service worker.

## Where to add things

| Change | Touch |
| --- | --- |
| New document operation | `workspaceStore.ts` action, then call it from the component |
| New menu command | `MenuBar.tsx` item + wire the prop through `App.tsx` |
| New palette command | `CommandPalette.tsx` `Command.Group` item |
| New Markdown insert | `features/markdown/snippets.ts` + `EditorRibbon.tsx` |
| New lint rule | `lib/linting/referenceParser.ts` (+ test next to it) |
| New preview element | `lib/markdown/renderer.tsx` `components` map |
| New global style | `src/styles/globals.css` in the matching section, using CSS variables |
| New desktop file operation | Scoped helper in `src-tauri/src/workspace.rs`, permission in `build.rs`/capabilities, `desktopWorkspace.ts` |
| New project metadata field | `lib/project/format.ts` (type, `serializeProject`, `parseProject`) + `ProjectModal` UI |
| New project transport | `lib/project/` adapter, then call it from `ProjectModal.tsx` |
