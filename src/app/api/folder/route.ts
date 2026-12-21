import { NextRequest, NextResponse } from "next/server";
import { extractClientIp, getSharedRateLimiter } from "@/lib/security/rate-limit";
import { resolveTeraBoxLink } from "@/lib/terabox/resolver";
import { TeraBoxResolveError } from "@/lib/terabox/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface FolderRequestBody {
  url?: string;
  dir?: string;
  pwd?: string;
}

export async function POST(request: NextRequest) {
  const clientIp = extractClientIp(request.headers);
  const limiter = getSharedRateLimiter();
  const limitState = limiter.check(`folder:${clientIp}`);

  if (!limitState.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: `Too many folder requests. Wait ${limitState.retryAfterSeconds}s and retry.`,
        },
      },
      {
        status: 429,
        headers: { "Retry-After": String(limitState.retryAfterSeconds) },
      }
    );
  }

  let body: FolderRequestBody;
  try {
    body = (await request.json()) as FolderRequestBody;
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_URL", message: "Invalid JSON payload." } },
      { status: 400 }
    );
  }

  const url = typeof body.url === "string" ? body.url.trim() : "";
  const dir = typeof body.dir === "string" ? body.dir.trim() : "";
  const pwd = typeof body.pwd === "string" ? body.pwd.trim().slice(0, 32) : undefined;

  if (!url) {
    return NextResponse.json(
      { error: { code: "INVALID_URL", message: "Missing share URL." } },
      { status: 400 }
    );
  }

  if (dir && (!dir.startsWith("/") || dir.includes(".."))) {
    return NextResponse.json(
      { error: { code: "INVALID_URL", message: "Invalid folder path." } },
      { status: 400 }
    );
  }

  try {
    const data = await resolveTeraBoxLink({
      url,
      dir: dir && dir !== "/" ? dir : undefined,
      pwd: pwd || undefined,
    });
    return NextResponse.json({ data }, { status: 200 });
  } catch (err) {
    if (err instanceof TeraBoxResolveError) {
      const status =
        err.code === "INVALID_URL"
          ? 400
          : err.code === "NOT_FOUND"
            ? 404
            : err.code === "RATE_LIMITED"
              ? 429
              : 502;
      return NextResponse.json(
        { error: { code: err.code, message: err.message } },
        { status }
      );
    }
    return NextResponse.json(
      { error: { code: "UPSTREAM_ERROR", message: "Failed to browse folder." } },
      { status: 502 }
    );
  }
}
