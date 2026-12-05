# Desktop identity migration status

Docin's production Tauri identifier remains `com.docin.app`; releases keep that identifier
regardless of their version number. The proposed identifier is `io.github.thenewchicken55.docin`. Do not change
the production identifier or issue an identity bridge release based on these fixture results.

## What the synthetic matrix verifies

The `Desktop identity migration` workflow builds two separate native-test fixture
executables and launches them on fresh hosted Windows, macOS, and Linux runners.
WebdriverIO's embedded Tauri driver exercises the actual platform WebView. Linux runs under
Xvfb. No real app or browser profile is read, copied, or modified, and the workflow needs
no paid driver service or credentials.

The fixture has its own Cargo crate pinned to Tauri 2.10.0, which is compatible with the
published embedded driver plugin's Linux GTK dependencies. Production remains on Tauri
2.13.x and does not depend on or compile the test plugin. This intentionally tests native
storage identity semantics in a minimal app shell, not the production app binary; the
artifact records the exact fixture version/configuration.

The isolated fixture lockfile currently reports ten RustSec warnings: eight unmaintained
dependencies and soundness advisories for `glib` 0.18.5 (RUSTSEC-2024-0429) and `rand` 0.7.3
(RUSTSEC-2026-0097). Neither soundness fix is available within those dependency versions'
compatible update ranges. A successful `cargo audit` exit does not mean this test graph is
advisory-free. Keep the fixture synthetic-only and track driver-compatible dependency
upgrades; do not ship its driver or dependencies in production. The production lockfile
reports only the unmaintained `chrono` warning described in [releases.md](./releases.md).

The fixture does not import `@tauri-apps/api`. Its build invokes the Tauri CLI's
`--ignore-version-mismatches` option because the repository's unused frontend API package
is 2.13.x while the isolated Rust fixture is 2.10.0; this avoids the CLI's false-positive
for an API the fixture never uses. The Tauri Rust/runtime/plugin versions themselves are
locked to a compatible 2.10.0 set. The build harness copies the production PNG icon into
the fixture crate's ignored `icons/` directory because `generate_context!()` also requires
the conventional local icon path when compiling non-Windows targets.

The legacy-ID build writes a synthetic workspace to its own app storage, exits, and is
launched again to verify persisted state. The proposed-ID build is then launched to verify
that it starts without the legacy fixture's workspace. The workflow tests a versioned,
app-owned JSON snapshot handoff in the fixture; it does not copy opaque Chromium or WebKit
profile directories. The snapshot decoder uses the production `normalizeWorkspace`
normalizer and separately enforces project, document-count, per-file, and total snapshot
size limits from `src/lib/project/format.ts`.

The synthetic data checks Markdown and `.txt` documents, unsaved content, selected document,
theme and editor preferences, composition, dirty paths, and pending deletions. Additional
cases cover malformed, older, and oversized payloads; a pre-existing proposed-ID workspace;
interruption during staging and commit; retry and idempotency; and an unchanged legacy copy
after the proposed-ID handoff. The current workflow artifacts include scenario results,
platform, commit, executable and frontend hashes, configuration hashes, and a recovery note.

The WebDriver server is compiled only with the explicit `native-test` Cargo feature and
listens on loopback. Its Tauri configuration and minimal capability are separate from the
release configuration. The regular frontend imports no WDIO package, the production build
does not enable global Tauri APIs, and the release identifier/capabilities remain unchanged.
The WDIO setup explicitly selects the fixture's single WebDriver window before DOM
interactions. This avoids the service's optional Tauri API focus-recovery hook, which is not
available because the fixture deliberately disables global Tauri APIs.

Every scenario asserts that closing its native window destroys the WebView before the
WDIO service terminates the fixture process. A fixture-only lifecycle plugin keeps the
event loop alive after the last window closes so WebDriver can acknowledge destruction;
it does not prevent explicit exits or change the production lifecycle. This avoids
treating a forced termination with a live WebView as an ordinary persistence relaunch.
Interrupted-handoff scenarios stop the logical handoff at the stated stage or commit
boundary; they do not establish OS-crash or synchronous disk-flush durability.

The lifecycle teardown and all nine scenarios per platform passed in two independent,
fresh Windows/macOS/Linux matrices at `c168bae`: [46571357201](https://github.com/Thenewchicken55/docin/actions/runs/46571357201)
and [46572291473](https://github.com/Thenewchicken55/docin/actions/runs/46572291473).
These were complete runs, not failure-only retries, with all persistence assertions intact.

## What it does not verify

This is fixture validation, **not** an automatic migration or a compatibility claim for
already-installed v0.1.1 applications. It does not prove that a release can read, transfer,
or restore existing installed users' app data, nor does it test an in-place upgrade or
bridge build. K28 remains open until a separately approved bridge/rollout has been
implemented and validated on all three platforms.

Until then, installed users should keep the existing legacy-ID application and its project
folders intact. Do not copy browser/WebView databases between identities. If testing a
proposed-ID build, retain the legacy installation as the rollback copy; use ordinary
app-owned project exports or saved project folders for any manual recovery.

Run the local non-GUI checks with `bun run build:native-fixture`, Rust formatting/checks,
and `node e2e-native/check-production-isolation.mjs` after the ordinary frontend build.
Actual native launches are intentionally limited to the fresh hosted-runner matrix.
