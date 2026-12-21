# TBDLER

Clean, full-stack TeraBox downloader and HLS video streamer built with **Next.js (App Router)**, **TypeScript**, and **Tailwind CSS**. Designed to live in a **GitHub Public repository** and auto-deploy for free on **Vercel** or **Cloudflare Pages**.

## Features

- **Multi-Domain Link Parser:** Supports 17 TeraBox mirror domains (`terabox.com`, `1024terabox.com`, `teraboxapp.com`, `teraboxlink.com`, `freeterabox.com`, `nephobox.com`, `dubox.com`, and more) in single or batch mode (up to 10 links).
- **Folder Browser:** Navigate nested folders with breadcrumbs, instant search, file-type filters, sorting, and multi-select batch export.
- **Online Video Player:** Built-in `hls.js` adaptive stream player (`1080p` / `720p` / `480p` / `360p`) with Proxy MP4 fallback and VLC stream URL copy.
- **Direct & Signed Proxy Downloads:** Direct CDN links for full-speed multi-GB downloads, plus HMAC-signed SSRF-guarded `/api/proxy` with HTTP `Range` support and clean filenames.
- **Multi-Cookie Pool & Auto-Fallback:** Rotate multiple `ndus` session cookies automatically with cooldown recovery, plus an optional external fallback API URL.
- **QR Code & Download Managers:** Scannable QR codes for mobile download and one-click export for **IDM**, **Aria2**, **cURL**, and **VLC**.
- **Public Abuse Protection:** IP sliding-window rate limiting and optional Cloudflare Turnstile verification.
- **PWA & Theme Support:** Installable web app with Light/Dark mode and browser-local history (`localStorage`).

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy the environment template:
   ```bash
   cp .env.example .env.local
   ```
3. Configure `.env.local` (never commit this file):
   - `TERABOX_NDUS_COOKIES`: One or more comma-separated `ndus` cookie values from dedicated dummy TeraBox accounts.
   - `PROXY_SIGNING_SECRET`: Random string (at least 32 characters) for signing `/api/proxy` and `/api/stream` tokens.
   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY` & `TURNSTILE_SECRET_KEY` *(optional in dev; recommended in production)*.
   - `TERABOX_FALLBACK_API_URL` & `TERABOX_FALLBACK_API_KEY` *(optional external resolver fallback)*.
4. Run the dev server:
   ```bash
   npm run dev
   ```

### Getting a TeraBox `ndus` Cookie

1. Sign in to `https://www.1024terabox.com` using a dedicated dummy account.
2. Open browser DevTools (`F12`) -> **Application** (or **Storage**) -> **Cookies**.
3. Copy the value of the `ndus` cookie and paste it into `TERABOX_NDUS_COOKIES` in `.env.local` (or your hosting provider's Environment Variables).
4. Separate multiple cookies with commas (`cookie1,cookie2`) to enable automatic round-robin rotation and cooldown failover.

## Deploy Free from GitHub Public (Vercel)

GitHub Pages only serves static files and cannot run server-side API/proxy routes. To deploy automatically on every `git push`:

1. Import this GitHub repository into [Vercel](https://vercel.com/new).
2. Add your secrets in **Project Settings -> Environment Variables**:
   - `TERABOX_NDUS_COOKIES`
   - `PROXY_SIGNING_SECRET`
   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY` *(optional)*
   - `TURNSTILE_SECRET_KEY` *(optional)*
3. Click **Deploy**. Verify `/api/health` returns `"status": "ready"`.

## Verification Commands

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

## Disclaimer

TBDLER is an independent utility and is not affiliated with TeraBox. Only access and download files you have permission to use.
