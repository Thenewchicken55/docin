# TODOs

Prioritised so the next session can start without re-triaging. IDs match
[known-issues.md](./known-issues.md). **Delete an item when it is done** — do not tick it and
leave it, and remove its `K<n>` reference from `known-issues.md` if the issue is closed. Do not
let this file drift into fiction.

## P1 — release blockers requiring external validation

- [ ] Provision the signing/notarization secrets documented in [releases.md](./releases.md)
      and verify downloaded Windows/macOS signed installers (K26).
- [ ] Prove synthetic legacy-profile migration on Windows, Linux and macOS before adopting
      `io.github.thenewchicken55.docin` (K28). Keep the current identifier meanwhile.

## Future authoring work

- [ ] Outline panel: jump-to-heading and insert `[@sec:]` from a real heading
      (`SidebarTabs` already accepts `onInsertReference`, but `App.tsx` never passes it).
- [ ] Composition: heading renumbering and reference rewriting, not just concatenation.

## P3 — features that are scaffolded but unused

Dependencies exist, features do not:

- [ ] `fuse.js` — fuzzy file search (⌘P) in the palette.
- [ ] `idb` — evaluate only if browser quota/recovery needs justify another storage migration.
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
