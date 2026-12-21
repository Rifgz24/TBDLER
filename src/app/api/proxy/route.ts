import { NextRequest, NextResponse } from "next/server";
import { verifyProxyToken } from "@/lib/security/proxy-token";
import { buildContentDisposition, isAllowedUpstreamUrl } from "@/lib/security/url-guard";
import { getSharedCookiePool } from "@/lib/terabox/cookie-pool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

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

async function fetchUpstreamFile(
  targetUrl: string,
  cookieHeader: string | null,
  rangeHeader: string | null
): Promise<Response> {
  const initialHeaders: Record<string, string> = {
    "User-Agent": BROWSER_UA,
    Referer: "https://dm.terabox.com/",
    Accept: "*/*",
  };
  if (rangeHeader) initialHeaders["Range"] = rangeHeader;
  if (cookieHeader) initialHeaders["Cookie"] = cookieHeader;

  let currentUrl = targetUrl;
  let res = await fetch(currentUrl, {
    method: "GET",
    headers: initialHeaders,
    redirect: "manual",
    cache: "no-store",
  });

  // Follow up to 4 redirects manually so we validate every hop against SSRF allowlist
  // and avoid forwarding session cookies to unrelated CDN hosts unless same-domain.
  for (let hop = 0; hop < 4 && isRedirectStatus(res.status); hop++) {
    const location = res.headers.get("location");
    if (!location) break;

    let nextUrl: string;
    try {
      nextUrl = new URL(location, currentUrl).toString();
    } catch {
      break;
    }

    if (!isAllowedUpstreamUrl(nextUrl)) {
      return NextResponse.json(
        { error: "Redirect target host is not permitted." },
        { status: 403 }
      );
    }

    const nextHeaders: Record<string, string> = {
      "User-Agent": BROWSER_UA,
      Referer: "https://dm.terabox.com/",
      Accept: "*/*",
    };
    if (rangeHeader) nextHeaders["Range"] = rangeHeader;

    // Keep cookie only if redirecting to another TeraBox API host (not signed CDN)
    const nextHost = new URL(nextUrl).hostname.toLowerCase();
    if (cookieHeader && (nextHost.endsWith("terabox.com") || nextHost.endsWith("1024tera.com") || nextHost.endsWith("terabox.app"))) {
      nextHeaders["Cookie"] = cookieHeader;
    }

    currentUrl = nextUrl;
    res = await fetch(currentUrl, {
      method: "GET",
      headers: nextHeaders,
      redirect: "manual",
      cache: "no-store",
    });
  }

  return res;
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const inline = request.nextUrl.searchParams.get("inline") === "1";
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
  const cookieCandidates: Array<string | null> =
    orderedSlots.length > 0 ? orderedSlots.map((s) => s.cookieHeader) : [null];

  let upstreamRes: Response | null = null;
  let lastErrorText = "Could not reach TeraBox file server.";

  for (const cookieHeader of cookieCandidates) {
    try {
      const candidateRes = await fetchUpstreamFile(verified.u, cookieHeader, rangeHeader);
      const ct = candidateRes.headers.get("content-type")?.toLowerCase() ?? "";

      // TeraBox returns JSON error (e.g. error_code 31045 "user not exists") when cookie mismatches
      if (ct.includes("application/json")) {
        const errBody = await candidateRes.text();
        lastErrorText = errBody.slice(0, 200);
        continue;
      }

      if (candidateRes.ok || candidateRes.status === 206) {
        upstreamRes = candidateRes;
        break;
      }

      lastErrorText = `Upstream file server returned HTTP ${candidateRes.status}.`;
    } catch {
      lastErrorText = "Network error while contacting TeraBox file server.";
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
