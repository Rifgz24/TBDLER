export interface TurnstileVerifyResult {
  ok: boolean;
  bypassed: boolean;
  error?: string;
}

export function isTurnstileEnabled(): boolean {
  return Boolean(
    process.env.TURNSTILE_SECRET_KEY?.trim() &&
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()
  );
}

export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp?: string
): Promise<TurnstileVerifyResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { ok: true, bypassed: true };
  }

  if (!token || !token.trim()) {
    return {
      ok: false,
      bypassed: false,
      error: "Please complete the verification check first.",
    };
  }

  const formData = new URLSearchParams();
  formData.set("secret", secret);
  formData.set("response", token.trim());
  if (remoteIp) {
    formData.set("remoteip", remoteIp);
  }

  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData.toString(),
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        ok: false,
        bypassed: false,
        error: "Verification service returned an unexpected error.",
      };
    }

    const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    if (data.success) {
      return { ok: true, bypassed: false };
    }

    return {
      ok: false,
      bypassed: false,
      error: `Verification failed (${(data["error-codes"] ?? ["unknown"]).join(", ")}).`,
    };
  } catch {
    return {
      ok: false,
      bypassed: false,
      error: "Could not reach Cloudflare Turnstile verification.",
    };
  }
}
