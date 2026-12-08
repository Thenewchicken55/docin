# Docin.MD — Audit & Improvement Plan (2026-12-07)

## Scope
Read-only audit of `Thenewchicken55/docin` (Tauri 2 + React/TS Markdown editor, web + desktop). No code changes made.

## Overall
Strong codebase (sanitization, Tauri sandbox/capabilities, tests/CI present). No confirmed high-severity defect found; main risks are release trust and a few maintainability/test gaps.

## Medium risks
- [ ] **Desktop multi-file save is not transactional** (`src-tauri/src/workspace.rs` save path). Partial failure can leave mixed old/new files (retry exists, but state is mixed).
- [ ] **Release signing/notarization readiness** (macOS ad-hoc/unsigned Windows risk) — track existing release hardening.
- [ ] **Production identifier migration (K28)** still needs real migration path before identifier switch.
- [ ] **Browser save full-byte comparisons** can be expensive on large projects.

## Low / cleanup
- [ ] `em` caption id DOM mutation bypasses React/clobber prefix pattern.
- [ ] Folder import silently skips oversized files (ZIP path throws; folder path should warn).
- [ ] Unused deps (`fuse.js`, `idb`, `react-hotkeys-hook`, unused Radix toast/tooltip/codemirror meta-package) — remove or wire up.
- [ ] Docs/test-count drift (`docs/testing.md` stale count).
- [ ] Focus-visible styling/a11y pass.

## Testing gaps
- [ ] Add coverage thresholds in Vitest config and enforce in CI.
- [ ] Direct tests for `editor/commands`, `mediaInsert`, `webTransfer` folder/zip edge cases, `callouts`, platform/image helpers.
- [ ] UI tests for UpdateNotice/HelpDialog/WorkspaceSidebar/OutlinePanel edge cases.

## CI/CD / release
- [ ] Keep Rust audit + E2E matrix; add coverage gate.
- [ ] Complete signing/notarization secrets and release validation.
- [ ] Add dependency/update policy (Dependabot/Renovate) and release smoke checks.

## Similar repos / patterns to study
- `whoisryosuke/tauri-markdown-editor` / `danmugh/rust-tauri-markdown-editor` (Tauri markdown editor packaging/UX patterns).
- Mature Tauri editors with transactional file-save/journal strategies.
- Markdown editors with strong XSS/Mermaid sanitization test suites.

## Suggested agent skills/tooling
- Add “desktop release checklist” skill (signing, notarization, updater, migration).
- Add “security markdown rendering” skill/checklist (DOMPurify/rehype schema/Mermaid SVG).
- Add script targets for coverage + focused desktop smoke.

## Implementation plan
1. Add coverage thresholds and tests for untested logic-heavy modules.
2. Design transactional desktop save (staged write/journal).
3. Wire or remove unused deps; fix docs drift.
4. Complete release signing/migration work.
