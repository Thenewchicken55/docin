# Known issues

Code-inspected on 2026-11-30. Severity reflects user impact, not effort.

**Open issues only.** When one of these is fixed, delete its entry and every reference to it —
no "fixed" markers, no tombstones. IDs are permanent identifiers: gaps mean "fixed and
removed", so do not renumber. See the Documentation section of
[conventions.md](./conventions.md).

| ID | Severity | Area | Summary |
| --- | --- | --- | --- |
| K26 | Medium | Distribution | Windows installers are unsigned; macOS builds are ad-hoc signed, not notarized |
| K28 | Low | Desktop identity | The production identifier still triggers a Tauri packaging warning; installed-user migration remains unimplemented |
| K29 | Low | Native validation | The macOS synthetic migration fixture intermittently loses localStorage state between processes |

---

## K26 — Release signing is not production-ready

The release matrix builds Windows installers without an Authenticode certificate, so
SmartScreen warnings are expected. macOS uses the ad-hoc identity `-`, which is not an
Apple Developer ID signature or notarization and does not establish publisher trust.
The workflow now supports explicit signed mode and fails credential preflight when secrets
are missing. It does not create certificates or establish trust by itself. Provision the
documented credentials and validate downloaded installers before closing this issue.
See [releases.md](./releases.md).

## K28 — Application identifier needs a deliberate migration

Tauri warns that `com.docin.app` ends with `.app`, conflicting with the macOS bundle
extension. `io.github.thenewchicken55.docin` remains the proposed identity, but the
production identifier must stay `com.docin.app` until a separately approved bridge and
installed-user migration are implemented and validated. The synthetic cross-platform
fixture is not proof that installed v0.1.1 users can migrate automatically. Do not read or
copy a real user's profile or opaque browser/WebView databases; use the isolated fixtures
and preserve the legacy installation as a recovery copy.

See [desktop-migration.md](./desktop-migration.md) for what the fixture matrix does and
does not establish.

## K29 — macOS synthetic migration persistence is intermittent

The isolated fixture has reported a successful staged/workspace write, then observed
missing localStorage state in a later process. Native migration runs
[46557480835](https://github.com/Thenewchicken55/docin/actions/runs/46557480835) and
[46566423906](https://github.com/Thenewchicken55/docin/actions/runs/46566423906) failed at
different recovery boundaries; the latter returned a null workspace during `handoff-retry`.
Unchanged runs can pass, so a green retry does not resolve this reliability issue.

Investigate fixture shutdown, profile reuse and WebView persistence before relaxing any
assertions or relying on this matrix for an identity rollout. These synthetic failures do
not establish a production data-loss defect or validate installed-user migration; K28
remains open.
