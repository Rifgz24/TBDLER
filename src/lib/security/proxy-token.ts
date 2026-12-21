import crypto from "crypto";

export type ProxyTokenMode = "download" | "stream";

export interface ProxyTokenPayload {
  u: string;
  f: string;
  m: ProxyTokenMode;
  c?: number;
  exp: number;
}

const DEFAULT_TTL_SECONDS = 30 * 60;
const EPHEMERAL_FALLBACK = crypto.randomBytes(32).toString("hex");

function getSigningSecret(): string {
  const configured = process.env.PROXY_SIGNING_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  return EPHEMERAL_FALLBACK;
}

function signDigest(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
}

export function createProxyToken(
  input: { url: string; filename: string; mode: ProxyTokenMode; cookieSlotId?: number },
  ttlSeconds = DEFAULT_TTL_SECONDS,
  secretOverride?: string
): string {
  const secret = secretOverride ?? getSigningSecret();
  const payload: ProxyTokenPayload = {
    u: input.url,
    f: input.filename,
    m: input.mode,
    ...(typeof input.cookieSlotId === "number" ? { c: input.cookieSlotId } : {}),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signDigest(encoded, secret);
  return `${encoded}.${sig}`;
}

export function verifyProxyToken(
  token: string,
  expectedMode?: ProxyTokenMode,
  secretOverride?: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): ProxyTokenPayload | null {
  if (!token || !token.includes(".")) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const secret = secretOverride ?? getSigningSecret();
  const expectedSig = signDigest(encoded, secret);

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  let parsed: ProxyTokenPayload;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as ProxyTokenPayload;
  } catch {
    return null;
  }

  if (
    typeof parsed.u !== "string" ||
    typeof parsed.f !== "string" ||
    (parsed.m !== "download" && parsed.m !== "stream") ||
    typeof parsed.exp !== "number"
  ) {
    return null;
  }

  if (parsed.exp < nowSeconds) {
    return null;
  }

  if (expectedMode && parsed.m !== expectedMode) {
    return null;
  }

  return parsed;
}
