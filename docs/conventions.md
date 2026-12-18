# Conventions

Match what is already in the tree. When a rule here and the code disagree, the code wins —
then fix the doc.

## TypeScript & React

- **Function components, named exports.** `export function MarkdownEditor(...)`. Only
  `src/App.tsx` uses a default export.
- **Props are a local `type`, immediately above the component**: `type MenuBarProps = {...}`.
  `type` over `interface` except in the store where the public state shape is an `interface`.
- **Selection-based store access**, one field per selector:

  ```ts
  const files = useWorkspaceStore((s) => s.files);
  const setTheme = useWorkspaceStore((s) => s.setTheme);
  ```

  Never subscribe to the whole store (`useWorkspaceStore()`), and do not destructure the
  result of a selector without `useShallow`.
- **`useWorkspaceStore.getState()` only inside event handlers** (for example the palette's
  delete flow). Using it during render gives stale values; use a reactive selector instead.
- **`useCallback` for handlers passed to children or used in effects**; plain functions for
  purely local handlers.
- **`useMemo` for derived lists** (`selectedFile` in `App.tsx`).
- **Effect dependencies are explicit and complete.** Where a handler identity would cause an
  effect loop, the code uses stable store actions or a ref (`newFileNameRef`) instead of
  disabling the lint rule.
- **No `any`.** `@typescript-eslint/no-explicit-any` is a warning; fix it rather than adding a
  suppression. Unused args must be prefixed with `_`.
- **Icons** come from `lucide-react` with an explicit `size` (13–16 in chrome, 16 in toolbars).
- **Dialogs** use Radix (`@radix-ui/react-dialog`) with `Dialog.Title`, an overlay with
  `className="dialog-backdrop"`, `className="dialog-content"`, action buttons
  `primary-button` / `secondary-button`, and a `dialog-close-x` labelled `aria-label="Close"`.
  Create/rename dialogs share `FileNameForm`; display failed mutation results without
  closing. File deletion goes through the shared confirmation in `App.tsx`.
  Do not use `window.confirm` / `window.prompt`.
- **Boolean props** are named positively (`readOnly`, `checked`), not negated.

## State

- The Zustand store is the only shared state. Local UI state (dialog open, active menu, active
  sidebar tab) stays in `useState` inside the owning component.
- Store actions are verbs and fully own their invariants: `addFile` sets `selectedPath`,
  `deleteFile` reselects, `updateFileContent` sets `isDirty`.
- Persisted shape changes require a schema bump and normalization in
  `lib/persistence/migrateWorkspace.ts` (currently version 3). Runtime file identities,
  native session tokens and editor histories must not be persisted.
- Save through `lib/files/desktopWorkspace.ts`; never clear dirty flags after a failed IO
  operation or acknowledge edits newer than the saved snapshot.
- Do not write to `localStorage` directly; go through the store.
- Derived data is computed in render or `useMemo`; duplicate state is a bug.

## CSS

- One stylesheet, `src/styles/globals.css`, organised in commented sections
  (`/* ===== Sidebar ===== */` style). Add to the relevant section rather than appending a new
  block at the end.
- **Kebab-case class names, component-prefixed**: `menu-bar`, `menu-dropdown-item`,
  `editor-mode-toggle`, `mode-btn`, `tree-item`. State classes are plain suffixes: `.active`,
  `.focused`, `.chevron-expanded`.
- **Colours come from variables** (`--bg-primary`, `--bg-secondary`, `--bg-hover`, `--border`,
  `--text-primary`, `--text-secondary`, `--text-muted`, `--accent`, `--accent-dim`, `--error`,
  `--font-mono`). Never hard-code a hex value in a component or new rule.
- Theming is `data-theme="dark" | "light"` on `<html>`, set by an effect in `App.tsx`;
  `auto` resolves through `prefers-color-scheme`.
- Spacing is in `px` in existing rules (6/8/10/12/16); follow the surrounding block.
- Inline `style` is acceptable only for computed values (tree indentation, error button
  colour) — not for static layout.
- Editor internals are styled through `EditorView.theme({...})` in `MarkdownEditor.tsx`, which
  must use the same CSS variables.

## Markdown conventions (product-level)

- Insert standard heading links: `[Title](#slug)` locally or
  `[Title](../other/file.md#slug)` across Markdown files. The picker searches the workspace
  and percent-encodes path components. Links are not silently rewritten after rename/delete;
  the reference checker reports missing documents and headings.
- Figure links use `[Figure N: description](#figure-N)` and remain document-local.
  Legacy `[@sec:slug]` and `[@fig:N]` tokens are still checked, but repeated valid references
  are not errors.
- Figure definition: Markdig figure blocks (`^^^` … `^^^ Figure N: description`) are the
  primary form; the legacy image followed by `*Figure N: description*` line is still rendered,
  extracted and linted. Both receive `figure-N` anchors for `[Figure N: description](#figure-N)`
  links.
- The shared Markdown AST/GitHub slugger handles Unicode, inline formatting, setext headings,
  duplicate suffixes and source positions; code examples are not headings.
  Preview IDs have a per-preview sanitizer prefix to prevent DOM clobbering and collisions.
  Source links retain ordinary Markdown fragments, not those internal DOM prefixes.
- Snippets live in `features/markdown/snippets.ts` and return raw Markdown strings.
- Composition selects all Markdown files on each explicit open, then preserves checkbox
  choices until closed. Preview, clipboard and download share one source-preserving builder.
  Included document links target the combined heading slugs; reference definitions are scoped
  per source file to avoid cross-binding. Excluded/broken targets remain unchanged with warnings.
  Figures are not globally renumbered.

## Tests

- Vitest + Testing Library, jsdom, colocated as `<name>.test.ts(x)` next to the source.
- Use `render`, `screen`, `userEvent`; assert on roles and accessible names first
  (`getByRole('menuitem', { name: 'View' })`), test ids only as a last resort.
- Store isolation: call `useWorkspaceStore.setState(...)` or `reset()` in `beforeEach` when a
  test mutates persisted state.
- Missing browser APIs belong in `src/test-setup.ts`, not in individual tests.
- Do not use `bun test`; it selects Bun's runner. See [testing.md](./testing.md).

## Verification

- A UI change is not done when unit tests pass. jsdom has no layout, so anything about
  position, stacking, overflow or real key events needs an `e2e/` case.
- Every new dialog or overlay gets `expectDialogOnTop(page)` from `e2e/helpers.ts`, plus a test
  for its primary action and its cancel path.
- Menu items, palette commands and shortcuts get one browser test each: the recurring bug in
  this repo is a control that renders but is wired to nothing (missing prop, wrong `e.key`).
- When a browser test fails, check first whether the app is wrong rather than the selector.

## Git

- Opt in to the repository hook with `bun run setup:hooks`; restore the previous
  configuration with `bun run setup:hooks --restore`. This changes only local
  `core.hooksPath`, not global hooks or author identities. Conventional Commit
  subjects do not require a work-item number; existing numbered subjects remain valid.
- Conventional Commits, imperative mood, scope where it helps:
  `feat(ux): …`, `fix(ui): …`, `chore(deps): …`, `style: …`, `refactor: …`.
- One logical change per commit; a merge commit is acceptable when reconciling a diverged
  branch (this repo has done that). Rebase only when the working tree is clean.
- `bun.lock` is the only JavaScript lockfile. `package-lock.json` was intentionally deleted
  in the Bun migration; do not regenerate it. Commit `src-tauri/Cargo.lock` for the desktop
  application and use locked native builds in CI.
- Branch names seen in the repo: `fix/…`, `ux/…`, `feat/…`.
- Do not commit build output (`dist/`, `src-tauri/target/`) or `*.tsbuildinfo`.
- Never push, tag, or publish without explicit authorization.

## Documentation

- `docs/` is the source of truth for orientation, architecture and process; the root
  `README.md` is user-facing. When a doc and the code disagree, fix the doc in the same commit
  as the code change.
- **`docs/known-issues.md` lists open issues only.** It is a working list, not a changelog:
  when an issue is fixed, delete its section and its table row, and remove every `K<n>`
  reference to it elsewhere (`todos.md`, `testing.md`, `decisions.md`, code comments). Do not
  mark it "fixed" or "resolved" and do not leave a tombstone.
- Issue IDs are permanent identifiers rather than a sequence. After deleting an entry, do not
  renumber the rest: a gap means "fixed and removed".
- If a fix carries a trap or trade-off worth remembering, record it where it belongs —
  `decisions.md` for the choice, `development.md`/`testing.md` for a debugging or command
  caveat — instead of keeping the issue entry alive.
- The same applies to finished work in `todos.md`: delete the completed item, do not tick it
  and leave it.

## Accessibility

- Keep the ARIA the menubar already has: `role="menubar"` on the container, `role="menuitem"`
  with `aria-haspopup`/`aria-expanded` on triggers, `role="menu"` on dropdowns,
  `role="menuitemcheckbox"` + `aria-checked` on toggles, `role="separator"` on dividers.
- `Escape` closes menus; clicking outside closes them.
- Unimplemented commands stay visible but `disabled`, rather than being silently removed.
- The file tree uses `role="tree"` / `treeitem` with `aria-expanded`, `aria-selected`,
  `aria-level`. New tree-like UI should do the same.
- Icon-only buttons need `title` and/or `aria-label`.
