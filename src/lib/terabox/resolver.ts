import { createProxyToken } from "@/lib/security/proxy-token";
import { isAllowedUpstreamUrl, sanitizeFilename } from "@/lib/security/url-guard";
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

const TERABOX_API_HOSTS = [
  "https://dm.terabox.com",
  "https://www.1024terabox.com",
  "https://www.1024tera.com",
  "https://dm.terabox.app",
] as const;

const STREAM_TIERS = [
  { label: "1080p", height: 1080, type: "M3U8_AUTO_1080" },
  { label: "720p", height: 720, type: "M3U8_AUTO_720" },
  { label: "480p", height: 480, type: "M3U8_AUTO_480" },
  { label: "360p", height: 360, type: "M3U8_AUTO_360" },
] as const;

const SESSION_TOKEN_TTL_MS = 10 * 60 * 1000;
const RESOLVE_CACHE_TTL_MS = 3 * 60 * 1000;

interface CachedSessionToken {
  jsToken: string;
  dpLogId: string;
  effectiveHost: string;
  mergedCookie: string;
  expiresAt: number;
}

interface CachedResolveResult {
  data: ResolveShareResult;
  expiresAt: number;
}

const sessionTokenCache = new Map<number, CachedSessionToken>();
const resolveResultCache = new Map<string, CachedResolveResult>();

interface SharePageMetadata {
  jsToken: string;
  dpLogId: string;
  shareId: string;
  uk: string;
  sign: string;
  timestamp: string;
  randsk: string;
  title: string;
  effectiveHost: string;
  effectiveSurl: string;
  mergedCookie: string;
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
  code?: number;
  errmsg?: string;
  title?: string;
  share_id?: string | number;
  shareid?: string | number;
  uk?: string | number;
  sign?: string;
  timestamp?: string | number;
  list?: RawShareListItem[];
}

interface RawShareDownloadResponse {
  errno?: number;
  code?: number;
  errmsg?: string;
  list?: Array<{ fs_id?: string | number; dlink?: string }>;
  dlink?: string;
}

export function extractJsTokenFromHtml(html: string): string {
  const patterns = [
    /fn%28%22([^%"'\s]{20,512})%22%29/i,
    /fn\("([^"'\s]{20,512})"\)/i,
    /jsToken["']?\s*[:=]\s*["']([^"'\s]{20,512})["']/i,
    /window\.jsToken\s*=\s*["']([^"'\s]{20,512})["']/i,
  ];
  for (const regex of patterns) {
    const match = html.match(regex);
    if (match?.[1]) return match[1];
  }
  return "";
}

function extractRegex(source: string, patterns: RegExp[]): string {
  for (const regex of patterns) {
    const match = source.match(regex);
    if (match?.[1]) return match[1];
  }
  return "";
}

function mergeCookies(baseCookieHeader: string, setCookieHeaders: string[]): string {
  const cookieMap = new Map<string, string>();

  for (const part of baseCookieHeader.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      cookieMap.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
    }
  }

  for (const raw of setCookieHeaders) {
    const firstPair = raw.split(";")[0]?.trim() ?? "";
    const eq = firstPair.indexOf("=");
    if (eq > 0) {
      const key = firstPair.slice(0, eq).trim();
      const val = firstPair.slice(eq + 1).trim();
      if (key && key.toLowerCase() !== "ndus") {
        cookieMap.set(key, val);
      }
    }
  }

  return Array.from(cookieMap.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function readSetCookies(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withGetSetCookie.getSetCookie === "function") {
    return withGetSetCookie.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

function buildStreamOptions(
  apiBase: string,
  uk: string,
  shareId: string,
  fsId: string,
  jsToken: string,
  sign: string,
  timestamp: string,
  filename: string,
  cookieSlotId?: number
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
    if (jsToken) params.set("jsToken", jsToken);
    if (sign) params.set("sign", sign);
    if (timestamp) params.set("timestamp", timestamp);
    const upstreamUrl = `${apiBase}/share/streaming?${params.toString()}`;
    const token = createProxyToken({
      url: upstreamUrl,
      filename: `${filename}.m3u8`,
      mode: "stream",
      cookieSlotId,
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
  context: {
    apiBase: string;
    uk: string;
    shareId: string;
    jsToken: string;
    sign: string;
    timestamp: string;
    cookieSlotId?: number;
  }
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
      cookieSlotId: context.cookieSlotId,
    });
    const safePathName = encodeURIComponent(sanitizeFilename(name));
    proxyUrl = `/api/proxy/${safePathName}?token=${encodeURIComponent(token)}`;
  }

  let streamQualities: StreamQualityOption[] = [];
  let streamUrl: string | null = null;
  if (!isDir && category === "video") {
    streamQualities = buildStreamOptions(
      context.apiBase,
      context.uk,
      context.shareId,
      fsId,
      context.jsToken,
      context.sign,
      context.timestamp,
      name,
      context.cookieSlotId
    );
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
  hostBase: string,
  shortCode: string,
  surlParam: string,
  cookieHeader: string
): Promise<SharePageMetadata> {
  const targetUrl = `${hostBase}/sharing/link?surl=${encodeURIComponent(surlParam)}`;
  const res = await fetch(targetUrl, {
    method: "GET",
    headers: {
      "User-Agent": BROWSER_USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      Referer: `${hostBase}/`,
      Cookie: cookieHeader,
    },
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
  const mergedCookie = mergeCookies(cookieHeader, readSetCookies(res.headers));

  let effectiveHost = hostBase;
  let effectiveSurl = surlParam;
  try {
    const finalUrl = new URL(res.url || targetUrl);
    effectiveHost = `${finalUrl.protocol}//${finalUrl.host}`;
    const redirectedSurl = finalUrl.searchParams.get("surl");
    if (redirectedSurl) {
      effectiveSurl = redirectedSurl;
    }
  } catch {
    // keep defaults
  }

  const jsToken = extractJsTokenFromHtml(html);
  const dpLogId = extractRegex(html, [/dp-logid=([0-9]+)/i, /"dpLogId"\s*:\s*"([0-9]+)"/i]);
  const shareId = extractRegex(html, [/"share_id"\s*:\s*"?(\d+)"?/i, /"shareid"\s*:\s*"?(\d+)"?/i]);
  const uk = extractRegex(html, [
    /"share_id"\s*:\s*"?\d+"?\s*,\s*"uk"\s*:\s*"?([1-9]\d*)"?/i,
    /"shareid"\s*:\s*"?\d+"?\s*,\s*"uk"\s*:\s*"?([1-9]\d*)"?/i,
    /"share_uk"\s*:\s*"?([1-9]\d*)"?/i,
  ]);
  const sign = extractRegex(html, [/"sign"\s*:\s*"([a-zA-Z0-9]+)"/i]);
  const timestamp = extractRegex(html, [/"timestamp"\s*:\s*(\d+)/i]);
  const randsk = extractRegex(html, [/"randsk"\s*:\s*"([^"]+)"/i]);
  const rawTitle = extractRegex(html, [/<title>([^<]+)<\/title>/i])
    .replace(/\s*-\s*TeraBox.*$/i, "")
    .trim();
  const title = rawTitle.startsWith("file(s) including") ? "" : rawTitle;

  return {
    jsToken,
    dpLogId,
    shareId,
    uk,
    sign,
    timestamp,
    randsk,
    title,
    effectiveHost,
    effectiveSurl: effectiveSurl || shortCode,
    mergedCookie,
  };
}

function mapTeraBoxErrno(errno: number, errmsg?: string): TeraBoxResolveError {
  if (
    errno === 400141 ||
    errno === 4000020 ||
    errno === 4000023 ||
    errno === 400310 ||
    errno === 460020 ||
    errno === 460030 ||
    errno === -6 ||
    errno === 9019
  ) {
    return new TeraBoxResolveError(
      "RATE_LIMITED",
      "TeraBox rejected or rate-limited the session cookie (verification required).",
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
  if (errno === -21) {
    return new TeraBoxResolveError(
      "NOT_FOUND",
      "This TeraBox share link was deleted, canceled, or expired (errno -21). Verify the link still opens on terabox.com.",
      false
    );
  }
  if (errno === 105 || errno === 400142 || errno === -1 || errno === 115 || errno === 145) {
    return new TeraBoxResolveError(
      "NOT_FOUND",
      `TeraBox rejected the share link (errno ${errno}: link expired, removed, or invalid session token).`,
      errno === 105
    );
  }
  return new TeraBoxResolveError(
    "UPSTREAM_ERROR",
    `TeraBox returned error code ${errno}${errmsg ? `: ${errmsg}` : ""}.`,
    false
  );
}

async function callShareList(
  meta: SharePageMetadata,
  shortUrlValue: string,
  options: { dir?: string; pwd?: string }
): Promise<RawShareListResponse> {
  const params = new URLSearchParams({
    app_id: "250528",
    web: "1",
    channel: "dubox",
    clienttype: "0",
    site_referer: `${meta.effectiveHost}/`,
    shorturl: shortUrlValue,
    root: options.dir ? "0" : "1",
  });

  if (options.dir) {
    params.set("dir", options.dir);
    params.set("page", "1");
    params.set("num", "100");
    params.set("by", "name");
    params.set("order", "asc");
  }

  if (meta.jsToken) params.set("jsToken", meta.jsToken);
  if (meta.dpLogId) params.set("dp-logid", meta.dpLogId);
  if (options.pwd) params.set("pwd", options.pwd);

  const listUrl = `${meta.effectiveHost}/share/list?${params.toString()}`;
  const res = await fetch(listUrl, {
    method: "GET",
    headers: {
      "User-Agent": BROWSER_USER_AGENT,
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9",
      "X-Requested-With": "XMLHttpRequest",
      Origin: meta.effectiveHost,
      Referer: `${meta.effectiveHost}/sharing/link?surl=${encodeURIComponent(shortUrlValue)}&clearCache=1`,
      Cookie: meta.mergedCookie,
    },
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

  return (await res.json()) as RawShareListResponse;
}

async function fetchShareDownloadLinks(
  meta: SharePageMetadata,
  context: { shareId: string; uk: string; sign: string; timestamp: string; fsIds: string[] },
  cookieSlotId: number
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  if (!context.shareId || !context.uk || !context.sign || !context.timestamp || context.fsIds.length === 0) {
    return resolved;
  }

  const query = new URLSearchParams({
    app_id: "250528",
    web: "1",
    channel: "dubox",
    clienttype: "0",
    sign: context.sign,
    timestamp: context.timestamp,
    product: "share",
    nozip: "0",
  });
  if (meta.jsToken) query.set("jsToken", meta.jsToken);
  if (meta.dpLogId) query.set("dp-logid", meta.dpLogId);

  const formBody = new URLSearchParams({
    encrypt: "0",
    product: "share",
    nozip: "0",
    uk: context.uk,
    primaryid: context.shareId,
    fid_list: `[${context.fsIds.join(",")}]`,
  });
  if (meta.randsk) {
    let sekey = meta.randsk;
    try {
      sekey = decodeURIComponent(meta.randsk);
    } catch {
      // keep raw randsk when not percent-encoded
    }
    formBody.set("extra", JSON.stringify({ sekey }));
  }

  const dlUrl = `${meta.effectiveHost}/share/download?${query.toString()}`;
  try {
    const res = await fetch(dlUrl, {
      method: "POST",
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "en-US,en;q=0.9",
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Requested-With": "XMLHttpRequest",
        Origin: meta.effectiveHost,
        Referer: `${meta.effectiveHost}/sharing/link?surl=${encodeURIComponent(meta.effectiveSurl)}`,
        Cookie: meta.mergedCookie,
      },
      body: formBody.toString(),
      cache: "no-store",
    });

    if (!res.ok) return resolved;
    const data = (await res.json()) as RawShareDownloadResponse;
    if ((data.errno && data.errno !== 0) || (data.code && data.code !== 0)) {
      console.warn("[tbdler:resolve] /share/download rejected", {
        host: meta.effectiveHost,
        errno: data.errno ?? data.code,
        errmsg: data.errmsg,
        slotId: cookieSlotId,
      });
      return resolved;
    }

    if (Array.isArray(data.list)) {
      for (const entry of data.list) {
        if (entry.fs_id && entry.dlink) {
          resolved.set(String(entry.fs_id), entry.dlink);
        }
      }
    } else if (data.dlink && context.fsIds.length === 1) {
      resolved.set(context.fsIds[0], data.dlink);
    }
  } catch {
    // non-fatal; caller checks whether any links were resolved
  }

  return resolved;
}

async function buildResultFromPayload(
  payload: RawShareListResponse,
  meta: SharePageMetadata,
  input: { originalUrl: string; shortCode: string; dir?: string },
  cookieSlotId: number
): Promise<ResolveShareResult> {
  const rawList = Array.isArray(payload.list) ? payload.list : [];
  if (rawList.length === 0 && !input.dir) {
    console.warn("[tbdler:resolve] empty list from upstream", {
      host: meta.effectiveHost,
      errno: payload.errno ?? payload.code,
      errmsg: payload.errmsg,
      keys: Object.keys(payload),
      slotId: cookieSlotId,
    });
    throw new TeraBoxResolveError(
      "NOT_FOUND",
      "No files were found in this TeraBox share link.",
      true
    );
  }

  const uk = String(payload.uk || meta.uk || "");
  const shareId = String(payload.share_id || payload.shareid || meta.shareId || "");
  const sign = String(payload.sign || meta.sign || "");
  const timestamp = String(payload.timestamp || meta.timestamp || "");

  // If TeraBox omitted inline `dlink` (common on single-file/archive shares),
  // resolve them via /share/download using the share page's sign and timestamp.
  const missingDlinkIds = rawList
    .filter((item) => String(item.isdir ?? "0") !== "1" && !item.dlink && item.fs_id)
    .map((item) => String(item.fs_id));

  let downloadedLinks = new Map<string, string>();
  if (missingDlinkIds.length > 0 && sign && timestamp && shareId && uk) {
    downloadedLinks = await fetchShareDownloadLinks(
      meta,
      { shareId, uk, sign, timestamp, fsIds: missingDlinkIds.slice(0, 50) },
      cookieSlotId
    );
  }

  const items = rawList.map((item) => {
    const mergedRaw =
      !item.dlink && item.fs_id && downloadedLinks.has(String(item.fs_id))
        ? { ...item, dlink: downloadedLinks.get(String(item.fs_id)) }
        : item;
    return normalizeRawItem(mergedRaw, {
      apiBase: meta.effectiveHost,
      uk,
      shareId,
      jsToken: meta.jsToken,
      sign,
      timestamp,
      cookieSlotId,
    });
  });

  // An expired or invalid ndus cookie still gets errno=0 metadata from /share/list
  // but omits `dlink` on every file. Fail this cookie slot immediately.
  const hasRegularFiles = items.some((it) => !it.isDir);
  const hasAnyDownloadLink = items.some((it) => !it.isDir && Boolean(it.proxyUrl));
  if (hasRegularFiles && !hasAnyDownloadLink) {
    throw new TeraBoxResolveError(
      "COOKIE_UNAVAILABLE",
      "TeraBox session cookie returned files without download links (cookie invalid or expired).",
      true
    );
  }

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

async function resolveWithCookie(
  input: {
    originalUrl: string;
    shortCode: string;
    surlParam: string;
    pwd?: string;
    dir?: string;
  },
  cookieHeader: string,
  cookieSlotId: number
): Promise<ResolveShareResult> {
  // Reuse cached jsToken for this cookie slot to skip the 160 KB HTML fetch.
  const cachedSession = sessionTokenCache.get(cookieSlotId);
  if (cachedSession && cachedSession.expiresAt > Date.now()) {
    const fastMeta: SharePageMetadata = {
      jsToken: cachedSession.jsToken,
      dpLogId: cachedSession.dpLogId,
      shareId: "",
      uk: "",
      sign: "",
      timestamp: "",
      randsk: "",
      title: "",
      effectiveHost: cachedSession.effectiveHost,
      effectiveSurl: input.surlParam,
      mergedCookie: cachedSession.mergedCookie,
    };

    try {
      let payload = await callShareList(fastMeta, input.surlParam, {
        dir: input.dir,
        pwd: input.pwd,
      });
      if (
        (payload.errno === 105 || payload.errno === -21) &&
        input.shortCode !== input.surlParam
      ) {
        payload = await callShareList(fastMeta, input.shortCode, {
          dir: input.dir,
          pwd: input.pwd,
        });
      }

      const fastErrno = payload.errno ?? payload.code;
      if (!fastErrno || fastErrno === 0) {
        return await buildResultFromPayload(payload, fastMeta, input, cookieSlotId);
      }

      const mapped = mapTeraBoxErrno(fastErrno, payload.errmsg);
      if (mapped.code === "PASSWORD_REQUIRED") throw mapped;
      // Evict cached token and fall through to fresh share-page redirect fetch
      sessionTokenCache.delete(cookieSlotId);
    } catch (err) {
      if (err instanceof TeraBoxResolveError) {
        // When fast-path lacks sign/timestamp for /share/download, fall through to fresh page fetch
        if (err.code === "RATE_LIMITED" || err.code === "PASSWORD_REQUIRED") {
          sessionTokenCache.delete(cookieSlotId);
          throw err;
        }
      }
      sessionTokenCache.delete(cookieSlotId);
    }
  }

  let lastHostErr: TeraBoxResolveError | null = null;

  for (const hostBase of TERABOX_API_HOSTS) {
    try {
      const meta = await fetchSharePageMetadata(
        hostBase,
        input.shortCode,
        input.surlParam,
        cookieHeader
      );

      if (!meta.jsToken) {
        lastHostErr = new TeraBoxResolveError(
          "UPSTREAM_ERROR",
          "Could not extract TeraBox jsToken from share page.",
          true
        );
        continue;
      }

      let payload = await callShareList(meta, meta.effectiveSurl, {
        dir: input.dir,
        pwd: input.pwd,
      });

      if (
        (payload.errno === 105 || payload.errno === -21) &&
        input.shortCode &&
        input.shortCode !== meta.effectiveSurl
      ) {
        payload = await callShareList(meta, input.shortCode, {
          dir: input.dir,
          pwd: input.pwd,
        });
      }

      if (
        (payload.errno === 105 || payload.errno === -21) &&
        !meta.effectiveSurl.startsWith("1")
      ) {
        payload = await callShareList(meta, `1${meta.effectiveSurl}`, {
          dir: input.dir,
          pwd: input.pwd,
        });
      }

      const listErrno = payload.errno ?? payload.code;
      if (typeof listErrno === "number" && listErrno !== 0) {
        console.warn("[tbdler:resolve] upstream errno", {
          host: meta.effectiveHost,
          errno: listErrno,
          errmsg: payload.errmsg,
          slotId: cookieSlotId,
        });
        const mapped = mapTeraBoxErrno(listErrno, payload.errmsg);
        if (
          listErrno === 105 ||
          listErrno === -21 ||
          listErrno === 460020 ||
          listErrno === 460030 ||
          listErrno === 400310
        ) {
          lastHostErr = mapped;
          continue;
        }
        throw mapped;
      }

      const result = await buildResultFromPayload(payload, meta, input, cookieSlotId);

      // Save working jsToken & merged cookies for fast 1-hop follow-up requests
      sessionTokenCache.set(cookieSlotId, {
        jsToken: meta.jsToken,
        dpLogId: meta.dpLogId,
        effectiveHost: meta.effectiveHost,
        mergedCookie: meta.mergedCookie,
        expiresAt: Date.now() + SESSION_TOKEN_TTL_MS,
      });

      return result;
    } catch (err) {
      if (err instanceof TeraBoxResolveError) {
        // Abort remaining mirror hosts immediately when the cookie itself is invalid or throttled.
        if (
          !err.retryable ||
          err.code === "COOKIE_UNAVAILABLE" ||
          err.code === "RATE_LIMITED"
        ) {
          if (err.code === "COOKIE_UNAVAILABLE" && lastHostErr?.code === "RATE_LIMITED") {
            throw lastHostErr;
          }
          throw err;
        }
        lastHostErr = err;
        continue;
      }
      lastHostErr = new TeraBoxResolveError(
        "UPSTREAM_ERROR",
        "Unexpected error contacting TeraBox.",
        true
      );
    }
  }

  throw (
    lastHostErr ??
    new TeraBoxResolveError("UPSTREAM_ERROR", "Failed to resolve TeraBox share link.", true)
  );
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
    normalizeRawItem(item, {
      apiBase: TERABOX_API_HOSTS[0],
      uk,
      shareId,
      jsToken: "",
      sign: "",
      timestamp: "",
    })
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

  const cacheKey = `${parsed.surlParam}::${options.dir || "/"}::${options.pwd || ""}`;
  const cachedResult = resolveResultCache.get(cacheKey);
  if (cachedResult && cachedResult.expiresAt > Date.now()) {
    return cachedResult.data;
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
          shortCode: parsed.shortCode,
          surlParam: parsed.surlParam,
          pwd: options.pwd,
          dir: options.dir,
        },
        slot.cookieHeader,
        slot.id
      );
      pool.markSuccess(slot.id);

      if (resolveResultCache.size > 200) {
        const oldestKey = resolveResultCache.keys().next().value;
        if (oldestKey) resolveResultCache.delete(oldestKey);
      }
      resolveResultCache.set(cacheKey, {
        data: result,
        expiresAt: Date.now() + RESOLVE_CACHE_TTL_MS,
      });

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
