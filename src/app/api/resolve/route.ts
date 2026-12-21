import { NextRequest, NextResponse } from "next/server";
import { extractClientIp, getSharedRateLimiter } from "@/lib/security/rate-limit";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { parseBatchLinks } from "@/lib/terabox/domains";
import { resolveTeraBoxLink } from "@/lib/terabox/resolver";
import { TeraBoxResolveError, type BatchResolveEntry } from "@/lib/terabox/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BATCH_LINKS = 10;

interface ResolveRequestBody {
  urls?: string[] | string;
  pwd?: string;
  turnstileToken?: string;
}

export async function POST(request: NextRequest) {
  const clientIp = extractClientIp(request.headers);
  const limiter = getSharedRateLimiter();
  const limitState = limiter.check(`resolve:${clientIp}`);

  if (!limitState.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: `Too many requests. Please wait ${limitState.retryAfterSeconds} seconds and try again.`,
        },
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(limitState.retryAfterSeconds),
          "X-RateLimit-Limit": String(limitState.limit),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }

  let body: ResolveRequestBody;
  try {
    body = (await request.json()) as ResolveRequestBody;
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_URL", message: "Invalid JSON payload." } },
      { status: 400 }
    );
  }

  const turnstile = await verifyTurnstileToken(body.turnstileToken, clientIp);
  if (!turnstile.ok) {
    return NextResponse.json(
      {
        error: {
          code: "TURNSTILE_FAILED",
          message: turnstile.error || "Verification check failed.",
        },
      },
      { status: 403 }
    );
  }

  const rawText = Array.isArray(body.urls)
    ? body.urls.join("\n")
    : typeof body.urls === "string"
      ? body.urls
      : "";

  const parsedBatch = parseBatchLinks(rawText, MAX_BATCH_LINKS);
  if (parsedBatch.valid.length === 0) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_URL",
          message:
            "No valid TeraBox share links found. Supported domains include terabox.com, 1024terabox.com, teraboxapp.com, and teraboxlink.com.",
        },
        invalidUrls: parsedBatch.invalid,
      },
      { status: 400 }
    );
  }

  const pwd = typeof body.pwd === "string" ? body.pwd.trim().slice(0, 32) : undefined;

  const results: BatchResolveEntry[] = await Promise.all(
    parsedBatch.valid.map(async (link): Promise<BatchResolveEntry> => {
      try {
        const data = await resolveTeraBoxLink({
          url: link.originalUrl,
          pwd: pwd || undefined,
        });
        return { inputUrl: link.originalUrl, ok: true, data };
      } catch (err) {
        if (err instanceof TeraBoxResolveError) {
          return {
            inputUrl: link.originalUrl,
            ok: false,
            error: { code: err.code, message: err.message },
          };
        }
        return {
          inputUrl: link.originalUrl,
          ok: false,
          error: {
            code: "UPSTREAM_ERROR",
            message: "Unexpected failure while resolving this TeraBox link.",
          },
        };
      }
    })
  );

  return NextResponse.json(
    {
      results,
      invalidUrls: parsedBatch.invalid,
      truncated: parsedBatch.truncated,
    },
    {
      status: 200,
      headers: {
        "X-RateLimit-Limit": String(limitState.limit),
        "X-RateLimit-Remaining": String(limitState.remaining),
      },
    }
  );
}
