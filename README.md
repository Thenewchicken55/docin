# Docin

Docin is a dedicated Markdown documentation IDE for building structured, maintainable software docs without hand-managing Markdown complexity.

## Features

- **IDE-like interface** with menu bar, status bar, resizable panels, and command palette
- **Markdown editor** with line numbers, word wrap, and font size controls
- **Live preview** powered by `react-markdown` with GFM, syntax highlighting, and sanitized output
- **Split/Edit/Preview modes** with keyboard shortcuts to switch between them; Preview mode supports Word-like typing, ribbon formatting, insertion and undo/redo
- **Command palette** (`Cmd/Ctrl + Shift + P`) for quick access to all features
- **File explorer** with create, rename, and delete operations
- **Outline panel** with heading navigation and reference insertion
- **Automatic heading and figure reference tracking** with lint error detection
- **Collapsible toolbar** for inserting tables, code blocks, callouts, checklists, links, and diagrams
- **Multi-file composition** with preview, copy, and download
- **Keyboard shortcuts** throughout (`Cmd/Ctrl + S`, `Cmd/Ctrl + B`, `Cmd/Ctrl + 1/2/3`)
- **Native workspace folders** with real Save/auto-save, external-change checks, and browser-local recovery copies
- **Per-file editing state** with dirty indicators, independent undo/selection/scroll, and safe workspace switching
- **Offline web shell** after the first successful online load, with explicit save-before-update approval
- **Tablet/desktop only** — requires at least 768x600 CSS pixels; mobile and smaller windows are unsupported

## Documentation

Maintainer and agent documentation lives in [`docs/`](./docs/README.md): architecture, conventions, development setup, testing, known issues, todos and design decisions. Start with [`docs/README.md`](./docs/README.md).

## Installation

### macOS

1. Download the `.dmg` for **Apple Silicon (aarch64)** or **Intel (x64)** from [Releases](../../releases)
2. Open the `.dmg` file and drag **Docin** to your Applications folder
3. Current unsigned/ad-hoc builds do not establish publisher trust. Follow your organisation's installation policy; see [signing status](./docs/releases.md).

### Windows

1. Download the `.exe` (NSIS installer) or `.msi` from [Releases](../../releases)
2. Run the installer and follow the prompts
3. Docin requires **Microsoft Edge WebView2** — the installer will prompt to install it if missing (most Windows 10/11 systems have it pre-installed)

### Linux

**Debian/Ubuntu (.deb):**
```bash
sudo dpkg -i Docin_0.1.3_amd64.deb
sudo apt-get install -f  # resolve dependencies if needed
```

**AppImage (compatible Linux distributions, including Arch):**
```bash
chmod +x Docin_0.1.3_amd64.AppImage
./Docin_0.1.3_amd64.AppImage
```

Choose the x86_64 or aarch64 download for your machine. Linux bundles are built on
Ubuntu 22.04; AppImage is not a guarantee of compatibility with every distribution or
older glibc. Some systems require FUSE 2 to launch AppImages. Debian packages declare
their runtime dependencies; development headers are only needed when building from source.
See [desktop releases](./docs/releases.md) for Arch, Snap and Flatpak plans.
Native folder dialogs also require a working `xdg-desktop-portal` and a backend suitable for
the desktop environment (for example the GTK, GNOME or KDE backend).

### Web (PWA)

Docin remains a web app. Supporting browsers can install it in a standalone window:

1. Build and serve the web version:
   ```bash
   bun install
   bun run build
   bun run preview
   ```
2. Open `http://localhost:4173` in Chrome, Edge, or Safari
3. Use your browser's install/add-to-dock option if offered; otherwise use the normal tab
4. For remote hosting, serve over HTTPS

The production web build precaches its versioned application shell after a successful online
visit. Updates wait for approval, flush browser storage before reloading, and refuse to
interrupt another open Docin tab. Document contents are not stored in the service-worker cache.

**Desktop:** use **File → Open Workspace Folder...**, or **Save** to create a new workspace.
The selected folder's `project.json` and `docs/` files are authoritative; Save/auto-save writes
the whole workspace there. Before saving, Docin brings in external changes to files that are
clean in Docin and retries the save. A save stops if a file edited in Docin also changed outside.
Reopen the folder each session; the startup browser-local copy is recovery only, not a restored
filesystem grant.
Switching, replacing imports, and closing with unsaved changes offer Save/Discard/Cancel.

**Web:** **Save** (Ctrl+S on Windows/Linux) chooses a writable project folder where supported,
then saves every Markdown/plain-text document and `project.json` there. Further saves reuse
that session's folder. Existing projects require confirmation; untracked collisions and
observed external edits stop the save. Only tracked deletions are removed, and metadata is
written last; multi-file saves are not atomic.
Without folder writing, Save starts a complete ZIP download and retains the unsaved status:
the browser cannot confirm that a download reached disk. Autosave never opens a picker or
downloads a ZIP; it keeps browser recovery and writes only to an already-authorized folder.
Folder access must be reselected after reload. Import replaces are guarded by
Save/Discard/Cancel; a ZIP handoff alone does not approve discarding changes.
Clearing browser/site storage removes recovery copies; offline caching is not document backup.
Folder export makes a separate backup in an empty folder without changing the Save destination.
Undo history is session-only and resets on reload or replacement.

## Development

### Prerequisites

- **Bun 1.4.5** — pinned in `.bun-version`; install via [bun.sh](https://bun.sh/)
- **Node.js 24 LTS** (24.15+), or another version allowed by `package.json`
- **Rust stable toolchain** (1.90+) — install via [rustup](https://rustup.rs/) (only needed for desktop)

Optionally run `mise install` using [`mise.toml`](./mise.toml) to select Node and Bun.
Rust remains managed by rustup. See [tooling research](./docs/modernization.md).

**Platform-specific dependencies for Tauri:**

| Platform | Requirements |
|----------|-------------|
| **macOS** | Xcode Command Line Tools (`xcode-select --install`) |
| **Windows** | Microsoft Visual Studio C++ Build Tools |
| **Linux (Debian/Ubuntu)** | `build-essential libssl-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf xdg-utils` |

### Getting Started

```bash
# Clone the repository
git clone https://github.com/Thenewchicken55/docin.git
cd docin

# Install dependencies
bun install --frozen-lockfile
```

### Web Development

```bash
bun run dev
```

Opens the Vite dev server at `http://localhost:5173` with hot module reload.

### Desktop App Development

```bash
bun run tauri dev
```

Launches the Tauri desktop app with hot reload. Requires the Rust toolchain and platform dependencies listed above.

### Scripts

| Command | Description |
|---------|-------------|
| `bun run dev` | Start Vite dev server (web) |
| `bun run build` | Build for production |
| `bun run preview` | Preview production build locally |
| `bun run tauri dev` | Start Tauri desktop app with hot reload |
| `bun run tauri build` | Build native desktop app |
| `bun run type-check` | Run TypeScript type checking |
| `bun run lint` | Run ESLint |
| `bun run test` | Run unit tests (Vitest) |
| `bun run test:watch` | Run tests in watch mode |
| `bun run test:coverage` | Run tests with coverage |
| `bun run test:e2e` | Run Playwright E2E tests |
| `bun run check` | Run every local gate CI enforces (types, lint, Rust format/check, unit tests) |
| `bun run check:release v0.1.3` | Verify tag and frontend/native application versions agree |

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Cmd/Ctrl + S` | Save workspace |
| `Cmd/Ctrl + Shift + P` | Open command palette |
| `Cmd/Ctrl + B` | Toggle sidebar |
| `Cmd/Ctrl + N` | New file |
| `Cmd/Ctrl + 1` | Edit mode |
| `Cmd/Ctrl + 2` | Preview mode |
| `Cmd/Ctrl + 3` | Split mode |
| `Cmd/Ctrl + =` | Increase font size |
| `Cmd/Ctrl + -` | Decrease font size |
| `Tab` | Insert 2 spaces |

## Tech Stack

| Category | Technology |
|----------|-----------|
| **Editor** | CodeMirror 6 (`@codemirror/lang-markdown`) |
| **Preview** | react-markdown + remark-gfm + rehype-highlight |
| **State** | Zustand with localStorage persistence |
| **Desktop** | Tauri 2 |
| **UI** | Radix UI, lucide-react icons |
| **Command palette** | cmdk |
| **Framework** | React 18 + TypeScript + Vite 8 |
| **Styling** | Custom CSS with CSS variables |
| **Testing** | Vitest 5 (unit) + Playwright (E2E) |

## CI/CD

GitHub Actions workflows are configured in `.github/workflows/`:

- **`ci.yml`** — Runs on push/PR: type-check, lint, tests, web build, Tauri builds for macOS/Windows/Linux
- **`release.yml`** — Validates a `v*` tag, runs checks and browser tests, then builds
  Windows x64, macOS Intel/Apple Silicon, and Linux x64/ARM64 installers. Only after all
  builds succeed does it publish a GitHub release with checksums, so pushing a tag makes the
  installers visible without a manual step. Unsigned manual runs build downloadable workflow
  artifacts without creating a release.

See [release instructions](./docs/releases.md), including signing limitations. Run
`bun run check` before pushing; it is the same gate CI enforces.

### Running CI Locally

```bash
bun run type-check
bun run lint
bun run test
bun run build
```

## Testing

### Unit Tests (Vitest)

```bash
bun run test                # Run all tests
bun run test:watch          # Watch mode
bun run test:coverage       # With coverage
```

Tests cover:
- Markdown heading parser
- Reference extraction and linting
- Heading and figure reference creation
- Image support with figure numbering
- Markdown snippet generation
- Zustand store operations

### E2E Tests (Playwright)

```bash
bun run test:e2e
```

### Native App Testing

```bash
bun run tauri build

# Verify build output
ls src-tauri/target/release/bundle/

# Test the built app:
# - Launch the app
# - Create a new file
# - Edit markdown content
# - Verify live preview
# - Test command palette (Cmd+Shift+P)
# - Test keyboard shortcuts
# - Verify file operations (create, rename, delete)
```

## Deploy the web app

The web build is a static `dist/` site. A `vercel.json` is included for Vercel; see
[docs/deployment.md](docs/deployment.md) for Vercel import settings, CLI deployment and
browser-only limitations.

## Roadmap

### Phase 1 — Authoring MVP ✅

- Project workspace and file explorer
- Editor with live preview and multiple modes
- Heading and reference tracking with linting
- Image insertion and captions
- Command palette and keyboard shortcuts
- Link-preserving multi-file composition
- Workspace outline and cross-file heading navigation

### Phase 2 — Documentation Workflow

- Richer insertion helpers
- Templates and snippets

### Phase 3 — Publishing

- Export to static site or Markdown bundle
- Full-site preview
- Git integration and publishing hooks

## Contributing

Contributions are welcome! Here's how to get started:

1. **Fork** the repository and create a feature branch from `master`
2. **Install** dependencies: `bun install`
3. **Make** your changes following the existing code style
4. **Run checks** before committing:
   ```bash
   bun run type-check
   bun run lint
   bun run test
   ```
5. **Submit** a pull request with a clear description of the changes

### Guidelines

- Keep PRs focused — one feature or fix per PR
- Add tests for new functionality
- Update documentation if your change affects the public API or user-facing behavior
- Follow the existing commit message style (`feat:`, `fix:`, `refactor:`, etc.)

## License

[MIT](./LICENSE), copyright 2026 Elia Albaba.
