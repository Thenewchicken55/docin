# Known issues

Code-inspected on 2026-11-30. Severity reflects user impact, not effort.

**Open issues only.** When one of these is fixed, delete its entry and every reference to it —
no "fixed" markers, no tombstones. IDs are permanent identifiers: gaps mean "fixed and
removed", so do not renumber. See the Documentation section of
[conventions.md](./conventions.md).

| ID | Severity | Area | Summary |
| --- | --- | --- | --- |
| K26 | Medium | Distribution | Windows installers are unsigned; macOS builds are ad-hoc signed, not notarized |
| K28 | Low | Desktop identity | The application identifier ends in `.app`, triggering a Tauri packaging warning |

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
extension. The maintainer has selected `io.github.thenewchicken55.docin`, but adoption is
blocked on a verified legacy storage migration. Windows/Linux derive webview directories
from the application identifier; macOS WebKit storage cannot safely be assumed to migrate
by copying that same directory. Keep `com.docin.app` until clean-install and upgrade tests on
all platforms prove recovery of existing documents and preferences. Do not read or copy a
real user's profile during development; use isolated synthetic fixtures.
