import { NextRequest, NextResponse } from "next/server";
import { verifyProxyToken } from "@/lib/security/proxy-token";
import { buildContentDisposition, isAllowedUpstreamUrl } from "@/lib/security/url-guard";
import { getSharedCookiePool } from "@/lib/terabox/cookie-pool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  const upstreamHeaders: Record<string, string> = {
    "User-Agent": BROWSER_UA,
    Referer: "https://dm.terabox.com/",
    Accept: "*/*",
  };

  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    upstreamHeaders["Range"] = rangeHeader;
  }

  const cookieSlot = getSharedCookiePool().acquire();
  if (cookieSlot) {
    upstreamHeaders["Cookie"] = cookieSlot.cookieHeader;
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(verified.u, {
      method: "GET",
      headers: upstreamHeaders,
      redirect: "follow",
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { error: "Could not reach TeraBox file server." },
      { status: 502 }
    );
  }

  if (!upstreamRes.ok && upstreamRes.status !== 206) {
    return NextResponse.json(
      { error: `Upstream file server returned HTTP ${upstreamRes.status}.` },
      { status: upstreamRes.status === 404 ? 404 : 502 }
    );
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
