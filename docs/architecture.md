# Architecture

## Runtime shapes

Docin is one web front end with three ways to run it:

| Target | Entry | Notes |
| --- | --- | --- |
| Web / PWA | `index.html` → `src/main.tsx` → `src/App.tsx` | `vite dev` on port 5173, `vite build` to `dist/`, PWA manifest in `public/manifest.json` |
| Desktop | same front end inside Tauri 2 | `src-tauri/tauri.conf.json`, dev URL 5173, bundled `dist/` |
| Tests | jsdom via Vitest | `src/test-setup.ts` provides missing browser APIs |

There is no server, no network calls, and no authentication. Everything runs on the user's
machine.

## Directory map

```text
index.html                  Vite entry
src/main.tsx                React root
src/App.tsx                 app shell: menubar, panes, status bar, dialogs
src/store/workspaceStore.ts Zustand store + localStorage persistence
src/types/workspace.ts      DocumentFile (path, name, content)

src/components/
  MenuBar.tsx               File/Edit/View/Insert/Help + delete confirmation
  CommandPalette.tsx        cmdk palette (⌘⇧P), file search, new/delete sub-views
  StatusBar.tsx             file name, counts, theme cycle, save state, mode
  editor/MarkdownEditor.tsx CodeMirror 6 instance, toolbar, mode toggle, footer
  sidebar/
    SidebarTabs.tsx         Explorer/Outline tabs, file tree, rename/create dialogs
    OutlinePanel.tsx        headings from the active document
    CompositionPanel.tsx    composition selection UI
    WorkspaceSidebar.tsx    thin wrapper around SidebarTabs
  toolbar/                  CollapsibleToolbar + Insert/Image/Reference variants
  linting/LintPanel.tsx     list of broken/duplicate references
  modal/CompositionModal.tsx multi-file compose, copy, download
  modal/ProjectModal.tsx    project export/import dialog (zip or folder)
  mobile/MobileWorkspace.tsx read-only preview + file tabs under 768px

src/hooks/
  useKeyboardShortcuts.ts   global ⌘ shortcuts
  useIsMobile.ts            matchMedia < 768px
  useResolvedTheme.ts       explicit appearance or live system color-scheme preference

src/lib/
  files/workspace.ts        starterFiles, getSelectedFile
  files/tauri.ts            invoke() wrappers for the Rust file commands (currently unused)
  markdown/headingParser.ts heading extraction + slug rules
  markdown/renderer.tsx     MarkdownPreview (react-markdown pipeline, heading ids)
  linting/referenceParser.ts [@sec:] / [@fig:] extraction and linting
  refs/                     heading/figure reference factory + render helpers
  images/imageSupport.ts    figure entry + Markdown rendering
  workspace/composition.ts  joins selected files with blank lines
  project/format.ts         project.json schema, serialize/parse, path validation, merge
  project/webTransfer.ts    zip + File System Access folder transport (browser)

src/features/markdown/snippets.ts  table/code/callout/checklist/link/diagram snippets
src/styles/globals.css     all application CSS (1550+ lines, CSS variables + themes)
src/test-setup.ts          jest-dom, ResizeObserver/Range/scrollIntoView/matchMedia/localStorage polyfills

e2e/app.spec.ts            Playwright smoke tests
src-tauri/src/lib.rs       Tauri builder + create/rename/delete/read_file commands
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

`DocumentFile` is `{ path, name, content }`. Paths are logical (`docs/intro.md`); they are not
validated against the filesystem and need not exist on disk. `addFile` always prefixes
`docs/`; `renameFile` also moves the file to `docs/`.

Store state: `files`, `selectedPath`, `projectName`, `compositionPaths`, `editorMode`, `theme`,
`fontSize`, `showLineNumbers`, `wordWrap`, `autoSave`, `lastSaved`, `isDirty`.

`selectedFile` is derived, never stored: `files.find(f => f.path === selectedPath) ?? files[0]`.
`deleteFile` reselects the first remaining file when the active one is removed.

### Editing and saving

- Editor modes are `edit | split | preview`, stored in the store and switched by the toolbar,
  the View menu, and ⌘1/⌘2/⌘3.
- The source editor stays mounted but hidden in preview mode. A CodeMirror compartment
  applies font size, wrapping, line numbers and resolved theme without resetting undo or
  selection. Replacing the document externally updates its content and clears old undo
  without marking the imported content dirty. File switches still recreate the view.
- `useResolvedTheme` resolves explicit light/dark choices or subscribes to OS appearance
  changes for auto mode. The app shell and editor share that resolution; OS changes do not
  rewrite the stored preference.
- ⌘S, `File → Save`, and the editor keymap call `markSaved()`.
- Auto-save (on by default) is a 2-second debounce in `App.tsx` that also calls `markSaved()`.
- Neither path writes a file. `markSaved()` only clears `isDirty`; what actually persists the
  document is the store write, and it persists on every state change.
- Persistence goes through `src/lib/persistence/storage.ts` (D11): writes are coalesced into a
  300 ms window and flushed on `pagehide`/`visibilitychange`, the payload is versioned and
  normalized by `normalizeWorkspace` on read, a recovery copy is refreshed every 30 s, and an
  unreadable payload is parked under `docin-workspace.corrupt` rather than deleted. Write
  failures publish to `src/lib/persistence/health.ts` and render in `PersistenceNotice`.
- See K1 in [known-issues.md](./known-issues.md): none of this is a filesystem.

### Preview

`MarkdownPreview` (`src/lib/markdown/renderer.tsx`) renders:

```text
react-markdown
  + remark-gfm          tables, task lists, strikethrough
  + rehype-highlight    fenced code highlighting
  + rehype-sanitize     strips unsafe HTML (the Tauri CSP is null, so this matters)
```

Custom components wrap tables and code blocks for styling, force links to
`target="_blank" rel="noopener noreferrer"`, and a post-render effect assigns slug `id`s to
headings that lack one. The same component is used by the split/preview panes, the mobile
workspace, and the composition modal.

### Reference linting

```text
App.tsx: 800 ms debounce on selectedFile.content
  → lintReferences(markdown)
      extractReferences       regex [@sec:slug] and [@fig:N] (first match per line)
      extractDefinedTargets   parseHeadings() slugs + "*Figure N:" captions
  → LintError[] (broken_reference | duplicate_reference)
  → LintPanel; the panel is rendered only when errors.length > 0 and takes 22% of the width
```

Slug rules live in `headingParser.ts`: lowercase, strip everything except `[a-z0-9 -]`,
trim, collapse whitespace to `-`. The preview uses the same rule, so anchors and lint agree.

### Composition

`CompositionModal` shows the files selected in `compositionPaths` (all files by default),
joins their contents with `\n\n`, and offers copy-to-clipboard and download. It performs no
heading renumbering or reference rewriting — composition is concatenation.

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
`..`) and size/count limits applied (1 MB metadata, 5 MB per file, 500 files). The Tauri build
uses the same format; the native folder transport is not implemented yet.

### Mobile

`useIsMobile()` tracks `(max-width: 767px)`. Below that breakpoint `App.tsx` renders
`MobileWorkspace` (preview only, with a file tab strip) and passes `readOnly` to `MenuBar`,
which then exposes only the View menu with font-size actions. The status bar shows `preview`
instead of the editor mode. This replaced an older hard blocker screen; that component is
deleted in the current WIP.

### Desktop layer

`src-tauri/src/lib.rs` registers four commands backed by `std::fs`:

| Command | Rust implementation |
| --- | --- |
| `create_file(path, content)` | `std::fs::write` |
| `rename_file(old_path, new_path)` | `std::fs::rename` |
| `delete_file(path)` | `std::fs::remove_file` |
| `read_file(path)` | `std::fs::read_to_string` |

`src/lib/files/tauri.ts` wraps them with `invoke()`, typed Promise APIs. **Nothing in the UI
imports that module**, so the desktop build behaves exactly like the web build. The Tauri
capability set is `core:default` only; `tauri-plugin-log` is enabled in debug builds.

## Where to add things

| Change | Touch |
| --- | --- |
| New document operation | `workspaceStore.ts` action, then call it from the component |
| New menu command | `MenuBar.tsx` item + wire the prop through `App.tsx` |
| New palette command | `CommandPalette.tsx` `Command.Group` item |
| New Markdown insert | `features/markdown/snippets.ts` + `CollapsibleToolbar.tsx` |
| New lint rule | `lib/linting/referenceParser.ts` (+ test next to it) |
| New preview element | `lib/markdown/renderer.tsx` `components` map |
| New global style | `src/styles/globals.css` in the matching section, using CSS variables |
| New desktop file operation | Rust command in `src-tauri/src/lib.rs`, wrapper in `lib/files/tauri.ts` |
| New project metadata field | `lib/project/format.ts` (type, `serializeProject`, `parseProject`) + `ProjectModal` UI |
| New project transport | `lib/project/` adapter, then call it from `ProjectModal.tsx` |
