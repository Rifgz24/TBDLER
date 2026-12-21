import { createProxyToken } from "@/lib/security/proxy-token";
import { isAllowedUpstreamUrl } from "@/lib/security/url-guard";
import { getSharedCookiePool } from "./cookie-pool";
import { classifyFileCategory, parseTeraBoxUrl } from "./domains";
import {
  TeraBoxResolveError,
  type ResolveShareResult,
  type StreamQualityOption,
  type TeraBoxFileItem,
} from "./types";

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

const TERABOX_API_BASE = "https://www.1024terabox.com";

const STREAM_TIERS = [
  { label: "1080p", height: 1080, type: "M3U8_AUTO_1080" },
  { label: "720p", height: 720, type: "M3U8_AUTO_720" },
  { label: "480p", height: 480, type: "M3U8_AUTO_480" },
  { label: "360p", height: 360, type: "M3U8_AUTO_360" },
] as const;

interface SharePageMetadata {
  jsToken: string;
  dpLogId: string;
  shareId: string;
  uk: string;
  sign: string;
  timestamp: string;
  title: string;
}

interface RawShareListItem {
  fs_id?: string | number;
  server_filename?: string;
  path?: string;
  size?: string | number;
  isdir?: string | number;
  dlink?: string;
  md5?: string;
  thumbs?: {
    url3?: string;
    url2?: string;
    url1?: string;
    icon?: string;
  };
}

interface RawShareListResponse {
  errno?: number;
  title?: string;
  share_id?: string | number;
  shareid?: string | number;
  uk?: string | number;
  list?: RawShareListItem[];
}

function buildUpstreamHeaders(cookieHeader: string, referer = `${TERABOX_API_BASE}/`): HeadersInit {
  return {
    "User-Agent": BROWSER_USER_AGENT,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: referer,
    Cookie: cookieHeader,
  };
}

function extractRegex(source: string, patterns: RegExp[]): string {
  for (const regex of patterns) {
    const match = source.match(regex);
    if (match?.[1]) return match[1];
  }
  return "";
}

function buildStreamOptions(
  uk: string,
  shareId: string,
  fsId: string,
  jsToken: string,
  filename: string
): StreamQualityOption[] {
  if (!uk || !shareId || !fsId) return [];

  return STREAM_TIERS.map((tier) => {
    const params = new URLSearchParams({
      app_id: "250528",
      web: "1",
      channel: "dubox",
      clienttype: "0",
      uk,
      shareid: shareId,
      type: tier.type,
      fid: fsId,
      isplayer: "1",
      check_blue: "1",
      client: "web",
    });
    if (jsToken) {
      params.set("jsToken", jsToken);
    }
    const upstreamUrl = `${TERABOX_API_BASE}/share/streaming?${params.toString()}`;
    const token = createProxyToken({
      url: upstreamUrl,
      filename: `${filename}.m3u8`,
      mode: "stream",
    });
    return {
      label: tier.label,
      height: tier.height,
      url: `/api/stream?token=${encodeURIComponent(token)}`,
    };
  });
}

function normalizeRawItem(
  raw: RawShareListItem,
  context: { uk: string; shareId: string; jsToken: string }
): TeraBoxFileItem {
  const name = raw.server_filename || "Unnamed file";
  const isDir = String(raw.isdir ?? "0") === "1";
  const size = Number(raw.size ?? 0) || 0;
  const fsId = String(raw.fs_id ?? "");
  const category = classifyFileCategory(name, isDir);
  const rawThumb =
    raw.thumbs?.url3 || raw.thumbs?.url2 || raw.thumbs?.url1 || raw.thumbs?.icon || null;
  const thumbnail = rawThumb && isAllowedUpstreamUrl(rawThumb) ? rawThumb : null;

  const rawDlink = typeof raw.dlink === "string" && raw.dlink.trim() ? raw.dlink.trim() : null;
  const safeDlink = rawDlink && isAllowedUpstreamUrl(rawDlink) ? rawDlink : null;

  let proxyUrl: string | null = null;
  if (!isDir && safeDlink) {
    const token = createProxyToken({
      url: safeDlink,
      filename: name,
      mode: "download",
    });
    proxyUrl = `/api/proxy?token=${encodeURIComponent(token)}`;
  }

  let streamQualities: StreamQualityOption[] = [];
  let streamUrl: string | null = null;
  if (!isDir && category === "video") {
    streamQualities = buildStreamOptions(context.uk, context.shareId, fsId, context.jsToken, name);
    streamUrl = streamQualities[0]?.url ?? null;
  }

  return {
    fsId,
    name,
    path: raw.path || `/${name}`,
    size,
    isDir,
    category,
    thumbnail,
    dlink: safeDlink,
    proxyUrl,
    streamUrl,
    streamQualities,
    md5: raw.md5 || null,
  };
}

async function fetchSharePageMetadata(
  canonicalUrl: string,
  cookieHeader: string
): Promise<SharePageMetadata> {
  const res = await fetch(canonicalUrl, {
    method: "GET",
    headers: buildUpstreamHeaders(cookieHeader),
    redirect: "follow",
    cache: "no-store",
  });

  if (res.status === 403 || res.status === 429) {
    throw new TeraBoxResolveError(
      "RATE_LIMITED",
      "Upstream TeraBox rate-limited this session cookie.",
      true
    );
  }

  if (!res.ok) {
    throw new TeraBoxResolveError(
      "UPSTREAM_ERROR",
      `Failed to load TeraBox share page (HTTP ${res.status}).`,
      res.status >= 500
    );
  }

  const html = await res.text();

  const jsToken = extractRegex(html, [
    /fn%28%22([A-F0-9]{20,128})%22%29/i,
    /jsToken["']?\s*[:=]\s*["']([A-F0-9]{20,128})["']/i,
    /window\.jsToken\s*=\s*["']([^"']+)["']/i,
  ]);

  const dpLogId = extractRegex(html, [/dp-logid=([0-9]+)/i, /"dpLogId"\s*:\s*"([0-9]+)"/i]);
  const shareId = extractRegex(html, [/"shareid"\s*:\s*(\d+)/i, /"share_id"\s*:\s*"?(\d+)"?/i]);
  const uk = extractRegex(html, [/"uk"\s*:\s*"?(\d+)"?/i, /"share_uk"\s*:\s*"?(\d+)"?/i]);
  const sign = extractRegex(html, [/"sign"\s*:\s*"([a-zA-Z0-9]+)"/i]);
  const timestamp = extractRegex(html, [/"timestamp"\s*:\s*(\d+)/i]);
  const title = extractRegex(html, [/<title>([^<]+)<\/title>/i]).replace(/\s*-\s*TeraBox.*$/i, "").trim();

  return { jsToken, dpLogId, shareId, uk, sign, timestamp, title };
}

function mapTeraBoxErrno(errno: number): TeraBoxResolveError {
  if (errno === 400141 || errno === -6 || errno === 4000023 || errno === 9019) {
    return new TeraBoxResolveError(
      "RATE_LIMITED",
      "TeraBox rejected or rate-limited the session cookie.",
      true
    );
  }
  if (errno === -9 || errno === -12) {
    return new TeraBoxResolveError(
      "PASSWORD_REQUIRED",
      "This share link requires a passcode or the passcode is incorrect.",
      false
    );
  }
  if (errno === 400142 || errno === -1 || errno === 115 || errno === 145) {
    return new TeraBoxResolveError(
      "NOT_FOUND",
      "Share link was removed, expired, or does not exist.",
      false
    );
  }
  return new TeraBoxResolveError(
    "UPSTREAM_ERROR",
    `TeraBox returned error code ${errno}.`,
    false
  );
}

async function resolveWithCookie(
  input: {
    originalUrl: string;
    canonicalUrl: string;
    shortCode: string;
    surlParam: string;
    pwd?: string;
    dir?: string;
  },
  cookieHeader: string
): Promise<ResolveShareResult> {
  const meta = await fetchSharePageMetadata(input.canonicalUrl, cookieHeader);

  const params = new URLSearchParams({
    app_id: "250528",
    web: "1",
    channel: "dubox",
    clienttype: "0",
    shorturl: input.surlParam,
    root: input.dir ? "0" : "1",
    page: "1",
    num: "100",
    order: "name",
    desc: "0",
  });

  if (meta.jsToken) params.set("jsToken", meta.jsToken);
  if (meta.dpLogId) params.set("dp-logid", meta.dpLogId);
  if (input.dir) params.set("dir", input.dir);
  if (input.pwd) params.set("pwd", input.pwd);

  const listUrl = `${TERABOX_API_BASE}/share/list?${params.toString()}`;
  const res = await fetch(listUrl, {
    method: "GET",
    headers: buildUpstreamHeaders(cookieHeader, input.canonicalUrl),
    cache: "no-store",
  });

  if (res.status === 403 || res.status === 429) {
    throw new TeraBoxResolveError(
      "RATE_LIMITED",
      "TeraBox API rate-limited this session cookie.",
      true
    );
  }

  if (!res.ok) {
    throw new TeraBoxResolveError(
      "UPSTREAM_ERROR",
      `TeraBox list endpoint returned HTTP ${res.status}.`,
      res.status >= 500
    );
  }

  const payload = (await res.json()) as RawShareListResponse;
  if (typeof payload.errno === "number" && payload.errno !== 0) {
    throw mapTeraBoxErrno(payload.errno);
  }

  const rawList = Array.isArray(payload.list) ? payload.list : [];
  if (rawList.length === 0 && !input.dir) {
    throw new TeraBoxResolveError(
      "NOT_FOUND",
      "No files were found in this TeraBox share link.",
      false
    );
  }

  const uk = String(payload.uk ?? meta.uk ?? "");
  const shareId = String(payload.share_id ?? payload.shareid ?? meta.shareId ?? "");

  const items = rawList.map((item) =>
    normalizeRawItem(item, { uk, shareId, jsToken: meta.jsToken })
  );

  const inferredTitle =
    payload.title?.trim() ||
    meta.title ||
    (items.length === 1 ? items[0].name : `TeraBox Share (${input.shortCode})`);

  return {
    inputUrl: input.originalUrl,
    shortUrl: input.shortCode,
    shareId,
    uk,
    title: inferredTitle,
    dir: input.dir || "/",
    items,
    hasMore: rawList.length >= 100,
    provider: "cookie-pool",
    resolvedAt: new Date().toISOString(),
  };
}

async function resolveWithFallbackApi(input: {
  originalUrl: string;
  shortCode: string;
  dir?: string;
  pwd?: string;
}): Promise<ResolveShareResult | null> {
  const endpoint = process.env.TERABOX_FALLBACK_API_URL?.trim();
  if (!endpoint) return null;

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const apiKey = process.env.TERABOX_FALLBACK_API_KEY?.trim();
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
    headers["X-API-Key"] = apiKey;
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      url: input.originalUrl,
      dir: input.dir,
      pwd: input.pwd,
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new TeraBoxResolveError(
      "UPSTREAM_ERROR",
      `Fallback API returned HTTP ${res.status}.`,
      false
    );
  }

  const data = (await res.json()) as {
    title?: string;
    shareId?: string;
    uk?: string;
    list?: RawShareListItem[];
    items?: RawShareListItem[];
  };

  const rawItems = data.list ?? data.items ?? [];
  const uk = String(data.uk ?? "");
  const shareId = String(data.shareId ?? "");
  const items = rawItems.map((item) =>
    normalizeRawItem(item, { uk, shareId, jsToken: "" })
  );

  return {
    inputUrl: input.originalUrl,
    shortUrl: input.shortCode,
    shareId,
    uk,
    title: data.title || items[0]?.name || `TeraBox Share (${input.shortCode})`,
    dir: input.dir || "/",
    items,
    hasMore: false,
    provider: "fallback-api",
    resolvedAt: new Date().toISOString(),
  };
}

export async function resolveTeraBoxLink(options: {
  url: string;
  pwd?: string;
  dir?: string;
}): Promise<ResolveShareResult> {
  const parsed = parseTeraBoxUrl(options.url);
  if (!parsed) {
    throw new TeraBoxResolveError(
      "INVALID_URL",
      "Unsupported link. Paste a valid TeraBox share link (for example terabox.com/s/... or 1024terabox.com/s/...)."
    );
  }

  const pool = getSharedCookiePool();
  const attempts = Math.max(pool.size, 0);
  let lastError: TeraBoxResolveError | null = null;

  for (let i = 0; i < attempts; i++) {
    const slot = pool.acquire();
    if (!slot) break;

    try {
      const result = await resolveWithCookie(
        {
          originalUrl: parsed.originalUrl,
          canonicalUrl: parsed.canonicalUrl,
          shortCode: parsed.shortCode,
          surlParam: parsed.surlParam,
          pwd: options.pwd,
          dir: options.dir,
        },
        slot.cookieHeader
      );
      pool.markSuccess(slot.id);
      return result;
    } catch (err) {
      const resolvedErr =
        err instanceof TeraBoxResolveError
          ? err
          : new TeraBoxResolveError("UPSTREAM_ERROR", "Unexpected error contacting TeraBox.", true);

      lastError = resolvedErr;
      if (resolvedErr.retryable) {
        pool.markFailure(slot.id);
        continue;
      }
      throw resolvedErr;
    }
  }

  const fallbackResult = await resolveWithFallbackApi({
    originalUrl: parsed.originalUrl,
    shortCode: parsed.shortCode,
    dir: options.dir,
    pwd: options.pwd,
  });

  if (fallbackResult) {
    return fallbackResult;
  }

  if (lastError) {
    throw lastError;
  }

  throw new TeraBoxResolveError(
    "COOKIE_UNAVAILABLE",
    "No active TeraBox session cookies are configured. Add TERABOX_NDUS_COOKIES in your server environment variables (or configure TERABOX_FALLBACK_API_URL)."
  );
}
