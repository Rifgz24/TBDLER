# TBDLER

Web application for resolving TeraBox share links, browsing nested folders, previewing media in the browser, and downloading files or folders as ZIP archives. Built with Next.js (App Router), TypeScript, and Tailwind CSS, configured for Singapore (`sin1`) edge deployment on Vercel.

Live deployment: https://tbdler.vercel.app

[![Next.js 15](https://img.shields.io/badge/Next.js-15-111111?style=flat-square)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-0066cc?style=flat-square)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-1d1d1f?style=flat-square)](LICENSE)

## Architecture

```mermaid
flowchart LR
    Client["Browser / PWA"] -->|"POST /api/resolve or /api/folder"| Api["Next.js API (Vercel sin1)"]
    Api --> Guard["Rate Limit + Optional Turnstile"]
    Guard --> Resolver["TeraBox Resolver + jsToken/Result Cache"]
    Resolver --> Pool["Multi-Cookie Pool (Failover + Cooldown)"]
    Pool --> Upstream["TeraBox Upstream"]
    Resolver -.->|"Optional Fallback"| ExtApi["External Resolver API"]
    Client -->|"Signed Token (/api/proxy/[filename])"| Proxy["HMAC + SSRF Guard"]
    Proxy -->|"302 Pre-Signed CDN (Download / Media)"| Cdn["TeraBox CDN Edge"]
    Proxy -->|"2 MB Chunked Relay (Fallback / ZIP)"| Cdn
```

Requests resolve metadata through a server-side `ndus` session cookie pool so credentials never leave the server. File downloads and video playback issue a short-lived HMAC-signed URL that resolves TeraBox's `302` redirect on the server and points the browser or download manager straight to the nearest CDN edge. Client-side ZIP archiving uses `fflate` in `STORE` mode (`level: 0`) so packaging folders runs in the browser without serverless RAM or timeout limits.

## Capabilities

| Area | Details |
|---|---|
| Link parsing | Supports 26 TeraBox mirror domains (`/s/...` and `?surl=...`), extracts links from copied app/chat text, supports single link or batch input up to 10 links per request, plus optional share passcodes. |
| Folder explorer | Nested folder navigation with breadcrumbs, live search, category filter chips, sorting, List and Gallery Grid views, total folder size, and selection size counter. |
| Media preview | 3-layer video player (CDN Fast, 2 MB chunked Relay, and HLS via `hls.js`) with `.srt`/`.vtt` subtitles (auto-detected from the folder or uploaded locally); fullscreen photo viewer with zoom, adjacent preloading, and keyboard arrows; inline audio player and fullscreen PDF/text reader. |
| Downloads & export | Default authenticated proxy downloads with real filename paths for IDM interception; folder-preserving ZIP downloads via `fflate`; scannable QR codes; copy-ready commands for IDM, Aria2, cURL, and VLC. |
| Session & PWA | Confirmation prompt (`beforeunload`) when links or ZIP jobs are active, single-refresh recovery via `sessionStorage`, local history drawer (`localStorage`), shareable `?url=...` links, Light/Dark theme toggle, and installable PWA manifest. |
| Security | IP sliding-window rate limiting, optional Cloudflare Turnstile verification, HMAC-SHA256 signed proxy tokens (30-minute TTL, cookie-slot bound), and strict HTTPS SSRF host guards. |

## API Routes

| Method & Path | Purpose |
|---|---|
| `POST /api/resolve` | Validates rate limit, Turnstile token, and 1 to 10 TeraBox URLs; returns normalized file lists with signed proxy and HLS URLs. |
| `POST /api/folder` | Lists contents of a nested subfolder (`url`, `dir`, optional `pwd`). |
| `GET /api/proxy/[filename]` | Verifies signed token, binds the originating cookie slot, and either redirects (`redirect=1`) to TeraBox's pre-signed CDN or streams inline (`inline=1`) in 2 MB Range chunks. |
| `GET /api/stream` | Rewrites TeraBox `.m3u8` playlists and proxies HLS segments with signed tokens for CORS-safe playback. |
| `GET /api/health` | Returns sanitized readiness status, cookie pool counts, fallback status, and Turnstile flag without exposing secrets. |

## Environment Variables

Copy `.env.example` to `.env.local` for local development. Never commit `.env.local`.

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `TERABOX_NDUS_COOKIES` | Yes (unless fallback API is set) | empty | Comma-separated `ndus` cookie values from dedicated dummy TeraBox accounts for round-robin rotation and automatic failover. |
| `PROXY_SIGNING_SECRET` | Recommended | random per process | Secret string (32+ random characters) used to sign `/api/proxy` and `/api/stream` HMAC tokens. |
| `TERABOX_FALLBACK_API_URL` | No | empty | External resolver endpoint called if all session cookies fail or none are configured. |
| `TERABOX_FALLBACK_API_KEY` | No | empty | Bearer / `X-API-Key` header sent to the fallback API when configured. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | No | empty | Cloudflare Turnstile site key for client widget rendering. |
| `TURNSTILE_SECRET_KEY` | No | empty | Cloudflare Turnstile secret key enforced on `/api/resolve` when set. |
| `RATE_LIMIT_MAX_REQUESTS` | No | `20` | Max requests per IP within the sliding window. |
| `RATE_LIMIT_WINDOW_SECONDS` | No | `60` | Sliding rate-limit window duration in seconds. |

### Obtaining an `ndus` Cookie

1. Sign in to `https://dm.terabox.com` or `https://www.1024terabox.com` with a dedicated dummy account.
2. Open browser DevTools (`F12`), go to **Application** (or **Storage** in Firefox) -> **Cookies**, and select the TeraBox domain.
3. Filter by `ndus` and copy the **Value** column into `TERABOX_NDUS_COOKIES`.
4. Close the tab without clicking Logout; logging out invalidates the session cookie immediately.

## Local Development

Requires Node.js 20 or newer.

```bash
git clone https://github.com/Rifgz24/TBDLER.git
cd TBDLER
npm install
cp .env.example .env.local
# Add TERABOX_NDUS_COOKIES and PROXY_SIGNING_SECRET to .env.local
npm run dev
```

Run the verification suite before committing:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

## Deployment on Vercel

1. Import `Rifgz24/TBDLER` at https://vercel.com/new.
2. Add `TERABOX_NDUS_COOKIES` and `PROXY_SIGNING_SECRET` (plus optional Turnstile keys) under **Settings -> Environment Variables**.
3. Deploy. Function execution defaults to Singapore (`sin1`) via `vercel.json`.
4. Check `/api/health` to confirm `"status": "ready"` and healthy cookie slots.

A ready-to-use GitHub Actions workflow template lives in `docs/ci.yml.example`. Move it to `.github/workflows/ci.yml` to run automated `typecheck`, `lint`, `test`, and `build` checks on pull requests.

## Project Structure

```text
.
├── docs/
│   └── ci.yml.example           # GitHub Actions CI workflow template
├── public/
│   ├── icons/icon.svg           # Monochrome PWA icon
│   ├── manifest.webmanifest     # Installable PWA manifest
│   └── sw.js                    # Network-first app shell service worker
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── folder/          # Subfolder listing endpoint
│   │   │   ├── health/          # Sanitized runtime & pool health endpoint
│   │   │   ├── proxy/           # Signed CDN redirect & chunked media proxy
│   │   │   ├── resolve/         # Single & batch link resolver endpoint
│   │   │   └── stream/          # Signed HLS playlist & segment proxy
│   │   ├── globals.css          # Theme tokens (Light/Dark) and base a11y rules
│   │   ├── layout.tsx           # Root HTML, metadata, and theme init script
│   │   └── page.tsx             # Entry page
│   ├── components/
│   │   ├── DownloaderWorkspace.tsx
│   │   ├── ExportModal.tsx
│   │   ├── FileExplorer.tsx
│   │   ├── HistoryDrawer.tsx
│   │   ├── Icons.tsx
│   │   ├── ImagePreviewModal.tsx
│   │   ├── MediaPreviewModal.tsx
│   │   ├── TurnstileWidget.tsx
│   │   └── VideoPlayerModal.tsx
│   └── lib/
│       ├── security/            # HMAC proxy tokens, SSRF guard, rate limit, Turnstile
│       └── terabox/             # Domain parser, cookie pool, resolver, proxy, ZIP, subtitles
├── tests/                       # Vitest unit suites (20 tests)
└── vercel.json                  # Region pinning (sin1)
```

## Limitations and Disclaimer

- Download speed depends on TeraBox's upstream throttling for the configured `ndus` account tier. Multi-connection tools like IDM or Aria2 generally achieve higher throughput than single browser connections.
- Browser-built ZIP downloads are capped at 600 MB or 150 files to stay within client memory limits; use Aria2 for larger archives.
- IDM skips `.jpg`, `.png`, and `.webp` extensions by default unless added under **IDM -> Options -> File Types** (ZIP archives and video files are intercepted automatically).
- TBDLER is an independent open-source utility and is not affiliated with TeraBox. Only access and download files you have permission to use.

## License

Released under the [MIT License](LICENSE).
