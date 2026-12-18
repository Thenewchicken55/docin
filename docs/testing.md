# Testing

## Running

```bash
bun install
bun node_modules/vitest/vitest.mjs run        # all unit/component tests
bun node_modules/vitest/vitest.mjs run src/store/workspaceStore.test.ts
bun node_modules/vitest/vitest.mjs              # watch mode
bun run test:coverage                           # v8 coverage
bunx playwright install chromium                # once, for E2E
bun run test:e2e
```

`bun run test` maps to `vitest run` and is equivalent, **but** bare `bun test` invokes Bun's
built-in runner and fails in this project. If `bun run` itself is broken by the local Node
install, call the Vitest binary directly as above.

Type checking uses `tsc -b`, including separate DOM and service-worker projects so worker
globals cannot pollute application/test types. Native NSIS/MSI bundles have been built on
Windows; macOS/Linux installer trust and upgrade behavior still need platform validation.

Authoring-batch validation baseline (update when counts change): Vitest unit/component suites,
Playwright browser suites (Chromium + focused Firefox/WebKit), and Rust tests pass locally in CI.
For current counts, run `bun run test`, `bun run test:e2e`, and `cargo test --manifest-path src-tauri/Cargo.toml`.
Browser coverage is additional to unit totals; synthetic native migration results are reported separately.

### Packaged desktop products

The manually dispatched **Desktop product smoke** workflow downloads published installers,
checks release SHA-256 sums, and exercises their unmodified executables. Optional `ci_run_id`
also checks Windows/Linux x64 packages from a successful CI run. It does not publish a release.

Windows checks the extracted MSI payload with an isolated WebView2 profile, real editing and
preview, native picker cancellation, verified folder selection, both documents on disk,
subsequent saves, and recovery after process relaunch. Current-build checks also exercise
Undo/Redo menu actions. Administrative extraction is guarded against custom actions; it
does not validate installation, uninstall, shortcuts, signing, or SmartScreen.
Elevated GitHub-hosted Windows runners use Microsoft's supported, per-`docin.exe` HKLM
WebView2 debugging/profile policies because elevated WebView2 ignores environment
overrides. The workflow refuses pre-existing values and removes its values in `finally`;
it never applies these policies to a developer machine.

Linux checks Debian and extracted AppImage payloads on isolated Ubuntu 22.04 x64 and arm64
runners using an external `tauri-driver`/WebKit driver, not embedded test plugins or mocked
IPC. The checks include editing, preview, document switching, a real GTK folder picker,
whole-project writes, subsequent writes, and native session relaunch recovery. This is not a FUSE-mount,
package-manager installation, Arch, Snap, or Flatpak certification. Screenshots, package
hashes and machine-readable outcomes are retained as workflow artifacts.
The isolated Linux display includes a window manager and the real desktop portal and
accessibility bridge. Post-relaunch screenshots use X11 capture because WebKit's screenshot
endpoint can hang after recreating a native session; behavioral and disk assertions still
run against the real product.

A published release only contains the authoring work merged when its tag was cut. Do not
equate a successful migration fixture or production build with testing the actual product,
or imply that newer changes on master are already in downloaded installers.

## Configuration

`vitest.config.ts`:

- Vitest 5 projects inherit root globals and the React plugin
- `app`: jsdom, CSS enabled, `src/test-setup.ts`, `src/**/*.{test,spec}.{ts,tsx}`
- `tooling`: Node environment, `scripts/**/*.test.ts`, without browser-only setup
- coverage provider `v8`, reporters `text`, `json`, `html`

`src/test-setup.ts` polyfills what jsdom lacks and the libraries need:

| Polyfill | Needed by |
| --- | --- |
| `ResizeObserver` | cmdk, Radix |
| `HTMLElement.prototype.scrollIntoView` | cmdk |
| `window.matchMedia` | theme detection, `useUnsupportedViewport` |
| `localStorage` | Zustand `persist` via `createSafeStorage` |

Add new global shims there, not in individual files.

## What is covered

Unit tests (pure functions):

| File | Covers |
| --- | --- |
| `src/lib/markdown/headingParser.test.ts` | AST headings, Unicode/setext/duplicate slugs, source positions and ignored code |
| `src/lib/markdown/previewEditing.test.ts` | Preview DOM text/block formatting and Markdown snippet insertion |
| `src/lib/markdown/documentIndex.test.ts` | changed-file caching, rename/delete/revision invalidation and cancellation |
| `src/lib/linting/referenceParser.test.ts` | standard/definition/workspace and legacy references; broken targets without false duplicate errors |
| `src/lib/workspace/composition.test.ts` | every selected body, combined duplicate anchors, scoped definitions and excluded-target warnings |
| `src/lib/refs/headingReferences.test.ts` | reference factory and rendering |
| `src/lib/refs/figureReferences.test.ts` | figure reference factory and rendering |
| `src/lib/images/imageSupport.test.ts` | figure entries and Markdown output |
| `src/lib/images/assets.test.ts` | image path/mime rules, upload allocation, src resolution, data URIs |
| `src/lib/images/references.test.ts` | image reference index, rename/delete rewrites, moved-document src recompute |
| `src/features/markdown/snippets.test.ts` | every snippet type |
| `src/lib/project/format.test.ts` | project serialize/parse round-trip (text + binary image entries), path validation, bad JSON, schema version, merge collisions |
| `scripts/check-release.test.ts` | matching release versions, mismatched manifests, invalid/missing tags and working-directory independence |

Store:

| File | Covers |
| --- | --- |
| `src/store/workspaceStore.test.ts` | file CRUD, composition, per-file dirty state, in-flight snapshot acknowledgement |
| `src/lib/files/browserWorkspace.test.ts` | whole-project writes, denied permission renewal, external changes during confirmation, metadata failure/retry and tracked-only deletion |
| `src/lib/files/desktopWorkspace.test.ts` | picker cancellation, native write failures, external-change reload and retry, stale revisions, empty folders, unlisted documents |

Components:

| File | Covers |
| --- | --- |
| `src/App.test.tsx` | shell wiring: Insert menu opens the command palette |
| `src/components/MenuBar.test.tsx` | menubar ARIA roles, Escape closes, disabled Undo, Auto-Save checkbox state |
| `src/components/CommandPalette.test.tsx` | open/close, file search, command execution |
| `src/components/StatusBar.test.tsx` | counts, save state, theme cycling |
| `src/components/SidebarTabs.test.tsx` | explorer/outline tabs, tree interaction |
| `src/components/linting/LintPanel.test.tsx` | rendering of lint errors |
| `src/components/modal/CompositionModal.test.tsx` | composition output |
| `src/components/modal/ProjectModal.test.tsx` | real zip export/import round-trip, replace vs merge, error alerts |
| `src/components/editor/MarkdownEditor.test.tsx` | independent histories/selections, rename routing, delete/recreate, replacement invalidation, settings |
| `src/hooks/useWorkspaceIndex.test.ts` | edit debouncing, stale async results, replacement/unmount cancellation and explicit indexing failure/recovery |
| `src/lib/markdown/rendererLoadFailure.test.tsx` | readable fenced code and explicit feedback after a highlighting chunk failure, without retries on edits |
| `src/lib/markdown/renderer.test.tsx` | headings, figures, callouts, editable preview serialization, preview commands, snippet insertion and preview undo/redo |

### E2E (real browser)

`bun run test:e2e` builds, serves `dist/` on 127.0.0.1:4173, and runs Playwright. This is the
only layer that can see layout, stacking and real keyboard events — jsdom happily passes a
dialog that renders underneath its overlay.

## Native identity migration fixture

`bun run build:native-fixture` creates the isolated test page in `dist-native-test/`.
After building and copying both fixture variants with `node e2e-native/build-app.mjs legacy`,
`node e2e-native/copy-app.mjs legacy`, and the corresponding `proposed` commands,
`bun run test:native-migration` runs the relaunch-separated WDIO scenarios. The workflow
performs those steps on fresh hosted Windows, macOS, and Linux profiles, covering legacy
persistence/relaunch, clean proposed-ID isolation, bounded versioned snapshot handoff,
retry/rollback, and test-only data retention. Linux runs under Xvfb. No app profile from a
developer machine is used.

These are synthetic fixture results, not an automatic migration bridge or a claim that
installed v0.1.1 users can migrate. The fixture uses a separate Cargo app pinned to
Tauri 2.10.0 for compatibility with the published embedded driver; production remains on
Tauri 2.13.x and contains no driver dependency. The driver is only compiled by the fixture's
explicit `native-test` feature/configuration; the ordinary production identifier, frontend,
and capabilities stay unchanged. See [desktop-migration.md](./desktop-migration.md) and
keep K28 open until a separately approved installed-user migration is validated.

| Spec | Covers |
| --- | --- |
| `e2e/app.spec.ts` | shell, tree, selection, typing updates the preview, modes, theme, View menu |
| `e2e/dialogs.spec.ts` | New File / Delete / Export / Import / Compose: geometry, create + cancel flows, keyboard focus restoration |
| `e2e/palette.spec.ts` | Ctrl+Shift+P, Insert → Command Palette, sub-views, commands |
| `e2e/project.spec.ts` | zip download name, import replace/merge, bad zip, schema refusal |
| `e2e/mobile.spec.ts` | unsupported-screen notice, shortcut gating, 768x600 boundaries, document preservation on resize |
| `e2e/responsive.spec.ts` | tablet touch targets, long filenames, visible keyboard actions, bounded 4K panes, resizing, favicon |
| `e2e/offline.spec.ts` | real offline reload, persisted drafts, deferred updates, multi-tab refusal, failed-storage activation guard |
| `e2e/authoring.spec.ts` | real heading/figure choices, figure validation and anchors, dialog cancel paths |
| `e2e/images.spec.ts` | image upload/embed/preview/export bytes, bundled-image zip import |
| `e2e/editor-state.spec.ts` | independent undo and actual scroll restoration across file switches |
| `e2e/menus.spec.ts` | outside/Escape dismissal, platform shortcuts, focus handoff and working Help |
| `e2e/markdown-preview.spec.ts` | highlighted code, typed callout labels, Mermaid flow/sequence diagrams under production CSP |
| `e2e/navigation.spec.ts` | grouped workspace outline, actual duplicate-heading destinations and cross-file picker/preview links |
| `e2e/composition.spec.ts` | all-file defaults, actual clipboard and download content, retained choices and tablet dialog geometry |
| `e2e/save.spec.ts` | whole-project folder Save, attached Ctrl+S writes, cancel/confirm overwrite protection, canceled pickers and non-acknowledging ZIP fallback |
| `e2e/native-workspace.spec.ts` | native IPC fixture under production CSP, folder confirmation and failed saves; not a native picker integration test |

`e2e/helpers.ts` holds `expectDialogOnTop` — every dialog assertion checks that the box is
fully on screen, centered on both axes, the topmost element at its center, and painted above
its backdrop. Use it for any new dialog; a dialog that is off-screen or under the overlay is
invisible to every other test layer.

On macOS 13 Playwright's bundled Chromium is unsupported (`Playwright does not support
chromium on mac13`). Run `PLAYWRIGHT_CHANNEL=chrome bun run test:e2e` to use installed Google
Chrome; CI keeps the bundled browser on Ubuntu.

Set `PLAYWRIGHT_BROWSER=firefox` or `PLAYWRIGHT_BROWSER=webkit` to choose another engine;
the default remains Chromium. Install those engines with `bunx playwright install firefox webkit`.
CI runs the menu, editor-state and Markdown-preview specs plus the unsupported-folder ZIP
case in each engine. `PLAYWRIGHT_CHANNEL=chrome` applies only to Chromium.
On PowerShell, set the variable with `$env:PLAYWRIGHT_BROWSER='firefox'` before running tests.
When using a shared browser cache, set `PLAYWRIGHT_SKIP_BROWSER_GC=1` during installation.

## Patterns

```ts
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

it('closes the menu on Escape', async () => {
  render(<MenuBar />);
  await userEvent.click(screen.getByRole('menuitem', { name: 'View' }));
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});
```

- Query by role and accessible name first; class selectors only where the DOM has no role.
- Reset the store between tests that mutate it:

  ```ts
  beforeEach(() => {
    useWorkspaceStore.getState().reset();
    localStorage.clear();
  });
  ```

- CodeMirror needs a real DOM node; component tests that mount it assert on the surrounding
  chrome rather than on editor internals.
- Radix dialogs render in a portal — query through `screen`, not `container`.

## Known test gaps

- Persistence is covered for coalesced writes, quota failures, unreadable payloads and the
  recovery copy (`lib/persistence/storage.test.ts`, `lib/persistence/migrateWorkspace.test.ts`,
  `store/persistence.test.ts`). Nothing drives a genuine quota exhaustion in a browser yet.
- Ten Rust tests cover scoped folder IO, stale sessions, external edits, deletion and path/symlink
  protections. Run `cargo test --manifest-path src-tauri/Cargo.toml --locked`; Windows symlink
  cases depend on OS privilege. Native picker/installer behavior still needs platform checks.
- Service-worker/update behavior is exercised in real Chromium, not counted as jsdom coverage.
  Coverage reports also include unused legacy components and subprocess-only release tooling;
  do not exclude them just to inflate the percentage.
- E2E covers keyboard resizing, workspace-outline navigation and menu keyboard interactions;
  pointer-drag split-pane resizing still needs its own regression.
- CI runs `bun run test`; if the suite suddenly fails only on CI with DOM errors, someone
  changed it back to bare `bun test` (Bun's runner, not Vitest).

## Testing persistence

Do not test the debounce against a real `localStorage` and real timers — the tests would sleep.
Inject storage and control time instead:

```ts
const storage = createFakeStorage(); // getItem/setItem/removeItem over a Map
const safe = createSafeStorage({ storage, attachFlushHandlers: false });

safe.setItem(PERSIST_KEY, { state: { count: 1 } });
vi.advanceTimersByTime(WRITE_DELAY_MS);
expect(storage.writes).toEqual([PERSIST_KEY]);
```

Rules that keep these tests honest:

- Always pass `attachFlushHandlers: false`; window listeners are not what is under test.
- Reset the health state with `resetPersistenceStatus()` in `beforeEach`, or a failure leaks
  into the next test.
- To simulate a failure, throw from the fake `setItem` (a `DOMException` named
  `QuotaExceededError` for the quota path) rather than monkey-patching `Storage`.
- Store-level tests can call `useWorkspaceStore.persist.rehydrate()` after seeding
  `localStorage`; that exercises the real `merge`/`normalizeWorkspace` path without a reload.

## Adding tests

1. Colocate as `<source>.test.ts(x)`.
2. Test behavior (what the user sees/does), not implementation details or CSS.
3. For a new pure helper, cover the edge cases the linter/renderer depends on: empty input,
   duplicate references, unicode text, CRLF line endings.
4. Run the single file first, then the full suite before committing.
