import { describe, expect, it } from "vitest";
import { CookiePool } from "@/lib/terabox/cookie-pool";

describe("Multi-cookie pool", () => {
  it("normalizes raw ndus values and rotates round-robin", () => {
    const pool = new CookiePool(["tokenA", "ndus=tokenB"]);
    expect(pool.size).toBe(2);

    const first = pool.acquire(1000);
    const second = pool.acquire(1000);
    const third = pool.acquire(1000);

    expect(first?.cookieHeader).toBe("ndus=tokenA");
    expect(second?.cookieHeader).toBe("ndus=tokenB");
    expect(third?.cookieHeader).toBe("ndus=tokenA");
  });

  it("skips cooling-down cookies and recovers after cooldown expires", () => {
    const pool = new CookiePool(["tokenA", "tokenB"]);
    const first = pool.acquire(1000);
    expect(first?.id).toBe(0);

    pool.markFailure(0, 60_000, 1000);
    expect(pool.getStatus(2000)).toEqual({
      total: 2,
      healthy: 1,
      coolingDown: 1,
    });

    const next1 = pool.acquire(2000);
    const next2 = pool.acquire(2000);
    expect(next1?.id).toBe(1);
    expect(next2?.id).toBe(1);

    // After cooldown expires
    expect(pool.getStatus(65_000)).toEqual({
      total: 2,
      healthy: 2,
      coolingDown: 0,
    });
  });

  it("returns null when all cookies are in cooldown or pool is empty", () => {
    const empty = new CookiePool([]);
    expect(empty.acquire()).toBeNull();

    const single = new CookiePool(["onlyOne"]);
    single.markFailure(0, 10_000, 1000);
    expect(single.acquire(2000)).toBeNull();
  });

  it("prioritizes preferred slot ID and ignores stray cookie attributes", () => {
    const pool = CookiePool.fromEnv("tokenA, Expires=Mon, Path=/, lang=en, tokenB");
    expect(pool.size).toBe(2);

    const ordered = pool.getOrderedSlots(1);
    expect(ordered.map((s) => s.id)).toEqual([1, 0]);
  });

  it("prefixes raw ndus values even when they end in base64 padding", () => {
    const pool = CookiePool.fromEnv("Yq9abc123=, Yq9def456==, browserid=x; ndus=Yq9ghi789==");
    expect(pool.size).toBe(3);
    expect(pool.getById(0)?.cookieHeader).toBe("ndus=Yq9abc123=");
    expect(pool.getById(1)?.cookieHeader).toBe("ndus=Yq9def456==");
    expect(pool.getById(2)?.cookieHeader).toBe("browserid=x; ndus=Yq9ghi789==");
  });
});
