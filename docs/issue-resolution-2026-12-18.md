# Open Issue Resolution Pass (2026-12-18)

This pass addresses the open issues on `Thenewchicken55/docin`. Each issue (or closely related group) is delivered in its own pull request with tests and a resolution comment on the issue.

## Issues

| Issue | Title | Resolution |
|---|---|---|
| #5 | exe flagged as malicious in virusTotal | Fixed in PR for issue #5: documented the false-positive verification/submission process and fixed/verified the signed release workflow (Windows config path, Authenticode and macOS notarization checks) |
| #6 | deploy in web | Fixed in PR for issue #6: added Vercel build/output/rewrite/header config and web deployment docs |
| #7 | add note/important blocks | Fixed in PR for issue #7: callout markers match any case and spacing, work with content on the marker line and in plain paragraphs, and keep priority colors/labels |
| #8 | the images should get a caption rendered | Fixed in PR for issue #8: Markdig figure blocks render as `<figure>` with styled `<figcaption>`, legacy italic captions get caption styling, and both receive `figure-N` anchors and linter/figure-picker support |
| #9 | remove 5 MB upload limit | Fixed in PR for issue #9: removed per-file, metadata, count and aggregate project/archive limits across web, desktop and migration paths |
| #10 | make the split panel scroll sync | Fixed in PR for issue #10: proportional scroll sync between source and preview in split mode |
| #11 | inserting image with caption doesn't use markdig formats | Fixed in PR for issue #11: figure insertion now writes Markdig `^^^` figure blocks with the caption after the closing marker, accepted by the preview, linter and figure picker |
| #12 | download composed | Fixed in PR for issue #12: rendered composition preview, delayed blob revoke so downloads complete, clearer image warning |
| #13 | git integrations | Fixed in PR for issue #13: added desktop-only Git integration (Tauri commands scoped to the workspace session root for status, fetch and commit, plus a Git menu/dialog that saves unsaved workspace edits before committing; web builds keep no Git UI) |
| #14 | WYSIWYG | Fixed in PR for issue #14: Preview mode is directly editable (contenteditable) with a DOM-to-Markdown serializer that syncs edits back to the source and preserves figures, callouts, tables, code blocks, Mermaid diagrams and local image paths |
| #15 | confusing insert figure reference... | Fixed in PR for issue #15: clearer figure-reference dialog copy and empty state |
| #16 | add spell check and grammar check | Fixed in PR for issue #16: enabled native spellcheck/autocorrect in the editor, added local grammar checker rules in the Problems panel with jump-to-line, and documented/tests |
| #17 | ctrl B hides the left panel | Fixed in PR for issue #17: sidebar reveals via menu item or in-editor button |
| #18 | paragraph tools | Fixed in PR for issue #18: replaced the collapsible toolbar with a Word-like Home/Insert/References ribbon with paragraph style, inline text tools, lists and snippet/dialog actions |

## Verification

Each pull request includes targeted Vitest coverage for the behavior it changes. The full check suite (`bun run check`) is run before the final merge where practical.
