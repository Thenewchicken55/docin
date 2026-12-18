# Web deployment

Docin is a static Vite build. The web version can be hosted on any static host that serves
`dist/`; this repository includes a `vercel.json` for Vercel.

## Vercel

1. Import `Thenewchicken55/docin` in Vercel, or run `vercel` from a checkout.
2. Keep the Vite preset with these settings (also committed in `vercel.json`):
   - Install Command: `bun install --frozen-lockfile`
   - Build Command: `bun run build`
   - Output Directory: `dist`
3. Deploy. Vercel detects Bun from `packageManager` and `bun.lock`.

`vercel.json` rewrites app paths to `index.html` while leaving built assets, icons, the PWA
manifest and the service worker untouched. It marks `sw.js` as non-cacheable so offline
update checks see new versions, and sets basic content-type and referrer headers.

To deploy from the command line:

```bash
bun install --frozen-lockfile
bun run build
bunx vercel --prod
```

## What works in the browser

- Markdown editing, preview, composition, project ZIP import/export and browser persistence.
- PWA install/offline shell after the first complete load.
- Native folder pickers and Git actions are desktop-only (Tauri); the browser falls back to
  project ZIP downloads and File System Access where the browser supports it.
- Browser storage is recovery/interchange storage, not an automatic filesystem grant. Save
  or export important work before clearing site data.

No application server, database or authentication is required. Remote images and links in
documents are fetched by the browser as normal Markdown content.
