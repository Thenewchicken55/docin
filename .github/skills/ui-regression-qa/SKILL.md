---
name: ui-regression-qa
description: Proactively verify Docin UI changes before completion. Use for implementing, fixing, or reviewing buttons, menus, editor commands, previews, navigation, composition, or project import/save flows; check actual user outcomes and add behavioral regression tests without relying on the user to perform QA.
---

# Outcome-driven UI regression QA

Use the existing Vitest and Playwright setup described in `docs\testing.md`. Do not add a
second test framework, require production accounts, or install plugins just to run QA.

## 1. Define the contract before testing

List the changed user actions, their intended observable result, and when they should be
disabled. Include directly affected menu, toolbar, palette, and keyboard entry points.
Trace the action through its handler to the editor/store/IO operation; spot placeholders,
hard-coded disabled states, disconnected callbacks, and misleading success messages.

For a bug fix, reproduce the failure and prefer a regression that fails before the fix.
For new behavior or an already-fixed coverage gap, state the contract the test protects.
Do not perpetuate a broken button by writing a test that merely expects it to be disabled.

## 2. Exercise real browser outcomes

Run the relevant production-build Playwright specs in fresh contexts with synthetic
projects. Use the existing browser skill/tools for exploratory inspection when necessary;
do not connect to personal browsers or real native profiles.

- Use role/name selectors, real input/click/keyboard events, and condition-based waits.
- Verify changed data or the actual destination, not just a callback or open dialog.
- Undo/redo must change document text; availability must follow actual history.
- Find/replace must locate/replace text and explain no-match/invalid-regexp input.
- Rendering must show the expected styled output, not merely preserve source strings.
- Outline/reference actions must reach the correct file and heading.
- Composition must contain all selected bodies; inspect actual clipboard/download output.
- Save must write the whole project to its chosen destination. Recovery storage and ZIP
  handoff must not masquerade as confirmed folder writes.
- Check cancellation, permission/write failures, stale async results, and newer edits
  during IO where applicable. Failures must preserve data and show useful feedback.
- Confirm each changed disabled control becomes usable when its prerequisites are met.

Inspect console errors and failed requests in exploratory runs. Use screenshots/computed
styles when appearance matters: selection painting, highlighting, clipping, or stacking
cannot be proven by application state alone. Keep browser-native and native-WebView claims
separate; mocked IPC is not installed-app or real-picker validation.

## 3. Check interaction and layout where affected

Check keyboard and pointer access, focus entry/return, Escape/outside dismissal, and
dialog stacking. For layout/style changes, check light/dark themes, 768x600, desktop/4K,
and the unsupported-screen boundary. Do not label DPR/viewport emulation as real browser
zoom testing. Reuse the focused Firefox/WebKit coverage for relevant compatibility changes.

## 4. Leave durable regressions

Put a few focused happy-path, boundary, and failure cases in existing test files where
possible. Unit/component tests cover state and async failures; browser tests prove user
interactions and visual/IO integration. Use mocks only at external boundaries and state
what they cannot prove. Do not replace meaningful assertions with presence checks,
snapshots, longer sleeps, swallowed errors, exclusions, or weakened security/CI settings.

Run the smallest relevant selectors and the repository's applicable lint/type/build
checks. Run integrated suites when the breadth of the change warrants them; do not keep
rerunning or broadening passing suites without a new change or unresolved concern.

## 5. Finish with evidence

After an authorized push, verify relevant GitHub Actions jobs for that exact SHA. Keep
ownership of test servers/profiles explicit and clean up only your own helpers. Summarize
actual checks and any remaining blockers; do not claim that automation guarantees no bugs.
If browser access or a required platform is unavailable, state that validation is blocked
instead of delegating routine QA back to the user or marking it passed.
