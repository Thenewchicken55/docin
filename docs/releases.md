# Desktop releases

Docin keeps one React web app and packages it with Tauri 2. The same `dist/` output can
still be hosted as a website. Native packaging does not change persistence: documents
remain in webview-local storage unless exported.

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
2. Run `bun run check:release vX.Y.Z`, then the checks documented in
   [testing.md](./testing.md). Commit/review the release changes on the intended branch.
3. When authorized, push that commit and its matching `vX.Y.Z` tag. The tag is the release
   trigger regardless of whether the repository's default branch is called `main` or `master`.
4. The workflow checks tag/version agreement, runs frontend checks and browser tests, then
   builds all five targets using frozen Bun and locked Cargo dependencies.
5. Only after every build succeeds, one job downloads the installers, generates
   `SHA256SUMS.txt`, and creates a **draft** GitHub release with generated release notes.
   A version containing `-` is flagged as a prerelease. Manual workflow runs never publish.
6. Smoke-test the downloaded installers on each OS, review notices/signing, and manually
   publish the draft when ready.

Only the final release job gets `contents: write`. Builds do not create or mutate releases,
which avoids matrix races and partial drafts on failed builds. A same-tag rerun will fail
if a release already exists; explicitly review/delete the old draft before retrying instead
of overwriting an existing release. Never reuse a published version tag.

Checksums use installer basenames, matching GitHub's flat release downloads. Download the
assets together and run `sha256sum -c SHA256SUMS.txt` (Linux) or
`shasum -a 256 -c SHA256SUMS.txt` (macOS). On PowerShell, compare
`Get-FileHash -Algorithm SHA256` to the matching entry in `SHA256SUMS.txt`.

## Signing and updates

Current Windows builds are unsigned; SmartScreen warnings are expected. macOS defaults to
ad-hoc signing (`signingIdentity: "-"`) to avoid a completely unsigned Apple Silicon bundle.
Ad-hoc signing is not notarization or publisher verification; Gatekeeper can still block it.

For trusted distribution, follow Tauri's
[Windows signing](https://v2.tauri.app/distribute/sign/windows/) and
[macOS signing/notarization](https://v2.tauri.app/distribute/sign/macos/) guides.
Apple CI signing typically needs `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`,
`APPLE_SIGNING_IDENTITY` and notarization credentials (Apple ID/app-specific password/team
or App Store Connect API credentials). Windows requires a certificate/signing-service
choice before configuring the signing command. Configure credentials as GitHub secrets,
never in source. These credentials are not wired into this unsigned/ad-hoc workflow yet.

The Tauri updater is not configured. Do not confuse updater signatures with OS code signing.
Adding it requires an updater key, endpoint, permissions, signed update assets and rollback
testing; current users install a new version manually.

Review the open desktop filesystem/CSP, signing and licensing issues in
[known-issues.md](./known-issues.md) before public distribution.

## Optional distribution channels

| Channel | Proposed path | Work still needed |
| --- | --- | --- |
| Debian/Ubuntu | Current `.deb` release assets | Test clean installs/upgrades and runtime dependencies; an apt repository is separate work. |
| Arch | Current AppImage; later an AUR `docin-bin` package | Maintainer-owned PKGBUILD, architecture-specific URLs/checksums, desktop/icon integration and clean-chroot testing. Do not claim an AUR package exists. |
| Flatpak / Flathub | Prefer for a sandboxed multi-distribution store | Stable application ID, metainfo/screenshots/license, GNOME/WebKit runtime, minimal permissions and offline dependency sources. Existing Bun lockfiles need an explicit vendoring strategy; do not copy npm/yarn-only generator examples unchanged. |
| Snap | Build with Snapcraft | Register name/account, choose supported base, add `snapcraft.yaml`, desktop integration and interfaces; test strict confinement and document-folder access before publishing. |
| Windows winget / Store | Submit after trusted releases exist | Stable signed installers, publisher identity, manifests and upgrade testing. |
| macOS Homebrew cask | Submit after stable notarized releases | Maintained URLs, hashes and architecture selection. |
| npm | Not a desktop store | Only useful for a separate web preview/CLI or explicit binary downloader. The current package is private and has no CLI contract; do not enable `npm publish` merely to distribute installers. |

Sources: [Tauri GitHub pipelines](https://v2.tauri.app/distribute/pipelines/github/),
[AppImage baseline/ARM](https://v2.tauri.app/distribute/appimage/),
[Flatpak](https://v2.tauri.app/distribute/flatpak/),
[Snapcraft](https://v2.tauri.app/distribute/snapcraft/).
