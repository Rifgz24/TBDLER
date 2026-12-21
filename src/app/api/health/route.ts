import { NextResponse } from "next/server";
import { isTurnstileEnabled } from "@/lib/security/turnstile";
import { getSharedCookiePool } from "@/lib/terabox/cookie-pool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const poolStatus = getSharedCookiePool().getStatus();
  const fallbackEnabled = Boolean(process.env.TERABOX_FALLBACK_API_URL?.trim());
  const ready = poolStatus.healthy > 0 || fallbackEnabled;

  return NextResponse.json(
    {
      status: ready ? "ready" : "unconfigured",
      cookiePool: poolStatus,
      fallbackEnabled,
      turnstileEnabled: isTurnstileEnabled(),
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
