# Desktop releases

Docin keeps one React web app and packages it with Tauri 2. The same `dist/` output can
still be hosted as a website. Desktop workspaces now use explicitly selected native folders;
webview-local storage is a recovery copy, not an automatically restored filesystem grant.

## Outputs

| Platform | Architecture | Runner | Downloads |
| --- | --- | --- | --- |
| Windows | x64 | `windows-latest` | NSIS `.exe`, WiX `.msi` |
| macOS | Apple Silicon (M1 and later) | `macos-latest` | `.dmg` containing `.app` |
| macOS | Intel x64 | `macos-latest`, explicit Intel Rust target | `.dmg` containing `.app` |
| Linux | x86_64 | `ubuntu-22.04` | `.deb`, `.AppImage` |
| Linux | aarch64 | `ubuntu-22.04-arm` | `.deb`, `.AppImage` |

Linux ARM uses a native ARM runner, not an x64 machine with only a Rust target added.
The ARM runner is available for this public repository; check availability/billing before
moving it to a private repository. Building on Ubuntu 22.04 preserves an older glibc
baseline. AppImages are not universal binaries: architecture, glibc, graphics and FUSE
support still matter. Test Debian 12+, Ubuntu 22.04+ and current Arch before claiming full
distribution support.

Windows needs WebView2; Tauri's default installer bootstrapper can download it when absent,
so first-time installation may require internet. Rust binaries are not a replacement for
installers on macOS/Linux.

## Build without publishing

Run **Actions -> Release -> Run workflow** on the branch to test. This runs frontend
checks and Playwright, builds the full platform matrix, and uploads five `docin-*`
installer artifacts plus `release-web-build`. It does not create a tag or GitHub release.

For a local Windows build:

```powershell
bun install --frozen-lockfile
bun run tauri build --target x86_64-pc-windows-msvc --bundles nsis,msi -- --locked
```

Install Visual Studio C++ Build Tools, a Windows SDK and the stable Rust MSVC toolchain.
For local macOS/Linux builds, use the platform dependencies in [development.md](./development.md)
and select `--bundles app,dmg` or `--bundles deb,appimage`.

With an explicit target, output is under
`src-tauri/target/<target>/release/bundle/`; without one it is under
`src-tauri/target/release/bundle/`. macOS DMGs are in `dmg/`, not `macos/`.

## Create a release

1. Update `version` together in `package.json`, `src-tauri/tauri.conf.json` and the
   `[package]` section of `src-tauri/Cargo.toml`; refresh and commit both lockfiles as needed.
2. Run `bun run check` and `bun run check:release vX.Y.Z`, then the checks documented in
   [testing.md](./testing.md). Commit/review the release changes on the intended branch.
3. When authorized, push that commit and its matching `vX.Y.Z` tag. The tag is the release
   trigger regardless of whether the repository's default branch is called `main` or `master`.
4. The workflow checks tag/version agreement, runs frontend checks and browser tests, then
   builds all five targets using frozen Bun and locked Cargo dependencies.
5. Only after every build succeeds, one job downloads the installers, generates
   `SHA256SUMS.txt`, and publishes the GitHub release with generated release notes, so a tag
   push makes the installers visible under Releases without a manual step. A version
   containing `-` is flagged as a prerelease; GitHub only lists a release in the repository
   sidebar once a full (non-prerelease) one exists, so keep the prerelease flag for
   genuinely unfinished builds.
6. Download and smoke-test the published installers on each OS and review the
   notices/signing text. If an installer is broken, fix forward with the next patch version
   and mark or delete the bad release; never reuse a published tag. A signed manual dispatch
   stays a draft until you publish it.

Only the final release job gets `contents: write`. Builds do not create or mutate releases,
which avoids matrix races and partial releases on failed builds. A same-tag rerun will fail
if a release already exists; move that release back to a draft or delete it before retrying
instead of overwriting a published release. Never reuse a published version tag.

Checksums use installer basenames, matching GitHub's flat release downloads. Download the
assets together and run `sha256sum -c SHA256SUMS.txt` (Linux) or
`shasum -a 256 -c SHA256SUMS.txt` (macOS). On PowerShell, compare
`Get-FileHash -Algorithm SHA256` to the matching entry in `SHA256SUMS.txt`.

## Signing and updates

Default Windows builds are unsigned; SmartScreen warnings are expected. macOS unsigned builds
default to ad-hoc signing (`signingIdentity: "-"`) to avoid a completely unsigned Apple Silicon bundle.
Ad-hoc signing is not notarization or publisher verification; Gatekeeper can still block it.

The `Release` workflow's `workflow_dispatch` input supports `unsigned` (the default) and
`signed`. Pushes of `v*` tags continue to build and publish unsigned releases automatically.
To explicitly build signed Windows and notarized macOS installers, manually run the workflow
against the intended version tag and choose `signed` (or run
`gh workflow run release.yml --ref vX.Y.Z -f signing_mode=signed`). Signed mode requires all
credentials before any platform build starts; if one is missing, preflight fails without
producing or publishing a partial release. A signed dispatch creates a draft only after
every platform succeeds, so you can review it before it goes public. Linux packages remain unsigned in either mode, and neither unsigned nor ad-hoc
artifacts should be described as trusted or publisher-verified. Signing also does not
guarantee Windows SmartScreen reputation.

Unsigned builds must omit certificate and notarization environment variables entirely:
empty values still count as configured credentials to Tauri. Signed macOS builds reuse the
certificate imported into the temporary keychain rather than importing it again in the bundler.

Before enabling signed mode, configure these repository GitHub Actions secrets; do not put
credential values in source or logs:

| Secret | Contents |
| --- | --- |
| `WINDOWS_CERTIFICATE` | `certutil -encode` base64-encoded Authenticode `.pfx` certificate |
| `WINDOWS_CERTIFICATE_PASSWORD` | Export password for the `.pfx` |
| `WINDOWS_CERTIFICATE_THUMBPRINT` | Certificate thumbprint, used by Tauri to select the imported certificate |
| `APPLE_CERTIFICATE` | Base64-encoded Developer ID Application `.p12` certificate |
| `APPLE_CERTIFICATE_PASSWORD` | Export password for the `.p12` |
| `APPLE_SIGNING_IDENTITY` | Exact Developer ID Application identity name from the macOS keychain |
| `KEYCHAIN_PASSWORD` | Password for the temporary CI keychain |
| `APPLE_ID` | Apple Developer account email |
| `APPLE_PASSWORD` | Apple app-specific password for notarization |
| `APPLE_TEAM_ID` | Apple Developer Team ID |

Use an Authenticode code-signing certificate and follow Tauri's [Windows signing
guide](https://v2.tauri.app/distribute/sign/windows/). Windows certificate prices vary by
provider and certificate type. macOS distribution requires a paid Apple Developer Program
membership (currently US$99/year) and a Developer ID Application certificate; notarization
is required for Developer ID distribution. Export certificates only for CI use and protect
their passwords. Tauri's guides cover [macOS signing and notarization](https://v2.tauri.app/distribute/sign/macos/)
and [GitHub Actions pipelines](https://v2.tauri.app/distribute/pipelines/github/).

The workflow wiring is preparation only: trusted installer validation is **BLOCKED** until
the maintainer provisions the real signing/notarization credentials and validates downloaded
Windows and macOS installers. A stable bundle identifier has not been adopted: keep the
current `com.docin.app` identifier until legacy WebView storage migration is verified, including
metadata-free empty folders and all documents not represented in directory metadata.

The Tauri updater is not configured. Do not confuse updater signatures with OS code signing.
Adding it requires an updater key, endpoint, permissions, signed update assets and rollback
testing; current users install a new version manually.

Review the remaining signing and application-identity blockers in
[known-issues.md](./known-issues.md) before public distribution.

Dependency audits run in CI. The Rust lockfile currently reports an unmaintained `chrono`
transitive dependency (RUSTSEC-2026-0543), not a vulnerable advisory; no fixed upgrade exists.
Track upstream before treating that warning as resolved. JavaScript audit overrides retain
Workbox's patched `glob` 14.x, upgrade only vulnerable 7.x-10.x minimatch ranges to 11.x
(preserving legacy 3.x/5.x APIs), use patched serialization and KaTeX, and move WDIO's
browser downloader to 3.x to remove its vulnerable ZIP/FTP chain. WDIO remains on the
9.x service-compatible API; the downloader requires Node 22.12+, below this project's
Node 24 recommendation. Remove overrides when upstream ranges incorporate the fixes,
and recheck native fixtures, rendering, offline precaching and updates.

The Linux CI and release jobs prefetch the official asset GStreamer plugin using
`.github/actions/prepare-linux-tools`. The CLI's direct download returned checksum
mismatches on hosted runners; the GitHub CLI download matches both the release asset
digest and Tauri CLI 2.13.0's source pin. The action verifies that exact SHA-256 before
populating Tauri's normal cache, which the CLI verifies again. The pinned file is an x86_64
binary, so only the x86_64 legs run that step; an aarch64 build uses the Tauri CLI's own
architecture-specific download, which the CLI verifies itself. Gating the step on
`runner.arch` is what keeps the arm64 leg of the release matrix building. Never bypass the
x86_64 checks; review the pin and cache layout when changing Tauri or adding Linux
architectures.

## Malware scanner false positives (VirusTotal, SmartScreen)

Unsigned Windows installers (NSIS `.exe` and WiX `.msi`) and ad-hoc signed macOS builds
are frequently flagged by heuristic engines on VirusTotal and by Windows SmartScreen.
A detection on an unsigned build is not proof of compromise, and this repository does not
ask users to disable antivirus software. Use this process when a report arrives:

1. **Confirm the file matches the release.** Download the asset from the GitHub release
   and compare its SHA-256 with `SHA256SUMS.txt`. If the hash differs, treat it as an
   untrusted copy and do not redistribute it.
2. **Check the scan details.** Record the detection ratio, engine names and detection
   labels. Generic/heuristic labels on an unsigned installer differ from consistent
   multi-engine detections; investigate any engine that reports a specific family.
3. **Prefer a signed build.** Run the Release workflow in `signed` mode for the version
   tag (`gh workflow run release.yml --ref vX.Y.Z -f signing_mode=signed`) after the
   signing secrets in the table above are configured. The workflow now verifies Windows
   Authenticode signatures and macOS `codesign`/`spctl`/stapler checks before uploading.
4. **Report the false positive.** Submit the installer (or its hash) to the vendors
   flagging it. For Microsoft Defender/SmartScreen use the
   [Microsoft malware submission portal](https://www.microsoft.com/en-us/wdsi/filesubmission)
   and select "software developer" / false positive. On VirusTotal use the vendor
   feedback links shown for each detection and submit a re-analysis request after
   signing. Keep the submission reference in the issue.
5. **Publish the outcome.** Reply on the issue with the verified hash, the signing status,
   the vendor responses and any rebuild. If a new build is required, cut a new patch
   version (never replace assets on a published tag) and attach the new checksums.

Signing also does not guarantee reputation immediately: a new certificate can take time
to build SmartScreen reputation. Record the certificate publisher and signing timestamp
in the release review. The workflow verification steps catch unsigned or unstapled
artifacts but do not replace manual validation of downloaded installers.

## Optional distribution channels

| Channel | Proposed path | Work still needed |
| --- | --- | --- |
| Debian/Ubuntu | Current `.deb` release assets | Test clean installs/upgrades and runtime dependencies; an apt repository is separate work. |
| Arch | Current AppImage; later an AUR `docin-bin` package | Maintainer-owned PKGBUILD, architecture-specific URLs/checksums, desktop/icon integration and clean-chroot testing. Do not claim an AUR package exists. |
| Flatpak / Flathub | Prefer for a sandboxed multi-distribution store | Choose a stable application ID only after legacy WebView storage migration is verified; metainfo/screenshots/license, GNOME/WebKit runtime, minimal permissions and offline dependency sources are still needed. Existing Bun lockfiles need an explicit vendoring strategy; do not copy npm/yarn-only generator examples unchanged. |
| Snap | Build with Snapcraft | Register name/account, choose supported base, add `snapcraft.yaml`, desktop integration and interfaces; test strict confinement and document-folder access before publishing. |
| Windows winget / Store | Submit after trusted releases exist | Stable signed installers, publisher identity, manifests and upgrade testing. |
| macOS Homebrew cask | Submit after stable notarized releases | Maintained URLs, hashes and architecture selection. |
| npm | Not a desktop store | Only useful for a separate web preview/CLI or explicit binary downloader. The current package is private and has no CLI contract; do not enable `npm publish` merely to distribute installers. |

Sources: [Tauri GitHub pipelines](https://v2.tauri.app/distribute/pipelines/github/),
[AppImage baseline/ARM](https://v2.tauri.app/distribute/appimage/),
[Flatpak](https://v2.tauri.app/distribute/flatpak/),
[Snapcraft](https://v2.tauri.app/distribute/snapcraft/).
