import { NextRequest, NextResponse } from "next/server";
import { createProxyToken, verifyProxyToken } from "@/lib/security/proxy-token";
import { isAllowedUpstreamUrl } from "@/lib/security/url-guard";
import { getSharedCookiePool } from "@/lib/terabox/cookie-pool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

function rewriteM3u8Playlist(
  playlistText: string,
  baseUrl: string,
  cookieSlotId?: number
): string {
  return playlistText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (_match, rawUri: string) => {
          try {
            const abs = new URL(rawUri, baseUrl).toString();
            if (!isAllowedUpstreamUrl(abs)) return `URI="${rawUri}"`;
            const signed = createProxyToken({
              url: abs,
              filename: "key.bin",
              mode: "stream",
              cookieSlotId,
            });
            return `URI="/api/stream?token=${encodeURIComponent(signed)}"`;
          } catch {
            return `URI="${rawUri}"`;
          }
        });
      }

      try {
        const abs = new URL(trimmed, baseUrl).toString();
        if (!isAllowedUpstreamUrl(abs)) return line;
        const signed = createProxyToken({
          url: abs,
          filename: "segment.ts",
          mode: "stream",
          cookieSlotId,
        });
        return `/api/stream?token=${encodeURIComponent(signed)}`;
      } catch {
        return line;
      }
    })
    .join("\n");
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const verified = verifyProxyToken(token, "stream");

  if (!verified) {
    return NextResponse.json(
      { error: "Stream session expired or invalid." },
      { status: 403 }
    );
  }

  if (!isAllowedUpstreamUrl(verified.u)) {
    return NextResponse.json(
      { error: "Upstream stream host is not permitted." },
      { status: 403 }
    );
  }

  const rangeHeader = request.headers.get("range");
  const orderedSlots = getSharedCookiePool().getOrderedSlots(verified.c);
  const cookieHeader = orderedSlots[0]?.cookieHeader ?? null;

  const upstreamHeaders: Record<string, string> = {
    "User-Agent": BROWSER_UA,
    Referer: "https://dm.terabox.com/",
    Accept: "*/*",
  };
  if (rangeHeader) upstreamHeaders["Range"] = rangeHeader;
  if (cookieHeader) upstreamHeaders["Cookie"] = cookieHeader;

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
      { error: "Could not reach TeraBox streaming endpoint." },
      { status: 502 }
    );
  }

  if (!upstreamRes.ok && upstreamRes.status !== 206) {
    return NextResponse.json(
      { error: `Upstream stream returned HTTP ${upstreamRes.status}.` },
      { status: 502 }
    );
  }

  const contentType = upstreamRes.headers.get("content-type") ?? "";
  const isPlaylist =
    contentType.includes("mpegurl") ||
    contentType.includes("m3u8") ||
    verified.f.endsWith(".m3u8") ||
    verified.u.includes("/share/streaming");

  if (isPlaylist) {
    const rawText = await upstreamRes.text();
    if (!rawText.includes("#EXTM3U")) {
      return NextResponse.json(
        { error: "HLS stream is unavailable for this video. Use Stream or Download instead." },
        { status: 422 }
      );
    }
    const rewritten = rewriteM3u8Playlist(
      rawText,
      upstreamRes.url || verified.u,
      verified.c
    );
    return new NextResponse(rewritten, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
        "Cache-Control": "private, no-store",
      },
    });
  }

  const headers = new Headers();
  for (const key of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const val = upstreamRes.headers.get(key);
    if (val) headers.set(key, val);
  }
  headers.set("cache-control", "private, no-store");

  return new NextResponse(upstreamRes.body, {
    status: upstreamRes.status,
    headers,
  });
}
