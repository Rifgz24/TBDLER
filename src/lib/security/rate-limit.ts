export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number, windowSeconds: number) {
    this.maxRequests = Math.max(1, maxRequests);
    this.windowMs = Math.max(1, windowSeconds) * 1000;
  }

  check(key: string, now = Date.now()): RateLimitResult {
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      const oldest = recent[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.hits.set(key, recent);
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    recent.push(now);
    this.hits.set(key, recent);

    if (this.hits.size > 2000) {
      this.prune(cutoff);
    }

    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - recent.length),
      retryAfterSeconds: 0,
    };
  }

  private prune(cutoff: number): void {
    for (const [k, timestamps] of this.hits.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.hits.delete(k);
      } else {
        this.hits.set(k, active);
      }
    }
  }
}

let sharedLimiter: SlidingWindowRateLimiter | null = null;

export function getSharedRateLimiter(): SlidingWindowRateLimiter {
  if (!sharedLimiter) {
    const maxReq = Number(process.env.RATE_LIMIT_MAX_REQUESTS ?? "20") || 20;
    const windowSec = Number(process.env.RATE_LIMIT_WINDOW_SECONDS ?? "60") || 60;
    sharedLimiter = new SlidingWindowRateLimiter(maxReq, windowSec);
  }
  return sharedLimiter;
}

export function extractClientIp(headers: Headers): string {
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  return "127.0.0.1";
}
