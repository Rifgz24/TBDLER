import { NextRequest, NextResponse } from "next/server";
import { verifyProxyToken } from "@/lib/security/proxy-token";
import {
  buildContentDisposition,
  isAllowedUpstreamUrl,
  isSafePublicHttpsUrl,
} from "@/lib/security/url-guard";
import { getSharedCookiePool } from "@/lib/terabox/cookie-pool";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

const MIME_BY_EXT: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  flac: "audio/flac",
  pdf: "application/pdf",
};

function inferMimeType(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function isTeraBoxSessionHost(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return (
      host.endsWith("terabox.com") ||
      host.endsWith("1024tera.com") ||
      host.endsWith("1024terabox.com") ||
      host.endsWith("terabox.app")
    );
  } catch {
    return false;
  }
}

interface ResolveHopResult {
  finalResponse?: Response;
  redirectLocation?: string;
  errorText?: string;
}

async function resolveUpstreamWithCookie(
  targetUrl: string,
  cookieHeader: string | null,
  rangeHeader: string | null,
  preferRedirect: boolean,
  signal: AbortSignal
): Promise<ResolveHopResult> {
  const initialHeaders: Record<string, string> = {
    "User-Agent": BROWSER_UA,
    Referer: "https://dm.terabox.com/",
    Accept: "*/*",
  };
  if (rangeHeader && !preferRedirect) {
    initialHeaders["Range"] = rangeHeader;
  }
  if (cookieHeader) {
    initialHeaders["Cookie"] = cookieHeader;
  }

  let currentUrl = targetUrl;
  let res = await fetch(currentUrl, {
    method: preferRedirect ? "HEAD" : "GET",
    headers: initialHeaders,
    redirect: "manual",
    cache: "no-store",
    signal,
  });

  // Some TeraBox nodes reject HEAD with 405/403; retry with tiny range GET to capture 302 Location
  if (preferRedirect && !isRedirectStatus(res.status) && (res.status === 405 || res.status === 403 || res.status === 400)) {
    res = await fetch(currentUrl, {
      method: "GET",
      headers: { ...initialHeaders, Range: "bytes=0-0" },
      redirect: "manual",
      cache: "no-store",
      signal,
    });
  }

  if (preferRedirect && isRedirectStatus(res.status)) {
    const location = res.headers.get("location");
    if (location) {
      const resolvedLocation = new URL(location, currentUrl).toString();
      if (isSafePublicHttpsUrl(resolvedLocation)) {
        return { redirectLocation: resolvedLocation };
      }
      return { errorText: "Redirect target host is not permitted." };
    }
  }

  for (let hop = 0; hop < 5 && isRedirectStatus(res.status); hop++) {
    const location = res.headers.get("location");
    if (!location) break;

    let nextUrl: string;
    try {
      nextUrl = new URL(location, currentUrl).toString();
    } catch {
      break;
    }

    if (!isSafePublicHttpsUrl(nextUrl)) {
      return { errorText: "Redirect target host is not permitted." };
    }

    const nextHeaders: Record<string, string> = {
      "User-Agent": BROWSER_UA,
      Referer: "https://dm.terabox.com/",
      Accept: "*/*",
    };
    if (rangeHeader) nextHeaders["Range"] = rangeHeader;
    if (cookieHeader && isTeraBoxSessionHost(nextUrl)) {
      nextHeaders["Cookie"] = cookieHeader;
    }

    currentUrl = nextUrl;
    res = await fetch(currentUrl, {
      method: "GET",
      headers: nextHeaders,
      redirect: "manual",
      cache: "no-store",
      signal,
    });
  }

  const ct = res.headers.get("content-type")?.toLowerCase() ?? "";
  if (ct.includes("application/json")) {
    const errBody = await res.text();
    return { errorText: errBody.slice(0, 200) };
  }

  if (res.ok || res.status === 206) {
    return { finalResponse: res };
  }

  return { errorText: `Upstream file server returned HTTP ${res.status}.` };
}

export async function handleProxyRequest(request: NextRequest): Promise<NextResponse> {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const inline = request.nextUrl.searchParams.get("inline") === "1";
  const preferRedirect = request.nextUrl.searchParams.get("redirect") === "1";
  const verified = verifyProxyToken(token, "download");

  if (!verified) {
    return NextResponse.json(
      { error: "Download link expired or invalid. Resolve the TeraBox link again." },
      { status: 403 }
    );
  }

  if (!isAllowedUpstreamUrl(verified.u)) {
    return NextResponse.json(
      { error: "Upstream target is not permitted." },
      { status: 403 }
    );
  }

  const rangeHeader = request.headers.get("range");
  const pool = getSharedCookiePool();
  const orderedSlots = pool.getOrderedSlots(verified.c);
  const slotCandidates: Array<{ id: number | null; cookieHeader: string | null }> =
    orderedSlots.length > 0
      ? orderedSlots.map((s) => ({ id: s.id, cookieHeader: s.cookieHeader }))
      : [{ id: null, cookieHeader: null }];

  let upstreamRes: Response | null = null;
  let lastErrorText = "Could not reach TeraBox file server.";

  for (const candidate of slotCandidates) {
    try {
      const result = await resolveUpstreamWithCookie(
        verified.u,
        candidate.cookieHeader,
        rangeHeader,
        preferRedirect,
        request.signal
      );

      if (result.redirectLocation) {
        if (candidate.id !== null) pool.markSuccess(candidate.id);
        return NextResponse.redirect(result.redirectLocation, {
          status: 302,
          headers: {
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
          },
        });
      }

      if (result.finalResponse) {
        if (candidate.id !== null) pool.markSuccess(candidate.id);
        upstreamRes = result.finalResponse;
        break;
      }

      if (result.errorText) {
        if (candidate.id !== null && result.errorText.includes("31045")) {
          pool.markFailure(candidate.id);
        }
        lastErrorText = result.errorText;
      }
    } catch (err) {
      if (request.signal.aborted) {
        return new NextResponse(null, { status: 499 });
      }
      lastErrorText =
        err instanceof Error ? err.message : "Network error while contacting TeraBox.";
    }
  }

  if (!upstreamRes) {
    return NextResponse.json({ error: lastErrorText }, { status: 502 });
  }

  const responseHeaders = new Headers();
  const passthroughHeaders = [
    "content-type",
    "content-length",
    "content-range",
    "accept-ranges",
    "etag",
  ];
  for (const key of passthroughHeaders) {
    const val = upstreamRes.headers.get(key);
    if (val) responseHeaders.set(key, val);
  }

  const upstreamType = responseHeaders.get("content-type")?.toLowerCase() ?? "";
  const isGenericBinary =
    !upstreamType ||
    upstreamType.includes("octet-stream") ||
    upstreamType.includes("text/plain");

  if (inline && isGenericBinary) {
    responseHeaders.set("content-type", inferMimeType(verified.f));
  } else if (!upstreamType) {
    responseHeaders.set("content-type", "application/octet-stream");
  }

  if (inline) {
    responseHeaders.set("content-disposition", "inline");
    if (!responseHeaders.has("accept-ranges")) {
      responseHeaders.set("accept-ranges", "bytes");
    }
  } else {
    responseHeaders.set("content-disposition", buildContentDisposition(verified.f));
  }

  responseHeaders.set("cache-control", inline ? "private, max-age=300" : "private, no-store");
  responseHeaders.set("x-content-type-options", "nosniff");

  return new NextResponse(upstreamRes.body, {
    status: upstreamRes.status,
    headers: responseHeaders,
  });
}
